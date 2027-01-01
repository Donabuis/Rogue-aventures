"""Find sets of purchases that pay more than they cost in every outcome.

Put the outcomes of one settlement number in a row, 0..n-1, with a node between neighbours. Then
  buy YES paying on states u..v-1 at all-in cost c  ->  edge u -> v, weight c
  buy NO on a market whose YES covers u..v-1        ->  edge v -> u, weight c - 1   (it pays $1 everywhere else)
  being over-covered somewhere is harmless          ->  edge i+1 -> i, weight 0
  a sure $1                                         ->  edge n -> 0, weight -1; giving one up: 0 -> n, weight +1
Around any closed loop the coverage balances in every state, so the loop's total weight is minus the guaranteed
profit per contract. A negative loop is an arbitrage, and if there is none, none exists at these prices.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_FLOOR, Decimal
from fractions import Fraction
from typing import Dict, Iterable, List, Mapping, Optional, Sequence, Set, Tuple

from .fees import FeeModel, UnsupportedFee
from .model import Group, Leg, Market, Package, Side
from .money import ZERO
from .statespace import StateSpace
from .verify import VerificationError, verify

SCALE = 10 ** 12


@dataclass(frozen=True)
class Limits:
    max_legs: int = 4
    max_outlay: Decimal = Decimal("25")        # dollars per package, fees included
    min_profit: Decimal = Decimal("0.02")      # worst-case dollars per package
    min_edge: Decimal = Decimal("0.002")       # worst-case dollars per contract set
    depth_fraction: Decimal = Decimal("1")     # share of the displayed size we are willing to take


@dataclass(frozen=True)
class Edge:
    u: int
    v: int
    weight: int          # scaled by SCALE, rounded up
    ticker: str
    side: Side
    price: Decimal
    size: Decimal


@dataclass(frozen=True)
class Loop:
    weight: Fraction     # negative = guaranteed profit per contract, before rounding charges
    edges: Tuple[Edge, ...]


def build_edges(group: Group, markets: Mapping[str, Market], fees: FeeModel, space: StateSpace,
                used: Mapping[Tuple[str, Side], Decimal] = {}, banned: Iterable[Tuple[str, Side]] = ()) -> List[Edge]:
    """One edge per market side, at the cheapest price level that still has a whole contract left after `used`."""
    banned, out = set(banned), []
    for view in group.views:
        m = markets.get(view.ticker)
        if m is None or m.status != "active":
            continue
        for side, span in ((Side.YES, space.sure[view.ticker]), (Side.NO, space.maybe[view.ticker])):
            if (m.ticker, side) in banned or (side is Side.YES and span is None):
                continue
            gone = used.get((m.ticker, side), ZERO)
            for lv in m.asks(side):
                left = lv.size - gone
                gone = max(ZERO, gone - lv.size)
                if left >= 1:
                    break
            else:
                continue
            try:
                c = fees.unit_cost(lv.price, m.fee)
            except UnsupportedFee:
                break
            w = -((-c.numerator * SCALE) // c.denominator)
            if side is Side.YES:
                out.append(Edge(span[0], span[1], w, m.ticker, side, lv.price, left))
            else:
                u, v = span if span is not None else (0, 0)
                out.append(Edge(v, u, w - SCALE, m.ticker, side, lv.price, left))
    return out


def has_negative_loop(n: int, edges: Sequence[Edge]) -> bool:
    """Exact test at any number of legs (Bellman-Ford). False proves these prices contain no arbitrage."""
    pairs = [(e.u, e.v, e.weight) for e in edges]
    dist = [0] * (n + 1)
    for _ in range(n + 2):
        before = list(dist)
        for u, v, w in pairs:
            if dist[u] + w < dist[v]:
                dist[v] = dist[u] + w
        _relax_free(dist, n)
        if dist == before:
            return False
    return True


def _relax_free(dist: List[int], n: int) -> None:
    for _ in range(2):
        for i in range(n - 1, -1, -1):
            if dist[i + 1] < dist[i]:
                dist[i] = dist[i + 1]
        if dist[n] - SCALE < dist[0]:
            dist[0] = dist[n] - SCALE
        if dist[0] + SCALE < dist[n]:
            dist[n] = dist[0] + SCALE


def best_loop(n: int, edges: Sequence[Edge], max_legs: int, min_legs: int = 1) -> Optional[Loop]:
    """Cheapest loop with min_legs..max_legs purchases. Positive weight = how far the market is from an arbitrage."""
    inf = 1 << 200
    by_head: Dict[int, List[int]] = {}
    for i, e in enumerate(edges):
        by_head.setdefault(e.v, []).append(i)
    best_w, best_path = inf, None
    for start, firsts in by_head.items():
        dist = [inf] * (n + 1)
        dist[start] = 0
        path: List[Tuple[int, ...]] = [()] * (n + 1)
        _spread(dist, path, n)
        for used in range(1, max_legs + 1):
            for i in firsts:
                e = edges[i]
                if (dist[e.u] < inf and dist[e.u] + e.weight < best_w and i not in path[e.u]
                        and len(path[e.u]) + 1 >= min_legs):
                    best_w, best_path = dist[e.u] + e.weight, path[e.u] + (i,)
            if used == max_legs:
                break
            nd, np = list(dist), list(path)
            for i, e in enumerate(edges):
                d = dist[e.u]
                if d < inf and d + e.weight < nd[e.v] and i not in path[e.u]:
                    nd[e.v], np[e.v] = d + e.weight, path[e.u] + (i,)
            dist, path = nd, np
            _spread(dist, path, n)
    if best_path is None:
        return None
    return Loop(Fraction(best_w, SCALE), tuple(edges[i] for i in best_path))


def _spread(dist: List[int], path: List[Tuple[int, ...]], n: int) -> None:
    for _ in range(2):
        for i in range(n - 1, -1, -1):
            if dist[i + 1] < dist[i]:
                dist[i], path[i] = dist[i + 1], path[i + 1]
        if dist[n] - SCALE < dist[0]:
            dist[0], path[0] = dist[n] - SCALE, path[n]
        if dist[0] + SCALE < dist[n]:
            dist[n], path[n] = dist[0] + SCALE, path[0]


def size_package(group: Group, edges: Sequence[Edge], markets: Mapping[str, Market], fees: FeeModel,
                 limits: Limits) -> Optional[Package]:
    """Largest whole-contract size that fits displayed depth and the outlay cap, if it still locks in a profit."""
    depth = min(e.size for e in edges) * limits.depth_fraction
    unit = sum((e.price for e in edges), ZERO)
    qty = min(depth, limits.max_outlay / unit).to_integral_value(rounding=ROUND_FLOOR)
    while qty >= 1:
        legs = tuple(Leg(e.ticker, e.side, e.price, qty) for e in edges)
        try:
            verdict = verify(legs, group, markets, fees)
        except (VerificationError, UnsupportedFee):
            return None
        if verdict.outlay <= limits.max_outlay:
            good = verdict.worst_profit >= limits.min_profit and verdict.worst_profit >= limits.min_edge * qty
            return Package(group, legs, verdict) if good else None
        qty -= max(Decimal(1), (qty * (1 - limits.max_outlay / verdict.outlay)).to_integral_value(rounding=ROUND_FLOOR))
    return None


def find_packages(group: Group, markets: Mapping[str, Market], fees: FeeModel, limits: Limits,
                  max_packages: int = 5) -> List[Package]:
    """Verified packages in this group, best first. Together they never ask for more than is on offer."""
    space = StateSpace.build(group)
    used: Dict[Tuple[str, Side], Decimal] = {}
    banned: Set[Tuple[str, Side]] = set()
    found: List[Package] = []
    for _ in range(max_packages * 4):
        edges = build_edges(group, markets, fees, space, used, banned)
        if not edges or not has_negative_loop(space.n_states, edges):
            break
        loop = best_loop(space.n_states, edges, limits.max_legs)
        if loop is None or loop.weight >= 0:
            break
        package = size_package(group, loop.edges, markets, fees, limits)
        if package is None:       # too small to be worth it: look past its scarcest leg
            scarce = min(loop.edges, key=lambda e: e.size)
            banned.add((scarce.ticker, scarce.side))
            continue
        found.append(package)
        if len(found) >= max_packages:
            break
        for leg in package.legs:
            used[(leg.ticker, leg.side)] = used.get((leg.ticker, leg.side), ZERO) + leg.qty
    return sorted(found, key=lambda p: p.verdict.worst_profit, reverse=True)


def nearest_miss(group: Group, markets: Mapping[str, Market], fees: FeeModel, max_legs: int) -> Optional[Loop]:
    """The closest thing to an arbitrage in this group (weight > 0 is what it would cost per contract).

    At least two legs: one cheap contract on its own "loses only 1c" but locks in nothing.
    """
    space = StateSpace.build(group)
    edges = build_edges(group, markets, fees, space)
    return best_loop(space.n_states, edges, max_legs, min_legs=2) if edges else None
