"""Cut one settlement number into the finite set of outcomes that a group of markets can tell apart.

The real line is split at every strike boundary into atoms: the open interval below b, the single point {b}, the
open interval above b, and so on. Atoms that contain no value on the group's rounding grid cannot occur and are
dropped. If the rules allow "every market resolves NO", that outcome is added as one more state no YES can cover.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Dict, List, Optional, Sequence, Tuple

from .model import Group, View, YesSet
from .money import floor_to, is_multiple

Span = Tuple[int, int]


def _feasible(lo: Optional[Decimal], hi: Optional[Decimal], point: bool, quantum: Optional[Decimal]) -> Optional[Decimal]:
    """One possible settlement value inside the atom, or None if there is none."""
    if point:
        return lo if quantum is None or is_multiple(lo, quantum) else None
    if quantum is None:
        if lo is None:
            return Decimal(0) if hi is None else hi - 1
        return lo + 1 if hi is None else (lo + hi) / 2
    if lo is None:
        if hi is None:
            return Decimal(0)
        f = floor_to(hi, quantum)
        return f if f < hi else hi - quantum
    first = floor_to(lo, quantum) + quantum
    return first if hi is None or first < hi else None


def atom_values(views: Sequence[View], quantum: Optional[Decimal]) -> List[Decimal]:
    """Ascending representative values, one per outcome that can occur."""
    sets = [s for v in views for s in (v.sure, v.maybe) if s is not None]
    bounds = sorted({b for s in sets for b in (s.lo, s.hi) if b is not None})
    edges: List[Optional[Decimal]] = [None, *bounds, None]
    out = []
    for i in range(len(edges) - 1):
        if i > 0:
            out.append(_feasible(edges[i], edges[i], True, quantum))
        out.append(_feasible(edges[i], edges[i + 1], False, quantum))
    return [v for v in out if v is not None]


@dataclass(frozen=True)
class StateSpace:
    """States 0..n-1 in value order; node i sits just below state i. A span (u, v) covers states u..v-1."""

    n_states: int
    sure: Dict[str, Optional[Span]]
    maybe: Dict[str, Optional[Span]]

    @staticmethod
    def build(group: Group) -> "StateSpace":
        values = atom_values(group.views, group.quantum)

        def span(s: Optional[YesSet]) -> Optional[Span]:
            if s is None:
                return None
            hits = [i for i, v in enumerate(values) if s.contains(v)]
            if not hits:
                return None
            if hits[-1] - hits[0] + 1 != len(hits):
                raise AssertionError("YES region is not contiguous")
            return hits[0], hits[-1] + 1

        return StateSpace(len(values) + (1 if group.all_no_possible else 0),
                          {v.ticker: span(v.sure) for v in group.views},
                          {v.ticker: span(v.maybe) for v in group.views})
