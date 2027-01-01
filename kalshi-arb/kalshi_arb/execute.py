"""Buy every leg of a package, or get out at the smallest loss.

Kalshi has no all-or-nothing order across markets (batches are "not atomic"), so a package can end up half filled.
The protocol keeps that risk small and known in advance:
  1. Re-read all legs' books in one call and re-verify the profit at those prices.
  2. Work out what it would cost to sell back a half-filled package right now. Skip or shrink if above the cap.
  3. Send fill-or-kill orders one by one, the leg most likely to fail first: if it fails, nothing was bought.
  4. If a later leg fails, finish the package or sell what was bought, whichever loses less. For the first ten
     seconds only exits within the loss cap are taken; after that, up to half of the money at stake.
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
from .model import FeeSpec, Leg, Level, Market, Package, ParsedRule, Side, YesSet
from .money import ONE, ZERO, ceil_to, dec
from .verify import leg_outlay_bound, verify


@dataclass(frozen=True)
class Fill:
    """What an order actually did. `value` is money paid for a purchase, or received for a sale, before fees."""

    qty: Decimal
    value: Decimal
    fee: Decimal
    estimated: bool = False     # the exchange's own figures were lost, so this is valued at the order's limit


NOTHING = Fill(ZERO, ZERO, ZERO)


class Exchange(Protocol):
    name: str
    lost_replies: int       # orders whose answer never arrived and had to be looked up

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
    lost_replies = 0

    def __init__(self, client: Client, fees: FeeModel, bought: Optional[Dict[str, Decimal]] = None) -> None:
        self.client, self.fees = client, fees
        self.bought: Dict[str, Decimal] = dict(bought or {})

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
        self.lost_replies = 0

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
        return self._send(market, self.order_body(market.ticker, True, side, qty, limit), side, True)

    def sell(self, market: Market, side: Side, qty: Decimal, limit: Decimal) -> Fill:
        return self._send(market, self.order_body(market.ticker, False, side, qty, limit), side, False)

    def _send(self, market: Market, body: Dict[str, Any], side: Side, buying: bool) -> Fill:
        try:
            r = self.client.create_order(body)
            qty = dec(r["fill_count"])
            if qty <= 0:
                return NOTHING
            yes_price, fee = dec(r["average_fill_price"]), dec(r.get("average_fee_paid") or "0")
        except (UnknownOutcome, KeyError, TypeError, ValueError, ArithmeticError):
            return self._look_up(market, body, side, buying)      # no usable answer: find out instead of guessing
        return Fill(qty, qty * (yes_price if side is Side.YES else ONE - yes_price), qty * fee)

    def _look_up(self, market: Market, body: Dict[str, Any], side: Side, buying: bool) -> Fill:
        """Ask the exchange what became of an order. Neither order type can stay open, so the answer is final.

        If the order list does not show it, the position does: these markets were empty before the package began.
        """
        limit = dec(body["price"]) if side is Side.YES else ONE - dec(body["price"])
        self.lost_replies += 1

        def at_limit(qty: Decimal, fee: Decimal) -> Fill:
            return Fill(qty, qty * limit, fee, estimated=True) if qty > 0 else NOTHING

        seen_nothing = 0
        for pause in (0.5, 1, 2, 4, 8):
            self._sleep(pause)
            try:
                o = self.client.find_order(market.ticker, body["client_order_id"])
                if o is not None:
                    if o.get("status") in ("executed", "canceled"):
                        return at_limit(dec(o["fill_count_fp"]), dec(o["taker_fees_dollars"]))
                    continue
                now = abs(self.held([market.ticker]).get(market.ticker, ZERO))
                filled = now if buying else dec(body["count"]) - now
                if filled > 0:
                    return at_limit(filled, self.fees_at(market, filled, limit))
                seen_nothing += 1
            except (ApiError, UnknownOutcome, KeyError, TypeError, ValueError, ArithmeticError):
                continue
        if seen_nothing >= 2:
            return NOTHING      # for 15 seconds neither an order nor a position appeared: it was never placed
        raise UnknownOutcome(f"{market.ticker}: order {body['client_order_id']} could not be confirmed either way")

    @staticmethod
    def fees_at(market: Market, qty: Decimal, price: Decimal) -> Decimal:
        return FeeModel().rate(market.fee) * qty * price * (ONE - price)


@dataclass(frozen=True)
class RiskLimits:
    max_open_outlay: Decimal = Decimal("100")     # money tied up in unsettled packages
    max_rescue_loss: Decimal = Decimal("1.00")    # planned cap on getting out of a half-filled package
    max_daily_loss: Decimal = Decimal("3.00")     # stop for the day after losing this much, for any reason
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
RESCUE_PAUSES = (0, 0.1, 0.2, 0.3, 0.4, 1, 1, 2, 2, 3, 5, 5, 10, 10)   # seconds before each attempt to get out
PATIENT_ATTEMPTS = 10                                                 # attempts that insist on the loss cap
NOT_ENOUGH = "fill_or_kill_insufficient_resting_volume"
RETRY_SAME = {"", NOT_ENOUGH, "too_many_requests"}                     # failures after which the same purchase may still work
# Refusals that mean "not this time". Anything else (bad key, no permission, no cash) will repeat, so the bot stops.
TRANSIENT = {NOT_ENOUGH, "market_inactive", "trading_is_paused", "exchange_is_paused", "too_many_requests"}


def _spent(done: Sequence[Bought]) -> Decimal:
    return sum((f.value + f.fee for _, f in done), ZERO)


class Executor:
    def __init__(self, exchange: Exchange, fees: FeeModel, limits: Limits, risk: RiskLimits = RiskLimits(),
                 now: Callable[[], datetime] = lambda: datetime.now(timezone.utc), sleep: Callable[[float], None] = time.sleep,
                 recheck: Optional[Callable[[Sequence[str]], Dict[str, Market]]] = None) -> None:
        """recheck(tickers) re-reads the markets' own records, so a changed strike, fee, status or close is noticed."""
        self.exchange, self.fees, self.limits, self.risk, self.now, self._sleep = exchange, fees, limits, risk, now, sleep
        self.recheck = recheck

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

    def plan(self, package: Package, markets: Mapping[str, Market],
             cap: Decimal) -> Tuple[Optional[Package], Dict[str, Market], str, Decimal]:
        """Re-price the package on fresh books. Returns (package in sending order, books, reason if None, rescue loss)."""
        fresh = self._refresh(markets, [leg.ticker for leg in package.legs])

        def room(leg: Leg) -> Decimal:
            return sum((lv.size for lv in fresh[leg.ticker].asks(leg.side) if lv.price <= leg.price), ZERO)

        legs = tuple(sorted(package.legs, key=room))       # thinnest offer first: failing there costs nothing
        qty = min([package.legs[0].qty, *(room(leg) for leg in legs)]).to_integral_value(rounding=ROUND_FLOOR)
        if qty < 1:
            return None, fresh, "prices moved before we could act", ZERO
        while True:
            sized = tuple(replace(leg, qty=qty) for leg in legs)
            loss = self._worst_rescue(sized, fresh)
            if loss is None:
                return None, fresh, "no way to sell back a half-filled package", ZERO
            if loss <= cap:
                break
            qty = min(qty - 1, (qty * cap / loss).to_integral_value(rounding=ROUND_FLOOR))
            if qty < 1:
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
    def _too_late(self, p: Package) -> bool:
        return (p.group.close_time - self.now()).total_seconds() < self.risk.min_seconds_to_close

    def execute(self, package: Package, markets: Mapping[str, Market], open_outlay: Decimal = ZERO,
                rescue_cap: Optional[Decimal] = None) -> Outcome:
        """Try to buy the package. rescue_cap lowers the usual loss cap, e.g. to what is left of today's allowance.

        Never raises for anything the exchange or the network does: the outcome says what happened and what is held.
        """
        cap = self.risk.max_rescue_loss if rescue_cap is None else min(rescue_cap, self.risk.max_rescue_loss)
        try:
            obstacle = self._obstacle(package, markets, open_outlay)
            if obstacle is not None:
                return obstacle
            # Nothing slow may come between this price check and the first order.
            planned, fresh, reason, estimate = self.plan(package, markets, cap)
        except ApiError as e:
            return Outcome("halted" if e.status in (401, 403) else "missed", f"nothing was bought: {e}", package)
        except UnknownOutcome as e:
            return Outcome("missed", f"nothing was bought: {e}", package)
        if planned is None:
            return Outcome("missed", reason, package)
        if self._too_late(package):
            return Outcome("skipped", "too close to the market's close", planned)
        done: List[Bought] = []
        doubts = self.exchange.lost_replies
        try:
            out = self._buy_all(planned, fresh, done, estimate)
            if not out.fills and (out.status == "rescued" or self.exchange.lost_replies > doubts):
                out = self._confirm_flat(out)
            return out
        except Exception as e:      # whatever happens, never lose track of what was bought
            return self._halt(planned, done, f"unexpected {type(e).__name__}: {e}", estimate)

    def _obstacle(self, package: Package, markets: Mapping[str, Market], open_outlay: Decimal) -> Optional[Outcome]:
        """Any reason not to trade this package at all."""
        tickers = [leg.ticker for leg in package.legs]
        if not package.strict:
            return Outcome("skipped", "depends on an assumption the rules do not guarantee", package)
        if self._too_late(package):
            return Outcome("skipped", "too close to the market's close", package)
        if open_outlay + package.verdict.outlay > self.risk.max_open_outlay:
            return Outcome("skipped", "limit on money tied up reached", package)
        if self.exchange.held(tickers):
            return Outcome("skipped", "account already holds one of these markets", package)
        cash = self.exchange.cash()
        if cash is not None and cash < package.verdict.outlay:
            return Outcome("skipped", f"not enough cash on this exchange shard (${cash})", package)
        if self.recheck is not None:
            current = self.recheck(tickers)
            for t in tickers:
                old, new = markets[t], current.get(t)
                if new is None or new.status != "active" or (new.rule, new.close_time, new.fee) != (old.rule, old.close_time, old.fee):
                    return Outcome("missed", f"{t} changed or paused since the market list was read", package)
        return None

    def _buy_all(self, p: Package, fresh: Dict[str, Market], done: List[Bought], estimate: Decimal) -> Outcome:
        for i, leg in enumerate(p.legs):
            code = ""
            try:
                fill = self.exchange.buy(fresh[leg.ticker], leg.side, leg.qty, leg.price)
            except ApiError as e:
                fill, code = NOTHING, e.code
                if not done and code not in TRANSIENT:
                    return Outcome("halted", f"the exchange refuses orders, nothing was bought: {e}", p, estimated_rescue=estimate)
            except UnknownOutcome as e:
                return self._halt(p, done, f"UNCONFIRMED ORDER for {leg.qty:f} {leg.side.value.upper()} {leg.ticker}: {e}", estimate)
            if fill.qty > 0:
                done.append((replace(leg, qty=fill.qty), fill))
            if fill.qty < leg.qty:
                if not done:
                    return Outcome("missed", code or "first leg did not fill", p, estimated_rescue=estimate)
                return self._rescue(p, done, list(p.legs[i:]), fresh, f"{leg.ticker} {leg.side.value}: {code or 'did not fill'}",
                                    code, estimate)
        return self._settle_up(p, done, fresh, "all legs filled", estimate)

    def _halt(self, p: Package, done: List[Bought], why: str, estimate: Decimal, realized: Decimal = ZERO) -> Outcome:
        """Stop and say exactly what is held. Counts the worst case of the held legs as a loss."""
        if not done:
            return Outcome("halted", f"{why}. Check your account.", p, realized=realized, estimated_rescue=estimate)
        names = ", ".join(f"{leg.qty:f} {leg.side.value.upper()} {leg.ticker}" for leg, _ in done)
        worst = verify([leg for leg, _ in done], p.group, _quotes_not_needed(p, done), self.fees).worst_payoff - _spent(done)
        return Outcome("halted", f"HOLDING {names} ({why}). Check your account and sell by hand if needed.", p, done, realized,
                       guaranteed=min(ZERO, worst), estimated_rescue=estimate)

    def _settle_up(self, p: Package, done: List[Bought], markets: Mapping[str, Market], reason: str, estimate: Decimal) -> Outcome:
        """Every leg is held. What is locked in now follows from what was actually paid."""
        profit = verify([leg for leg, _ in done], p.group, markets, self.fees).worst_payoff - _spent(done)
        out = Outcome("locked" if profit >= 0 else "rescued", reason, p, done, guaranteed=profit, estimated_rescue=estimate)
        for leg, f in done:
            avg = f.value / f.qty
            ceiling = self.fees.order_fee_bound(f.qty, avg, markets[leg.ticker].fee, False) + f.qty * Decimal("0.0001")
            if not f.estimated and f.fee > ceiling:
                out.status = "halted"
                out.reason = f"{leg.ticker} charged a ${f.fee} fee, expected at most ${ceiling:.4f}: the fee model is wrong"
        return out

    # ---- getting out of a half-filled package --------------------------------------------------------------------
    def _rescue(self, p: Package, done: List[Bought], missing: List[Leg], markets: Mapping[str, Market], reason: str, code: str,
                estimate: Decimal) -> Outcome:
        """At least one leg is held and one is not. Finish or sell back, whichever loses less, within a budget."""
        realized, stop = ZERO, code if code and code not in TRANSIENT else ""
        can_finish = code in RETRY_SAME and all(leg.qty == p.legs[0].qty for leg, _ in done)
        prefer_sale = False         # after a finishing order failed, try selling first
        for attempt, pause in enumerate(RESCUE_PAUSES):
            self._sleep(pause)
            try:
                fresh = self._refresh(markets, [leg.ticker for leg in p.legs])
            except (ApiError, UnknownOutcome):
                continue            # a failed read leaves nothing outstanding
            budget = self.risk.max_rescue_loss + realized
            if attempt >= PATIENT_ATTEMPTS:
                budget = max(budget, _spent(done) / 2)
            finish = self._finish_cost(p, done, missing, fresh) if can_finish else None
            if finish is not None and finish[0] > budget:
                finish = None
            sale = self._sale_plan(done, fresh, budget)
            if finish is None and sale is None:
                continue            # nothing acceptable right now: wait and look again
            finishing = finish is not None and (sale is None or not prefer_sale and (finish[0] <= sale.loss or not sale.complete))
            try:
                if finishing:
                    leg = finish[1]
                    try:
                        fill = self.exchange.buy(fresh[leg.ticker], leg.side, leg.qty, leg.price)
                    except ApiError as e:
                        fill, reason = NOTHING, f"{reason}; then {e.code}"
                        can_finish = e.code in RETRY_SAME
                        stop = stop or ("" if e.code in TRANSIENT else e.code)
                    prefer_sale = fill.qty < leg.qty
                    if fill.qty > 0:
                        done.append((replace(leg, qty=fill.qty), fill))
                        can_finish = fill.qty == leg.qty
                        missing = missing[1:]
                        if can_finish and not missing:
                            return self._settle_up(p, done, fresh, f"finished late ({reason})", estimate)
                    continue
                prefer_sale = False
                for ticker, side, floor in sale.orders:
                    i = next(k for k, (leg, _) in enumerate(done) if (leg.ticker, leg.side) == (ticker, side))
                    leg, bought = done[i]
                    try:
                        sold = self.exchange.sell(fresh[ticker], side, leg.qty, floor)
                    except ApiError as e:       # this market refuses; still try the others, and keep finishing possible
                        reason = f"{reason}; then {ticker} {e.code}"
                        continue
                    if sold.qty <= 0:
                        continue
                    can_finish = False
                    share, rest = sold.qty / leg.qty, leg.qty - sold.qty
                    realized += sold.value - sold.fee - share * (bought.value + bought.fee)
                    if rest > 0:
                        done[i] = (replace(leg, qty=rest),
                                   replace(bought, qty=rest, value=bought.value * (1 - share), fee=bought.fee * (1 - share)))
                    else:
                        done.pop(i)
                if not done:
                    out = Outcome("rescued", f"sold back ({reason})", p, realized=realized, estimated_rescue=estimate)
                    if stop:
                        out.status, out.reason = "halted", f"sold back, nothing is held, but the exchange refuses orders ({stop})"
                    return out
            except UnknownOutcome as e:
                return self._halt(p, done, f"UNCONFIRMED ORDER: {e}", estimate, realized)
        return self._halt(p, done, f"no acceptable way out: {reason}", estimate, realized)

    def _confirm_flat(self, out: Outcome) -> Outcome:
        """Our books say nothing is held. Make sure the exchange agrees; its position list lags by a moment."""
        tickers, left = [leg.ticker for leg in out.package.legs], None
        for pause in (0, 0.5, 1, 2, 4, 8):
            self._sleep(pause)
            try:
                left = self.exchange.held(tickers)
            except (ApiError, UnknownOutcome):
                continue
            if not left:
                return out
        seen = "its positions could not be read" if left is None else "it shows " + ", ".join(f"{q:f} {t}" for t, q in left.items())
        return replace(out, status="halted", reason=f"{out.reason}. Nothing should be held, but {seen}. Check your account.")

    def _sale_plan(self, done: Sequence[Bought], markets: Mapping[str, Market], budget: Decimal) -> Optional["SalePlan"]:
        """What can be sold right now at prices that keep the total loss within the budget."""
        orders, loss, complete = [], ZERO, True
        for leg, bought in done:
            m = markets[leg.ticker]
            rate = self.fees.rate(m.fee)
            floor = (bought.value + bought.fee - budget / len(done)) / leg.qty + rate / 4
            tick = min((b.step for b in m.bands), default=Decimal("0.01"))
            floor = max(Decimal("0.01"), ceil_to(floor, max(tick, Decimal("0.01"))))
            need, got = leg.qty, ZERO
            for lv in bids_for(m, leg.side):
                if lv.price < floor or need <= 0:
                    break
                take = min(need, lv.size)
                got, need = got + take * lv.price, need - take
            sold = leg.qty - need
            complete = complete and need <= 0
            if sold > 0:
                avg = got / sold
                loss += sold / leg.qty * (bought.value + bought.fee) - got + rate * sold * avg * (ONE - avg)
                orders.append((leg.ticker, leg.side, floor))
        return SalePlan(loss, complete, orders) if orders else None

    def _finish_cost(self, p: Package, done: Sequence[Bought], missing: Sequence[Leg],
                     markets: Mapping[str, Market]) -> Optional[Tuple[Decimal, Leg]]:
        """(Worst-case loss if the missing legs are bought at today's prices, the next leg to buy). None if impossible."""
        extra, cost = [], ZERO
        for leg in missing:
            m = markets[leg.ticker]
            need, limit = leg.qty, None
            for lv in m.asks(leg.side):
                take = min(need, lv.size)
                cost += take * lv.price + self.fees.rate(m.fee) * take * lv.price * (ONE - lv.price)
                need -= take
                if need <= 0:
                    limit = lv.price
                    break
            if limit is None:
                return None
            extra.append(replace(leg, price=limit))
        payoff = verify([leg for leg, _ in done] + extra, p.group, markets, self.fees).worst_payoff
        return _spent(done) + cost + Decimal("0.01") * len(extra) - payoff, extra[0]


@dataclass(frozen=True)
class SalePlan:
    loss: Decimal                                    # expected loss on what can be sold, fees included
    complete: bool                                   # everything held can be sold
    orders: List[Tuple[str, Side, Decimal]]          # ticker, side, lowest acceptable price


def _quotes_not_needed(p: Package, done: Sequence[Bought]) -> Dict[str, Market]:
    """verify() wants a market per leg for its fee; when only the payoff matters any fee structure will do."""
    at = p.group.close_time
    rule = ParsedRule("", at, "", YesSet.greater(ZERO), None, "")
    return {leg.ticker: Market(leg.ticker, "", "", "", "", None, at, FeeSpec("quadratic", ZERO), rule) for leg, _ in done}
