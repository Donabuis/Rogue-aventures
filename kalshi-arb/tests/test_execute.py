"""Execution against a scripted exchange: every way a package can go wrong must end flat, locked, or loudly halted."""
import random
from dataclasses import replace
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
    lost_replies = 0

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
    q = out.package.legs[0].qty
    assert out.status == "halted" and f"HOLDING {q:f} YES LOW" in out.reason
    assert out.guaranteed == -sum(f.value + f.fee for _, f in out.fills) < 0       # the whole stake counts as at risk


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
    assert out.status == "rescued" and flat(ex) and len(calls) >= 4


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


def refuse_high(code, times=99):
    """An exchange that turns down every purchase of HIGH although its book looks perfectly fine."""
    left = [times]

    class Refusing(SimExchange):
        def buy(self, m, side, qty, limit):
            if m.ticker == "HIGH" and left[0] > 0:
                left[0] -= 1
                self.n += 1
                self.log.append(("refused", "HIGH", side.value, qty))
                raise ApiError(403 if code == "permission_denied" else 409, code, "")
            return super().buy(m, side, qty, limit)
    return Refusing


def go(cls, script=None, risk=RiskLimits(), **kw):
    books, ms, p = crossed()
    ex = cls(books, script)
    start = ex.money
    return Executor(ex, FEES, LIMITS, risk, now=lambda: T0 - timedelta(hours=1), sleep=lambda s: None, **kw).execute(p, ms), ex, start


@pytest.mark.parametrize("code", ["market_inactive", "insufficient_balance", "permission_denied", "fill_or_kill_insufficient_resting_volume"])
def test_a_refused_second_leg_leads_to_selling_the_first(code):
    out, ex, start = go(refuse_high(code))
    assert flat(ex) and out.realized == ex.money - start and -out.realized <= RiskLimits().max_rescue_loss
    assert sum(x[0] == "refused" for x in ex.log) <= 2                                 # no pointless repetition
    # Something that will happen again stops the bot; a passing problem does not.
    assert out.status == ("halted" if code in ("insufficient_balance", "permission_denied") else "rescued")


def test_a_momentary_gap_in_quotes_does_not_cause_a_fire_sale():
    def gone(b):
        b["HIGH"]["yes_dollars"] = [["0.20", "500"]]
        b["LOW"]["yes_dollars"] = [["0.01", "500"]]
    books, ms, p = crossed()
    ex, naps = SimExchange(books, {2: gone}), []

    def sleep(s):
        naps.append(s)
        if len(naps) == 4:
            books["LOW"]["yes_dollars"] = [["0.38", "500"]]
    start = ex.money
    out = Executor(ex, FEES, LIMITS, now=lambda: T0 - timedelta(hours=1), sleep=sleep).execute(p, ms)
    assert out.status == "rescued" and flat(ex) and ex.money - start >= -RiskLimits().max_rescue_loss


def test_never_sells_for_less_than_half_of_what_was_paid():
    def crash(b):
        b["HIGH"]["yes_dollars"] = [["0.02", "500"]]
        b["LOW"]["yes_dollars"] = [["0.01", "500"]]
    out, ex, _ = go(SimExchange, {2: crash})
    assert out.status == "halted" and "HOLDING" in out.reason and not any(x[0] == "sell" for x in ex.log)


def test_partial_bids_reduce_the_position_step_by_step():
    def thin(b):
        b["HIGH"]["yes_dollars"] = [["0.20", "500"]]
        b["LOW"]["yes_dollars"] = [["0.38", "7"]]
    out, ex, start = go(SimExchange, {2: thin})
    held = ex.pos[("LOW", Side.YES)]
    assert out.status == "halted" and held == out.package.legs[0].qty - 7 and f"HOLDING {held:f} YES LOW" in out.reason
    assert abs(ex.money - start - out.realized + sum(f.value + f.fee for _, f in out.fills)) < D("1e-20")


def test_a_sliding_bid_is_still_hit():
    def slide(b):
        price = D(b["LOW"]["yes_dollars"][0][0]) - D("0.01")
        b["LOW"]["yes_dollars"] = [[str(price), "500"]]
        b["HIGH"]["yes_dollars"] = [["0.20", "500"]]
    out, ex, _ = go(SimExchange, {n: slide for n in range(2, 30)}, RiskLimits(max_rescue_loss=D(2)))
    assert out.status == "rescued" and flat(ex) and -out.realized <= 2


def test_finishing_is_priced_by_the_real_book_not_its_worst_level():
    q = run()[0].package.legs[0].qty
    def nibble(b):
        b["HIGH"]["yes_dollars"] = [["0.10", "500"], ["0.50", str(q - 1)]]
    out, ex, _ = go(SimExchange, {2: nibble})
    assert out.status == "locked" and "finished late" in out.reason and out.guaranteed > 0


def test_failed_book_reads_do_not_end_the_rescue():
    class Flaky(SimExchange):
        reads = 0

        def books(self, tickers):
            self.reads += 1
            if 2 <= self.reads <= 5:
                raise UnknownOutcome("connection lost")
            return super().books(tickers)
    out, ex, _ = go(Flaky, {2: lambda b: b["HIGH"].update(yes_dollars=[["0.20", "500"]])})
    assert out.status == "rescued" and flat(ex)


def test_any_surprise_while_holding_a_leg_is_reported_not_raised():
    class Broken(SimExchange):
        def books(self, tickers):
            if self.pos:
                raise KeyError("orderbook_fp")
            return super().books(tickers)
    out, ex, _ = go(Broken, {2: ApiError(409, "market_inactive", "")})
    assert out.status == "halted" and "unexpected KeyError" in out.reason and "YES LOW" in out.reason and len(out.fills) == 1


def test_unconfirmed_second_leg_names_the_confirmed_one_and_counts_only_that():
    out, ex, _ = go(SimExchange, {2: UnknownOutcome("timeout")})
    assert [leg.ticker for leg, _ in out.fills] == ["LOW"]
    assert "UNCONFIRMED ORDER" in out.reason and "NO HIGH" in out.reason and "YES LOW" in out.reason


def test_changed_market_record_stops_the_trade():
    books, ms, p = crossed()
    for field, value in (("status", "inactive"), ("rule", replace(ms["LOW"].rule, yes=YesSet.greater(D(101)))),
                         ("close_time", T0 + timedelta(hours=1)), ("fee", replace(STD, multiplier=D(2)))):
        changed = {**ms, "LOW": replace(ms["LOW"], **{field: value})}
        out, ex, _ = go(SimExchange, recheck=lambda tickers: changed)
        assert out.status == "missed" and "changed or paused" in out.reason and ex.n == 0
    assert go(SimExchange, recheck=lambda tickers: {"LOW": ms["LOW"]})[0].status == "missed"
    assert go(SimExchange, recheck=lambda tickers: ms)[0].status == "locked"


@pytest.mark.parametrize("error,status", [(ApiError(401, "authentication_error", ""), "halted"), (ApiError(429, "too_many_requests", ""), "missed"),
                                          (UnknownOutcome("connection lost"), "missed")])
def test_trouble_before_the_first_order_buys_nothing_and_does_not_raise(error, status):
    def fail(tickers):
        raise error
    out, ex, start = go(SimExchange, recheck=fail)
    assert out.status == status and "nothing was bought" in out.reason and ex.n == 0 and ex.money == start


def test_time_to_close_is_checked_again_after_the_slow_calls():
    books, ms, p = crossed()
    clock = iter([T0 - timedelta(seconds=61), T0 - timedelta(seconds=15)])
    ex = SimExchange(books)
    out = Executor(ex, FEES, LIMITS, now=lambda: next(clock)).execute(p, ms)
    assert out.status == "skipped" and ex.n == 0


def test_fee_alarm_fires_on_overcharging_only():
    class Pricey(SimExchange):
        def buy(self, m, side, qty, limit):
            f = super().buy(m, side, qty, limit)
            return replace(f, fee=f.fee * 2)
    out, _, _ = go(Pricey)
    assert out.status == "halted" and "fee model is wrong" in out.reason

    class Rounded(SimExchange):
        def buy(self, m, side, qty, limit):
            f = super().buy(m, side, qty, limit)
            return replace(f, fee=qty * (f.fee / qty).quantize(D("0.0001")))           # per-contract fee shown with 4 decimals
    assert go(Rounded)[0].status == "locked"


def test_shrinking_to_the_cap_finds_the_largest_size_that_fits():
    for cents in range(20, 100, 3):
        out, _, _ = go(SimExchange, risk=RiskLimits(max_rescue_loss=D(cents) / 100))
        if out.status == "locked":
            assert out.estimated_rescue <= D(cents) / 100
        else:
            assert cents < 30, (cents, out.reason)


def test_a_refused_sale_does_not_rule_out_finishing():
    class LowPaused(SimExchange):
        def sell(self, m, side, qty, limit):
            raise ApiError(409, "market_inactive", "")

    def worse(b):
        b["HIGH"]["yes_dollars"] = [["0.45", "500"]]        # finishing now costs a little more than selling back would
        b["LOW"]["yes_dollars"] = [["0.395", "500"]]
    out, ex, _ = go(LowPaused, {2: worse}, RiskLimits(max_rescue_loss=D(3)))
    assert out.fills and ex.pos[("LOW", Side.YES)] == ex.pos[("HIGH", Side.NO)] and "finished late" in out.reason


def three_legs():
    """NO on each of three ranges pays at least $2 and costs $1.80."""
    books = {t: book("0.40", "0.42", size, 500) for t, size in (("A", 60), ("B", 70), ("C", 80))}
    ms = {t: market(t, y) for t, y in (("A", YesSet.less(D(100))), ("B", YesSet.between(D(100), D(200))), ("C", YesSet.greater(D(200))))}
    for t, m in ms.items():
        apply_orderbook(m, books[t])
    g = group(list(ms.values()))
    (p,) = find_packages(g, ms, FEES, LIMITS, max_packages=1)
    return books, ms, p


def test_one_paused_market_does_not_stop_the_other_leg_from_being_sold():
    books, ms, p = three_legs()

    class APaused(SimExchange):
        def sell(self, m, side, qty, limit):
            if m.ticker == "A":
                raise ApiError(409, "market_inactive", "")
            return super().sell(m, side, qty, limit)
    ex = APaused(books, {3: ApiError(409, "market_inactive", "")})
    start = ex.money
    out = Executor(ex, FEES, LIMITS, RiskLimits(max_rescue_loss=D(3)), now=lambda: T0 - timedelta(hours=1), sleep=lambda s: None).execute(p, ms)
    assert len(p.legs) == 3 and [l.ticker for l, _ in out.fills] == ["A"] and ex.pos[("B", Side.NO)] == 0
    assert out.status == "halted" and "NO A" in out.reason and "NO B" not in out.reason
    assert abs(ex.money - start - out.realized + sum(f.value + f.fee for _, f in out.fills)) < D("1e-20")


def test_rescue_ends_with_a_look_at_the_real_account():
    class Ghost(SimExchange):
        """A purchase went through although every trace of it was missing when we looked."""
        looks = 0

        def held(self, tickers):
            self.looks += 1
            return {"HIGH": D(-18)} if self.looks > 1 else {}
    gone = {2: lambda b: b["HIGH"].update(yes_dollars=[["0.20", "500"]])}
    out, ex, _ = go(Ghost, gone)
    assert out.status == "halted" and "-18 HIGH" in out.reason and out.realized < 0

    class Slow(SimExchange):
        looks = 0

        def held(self, tickers):
            self.looks += 1
            return {"LOW": D(18)} if 2 <= self.looks <= 4 else {}          # the position list catches up after a while
    assert go(Slow, gone)[0].status == "rescued"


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
            assert abs(ex.money - start - out.realized + sum(f.value + f.fee for _, f in out.fills)) < D("1e-20")
        elif out.fills:       # locked, or finished at a small known loss
            legs = [l for l, _ in out.fills]
            worst = verify(legs, out.package.group, {t: market(t, YesSet.greater(D(1))) for t in ("LOW", "HIGH")}, FEES).worst_payoff
            assert ex.money + worst - start == out.guaranteed
            assert (out.guaranteed >= 0) == (out.status == "locked")
        else:
            assert out.status == "rescued" and flat(ex) and abs(ex.money - start - out.realized) < D("1e-20")
    assert {"missed", "locked", "rescued", "halted"} <= set(seen)
