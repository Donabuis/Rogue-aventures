"""Collect markets that settle on the same number, and state exactly how they relate.

Strict groups hold in every outcome the published rules allow. Relaxed groups add named assumptions and are only
ever shown, not traded, unless the operator explicitly allows them.
"""
from __future__ import annotations

from collections import defaultdict
from decimal import Decimal
from typing import Dict, Iterable, List, Optional, Tuple

from .model import Group, Market, View
from .money import ZERO

HALF_CENT = Decimal("0.005")

# Families whose rules let every market resolve NO when index data is missing. Commodities "at a time" contracts
# instead fall back to the most recent published price, so some value always exists.
ALL_NO_TERMS = {"btc", "btc-3way", "crypto", "crypto-3way", "crypto-minmax", "commodities-minmax"}

A_ROUNDING = "BTC settlement value is compared after rounding to cents (how it is displayed; the rules do not say)"
A_COMPLETE = "index data is complete, so the 5/15-minute and hourly Bitcoin contracts do not split"
A_CORRECTION = "no price correction or publication fault falls between the settlements of two metals series"

ClassKey = Tuple[object, ...]


def _class_key(m: Market) -> ClassKey:
    """Markets with equal keys are settled by identical rules on the identical figure at the identical instant."""
    r = m.rule
    metals = r.terms.startswith("commodities")
    return (r.number, r.instant, r.window, r.terms, r.rounding, m.source if metals else "", m.settle_seconds if metals else 0)


def _max_rounding(m: Market) -> Decimal:
    """Largest gap between the raw figure and the figure this market compares with its strike."""
    return HALF_CENT if m.rule.rounding is None else m.rule.rounding / 2


def _own_view(m: Market) -> View:
    if m.rule.strike_fuzz == ZERO:
        return View(m.ticker, m.rule.yes, m.rule.yes)
    return View(m.ticker, m.rule.yes.shrink(m.rule.strike_fuzz), m.rule.yes.grow(m.rule.strike_fuzz))


def _foreign_view(m: Market, axis: Market, can_fail_to_no: bool) -> View:
    """A market of another class, expressed on this class's axis with the worst-case mismatch between the two figures."""
    d = _max_rounding(m) + _max_rounding(axis) + m.rule.strike_fuzz
    return View(m.ticker, None if can_fail_to_no else m.rule.yes.shrink(d), m.rule.yes.grow(d))


def _label(m: Market) -> str:
    return f"{m.rule.number} @ {m.rule.instant:%Y-%m-%d %H:%M}Z"


def build_groups(markets: Iterable[Market], relaxed: bool = False) -> List[Group]:
    classes: Dict[ClassKey, List[Market]] = defaultdict(list)
    for m in markets:
        if not m.rule.window and m.close_time != m.rule.instant:
            continue    # trading stops at a different moment than the measurement: not the structure we reasoned about
        classes[_class_key(m)].append(m)

    groups: List[Group] = []
    for key, members in classes.items():
        axis = members[0]
        views = [_own_view(m) for m in members]
        if axis.rule.terms == "btc":
            # The 5/15-minute contracts measure the same average but resolve NO on incomplete data, independently of
            # the hourly contracts. Holding NO on them stays safe; YES on them is never certain here.
            for other_key, others in classes.items():
                o = others[0].rule
                if o.terms == "crypto" and (o.number, o.instant, o.window) == (axis.rule.number, axis.rule.instant, ""):
                    views += [_foreign_view(m, axis, can_fail_to_no=True) for m in others]
        if len(views) >= 2:
            groups.append(Group("strict|" + "|".join(map(str, key)), _label(axis), axis.rule.rounding,
                                axis.rule.terms in ALL_NO_TERMS, tuple(views), axis.close_time))
    if relaxed:
        groups += _relaxed_groups(classes)
    return groups


def _relaxed_groups(classes: Dict[ClassKey, List[Market]]) -> List[Group]:
    by_figure: Dict[Tuple[object, ...], List[List[Market]]] = defaultdict(list)
    for members in classes.values():
        r = members[0].rule
        if not r.window:
            by_figure[(r.number, r.instant)].append(members)
    out: List[Group] = []
    for (number, instant), sets in by_figure.items():
        btc = str(number).startswith("BTC")
        sets = sorted(sets, key=len, reverse=True)
        axis = sets[0][0]
        if len(sets) < 2 and not (btc and axis.rule.rounding is None):
            continue    # nothing to gain over the strict group
        grid: Optional[Decimal] = axis.rule.rounding or (Decimal("0.01") if btc else None)
        views = [_own_view(m) for m in sets[0]]
        for others in sets[1:]:
            views += [_foreign_view(m, axis, can_fail_to_no=False) for m in others]
        assumptions = (A_ROUNDING, A_COMPLETE) if btc else (A_CORRECTION,)
        if len(views) >= 2:
            out.append(Group(f"relaxed|{number}|{instant}", _label(axis), grid, axis.rule.terms in ALL_NO_TERMS,
                             tuple(views), axis.close_time, assumptions))
    return out
