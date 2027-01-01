"""Execution against a scripted exchange: every way a package can go wrong must end flat, locked, or loudly halted."""
import random
from datetime import timedelta

import pytest
from helpers import D, STD, T0, YesSet, group, market

from kalshi_arb.api import ApiError, UnknownOutcome
from kalshi_arb.engine import Limits, find_packages
from kalshi_arb.execute import NOTHING, Executor, Fill, RiskLimits, bids_for, walk
from kalshi_arb.fees import FeeModel
from kalshi_arb.feed import apply_orderbook
from kalshi_arb.model import Side
from kalshi_arb.verify import verify

FEES = FeeModel()
LIMITS = Limits(max_legs=3, max_outlay=D(20), min_profit=D("0.01"), min_edge=D("0.001"))


class SimExchange:
    """A small matching engine. `script` may change books or raise just before a given order number."""

    name = "sim"

    def __init__(self, books, script=None, cash=D(1000), holdings=None):
        self.state, self.script, self.n, self.money = books, script or {}, 0, cash
        self.pos, self.holdings, self.log = {}, holdings or {}, []

    def books(self, tickers):
        return {t: self.state[t] for t in tickers}

    def held(self, tickers):
        return {t: self.holdings[t] for t in tickers if t in self.holdings}

    def cash(self):
        return self.money

    def _before(self):
        self.n += 1
        act = self.script.get(self.n)
        if isinstance(act, Exception):
            raise act
        if act is not None:
            act(self.state)

    def _take(self, m, side, qty):
        """Remove liquidity: buying `side` consumes the best bids of the other side."""
        book = self.state[m.ticker]["no_dollars" if side is Side.YES else "yes_dollars"]
        while qty > 0:
            price, size = book[-1]
            take = min(qty, D(size))
            qty -= take
            book[-1] = [price, str(D(size) - take)]
            if D(size) == take:
                book.pop()

    def buy(self, m, side, qty, limit):
        self._before()
        apply_orderbook(m, self.state[m.ticker])
        cost = walk(m.asks(side), qty, limit)
        if cost is None:
            raise ApiError(409, "fill_or_kill_insufficient_resting_volume", "")
        self._take(m, side, qty)
        self.pos[(m.ticker, side)] = self.pos.get((m.ticker, side), D(0)) + qty
        avg = cost / qty
        fee = D("0.07") * qty * avg * (1 - avg)
        self.money -= cost + fee
        self.log.append(("buy", m.ticker, side.value, qty))
        return Fill(qty, cost, fee)

    def sell(self, m, side, qty, limit):
        self._before()
        apply_orderbook(m, self.state[m.ticker])
        need, got = qty, D(0)
        for lv in bids_for(m, side):
            if lv.price < limit or need <= 0:
                break
            take = min(need, lv.size)
            got, need = got + take * lv.price, need - take
        sold = qty - need
        if sold == 0:
            return NOTHING
        self._take(m, Side.NO if side is Side.YES else Side.YES, sold)
        self.pos[(m.ticker, side)] -= sold
        fee = D("0.07") * sold * (got / sold) * (1 - got / sold)
        self.money += got - fee
        self.log.append(("sell", m.ticker, side.value, sold))
        return Fill(sold, got, fee)


def book(yes_bid, yes_ask, bid_size=500, ask_size=500):
    return {"yes_dollars": [[str(yes_bid), str(bid_size)]], "no_dollars": [[str(1 - D(str(yes_ask))), str(ask_size)]]}


def crossed():
    """LOW should cost at least as much as HIGH, but HIGH is bid at 0.50 while LOW is offered at 0.40."""
    books = {"LOW": book("0.38", "0.40", ask_size=60), "HIGH": book("0.50", "0.52")}
    ms = {"LOW": market("LOW", YesSet.greater(D(100))), "HIGH": market("HIGH", YesSet.greater(D(200)))}
    for t, m in ms.items():
        apply_orderbook(m, books[t])
    g = group(list(ms.values()))
    (p,) = find_packages(g, ms, FEES, LIMITS, max_packages=1)
    return books, ms, p


def run(script=None, risk=RiskLimits(), **kw):
    books, ms, p = crossed()
    ex = SimExchange(books, script, **kw)
    start = ex.money
    out = Executor(ex, FEES, LIMITS, risk, now=lambda: T0 - timedelta(hours=1), sleep=lambda s: None).execute(p, ms)
    return out, ex, start


def flat(ex):
    return all(q == 0 for q in ex.pos.values())


def test_happy_path_locks_the_promised_profit():
    out, ex, start = run()
    assert out.status == "locked" and out.guaranteed >= out.package.verdict.worst_profit > 0
    q = out.package.legs[0].qty
    for value in (D(50), D(150), D(250)):
        pay = q * (int((value > 100)) + int(not value > 200))
        assert ex.money + pay - start >= out.guaranteed
    assert ex.log[0][1] == "LOW"                                          # thinner offer goes first


def test_first_leg_failing_costs_nothing():
    out, ex, start = run({1: lambda b: b["LOW"].update(no_dollars=[])})
    assert out.status == "missed" and ex.money == start and flat(ex)


def test_second_leg_failing_is_sold_back_within_the_estimate():
    def gone(b):
        b["HIGH"]["yes_dollars"] = [["0.20", "500"]]
    out, ex, start = run({2: gone})
    assert out.status == "rescued" and flat(ex)
    assert out.realized == ex.money - start < 0
    assert -out.realized <= out.estimated_rescue <= RiskLimits().max_rescue_loss


def test_second_leg_slightly_worse_is_finished_instead():
    out, ex, start = run({2: lambda b: b["HIGH"].update(yes_dollars=[["0.49", "500"]])})
    assert out.status == "locked" and "finished late" in out.reason and out.guaranteed > 0
    assert ex.pos[("LOW", Side.YES)] == ex.pos[("HIGH", Side.NO)] == out.package.legs[0].qty


def test_stuck_position_halts_and_names_it():
    def vanish(b):
        b["HIGH"]["yes_dollars"] = []
        b["LOW"]["yes_dollars"] = []
    out, ex, _ = run({2: vanish})
    assert out.status == "halted" and "STUCK HOLDING" in out.reason and "LOW" in out.reason


@pytest.mark.parametrize("n", [1, 2])
def test_unconfirmed_order_halts_immediately(n):
    out, ex, _ = run({n: UnknownOutcome("timeout")})
    assert out.status == "halted" and "UNCONFIRMED" in out.reason and ex.n == n


def test_refusals_that_will_repeat_stop_the_bot_before_anything_is_bought():
    out, ex, start = run({1: ApiError(403, "permission_denied", "")})
    assert out.status == "halted" and "nothing was bought" in out.reason and ex.money == start and not out.fills
    assert run({1: ApiError(409, "trading_is_paused", "")})[0].status == "missed"


def test_rescue_outlasts_a_short_outage():
    def empty(b):
        b["HIGH"]["yes_dollars"], b["LOW"]["yes_dollars"] = [], []
    calls = []
    books, ms, p = crossed()
    ex = SimExchange(books, {2: empty})

    def sleep(s):
        calls.append(s)
        if len(calls) == 4:
            books["LOW"]["yes_dollars"] = [["0.38", "500"]]
    out = Executor(ex, FEES, LIMITS, now=lambda: T0 - timedelta(hours=1), sleep=sleep).execute(p, ms)
    assert out.status == "rescued" and flat(ex) and len(calls) == 4


def test_guards():
    assert run(cash=D(1))[0].status == "skipped"
    assert run(holdings={"HIGH": D(3)})[0].status == "skipped"
    assert run(risk=RiskLimits(max_open_outlay=D(1)))[0].status == "skipped"
    books, ms, p = crossed()
    late = Executor(SimExchange(books), FEES, LIMITS, now=lambda: T0 - timedelta(seconds=30)).execute(p, ms)
    assert late.status == "skipped" and "close" in late.reason


def test_rescue_cap_shrinks_the_order():
    out, _, _ = run(risk=RiskLimits(max_rescue_loss=D("0.30")))
    assert out.status == "locked" and out.estimated_rescue <= D("0.30")
    assert out.package.legs[0].qty < run()[0].package.legs[0].qty


def test_assumption_based_packages_are_never_traded():
    books, ms, _ = crossed()
    g = group(list(ms.values()), assumptions=("something unproven",))
    (p,) = find_packages(g, ms, FEES, LIMITS, max_packages=1)
    ex = SimExchange(books)
    assert Executor(ex, FEES, LIMITS, now=lambda: T0 - timedelta(hours=1)).execute(p, ms).status == "skipped" and ex.n == 0


def test_random_market_moves_never_leave_an_unreported_position():
    rng = random.Random(11)
    seen = {}
    for _ in range(3000):
        def jolt(b, r=rng):
            for t in b:
                mid = D(r.randint(5, 95)) / 100
                b[t] = {"yes_dollars": [[str(mid - D("0.02")), str(r.randint(1, 400))]] if r.random() < .85 else [],
                        "no_dollars": [[str(1 - mid - D("0.02")), str(r.randint(1, 400))]] if r.random() < .85 else []}
        script = {n: jolt for n in range(1, 12) if rng.random() < .5}
        out, ex, start = run(script)
        seen[out.status] = seen.get(out.status, 0) + 1
        if out.status == "missed":
            assert flat(ex) and ex.money == start
        elif out.status == "halted":
            held = {(l.ticker, l.side): l.qty for l, _ in out.fills}
            assert held == {k: q for k, q in ex.pos.items() if q}
        elif out.fills:       # locked, or finished at a small known loss
            legs = [l for l, _ in out.fills]
            worst = verify(legs, out.package.group, {t: market(t, YesSet.greater(D(1))) for t in ("LOW", "HIGH")}, FEES).worst_payoff
            assert ex.money + worst - start == out.guaranteed
            assert (out.guaranteed >= 0) == (out.status == "locked")
        else:
            assert out.status == "rescued" and flat(ex) and abs(ex.money - start - out.realized) < D("1e-20")
    assert {"missed", "locked", "rescued", "halted"} <= set(seen)
