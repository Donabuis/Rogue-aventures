"""Convert Kalshi API JSON into Market objects. Anything malformed or unrecognised is dropped, never repaired."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any, List, Mapping, Optional, Sequence, Tuple

from .model import FeeSpec, Level, Market, PriceBand
from .money import ONE, ZERO, dec
from .rules import parse_rule


@dataclass(frozen=True)
class SeriesInfo:
    ticker: str
    fee: FeeSpec
    terms_url: str
    exchange_index: int = 0

    @staticmethod
    def from_api(s: Mapping[str, Any]) -> "SeriesInfo":
        return SeriesInfo(s["ticker"], FeeSpec(str(s["fee_type"]), dec(s["fee_multiplier"])),
                          s.get("contract_terms_url") or "", int(s.get("exchange_index") or 0))


def parse_time(text: Optional[str]) -> Optional[datetime]:
    return datetime.fromisoformat(text.replace("Z", "+00:00")) if text else None


def _level(price: Any, size: Any) -> Tuple[Level, ...]:
    """A single top-of-book level, or nothing if that side of the book is empty."""
    try:
        p, s = dec(price), dec(size)
    except (TypeError, ValueError, InvalidOperation):
        return ()
    return (Level(p, s),) if ZERO < p < ONE and s > 0 else ()


def asks_from_bids(bids: Sequence[Sequence[Any]]) -> Tuple[Level, ...]:
    """Bids for one side are offers of the other side at 1 - price. Returns offers, cheapest first."""
    out = []
    for price, size in bids:
        p, s = ONE - dec(price), dec(size)
        if ZERO < p < ONE and s > 0:
            out.append(Level(p, s))
    return tuple(sorted(out, key=lambda x: x.price))


def apply_orderbook(market: Market, orderbook_fp: Mapping[str, Any]) -> None:
    """Replace a market's offers with a full order book (which lists bids only, for both sides)."""
    market.yes_asks = asks_from_bids(orderbook_fp.get("no_dollars") or [])
    market.no_asks = asks_from_bids(orderbook_fp.get("yes_dollars") or [])


def _fee(event: Mapping[str, Any], series: SeriesInfo) -> FeeSpec:
    kind, mult = event.get("fee_type_override"), event.get("fee_multiplier_override")
    if kind is None and mult is None:
        return series.fee
    return FeeSpec(str(kind) if kind is not None else series.fee.fee_type,
                   dec(mult) if mult is not None else series.fee.multiplier)


def market_from_api(event: Mapping[str, Any], m: Mapping[str, Any], series: SeriesInfo) -> Optional[Market]:
    try:
        if m.get("market_type") != "binary" or dec(m.get("notional_value_dollars") or "0") != ONE:
            return None
        rule = parse_rule({**m, "event_ticker": event["event_ticker"]}, series.terms_url)
        close = parse_time(m.get("close_time"))
        if rule is None or close is None:
            return None
        sources = sorted({(s.get("url") or "").split("?")[0] for s in event.get("settlement_sources") or []})
        return Market(
            ticker=m["ticker"], event_ticker=event["event_ticker"], series_ticker=series.ticker,
            title=m.get("yes_sub_title") or "", status=m.get("status") or "", open_time=parse_time(m.get("open_time")),
            close_time=close, fee=_fee(event, series), rule=rule, source="|".join(sources),
            settle_seconds=int(m.get("settlement_timer_seconds") or 0),
            bands=tuple(PriceBand(dec(b["start"]), dec(b["end"]), dec(b["step"])) for b in m.get("price_ranges") or []),
            yes_asks=_level(m.get("yes_ask_dollars"), m.get("yes_ask_size_fp")),
            no_asks=_level(m.get("no_ask_dollars"), m.get("yes_bid_size_fp")),
        )
    except (KeyError, TypeError, ValueError, InvalidOperation):
        return None


def markets_from_events(events: Sequence[Mapping[str, Any]], series: SeriesInfo) -> List[Market]:
    out = []
    for e in events:
        for m in e.get("markets") or []:
            market = market_from_api(e, m, series)
            if market is not None:
                out.append(market)
    return out
