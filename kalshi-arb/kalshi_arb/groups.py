"""Collect markets that settle on the same number, and state exactly how they relate.

Strict groups hold in every outcome the published rules allow. Relaxed groups add named assumptions; they are shown,
never traded.
"""
from __future__ import annotations

from collections import defaultdict
from decimal import Decimal
from typing import Dict, Iterable, List, Tuple

from .model import Group, Market, View
from .money import ZERO

HALF_CENT = Decimal("0.005")

# Families whose rules let every market resolve NO when index data is missing. Commodities "at a time" contracts
# instead fall back to the most recent published price, so some value always exists.
ALL_NO_TERMS = {"btc", "btc-3way", "crypto", "crypto-3way", "crypto-minmax", "commodities-minmax"}

A_ROUNDING = "the Bitcoin settlement value is compared after rounding to cents (it is shown that way; the rules do not say)"
A_COMPLETE = "index data is complete, so no 5/15-minute contract resolves NO on its own"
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


def _view(m: Market, margin: Decimal, certain: bool) -> View:
    """This market on a group's axis, allowing for a mismatch of up to `margin` between the two figures.

    certain=False: the market could resolve NO whatever the value is, so YES on it can never be counted on.
    """
    if margin == ZERO:
        return View(m.ticker, m.rule.yes if certain else None, m.rule.yes)
    return View(m.ticker, m.rule.yes.shrink(margin) if certain else None, m.rule.yes.grow(margin))


def _label(m: Market) -> str:
    return f"{m.rule.number} @ {m.rule.instant:%Y-%m-%d %H:%M}Z"


def build_groups(markets: Iterable[Market], relaxed: bool = False) -> List[Group]:
    """Strict groups, plus the relaxed ones if asked for (recognisable by their non-empty `assumptions`)."""
    classes: Dict[ClassKey, List[Market]] = defaultdict(list)
    for m in markets:
        if not m.rule.window and m.close_time != m.rule.instant:
            continue    # trading stops at a different moment than the measurement: not the structure we reasoned about
        classes[_class_key(m)].append(m)

    groups: List[Group] = []
    for key, members in classes.items():
        axis = members[0]
        # A 5/15-minute contract also depends on its own OPENING minute. If readings are missing there, it resolves NO
        # while its neighbours settle normally, so nothing about it is certain except that NO wins when it is not YES.
        views = [_view(m, m.rule.strike_fuzz, certain=m.rule.strike_fuzz == ZERO or m.rule.terms == "commodities") for m in members]
        if len(views) >= 2 and any(v.sure is not None for v in views):
            groups.append(Group("strict|" + "|".join(map(str, key)), _label(axis), axis.rule.rounding,
                                axis.rule.terms in ALL_NO_TERMS, tuple(views), axis.close_time))
    return groups + (_relaxed_groups(classes) if relaxed else [])


def _relaxed_groups(classes: Dict[ClassKey, List[Market]]) -> List[Group]:
    """Every market on the same figure at the same instant, whatever its series, with the assumptions that takes."""
    by_figure: Dict[Tuple[object, ...], List[List[Market]]] = defaultdict(list)
    for members in classes.values():
        r = members[0].rule
        if not r.window:
            by_figure[(r.number, r.instant, members[0].source if r.terms.startswith("commodities") else "")].append(members)
    out: List[Group] = []
    for key, sets in by_figure.items():
        sets = sorted(sets, key=len, reverse=True)
        axis, everyone = sets[0][0], [m for members in sets for m in members]
        btc = axis.rule.terms in ("btc", "btc-3way", "crypto", "crypto-3way")
        assumptions = []
        if btc and axis.rule.rounding is None:
            assumptions.append(A_ROUNDING)
        if btc and any(m.rule.strike_fuzz for m in everyone):
            assumptions.append(A_COMPLETE)
        if not btc and len(sets) > 1:
            assumptions.append(A_CORRECTION)
        if len(everyone) < 2 or not assumptions:
            continue
        views = []
        for members in sets:
            for m in members:
                other = _max_rounding(m) + _max_rounding(axis) if members is not sets[0] else ZERO
                views.append(_view(m, other + m.rule.strike_fuzz, certain=True))
        out.append(Group("relaxed|" + "|".join(map(str, key)), _label(axis), axis.rule.rounding or Decimal("0.01"),
                         axis.rule.terms in ALL_NO_TERMS, tuple(views), axis.close_time, tuple(assumptions)))
    return out
