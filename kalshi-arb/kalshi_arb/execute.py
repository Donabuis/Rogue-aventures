"""Buy every leg of a package, or get out at the smallest loss.

Kalshi has no all-or-nothing order across markets (batches are "not atomic"), so a package can end up half filled.
The protocol keeps that risk small and known in advance:
  1. Re-read all legs' books in one call and re-verify the profit at those prices.
  2. Work out what it would cost to sell back a half-filled package right now. Skip or shrink if above the cap.
  3. Send fill-or-kill orders one by one, the leg most likely to fail first: if it fails, nothing was bought.
  4. If a later leg fails, take the cheapest way out: finish the package, or sell what was bought.
  5. If neither works, halt and tell the operator exactly what is held.
"""
from __future__ import annotations

import time
import uuid
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from decimal import ROUND_FLOOR, Decimal
from typing import Any, Callable, Dict, List, Mapping, Optional, Protocol, Sequence, Tuple

from .api import ApiError, Client, UnknownOutcome
from .engine import Limits
from .feed import apply_orderbook
from .fees import FeeModel
from .model import Leg, Level, Market, Package, Side
from .money import ONE, ZERO, dec
from .verify import leg_outlay_bound, verify


@dataclass(frozen=True)
class Fill:
    """What an order actually did. `value` is money paid for a purchase, or received for a sale, before fees."""

    qty: Decimal
    value: Decimal
    fee: Decimal


NOTHING = Fill(ZERO, ZERO, ZERO)


class Exchange(Protocol):
    name: str

    def books(self, tickers: Sequence[str]) -> Dict[str, Mapping[str, Any]]: ...
    def buy(self, market: Market, side: Side, qty: Decimal, limit: Decimal) -> Fill: ...      # fill-or-kill
    def sell(self, market: Market, side: Side, qty: Decimal, limit: Decimal) -> Fill: ...     # immediate-or-cancel
    def held(self, tickers: Sequence[str]) -> Dict[str, Decimal]: ...
    def cash(self) -> Optional[Decimal]: ...


def walk(levels: Sequence[Level], qty: Decimal, limit: Decimal) -> Optional[Decimal]:
    """Cost of buying `qty` from these offers without paying more than `limit`, or None if there is not enough."""
    need, cost = qty, ZERO
    for lv in levels:
        if lv.price > limit:
            break
        take = min(need, lv.size)
        cost += take * lv.price
        need -= take
        if need <= 0:
            return cost
    return None


def bids_for(market: Market, side: Side) -> List[Level]:
    """What others will pay us for `side`, best first. A bid for one side is an offer of the other at 1 - price."""
    return [Level(ONE - lv.price, lv.size) for lv in market.asks(Side.NO if side is Side.YES else Side.YES)]


def sale_value(market: Market, side: Side, qty: Decimal) -> Optional[Tuple[Decimal, Decimal]]:
    """(proceeds, lowest price reached) for selling `qty` now, or None if the bids cannot absorb it."""
    need, got = qty, ZERO
    for lv in bids_for(market, side):
        take = min(need, lv.size)
        got += take * lv.price
        need -= take
        if need <= 0:
            return got, lv.price
    return None


class PaperExchange:
    """Pretends to trade against the REAL order books, re-read at the moment each order would arrive."""

    name = "paper"

    def __init__(self, client: Client, fees: FeeModel) -> None:
        self.client, self.fees = client, fees
        self.bought: Dict[str, Decimal] = {}

    def books(self, tickers: Sequence[str]) -> Dict[str, Mapping[str, Any]]:
        return self.client.orderbooks(tickers)

    def _fresh(self, market: Market) -> Market:
        m = replace(market)
        apply_orderbook(m, self.client.orderbooks([market.ticker]).get(market.ticker) or {})
        return m

    def _fee(self, market: Market, qty: Decimal, price: Decimal) -> Decimal:
        return self.fees.rate(market.fee) * qty * price * (ONE - price)

    def buy(self, market: Market, side: Side, qty: Decimal, limit: Decimal) -> Fill:
        cost = walk(self._fresh(market).asks(side), qty, limit)
        if cost is None:
            raise ApiError(409, "fill_or_kill_insufficient_resting_volume", "paper: not enough on offer at the limit")
        self.bought[market.ticker] = self.bought.get(market.ticker, ZERO) + qty
        return Fill(qty, cost, self._fee(market, qty, cost / qty))

    def sell(self, market: Market, side: Side, qty: Decimal, limit: Decimal) -> Fill:
        need, got = qty, ZERO
        for lv in bids_for(self._fresh(market), side):
            if lv.price < limit or need <= 0:
                break
            take = min(need, lv.size)
            got, need = got + take * lv.price, need - take
        sold = qty - need
        self.bought[market.ticker] = self.bought.get(market.ticker, ZERO) - sold
        return Fill(sold, got, self._fee(market, sold, got / sold)) if sold > 0 else NOTHING

    def held(self, tickers: Sequence[str]) -> Dict[str, Decimal]:
        """Real books do not shrink when paper buys from them, so never buy the same market twice in one run."""
        return {t: self.bought[t] for t in tickers if self.bought.get(t)}

    def cash(self) -> Optional[Decimal]:
        return None


class KalshiExchange:
    """Real orders (demo or production, depending on the client's environment)."""

    def __init__(self, client: Client, exchange_index: int, sleep: Callable[[float], None] = time.sleep) -> None:
        if client.signer is None:
            raise PermissionError("placing orders needs an API key")
        self.client, self.exchange_index, self.name, self._sleep = client, exchange_index, client.env.name, sleep

    def books(self, tickers: Sequence[str]) -> Dict[str, Mapping[str, Any]]:
        return self.client.orderbooks(tickers)

    def held(self, tickers: Sequence[str]) -> Dict[str, Decimal]:
        have = self.client.positions()
        return {t: have[t] for t in tickers if t in have}

    def cash(self) -> Optional[Decimal]:
        return self.client.balance(self.exchange_index)

    @staticmethod
    def order_body(ticker: str, buy: bool, side: Side, qty: Decimal, limit: Decimal) -> Dict[str, Any]:
        """Everything is quoted from the YES side: buying NO at p is an `ask` at 1 - p, and selling reverses it."""
        up = (side is Side.YES) == buy
        price = limit if side is Side.YES else ONE - limit
        body = {"ticker": ticker, "client_order_id": str(uuid.uuid4()), "side": "bid" if up else "ask",
                "count": f"{qty:.2f}", "price": f"{price:.4f}",
                "time_in_force": "fill_or_kill" if buy else "immediate_or_cancel",
                "self_trade_prevention_type": "taker_at_cross"}
        if not buy:
            body["reduce_only"] = True
        return body

    def buy(self, market: Market, side: Side, qty: Decimal, limit: Decimal) -> Fill:
        return self._send(market, self.order_body(market.ticker, True, side, qty, limit), side)

    def sell(self, market: Market, side: Side, qty: Decimal, limit: Decimal) -> Fill:
        return self._send(market, self.order_body(market.ticker, False, side, qty, limit), side)

    def _send(self, market: Market, body: Dict[str, Any], side: Side) -> Fill:
        try:
            r = self.client.create_order(body)
        except UnknownOutcome:
            return self._look_up(market, body, side)
        qty = dec(r["fill_count"])
        if qty <= 0:
            return NOTHING
        yes_price, fee = dec(r["average_fill_price"]), dec(r.get("average_fee_paid") or "0")
        return Fill(qty, qty * (yes_price if side is Side.YES else ONE - yes_price), qty * fee)

    def _look_up(self, market: Market, body: Dict[str, Any], side: Side) -> Fill:
        """The reply was lost. Ask the exchange what happened; neither order type can stay open."""
        for pause in (0.5, 1, 2, 4, 8):
            self._sleep(pause)
            try:
                o = self.client.find_order(market.ticker, body["client_order_id"])
            except (ApiError, UnknownOutcome):
                continue
            if o is not None and o.get("status") in ("executed", "canceled"):
                qty = dec(o["fill_count_fp"])
                if qty <= 0:
                    return NOTHING
                # Fills are at the limit or better, so the limit never understates a cost or overstates a sale.
                limit = dec(body["price"]) if side is Side.YES else ONE - dec(body["price"])
                return Fill(qty, qty * limit, dec(o["taker_fees_dollars"]))
        raise UnknownOutcome(f"{market.ticker}: order {body['client_order_id']} could not be confirmed either way")


@dataclass(frozen=True)
class RiskLimits:
    max_open_outlay: Decimal = Decimal("100")     # money tied up in unsettled packages
    max_rescue_loss: Decimal = Decimal("1.00")    # most a half-filled package may cost to get out of, estimated up front
    max_daily_loss: Decimal = Decimal("3.00")     # stop for the day after losing this much on rescues
    min_seconds_to_close: int = 60


@dataclass
class Outcome:
    """What happened to one package."""

    status: str                    # skipped | missed | locked | rescued | halted
    reason: str
    package: Package
    fills: List[Tuple[Leg, Fill]] = field(default_factory=list)
    realized: Decimal = ZERO       # money already won or lost (rescues only)
    guaranteed: Decimal = ZERO     # worst-case profit still locked in at settlement
    estimated_rescue: Decimal = ZERO


Bought = Tuple[Leg, Fill]
RESCUE_PAUSES = (0, 0.1, 0.2, 0.5, 1, 2, 3, 5, 8)     # seconds before each attempt to get out of a half-filled package
# Refusals that simply mean "not this time". Anything else (bad key, no permission, no cash) will repeat, so stop.
TRANSIENT = {"fill_or_kill_insufficient_resting_volume", "market_inactive", "trading_is_paused", "exchange_is_paused",
             "too_many_requests"}


def _spent(done: Sequence[Bought]) -> Decimal:
    return sum((f.value + f.fee for _, f in done), ZERO)


class Executor:
    def __init__(self, exchange: Exchange, fees: FeeModel, limits: Limits, risk: RiskLimits = RiskLimits(),
                 now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
                 sleep: Callable[[float], None] = time.sleep) -> None:
        self.exchange, self.fees, self.limits, self.risk, self.now, self._sleep = exchange, fees, limits, risk, now, sleep

    # ---- planning ----------------------------------------------------------------------------------------------
    def _refresh(self, markets: Mapping[str, Market], tickers: Sequence[str]) -> Dict[str, Market]:
        books = self.exchange.books(tickers)
        out = {}
        for t in tickers:
            m = replace(markets[t])
            apply_orderbook(m, books.get(t) or {})
            out[t] = m
        return out

    def _sell_back_loss(self, legs: Sequence[Leg], markets: Mapping[str, Market]) -> Optional[Decimal]:
        """What buying these legs and selling them straight back would cost, fees included. None if impossible."""
        total = ZERO
        for leg in legs:
            m = markets[leg.ticker]
            sale = sale_value(m, leg.side, leg.qty)
            if sale is None:
                return None
            cost, fee = leg_outlay_bound(leg, m, self.fees)
            avg = sale[0] / leg.qty
            total += cost + fee - sale[0] + self.fees.rate(m.fee) * leg.qty * avg * (ONE - avg) + Decimal("0.01")
        return total

    def plan(self, package: Package, markets: Mapping[str, Market]) -> Tuple[Optional[Package], Dict[str, Market], str, Decimal]:
        """Re-price the package on fresh books. Returns (package in sending order, books, reason if None, rescue loss)."""
        fresh = self._refresh(markets, [leg.ticker for leg in package.legs])

        def room(leg: Leg) -> Decimal:
            return sum((lv.size for lv in fresh[leg.ticker].asks(leg.side) if lv.price <= leg.price), ZERO)

        legs = tuple(sorted(package.legs, key=room))       # thinnest offer first: failing there costs nothing
        qty = min([package.legs[0].qty, *(room(leg) for leg in legs)]).to_integral_value(rounding=ROUND_FLOOR)
        if qty < 1:
            return None, fresh, "prices moved before we could act", ZERO
        sized = tuple(replace(leg, qty=qty) for leg in legs)
        loss = self._worst_rescue(sized, fresh)
        if loss is None:
            return None, fresh, "no way to sell back a half-filled package", ZERO
        if loss > self.risk.max_rescue_loss:
            qty = (qty * self.risk.max_rescue_loss / loss).to_integral_value(rounding=ROUND_FLOOR)
            sized = tuple(replace(leg, qty=qty) for leg in legs) if qty >= 1 else ()
            loss = self._worst_rescue(sized, fresh) if sized else None
            if loss is None or loss > self.risk.max_rescue_loss:
                return None, fresh, "a half-filled package could lose more than the cap", ZERO
        verdict = verify(sized, package.group, fresh, self.fees)
        if verdict.worst_profit < self.limits.min_profit or verdict.worst_profit < self.limits.min_edge * qty:
            return None, fresh, "no longer a profit at current prices", loss
        return Package(package.group, sized, verdict), fresh, "", loss

    def _worst_rescue(self, legs: Sequence[Leg], markets: Mapping[str, Market]) -> Optional[Decimal]:
        losses = [self._sell_back_loss(legs[:k], markets) for k in range(1, len(legs))]
        if any(x is None for x in losses):
            return None
        return max([ZERO, *(x for x in losses if x is not None)])

    # ---- trading -----------------------------------------------------------------------------------------------
    def execute(self, package: Package, markets: Mapping[str, Market], open_outlay: Decimal = ZERO) -> Outcome:
        if not package.strict:
            return Outcome("skipped", "depends on an assumption the rules do not guarantee", package)
        if (package.group.close_time - self.now()).total_seconds() < self.risk.min_seconds_to_close:
            return Outcome("skipped", "too close to the market's close", package)
        if open_outlay + package.verdict.outlay > self.risk.max_open_outlay:
            return Outcome("skipped", "limit on money tied up reached", package)
        if self.exchange.held([leg.ticker for leg in package.legs]):
            return Outcome("skipped", "account already holds one of these markets", package)
        cash = self.exchange.cash()
        if cash is not None and cash < package.verdict.outlay:
            return Outcome("skipped", f"not enough cash on this exchange shard (${cash})", package)

        # Nothing slow may come between this price check and the first order.
        planned, fresh, reason, estimate = self.plan(package, markets)
        if planned is None:
            return Outcome("missed", reason, package)
        done: List[Bought] = []
        for i, leg in enumerate(planned.legs):
            try:
                fill = self.exchange.buy(fresh[leg.ticker], leg.side, leg.qty, leg.price)
            except ApiError as e:
                fill, reason = NOTHING, f"{leg.ticker} {leg.side.value}: {e.code}"
                if not done and e.code not in TRANSIENT:
                    return Outcome("halted", f"the exchange refuses orders, nothing was bought: {e}", planned, estimated_rescue=estimate)
            except UnknownOutcome as e:
                done.append((leg, Fill(leg.qty, leg.cost, ZERO)))
                return Outcome("halted", f"UNCONFIRMED ORDER, check your account: {e}", planned, done, estimated_rescue=estimate)
            if fill.qty > 0:
                done.append((replace(leg, qty=fill.qty), fill))
            if fill.qty < leg.qty:
                if not done:
                    return Outcome("missed", reason or "first leg did not fill", planned, estimated_rescue=estimate)
                return self._rescue(planned, done, list(planned.legs[i:]), fresh, reason or "leg did not fill", estimate)
        return self._settle_up(planned, done, fresh, "all legs filled", estimate)

    def _settle_up(self, p: Package, done: List[Bought], markets: Mapping[str, Market], reason: str, estimate: Decimal) -> Outcome:
        """Every leg is held. What is locked in now follows from what was actually paid."""
        paid = _spent(done)
        verdict = verify([leg for leg, _ in done], p.group, markets, self.fees)
        profit = verdict.worst_payoff - paid
        out = Outcome("locked" if profit >= 0 else "rescued", reason, p, done, guaranteed=profit, estimated_rescue=estimate)
        if paid > verdict.outlay:
            out.status, out.reason = "halted", f"paid ${paid}, above the ${verdict.outlay} bound: the fee model is wrong"
        return out

    def _rescue(self, p: Package, done: List[Bought], missing: List[Leg], markets: Mapping[str, Market], reason: str,
                estimate: Decimal) -> Outcome:
        """At least one leg is held and one is not. Finish or sell back, whichever loses less at current prices."""
        realized = ZERO
        finishable = all(leg.qty == p.legs[0].qty for leg, _ in done)
        for pause in RESCUE_PAUSES:
            self._sleep(pause)
            try:
                fresh = self._refresh(markets, [leg.ticker for leg in p.legs])
                undo = self._undo_cost(done, fresh)
                finish = self._finish_cost(p, done, missing, fresh) if finishable else None
                if finish is not None and (undo is None or finish[0] <= undo):
                    leg = finish[1]
                    fill = self.exchange.buy(fresh[leg.ticker], leg.side, leg.qty, leg.price)
                    if fill.qty > 0:
                        done.append((replace(leg, qty=fill.qty), fill))
                        finishable = fill.qty == leg.qty
                        missing = missing[1:]
                    if finishable and not missing:
                        return self._settle_up(p, done, fresh, f"finished late ({reason})", estimate)
                elif undo is not None:
                    finishable = False
                    while done:
                        leg, bought = done[0]
                        quote = sale_value(fresh[leg.ticker], leg.side, leg.qty)
                        sold = self.exchange.sell(fresh[leg.ticker], leg.side, leg.qty, quote[1]) if quote else NOTHING
                        share = sold.qty / leg.qty
                        realized += sold.value - sold.fee - share * (bought.value + bought.fee)
                        if sold.qty < leg.qty:
                            rest = leg.qty - sold.qty
                            done[0] = (replace(leg, qty=rest), Fill(rest, bought.value * (1 - share), bought.fee * (1 - share)))
                            break
                        done.pop(0)
                    if not done:
                        return Outcome("rescued", f"sold back ({reason})", p, realized=realized, estimated_rescue=estimate)
            except ApiError as e:
                reason = f"{reason}; then {e.code}"
            except UnknownOutcome as e:
                return Outcome("halted", f"UNCONFIRMED ORDER, check your account: {e}", p, done, realized, estimated_rescue=estimate)
        names = ", ".join(f"{leg.qty:f} {leg.side.value.upper()} {leg.ticker}" for leg, _ in done)
        return Outcome("halted", f"STUCK HOLDING {names} ({reason}). Sell it by hand.", p, done, realized, estimated_rescue=estimate)

    def _undo_cost(self, done: Sequence[Bought], markets: Mapping[str, Market]) -> Optional[Decimal]:
        """Loss if everything bought so far is sold now. None if the bids cannot absorb it."""
        total = _spent(done)
        for leg, _ in done:
            sale = sale_value(markets[leg.ticker], leg.side, leg.qty)
            if sale is None:
                return None
            avg = sale[0] / leg.qty
            total += self.fees.rate(markets[leg.ticker].fee) * leg.qty * avg * (ONE - avg) - sale[0]
        return total

    def _finish_cost(self, p: Package, done: Sequence[Bought], missing: Sequence[Leg],
                     markets: Mapping[str, Market]) -> Optional[Tuple[Decimal, Leg]]:
        """(Worst-case loss if the missing legs are bought at today's prices, the next leg to buy). None if impossible."""
        extra, bound = [], ZERO
        for leg in missing:
            need, limit = leg.qty, None
            for lv in markets[leg.ticker].asks(leg.side):
                need -= lv.size
                if need <= 0:
                    limit = lv.price
                    break
            if limit is None:
                return None
            extra.append(replace(leg, price=limit))
            bound += sum(leg_outlay_bound(extra[-1], markets[leg.ticker], self.fees), ZERO)
        payoff = verify([leg for leg, _ in done] + extra, p.group, markets, self.fees).worst_payoff
        return _spent(done) + bound - payoff, extra[0]
