"""The search must agree with exhaustive enumeration, and the verifier must be right on its own."""
import itertools
import random

import pytest
from helpers import D, FREE, STD, YesSet, group, market

from kalshi_arb.engine import Limits, best_loop, build_edges, find_packages, has_negative_loop
from kalshi_arb.fees import FeeModel
from kalshi_arb.model import Leg, Side
from kalshi_arb.statespace import StateSpace
from kalshi_arb.verify import VerificationError, verify

FEES = FeeModel()
WIDE = Limits(max_legs=4, max_outlay=D(1000), min_profit=D("0.0001"), min_edge=D("0.0001"))


def by_ticker(ms):
    return {m.ticker: m for m in ms}


def test_crossed_ladder_is_found_and_priced():
    # "above 100" must be worth at least "above 200": buying it at 40c plus NO on the higher strike at 50c pays >= $1.
    ms = [market("LOW", YesSet.greater(D(100)), yes_ask="0.40"), market("HIGH", YesSet.greater(D(200)), no_ask="0.50")]
    (p,) = find_packages(group(ms), by_ticker(ms), FEES, WIDE)
    assert {(l.ticker, l.side) for l in p.legs} == {("LOW", Side.YES), ("HIGH", Side.NO)}
    assert all(l.qty == 100 for l in p.legs)
    assert p.verdict.cost == D(90) and p.verdict.worst_payoff == D(100) and p.verdict.best_payoff == D(200)
    model_fee = D("0.07") * 100 * (D("0.4") * D("0.6") + D("0.5") * D("0.5"))
    assert model_fee < p.verdict.fee_bound < model_fee + D("0.001")


def test_correctly_ordered_ladder_is_not_an_arbitrage():
    ms = [market("LOW", YesSet.greater(D(100)), "0.60", "0.41"), market("HIGH", YesSet.greater(D(200)), "0.40", "0.61")]
    assert find_packages(group(ms), by_ticker(ms), FEES, WIDE) == []


def test_fee_can_kill_an_apparent_arbitrage():
    # 97c for a sure $1 looks free, but two 7% x P(1-P) fees cost 3.5c.
    ms = [market("LOW", YesSet.greater(D(100)), yes_ask="0.48"), market("HIGH", YesSet.greater(D(200)), no_ask="0.49")]
    assert find_packages(group(ms), by_ticker(ms), FEES, WIDE) == []
    free = [market("LOW", YesSet.greater(D(100)), "0.48", fee=FREE), market("HIGH", YesSet.greater(D(200)), None, "0.49", fee=FREE)]
    assert len(find_packages(group(free), by_ticker(free), FEES, WIDE)) == 1


def buckets(ask):
    return [market("A", YesSet.less(D(100)), ask, fee=FREE), market("B", YesSet.between(D(100), D("199.99")), ask, fee=FREE),
            market("C", YesSet.greater(D("199.99")), ask, fee=FREE)]


def test_yes_on_every_bucket_is_rejected_when_no_data_means_no():
    ms = buckets("0.30")
    assert find_packages(group(ms, all_no=True), by_ticker(ms), FEES, WIDE) == []
    assert len(find_packages(group(ms, all_no=False), by_ticker(ms), FEES, WIDE)) == 1


def test_gap_between_buckets_matters_unless_values_are_on_the_cent_grid():
    ms = [market("A", YesSet.between(D(0), D("99.99")), "0.30", fee=FREE), market("B", YesSet.greater(D(100)), "0.30", fee=FREE),
          market("C", YesSet.less(D(0)), "0.30", fee=FREE), market("D", YesSet.between(D(100), D(100)), "0.05", fee=FREE)]
    assert find_packages(group(ms, None, all_no=False), by_ticker(ms), FEES, WIDE) == []      # 99.995 would pay nothing
    assert len(find_packages(group(ms, D("0.01"), all_no=False), by_ticker(ms), FEES, WIDE)) == 1


def test_no_on_every_bucket_survives_missing_data():
    ms = [market(t, y, no_ask="0.60", fee=FREE) for t, y in
          [("A", YesSet.less(D(100))), ("B", YesSet.between(D(100), D(200))), ("C", YesSet.greater(D(200)))]]
    (p,) = find_packages(group(ms), by_ticker(ms), FEES, WIDE)
    assert p.verdict.worst_payoff / p.legs[0].qty == 2 and p.verdict.best_payoff / p.legs[0].qty == 3


def random_case(rng):
    strikes = sorted(rng.sample(range(1, 30), rng.randint(2, 4)))
    ms = []
    for i in range(rng.randint(2, 5)):
        k = D(rng.choice(strikes)) + rng.choice([D(0), D("0.5")])
        kind = rng.randint(0, 3)
        hi = k + rng.randint(1, 8)
        yes = [YesSet.greater(k), YesSet.less(k), YesSet.at_least(k), YesSet.between(k, hi)][kind]
        ms.append(market(f"M{i}", yes, D(rng.randint(3, 97)) / 100 if rng.random() < .8 else None,
                         D(rng.randint(3, 97)) / 100 if rng.random() < .8 else None, fee=rng.choice([FREE, STD])))
    return group(ms, rng.choice([None, D(1), D("0.5")]), rng.random() < .5), ms


def brute_force(g, ms, max_legs):
    """Exhaustive search using only the verifier's payoff logic.

    Returns (best total over every subset, best over subsets that are not just separate deals side by side).
    """
    from kalshi_arb.verify import _payoff, _probe_values
    offers = [(m, s, m.asks(s)[0].price) for m in ms for s in Side if m.asks(s)]
    views, net = g.view_map(), {}
    for r in range(1, max_legs + 1):
        for ids in itertools.combinations(range(len(offers)), r):
            legs = [Leg(offers[i][0].ticker, offers[i][1], offers[i][2], D(1)) for i in ids]
            vals = list(_probe_values([views[l.ticker] for l in legs], g.quantum)) + ([None] if g.all_no_possible else [])
            worst = min(_payoff(legs, views, v) for v in vals)
            net[ids] = sum(FEES.unit_cost(offers[i][2], offers[i][0].fee) for i in ids) - int(worst)

    def splits(ids):
        for r in range(1, len(ids) // 2 + 1):
            for left in itertools.combinations(ids, r):
                yield net[left] + net[tuple(i for i in ids if i not in left)]

    single = [v for ids, v in net.items() if all(v < parts for parts in splits(ids))]
    return (min(net.values()), min(single)) if net else (None, None)


def test_search_matches_exhaustive_enumeration():
    rng, positives = random.Random(20270101), 0
    for _ in range(3000):
        g, ms = random_case(rng)
        space = StateSpace.build(g)
        edges = build_edges(g, by_ticker(ms), FEES, space)
        total, single = brute_force(g, ms, 4)
        loop = best_loop(space.n_states, edges, 4) if edges else None
        if total is None:
            assert loop is None
            continue
        got = float(loop.weight)
        assert got <= float(single) + 1e-9, "missed a better single deal"
        assert got >= float(total) - 1e-9, "claimed more profit than exists"
        # With every leg count allowed, the yes/no answer must be exact as well.
        full = brute_force(g, ms, 2 * len(ms))[0] if len(ms) <= 3 else None
        if full is not None:
            assert has_negative_loop(space.n_states, edges) == (full < 0)
        positives += total < 0
    assert positives > 300     # the comparison exercised real arbitrages


def test_every_reported_package_survives_dense_probing():
    rng, seen = random.Random(7), 0
    for _ in range(2500):
        g, ms = random_case(rng)
        for p in find_packages(g, by_ticker(ms), FEES, WIDE):
            seen += 1
            step = g.quantum or D("0.125")
            v, low = D(-5), None
            while v < 45:
                pay = sum(l.qty for l in p.legs if by_ticker(ms)[l.ticker].rule.yes.contains(v) == (l.side is Side.YES))
                low = pay if low is None or pay < low else low
                v += step
            if g.all_no_possible:
                low = min(low, sum(l.qty for l in p.legs if l.side is Side.NO))
            assert low >= p.verdict.worst_payoff and low - p.verdict.outlay > 0
    assert seen > 200


def test_verifier_rejects_bad_input():
    ms = [market("A", YesSet.greater(D(1)), "0.5")]
    g = group(ms)
    for legs in ([], [Leg("ZZZ", Side.YES, D("0.5"), D(1))], [Leg("A", Side.YES, D("0.5"), D(0))],
                 [Leg("A", Side.YES, D("1"), D(1))], [Leg("A", Side.YES, D("0.5"), D(1))] * 2):
        with pytest.raises(VerificationError):
            verify(legs, g, by_ticker(ms), FEES)


def test_outlay_cap_and_whole_contracts():
    ms = [market("LOW", YesSet.greater(D(100)), "0.40", size="57.3"), market("HIGH", YesSet.greater(D(200)), None, "0.50", size="900")]
    (p,) = find_packages(group(ms), by_ticker(ms), FEES, WIDE)
    assert p.legs[0].qty == 57
    small = find_packages(group(ms), by_ticker(ms), FEES, Limits(max_outlay=D(20), min_profit=D("0.01")))
    assert all(p.verdict.outlay <= 20 and p.legs[0].qty == p.legs[0].qty.to_integral_value() for p in small)
    assert small[0].legs[0].qty == 21


def test_packages_together_never_need_more_than_is_offered():
    ms = [market("LOW", YesSet.greater(D(100)), "0.30", size=100), market("MID", YesSet.greater(D(150)), None, "0.50", size=10),
          market("HIGH", YesSet.greater(D(200)), None, "0.52", size=100)]
    wanted = {}
    packages = find_packages(group(ms), by_ticker(ms), FEES, WIDE)
    for p in packages:
        for leg in p.legs:
            wanted[(leg.ticker, leg.side)] = wanted.get((leg.ticker, leg.side), 0) + leg.qty
    assert len(packages) == 2
    assert all(q <= by_ticker(ms)[t].asks(side)[0].size for (t, side), q in wanted.items())
    assert wanted[("LOW", Side.YES)] == 100
