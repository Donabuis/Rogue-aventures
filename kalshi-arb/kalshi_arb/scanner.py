"""Keep an up-to-date picture of the relevant markets and hand out groups with order books from a single moment."""
from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Callable, Dict, Iterator, List, Sequence, Tuple

from .api import Client
from .feed import SeriesInfo, apply_orderbook, markets_from_events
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
FAST_PERIOD, SLOW_PERIOD = 20.0, 120.0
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
        self.info: Dict[str, SeriesInfo] = {s: client.series(s) for s in series}
        self.by_series: Dict[str, List[Market]] = {s: [] for s in series}
        self._due = {s: 0.0 for s in series}
        self._fees_checked = 0.0
        self.blocked: Dict[str, str] = {}

    def refresh(self) -> None:
        """Re-read the list of open markets where it is due. Quotes in this feed can be 15 s old, so they only rank."""
        now = time.monotonic()
        if now - self._fees_checked > 1800:
            self._fees_checked = now
            self.blocked = {r["series_ticker"]: f"fee change scheduled for {r.get('scheduled_ts')}"
                            for r in self.client.scheduled_fee_changes(self.info)}
            for s, why in self.blocked.items():
                self.log(f"not trading {s}: {why}")
        for s, info in self.info.items():
            if s in self.blocked or now < self._due[s]:
                continue
            fast = s.endswith("15M") or s.endswith("5M")
            self._due[s] = now + (FAST_PERIOD if fast else SLOW_PERIOD)
            self.by_series[s] = markets_from_events(self.client.events(s, "open"), info)

    def groups(self) -> List[Group]:
        now = datetime.now(timezone.utc)
        live = [m for s, ms in self.by_series.items() if s not in self.blocked for m in ms
                if m.status == "active" and timedelta(0) < m.close_time - now <= self.horizon]
        out = build_groups(live)
        if self.relaxed:
            out += [g for g in build_groups(live, relaxed=True) if g.assumptions]
        return sorted(out, key=lambda g: g.close_time)

    def table(self) -> Dict[str, Market]:
        return {m.ticker: m for ms in self.by_series.values() for m in ms}

    def sweep(self) -> Iterator[Tuple[Group, Dict[str, Market]]]:
        """Yield each group with every book read in one call, so all quotes belong to the same moment."""
        table = self.table()
        for g in self.groups():
            members = sorted((table[v.ticker] for v in g.views), key=_distance_from_even)[:MAX_BOOKS]
            books = self.client.orderbooks([m.ticker for m in members])
            for m in members:
                apply_orderbook(m, books.get(m.ticker) or {})
            keep = {m.ticker for m in members}
            yield Group(g.key, g.label, g.quantum, g.all_no_possible, tuple(v for v in g.views if v.ticker in keep),
                        g.close_time, g.assumptions), {t: table[t] for t in keep}


def _distance_from_even(m: Market) -> Decimal:
    """Markets priced near 50c are the ones whose quotes move. Used only to pick which books to read."""
    yes, no = m.asks(Side.YES), m.asks(Side.NO)
    if not yes and not no:
        return Decimal(1)
    mid = ((yes[0].price if yes else Decimal(1)) + (1 - no[0].price if no else Decimal(0))) / 2
    return abs(mid - Decimal("0.5"))
