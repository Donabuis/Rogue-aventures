import json
import os
from datetime import datetime, timezone
from decimal import Decimal as D

from kalshi_arb.feed import SeriesInfo
from kalshi_arb.model import FeeSpec, Group, Level, Market, ParsedRule, PriceBand, View, YesSet

HERE = os.path.dirname(__file__)
T0 = datetime(2026, 12, 30, 8, 0, tzinfo=timezone.utc)
CENTS = (PriceBand(D(0), D(1), D("0.01")),)
FREE = FeeSpec("quadratic", D(0))
STD = FeeSpec("quadratic", D(1))


def fixture():
    with open(os.path.join(HERE, "fixtures", "markets.json")) as f:
        return json.load(f, parse_float=D)


def series(name):
    return SeriesInfo.from_api(fixture()["series"][name])


def market(ticker, yes, yes_ask=None, no_ask=None, size=100, fee=STD):
    rule = ParsedRule("test number", T0, "", yes, None, "btc")
    return Market(ticker, "EV", "SER", "", "active", None, T0, fee, rule, bands=CENTS,
                  yes_asks=(Level(D(str(yes_ask)), D(size)),) if yes_ask is not None else (),
                  no_asks=(Level(D(str(no_ask)), D(size)),) if no_ask is not None else ())


def group(markets, quantum=None, all_no=True, assumptions=()):
    views = tuple(View(m.ticker, m.rule.yes, m.rule.yes) for m in markets)
    return Group("g", "test", quantum, all_no, views, T0, assumptions)


__all__ = ["CENTS", "D", "FREE", "STD", "T0", "YesSet", "fixture", "group", "market", "series"]
