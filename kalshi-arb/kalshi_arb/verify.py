"""Independent gatekeeper: the exact worst case of a set of legs over every settlement outcome the group allows.

Shares no logic with the search in engine.py. It probes settlement values on, just below and just above every strike,
plus the "no data, everything resolves NO" outcome, and adds up what each contract would pay. Nothing is reported
as a lock, or traded, unless this module says the worst case is still a profit.
"""
from __future__ import annotations

from decimal import Decimal
from typing import Dict, List, Mapping, Optional, Sequence, Tuple

from .fees import FeeModel
from .model import Group, Leg, Market, Side, Verdict, View
from .money import ONE, ZERO, ceil_to, floor_to, is_multiple


class VerificationError(ValueError):
    """The legs cannot be evaluated safely."""


def _probe_values(views: Sequence[View], quantum: Optional[Decimal]) -> List[Decimal]:
    bounds = sorted({b for v in views for s in (v.sure, v.maybe) if s is not None for b in (s.lo, s.hi) if b is not None})
    if not bounds:
        return [ZERO]
    probes = set()
    if quantum is None:
        gaps = [b - a for a, b in zip(bounds, bounds[1:])]
        eps = min([ONE, *gaps]) / 3
        for b in bounds:
            probes.update((b - eps, b, b + eps))
    else:
        for b in bounds:
            for g in (floor_to(b, quantum), ceil_to(b, quantum)):
                probes.update((g - quantum, g, g + quantum))
        probes = {p for p in probes if is_multiple(p, quantum)}
    return sorted(probes)


def _payoff(legs: Sequence[Leg], views: Mapping[str, View], value: Optional[Decimal]) -> Decimal:
    """Least these legs can pay when the number settles at `value` (None = every market resolves NO)."""
    total = ZERO
    for leg in legs:
        view = views[leg.ticker]
        if value is None:
            wins = leg.side is Side.NO
        elif leg.side is Side.YES:
            wins = view.sure is not None and view.sure.contains(value)
        else:
            wins = not view.maybe.contains(value)
        if wins:
            total += leg.qty * ONE
    return total


def _whole_cents(market: Market) -> bool:
    return bool(market.bands) and all(is_multiple(b.step, Decimal("0.01")) for b in market.bands)


def leg_outlay_bound(leg: Leg, market: Market, fees: FeeModel) -> Tuple[Decimal, Decimal]:
    return leg.cost, fees.order_fee_bound(leg.qty, leg.price, market.fee, _whole_cents(market))


def verify(legs: Sequence[Leg], group: Group, markets: Mapping[str, Market], fees: FeeModel) -> Verdict:
    """Worst-case accounting, assuming every leg fills in full at (or better than) its limit price."""
    if not legs:
        raise VerificationError("no legs")
    views = group.view_map()
    used: Dict[str, View] = {}
    seen = set()
    cost = fee_bound = ZERO
    for leg in legs:
        if leg.ticker not in views or leg.ticker not in markets:
            raise VerificationError(f"{leg.ticker} does not settle with this group")
        if (leg.ticker, leg.side) in seen:
            raise VerificationError(f"duplicate leg {leg.ticker} {leg.side.value}")
        if leg.qty <= 0 or not (ZERO < leg.price < ONE):
            raise VerificationError(f"bad quantity or price on {leg.ticker}")
        seen.add((leg.ticker, leg.side))
        used[leg.ticker] = views[leg.ticker]
        c, f = leg_outlay_bound(leg, markets[leg.ticker], fees)
        cost += c
        fee_bound += f
    outcomes: List[Optional[Decimal]] = list(_probe_values(list(used.values()), group.quantum))
    if group.all_no_possible:
        outcomes.append(None)
    paid = [(_payoff(legs, used, v), v) for v in outcomes]
    worst = min(paid, key=lambda x: x[0])
    label = "no settlement data, every market resolves NO" if worst[1] is None else f"settles at {worst[1].normalize():f}"
    return Verdict(cost, fee_bound, worst[0], max(p for p, _ in paid), label, len(outcomes))
