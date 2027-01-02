"""Keep an up-to-date picture of the relevant markets and hand out groups with order books from a single moment."""
from __future__ import annotations

import time
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Callable, Dict, Iterator, List, Optional, Sequence, Tuple

from .api import ApiError, Client, UnknownOutcome
from .feed import SeriesInfo, apply_orderbook, market_from_api, markets_from_events
from .groups import build_groups
from .model import Group, Market, Side
from .rules import _us_eastern_offset

_METAL = ["KX{m}15M", "KX{m}H", "KX{m}D", "KX{m}W", "KX{m}MON", "KX{m}THRESHOLD"]
ASSETS: Dict[str, List[str]] = {
    "btc": ["KXBTC15M", "KXBTC5M", "KXBTCD", "KXBTC", "KXBTCTHRESHOLD", "KXBTCMAXH", "KXBTCMINH"],
    "gold": [s.format(m="GOLD") for s in _METAL] + ["KXGOLDHIGHM", "KXGOLDLOWM"],
    "silver": [s.format(m="SILVER") for s in _METAL] + ["KXSILVERHIGHM", "KXSILVERLOWM"],
    "copper": ["KXCOPPER15M", "KXCOPPERD", "KXCOPPERW", "KXCOPPERMON", "KXCOPPERHIGHM", "KXCOPPERLOWM"],
    "platinum": ["KXPLATINUM15M", "KXPLATINUMH", "KXPLATINUMHIGHM", "KXPLATINUMLOWM"],
    "palladium": ["KXPALLADIUM15M", "KXPALLADIUMH", "KXPALLADIUMHIGHM", "KXPALLADIUMLOWM"],
}
FAST_PERIOD, SLOW_PERIOD, FEE_PERIOD, RETRY_PERIOD = 20.0, 120.0, 1800.0, 5.0      # seconds between re-reads
MAX_BOOKS = 100


def in_maintenance(now: datetime) -> bool:
    """Kalshi pauses trading every Thursday 3:00-5:00 AM Eastern. Stay out from ten minutes before."""
    local = now.astimezone(timezone.utc).replace(tzinfo=None)
    offset = _us_eastern_offset(local - timedelta(hours=5))
    local += timedelta(hours=offset if offset is not None else -5)
    minutes = local.hour * 60 + local.minute
    return local.weekday() == 3 and 170 <= minutes < 305


class Scanner:
    def __init__(self, client: Client, series: Sequence[str], relaxed: bool = False, horizon_hours: float = 30,
                 log: Callable[[str], None] = print) -> None:
        self.client, self.relaxed, self.horizon, self.log = client, relaxed, timedelta(hours=horizon_hours), log
        self.info: Dict[str, SeriesInfo] = {}
        for s in series:
            try:
                self.info[s] = client.series(s)
            except ApiError as e:
                if e.status != 404:
                    raise
                log(f"skipping {s}: Kalshi does not list it")
        if not self.info:
            raise SystemExit("none of the requested series exist on this exchange")
        self.by_series: Dict[str, List[Market]] = {s: [] for s in self.info}
        self.events: Dict[str, Dict[str, Any]] = {}
        self.blocked: Dict[str, str] = {}
        self.failures = 0                          # group reads that failed since the last complete sweep
        self._due = {s: float("-inf") for s in self.info}
        self._fees_due = self._fees_ok = float("-inf")
        self._refused: Dict[str, int] = {}

    def refresh(self) -> None:
        """Re-read the list of open markets where it is due. Quotes in this feed can be 15 s old, so they only rank.

        If a list cannot be read, the previous one stays in use and the order books are still watched; every market is
        re-checked on its own before a trade. Raises only when there is nothing to work with.
        """
        now = time.monotonic()
        if now >= self._fees_due:
            try:
                self._refresh_fees()
                self._fees_ok, self._fees_due = now, now + FEE_PERIOD
            except (ApiError, UnknownOutcome):
                if now - self._fees_ok > 2 * FEE_PERIOD:
                    raise
                self._fees_due = now + 60
        problem: Optional[Exception] = None
        for s, info in self.info.items():
            if s in self.blocked or now < self._due[s]:
                continue
            try:
                events = self.client.events(s, "open", attempts=3)
            except (ApiError, UnknownOutcome) as e:
                problem, self._due[s] = e, now + RETRY_PERIOD
                if any(self.by_series.values()):
                    break           # do not hold up the price checks for a list
                continue
            self._due[s] = now + (FAST_PERIOD if s.endswith(("15M", "5M")) else SLOW_PERIOD)
            for e in events:
                self.events[e["event_ticker"]] = {k: v for k, v in e.items() if k != "markets"}
            self.by_series[s] = markets_from_events(events, info)
            refused = sum(len(e.get("markets") or []) for e in events) - len(self.by_series[s])
            if refused != self._refused.get(s, 0):
                self._refused[s] = refused
                if refused:
                    self.log(f"{s}: ignoring {refused} markets whose rules are not worded as expected")
        if problem is not None and not any(self.by_series.values()):
            raise problem

    def _refresh_fees(self) -> None:
        """Re-read every series' fee, and stay out of a series whose fee is about to change."""
        blocked = {r["series_ticker"]: f"fee change scheduled for {r.get('scheduled_ts')}"
                   for r in self.client.scheduled_fee_changes(self.info)}
        for s in self.info if self._fees_ok > float("-inf") else ():      # the first time they were read a moment ago
            fresh = self.client.series(s)
            if fresh != self.info[s]:
                self.log(f"{s}: fee or contract terms changed, now {fresh.fee.fee_type} x {fresh.fee.multiplier}")
                self.info[s], self._due[s] = fresh, float("-inf")
        for s, why in blocked.items():
            if s not in self.blocked:
                self.log(f"not trading {s}: {why}")
                self.by_series[s] = []
        self.blocked = blocked

    def recheck(self, tickers: Sequence[str]) -> Dict[str, Market]:
        """Fresh records of specific markets, parsed exactly like the list they came from."""
        out = {}
        for m in self.client.markets(tickers):
            event = self.events.get(m.get("event_ticker") or "")
            info = self.info.get((event or {}).get("series_ticker") or "")
            market = market_from_api(event, m, info) if event and info else None
            if market is not None:
                out[market.ticker] = market
        return out

    def groups(self) -> List[Group]:
        now = datetime.now(timezone.utc)
        live = [m for ms in self.by_series.values() for m in ms
                if m.status == "active" and timedelta(0) < m.close_time - now <= self.horizon]
        return sorted(build_groups(live, self.relaxed), key=lambda g: g.close_time)

    def table(self) -> Dict[str, Market]:
        return {m.ticker: m for ms in self.by_series.values() for m in ms}

    def sweep(self) -> Iterator[Tuple[Group, Dict[str, Market]]]:
        """Yield each group with every book read in one call, so all quotes belong to the same moment.

        A group whose books cannot be read is counted in `failures` and skipped; the others still get their turn.
        """
        table = self.table()
        self.failures = 0
        for g in self.groups():
            members = sorted((table[v.ticker] for v in g.views), key=_distance_from_even)[:MAX_BOOKS]
            try:
                books = self.client.orderbooks([m.ticker for m in members])
            except (ApiError, UnknownOutcome) as e:
                self.failures += 1
                if self.failures == 1:
                    self.log(f"could not read the order books of {g.label}: {e}")
                continue
            for m in members:
                apply_orderbook(m, books.get(m.ticker) or {})
            keep = {m.ticker for m in members}
            yield replace(g, views=tuple(v for v in g.views if v.ticker in keep)), {t: table[t] for t in keep}


def _distance_from_even(m: Market) -> Decimal:
    """Markets priced near 50c are the ones whose quotes move. Used only to pick which books to read."""
    yes, no = m.asks(Side.YES), m.asks(Side.NO)
    if not yes and not no:
        return Decimal(1)
    mid = ((yes[0].price if yes else Decimal(1)) + (1 - no[0].price if no else Decimal(0))) / 2
    return abs(mid - Decimal("0.5"))
