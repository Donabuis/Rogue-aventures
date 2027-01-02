"""Replay past quotes, minute by minute, to measure how often a lock really existed.

Uses Kalshi's public 1-minute candles: the closing best bid/ask of every market at each minute boundary. Candles do
not say how many contracts were on offer, so this measures how often and how big the price gap was, not fillable size.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Callable, Dict, List, Mapping, Optional, Sequence, Tuple

from .api import Client
from .engine import Limits, find_packages, nearest_miss
from .feed import markets_from_events
from .fees import FeeModel
from .groups import build_groups
from .model import Group, Level, Market, Package
from .money import ONE, ZERO

Quotes = Dict[str, Dict[int, Tuple[Decimal, Decimal]]]    # ticker -> minute end (unix) -> (yes bid, yes ask)
ASSUMED_SIZE = Decimal(100)


@dataclass
class Hit:
    minute: int
    group: Group
    package: Package

    @property
    def edge(self) -> Decimal:
        """Guaranteed dollars per contract set."""
        return self.package.verdict.worst_profit / self.package.legs[0].qty


@dataclass
class ReplayResult:
    instants: int = 0
    group_minutes: int = 0
    strict: List[Hit] = field(default_factory=list)
    relaxed: List[Hit] = field(default_factory=list)
    misses: List[float] = field(default_factory=list)     # cost per contract of the nearest strict loop, in dollars

    def distinct(self, hits: Sequence[Hit]) -> List[List[Hit]]:
        """One entry per different lock (same legs, same settlement), however many minutes it lasted. Best first.

        Relaxed hits that were also strict are left out: they needed no assumption.
        """
        strict = {(h.group.label, h.package.signature) for h in self.strict}
        by_lock: Dict[Any, List[Hit]] = defaultdict(list)
        for h in hits:
            key = (h.group.label, h.package.signature)
            if h.package.strict or key not in strict:
                by_lock[key].append(h)
        return sorted(by_lock.values(), key=lambda hs: -max(h.edge for h in hs))


def fetch_quotes(client: Client, tickers: Sequence[str], start: int, end: int) -> Quotes:
    """Closing quotes per minute. Splits requests to respect the 100-ticker and 10,000-candle limits."""
    minutes = max(1, (end - start) // 60)
    per_call = max(1, min(100, 9500 // minutes))
    out: Quotes = {}
    for i in range(0, len(tickers), per_call):
        for ticker, candles in client.candlesticks(tickers[i:i + per_call], start, end).items():
            rows = out.setdefault(ticker, {})
            for c in candles:
                bid, ask = (c.get("yes_bid") or {}).get("close_dollars"), (c.get("yes_ask") or {}).get("close_dollars")
                if bid is not None and ask is not None:
                    rows[int(c["end_period_ts"])] = (Decimal(str(bid)), Decimal(str(ask)))
    return out


def set_quotes(markets: Sequence[Market], quotes: Quotes, minute: int) -> int:
    """Put one minute's closing quotes on the markets. Returns how many have a quote."""
    live = 0
    for m in markets:
        q = quotes.get(m.ticker, {}).get(minute)
        m.yes_asks = m.no_asks = ()
        if q is None or q[0] >= q[1]:
            continue    # missing, or a crossed candle that cannot be a real simultaneous quote
        live += 1
        if ZERO < q[1] < ONE:
            m.yes_asks = (Level(q[1], ASSUMED_SIZE),)
        if ZERO < ONE - q[0] < ONE:
            m.no_asks = (Level(ONE - q[0], ASSUMED_SIZE),)
    return live


def _figure(text: Any) -> Optional[Decimal]:
    """The settlement figure as a number. High/low markets report words or nothing here."""
    try:
        value = Decimal(str(text).replace(",", "").replace("$", ""))
    except InvalidOperation:
        return None
    return value if value.is_finite() else None


def _nearest(markets: Sequence[Market], value: Decimal, limit: int) -> List[Market]:
    def distance(m: Market) -> Decimal:
        y = m.rule.yes
        return min(abs(b - value) for b in (y.lo, y.hi) if b is not None)
    return sorted(markets, key=distance)[:limit]


def replay(client: Client, series: Sequence[str], hours: int, now: Optional[datetime] = None, lookback_minutes: int = 60,
           per_instant: int = 100, miss_every: int = 5, log: Callable[[str], None] = print) -> ReplayResult:
    """Replay every settlement instant of `series` in the last `hours` hours."""
    now = now or datetime.now(timezone.utc)
    since = int(now.timestamp()) - hours * 3600
    fees, limits = FeeModel(), Limits(max_outlay=Decimal(1000))      # otherwise exactly what `watch` would accept
    by_instant: Dict[datetime, List[Market]] = defaultdict(list)
    value: Dict[datetime, Decimal] = {}
    for name in series:
        info = client.series(name)
        events = client.events(name, "settled", max_events=max(4, hours * 13), min_close_ts=since)
        raw: Dict[str, Mapping[str, Any]] = {m["ticker"]: m for e in events for m in e.get("markets") or []}
        for m in markets_from_events(events, info):
            if m.close_time.timestamp() >= since:
                m.status = "active"
                by_instant[m.close_time].append(m)
                settled_at = _figure(raw[m.ticker].get("expiration_value"))
                if settled_at is not None and not m.rule.window:
                    value.setdefault(m.close_time, settled_at)
    result = ReplayResult()
    for instant in sorted(by_instant):
        markets = by_instant[instant]
        if len(markets) > per_instant:
            if instant not in value:
                continue        # cannot tell which strikes mattered
            markets = _nearest(markets, value[instant], per_instant)
        groups = [(g, bool(g.assumptions)) for g in build_groups(markets, relaxed=True)]
        if not groups:
            continue
        end = int(instant.timestamp())
        opened = max(int(m.open_time.timestamp()) for m in markets if m.open_time) if len(markets) <= 3 else 0
        start = max(end - lookback_minutes * 60, opened)
        quotes = fetch_quotes(client, [m.ticker for m in markets], start, end)
        table = {m.ticker: m for m in markets}
        result.instants += 1
        for minute in range(start + 60, end, 60):      # the final minute is the averaging window itself
            if set_quotes(markets, quotes, minute) < 2:
                continue
            for g, relaxed in groups:
                result.group_minutes += 0 if relaxed else 1
                for p in find_packages(g, table, fees, limits, max_packages=1):
                    (result.relaxed if relaxed else result.strict).append(Hit(minute, g, p))
                if not relaxed and (minute // 60) % miss_every == 0:
                    near = nearest_miss(g, table, fees, 2)
                    if near is not None:
                        result.misses.append(float(near.weight))
        log(f"{instant:%m-%d %H:%M}Z  markets={len(markets):3d}  strict hits so far={len(result.strict)}  relaxed={len(result.relaxed)}")
    return result
