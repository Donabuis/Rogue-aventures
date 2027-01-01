"""Rule parsing and grouping on real Kalshi market records, and the fee bound against the documented mechanics."""
import copy
import random
from datetime import datetime, timezone
from decimal import ROUND_CEILING, ROUND_FLOOR

import pytest
from helpers import D, STD, fixture, series

from kalshi_arb.feed import market_from_api, markets_from_events
from kalshi_arb.fees import FeeModel, UnsupportedFee
from kalshi_arb.groups import A_COMPLETE, A_CORRECTION, A_ROUNDING, build_groups
from kalshi_arb.model import FeeSpec, YesSet
from kalshi_arb.rules import eastern_to_utc, parse_rule

DATA = fixture()
SUPPORTED = ["KXBTC", "KXBTCD", "KXBTC15M", "KXBTCTHRESHOLD", "KXBTCMAXH", "KXBTCMINH", "KXGOLDD", "KXGOLDH", "KXGOLD15M",
             "KXGOLDW", "KXGOLDMON", "KXGOLDTHRESHOLD", "KXGOLDHIGHM", "KXSILVERH", "KXCOPPERD", "KXPLATINUMH"]


def load(name, where="open"):
    events = DATA[where][name]
    return markets_from_events(events if isinstance(events, list) else [events], series(name))


@pytest.mark.parametrize("name", SUPPORTED)
def test_every_supported_family_parses(name):
    ms = load(name)
    assert len(ms) == len(DATA["open"][name]["markets"])
    assert all(m.rule.window or m.rule.instant == m.close_time for m in ms)


@pytest.mark.parametrize("name", ["KXBTCMAXMON", "KXBTCMINMON"])
def test_unsupported_wording_is_refused(name):
    assert load(name) == []


def test_parsed_rules_reproduce_every_settled_result():
    checked = 0
    for name, events in DATA["settled"].items():
        for e in events:
            for raw in e["markets"]:
                rule = parse_rule(raw, series(name).terms_url)
                assert ("yes" if rule.yes.contains(D(raw["expiration_value"])) else "no") == raw["result"]
                checked += 1
    assert checked >= 50


def test_any_edit_to_the_wording_or_strike_is_refused():
    e, raw, url = DATA["open"]["KXBTCD"], DATA["open"]["KXBTCD"]["markets"][2], series("KXBTCD").terms_url
    assert parse_rule(raw, url)
    edits = [("rules_primary", raw["rules_primary"].replace("above", "at or above")),
             ("rules_primary", raw["rules_primary"].replace("sixty", "thirty")),
             ("rules_primary", raw["rules_primary"] + " Unless it is a holiday."),
             ("floor_strike", raw["floor_strike"] + 1), ("strike_type", "less"), ("cap_strike", D(99999))]
    for field, value in edits:
        assert parse_rule({**raw, field: value}, url) is None, field
    note = raw["rules_secondary"]
    for new in (note.replace("average of these prices", "median of these prices"), note + " If data is incomplete, this market resolves to No.",
                note.replace("60 RTI prices", "30 RTI prices"), "", None, note[:-1] + ", truncated to the whole dollar."):
        assert parse_rule({**raw, "rules_secondary": new}, url) is None, new
    gold = DATA["open"]["KXGOLDTHRESHOLD"]["markets"][0]
    terms = series("KXGOLDTHRESHOLD").terms_url
    assert parse_rule(gold, terms)
    assert parse_rule({**gold, "rules_secondary": gold["rules_secondary"] + " If no price is published, the market resolves to No."}, terms) is None
    assert parse_rule({**gold, "rules_secondary": gold["rules_secondary"].replace("1OZGOLD", "SILVER")}, terms) is None
    assert parse_rule(raw, "https://assets.kalshi.com/contract_terms/NEW.pdf") is None
    assert market_from_api(e, {**raw, "market_type": "scalar"}, series("KXBTCD")) is None


def test_eastern_time_conversion():
    utc = lambda *a: datetime(*a, tzinfo=timezone.utc)
    assert eastern_to_utc("3 AM EST", "Dec 30, 2026") == utc(2026, 12, 30, 8)
    assert eastern_to_utc("12 AM EST", "Jan 1, 2027") == utc(2027, 1, 1, 5)
    assert eastern_to_utc("12:15 PM EDT", "July 4, 2026") == utc(2026, 7, 4, 16, 15)
    assert eastern_to_utc("5 PM ET", "July 4, 2026") == utc(2026, 7, 4, 21)
    assert eastern_to_utc("11:59 PM ET", "Dec 30, 2026") == utc(2026, 12, 31, 4, 59)
    assert eastern_to_utc("1:30 AM ET", "Nov 1, 2026") is None      # happens twice
    assert eastern_to_utc("2:30 AM ET", "Mar 8, 2026") is None      # never happens
    assert eastern_to_utc("3 AM ET", "Mar 8, 2026") == utc(2026, 3, 8, 7)


def test_hourly_range_and_ladder_share_a_strict_group():
    groups = build_groups(load("KXBTC") + load("KXBTCD"))
    (g,) = groups
    assert g.assumptions == () and g.all_no_possible and g.quantum is None
    assert {t.split("-")[0] for t in g.view_map()} == {"KXBTC", "KXBTCD"}


def at_same_instant(name, like):
    """The fixture's 15-minute market, moved to the hourly market's settlement time."""
    e = copy.deepcopy(DATA["open"][name])
    m = e["markets"][0]
    m["rules_primary"] = m["rules_primary"].replace("2:30 AM EST on Dec 30", like, 1).replace("Dec 30, 2026 at 2:30 AM EST", "Dec 30, 2026 at 3:00 AM EST", 1)
    m["close_time"] = "2026-12-30T08:00:00Z"
    return markets_from_events([e], series(name))


def test_fifteen_minute_contract_never_joins_a_strict_group():
    # Its own opening minute can lack data, which sends it to NO while every neighbour settles normally.
    (m15,) = at_same_instant("KXBTC15M", "3:00 AM EST on Dec 30")
    strict = build_groups(load("KXBTCD") + [m15])
    assert len(strict) == 1 and m15.ticker not in strict[0].view_map()
    (relaxed,) = [g for g in build_groups(load("KXBTCD") + [m15], relaxed=True) if g.assumptions]
    assert relaxed.assumptions == (A_ROUNDING, A_COMPLETE)
    view = relaxed.view_map()[m15.ticker]
    assert view.sure.lo == m15.rule.yes.lo + D("0.02") and view.maybe.lo == m15.rule.yes.lo - D("0.02")


def test_five_and_fifteen_minute_pair_is_only_a_relaxed_lock():
    (a,), (b,) = at_same_instant("KXBTC15M", "3:00 AM EST on Dec 30"), at_same_instant("KXBTC15M", "3:00 AM EST on Dec 30")
    b.ticker = "KXBTC5M-X"
    assert build_groups([a, b]) == []
    (g,) = build_groups([a, b], relaxed=True)
    assert g.assumptions == (A_COMPLETE,) and all(v.sure is not None for v in g.views)


def test_metals_group_only_when_rules_and_timers_match():
    wm = build_groups(load("KXGOLDW") + load("KXGOLDMON"))
    assert len(wm) == 1 and {t.split("-")[0] for t in wm[0].view_map()} == {"KXGOLDW", "KXGOLDMON"}
    assert not wm[0].all_no_possible and wm[0].quantum == D("0.01")
    # Same instant, but the three-way event words its fault handling differently: only together when relaxed.
    strict = build_groups(load("KXGOLDD") + load("KXGOLDTHRESHOLD"))
    assert all(len({t.split("-")[0] for t in g.view_map()}) == 1 for g in strict)
    relaxed = [g for g in build_groups(load("KXGOLDD") + load("KXGOLDTHRESHOLD"), relaxed=True) if g.assumptions]
    assert [g.assumptions for g in relaxed] == [(A_CORRECTION,)]
    assert {t.split("-")[0] for t in relaxed[0].view_map()} == {"KXGOLDD", "KXGOLDTHRESHOLD"}
    other_feed = load("KXGOLDTHRESHOLD")
    for m in other_feed:
        m.source = "https://app.pyth.com/explore/Metal.XAU%2FUSD"
    assert [g for g in build_groups(load("KXGOLDD") + other_feed, relaxed=True) if g.assumptions] == []


def test_extreme_price_ladders_only_group_within_one_window():
    ms = load("KXBTCMAXH")
    assert len(build_groups(ms)) == 1
    e = copy.deepcopy(DATA["open"]["KXBTCMAXH"])
    for i, m in enumerate(e["markets"]):
        m["open_time"] = f"2026-12-30T07:0{i}:00Z"      # strikes listed at different times watch different windows
    assert build_groups(markets_from_events([e], series("KXBTCMAXH"))) == []


def test_fee_formula_matches_kalshis_worked_example():
    # docs, "Fee Rounding": a buy with revenue -$0.055 and model fee $0.00363825
    assert FeeModel().rate(STD) * 1 * D("0.055") * (1 - D("0.055")) == D("0.00363825")


def simulate_order(fills, rate, q):
    """Kalshi's documented fee mechanics, fill by fill. Returns the total charged on top of the contracts' price."""
    acc = total = D(0)
    for qty, price in fills:
        revenue = -qty * price
        trade = (rate * qty * price * (1 - price)).quantize(D("0.000001"), rounding=ROUND_CEILING)
        aligned = ((revenue - trade) / q).to_integral_value(rounding=ROUND_FLOOR) * q
        rounding = (revenue - trade) - aligned
        acc += rounding
        rebate = min((acc / q).to_integral_value(rounding=ROUND_FLOOR), ((trade + rounding) / q).to_integral_value(rounding=ROUND_FLOOR)) * q
        acc -= rebate
        total += trade + rounding - rebate
    return total


@pytest.mark.parametrize("whole_cents", [True, False])
def test_outlay_bound_is_never_below_what_the_documented_mechanics_charge(whole_cents):
    rng, fees = random.Random(3), FeeModel()
    tick = D("0.01") if whole_cents else D("0.001")
    for _ in range(4000):
        limit = tick * rng.randint(2, int(1 / tick) - 1)
        fills = [(D(rng.randint(1, 4000)) / 100, max(tick, limit - tick * rng.choice([0, 0, 0, 1, 3]))) for _ in range(rng.randint(1, 40))]
        qty = sum(f[0] for f in fills)
        paid = sum(a * b for a, b in fills) + simulate_order(fills, fees.rate(STD), fees.balance_precision)
        assert paid <= qty * limit + fees.order_fee_bound(qty, limit, STD, whole_cents)


def test_unknown_or_extreme_fee_structures_are_refused():
    for spec in (FeeSpec("flat", D(1)), FeeSpec("something_new", D(1)), FeeSpec("quadratic", D(15)), FeeSpec("quadratic", D(-1))):
        with pytest.raises(UnsupportedFee):
            FeeModel().unit_cost(D("0.5"), spec)
    assert FeeModel().unit_cost(D("0.5"), FeeSpec("quadratic", D(0))) == D("0.5")


def test_yes_set_shrink_and_grow():
    s = YesSet.between(D(10), D(12))
    assert s.shrink(D("0.5")) == YesSet.between(D("10.5"), D("11.5")) and s.shrink(D(2)) is None
    assert s.grow(D(1)) == YesSet.between(D(9), D(13))
