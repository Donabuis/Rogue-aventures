"""Core data types: what a market costs to buy, and which settlement values make it win."""
from __future__ import annotations

import enum
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Dict, Optional, Tuple

from .money import ONE, ZERO


class Side(str, enum.Enum):
    YES = "yes"
    NO = "no"


@dataclass(frozen=True)
class YesSet:
    """Interval of settlement values for which a market resolves YES. None = unbounded on that end."""

    lo: Optional[Decimal]
    lo_closed: bool
    hi: Optional[Decimal]
    hi_closed: bool

    def __post_init__(self) -> None:
        if (self.lo is None and self.lo_closed) or (self.hi is None and self.hi_closed):
            raise ValueError("an unbounded end cannot be closed")
        if self.lo is not None and self.hi is not None:
            if self.lo > self.hi or (self.lo == self.hi and not (self.lo_closed and self.hi_closed)):
                raise ValueError(f"empty interval {self.lo} .. {self.hi}")

    def contains(self, v: Decimal) -> bool:
        if self.lo is not None and (v < self.lo or (v == self.lo and not self.lo_closed)):
            return False
        if self.hi is not None and (v > self.hi or (v == self.hi and not self.hi_closed)):
            return False
        return True

    def shrink(self, d: Decimal) -> Optional["YesSet"]:
        """Values that stay YES even if the true figure is off by up to d. None if there are no such values."""
        lo = None if self.lo is None else self.lo + d
        hi = None if self.hi is None else self.hi - d
        try:
            return YesSet(lo, self.lo_closed, hi, self.hi_closed)
        except ValueError:
            return None

    def grow(self, d: Decimal) -> "YesSet":
        """Values that could be YES if the true figure is off by up to d."""
        return YesSet(None if self.lo is None else self.lo - d, self.lo_closed,
                      None if self.hi is None else self.hi + d, self.hi_closed)

    @staticmethod
    def greater(x: Decimal) -> "YesSet":
        return YesSet(x, False, None, False)

    @staticmethod
    def at_least(x: Decimal) -> "YesSet":
        return YesSet(x, True, None, False)

    @staticmethod
    def less(x: Decimal) -> "YesSet":
        return YesSet(None, False, x, False)

    @staticmethod
    def between(lo: Decimal, hi: Decimal) -> "YesSet":
        return YesSet(lo, True, hi, True)


@dataclass(frozen=True)
class Level:
    """`size` contracts can be bought at `price` dollars each."""

    price: Decimal
    size: Decimal

    def __post_init__(self) -> None:
        if not (ZERO < self.price < ONE):
            raise ValueError(f"price must be strictly between 0 and 1 dollars, got {self.price}")
        if self.size <= 0:
            raise ValueError(f"size must be positive, got {self.size}")


@dataclass(frozen=True)
class FeeSpec:
    """Fee structure the exchange reports for a series, or an event-level override of it."""

    fee_type: str
    multiplier: Decimal


@dataclass(frozen=True)
class PriceBand:
    start: Decimal
    end: Decimal
    step: Decimal


@dataclass(frozen=True)
class ParsedRule:
    """Machine-readable form of a market's rule text. Produced only when the wording is recognised exactly."""

    number: str                   # the physical figure being measured
    instant: datetime             # when it is measured (UTC); end of the window for path-dependent markets
    window: str                   # "" for a single instant, otherwise an id of the exact measurement window
    yes: YesSet                   # values of the market's own settlement figure that resolve YES
    rounding: Optional[Decimal]   # rounding grid the rules state; None if they are silent
    terms: str                    # which fallback clauses apply ("btc", "crypto", "commodities", ...)
    strike_fuzz: Decimal = ZERO   # the true strike may differ this much from the displayed one


@dataclass
class Market:
    ticker: str
    event_ticker: str
    series_ticker: str
    title: str
    status: str
    open_time: Optional[datetime]
    close_time: datetime
    fee: FeeSpec
    rule: ParsedRule
    source: str = ""                    # settlement source URL, without query string
    settle_seconds: int = 0             # exchange's settlement timer
    bands: Tuple[PriceBand, ...] = ()
    yes_asks: Tuple[Level, ...] = ()    # cheapest first: what it costs to BUY YES
    no_asks: Tuple[Level, ...] = ()     # cheapest first: what it costs to BUY NO

    def asks(self, side: Side) -> Tuple[Level, ...]:
        return self.yes_asks if side is Side.YES else self.no_asks


@dataclass(frozen=True)
class View:
    """One market expressed on a group's common value axis.

    sure  : values at which it certainly resolves YES (None: never certain)
    maybe : values at which it might resolve YES (always contains `sure`)
    """

    ticker: str
    sure: Optional[YesSet]
    maybe: YesSet


@dataclass(frozen=True)
class Group:
    """Markets whose payoffs all depend on one settlement number."""

    key: str
    label: str
    quantum: Optional[Decimal]     # grid of possible values; None = any real number
    all_no_possible: bool          # the rules let every market resolve NO (for example: no index data)
    views: Tuple[View, ...]
    close_time: datetime
    assumptions: Tuple[str, ...] = ()   # empty = holds in every outcome the published rules allow

    def view_map(self) -> Dict[str, View]:
        return {v.ticker: v for v in self.views}


@dataclass(frozen=True)
class Leg:
    """Buy `qty` contracts of `side`, paying at most `price` dollars each."""

    ticker: str
    side: Side
    price: Decimal
    qty: Decimal

    @property
    def cost(self) -> Decimal:
        return self.price * self.qty


@dataclass(frozen=True)
class Verdict:
    """Exact worst-case accounting for a set of legs that all fill in full at (or better than) their limits."""

    cost: Decimal
    fee_bound: Decimal
    worst_payoff: Decimal
    best_payoff: Decimal
    worst_case: str
    scenarios: int

    @property
    def outlay(self) -> Decimal:
        return self.cost + self.fee_bound

    @property
    def worst_profit(self) -> Decimal:
        return self.worst_payoff - self.outlay

    @property
    def best_profit(self) -> Decimal:
        return self.best_payoff - self.outlay

    @property
    def roi(self) -> Decimal:
        return self.worst_profit / self.outlay if self.outlay > 0 else ZERO


@dataclass(frozen=True)
class Package:
    """Legs that lock in a profit if every one of them fills."""

    group: Group
    legs: Tuple[Leg, ...]
    verdict: Verdict

    @property
    def strict(self) -> bool:
        return not self.group.assumptions

    @property
    def signature(self) -> Tuple[Tuple[str, str], ...]:
        return tuple(sorted((leg.ticker, leg.side.value) for leg in self.legs))
