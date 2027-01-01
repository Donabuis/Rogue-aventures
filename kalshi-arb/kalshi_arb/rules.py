"""Turn Kalshi rule text into an exact payoff definition, or refuse.

Every pattern must match the WHOLE rule sentence. Unknown wording returns None and the market is ignored: if the
exchange changes a rule, this tool stops trading that market instead of guessing. Strikes and times found in the
text must also agree with the structured fields the API returns.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Mapping, Optional

from .model import ParsedRule, YesSet
from .money import ZERO, dec

CENT = Decimal("0.01")

# contract_terms file -> fallback-clause family. Anything else is unknown and skipped.
TERMS = {
    "BTC.pdf": "btc",                                # no index data -> every market resolves No
    "CRYPTO.pdf": "crypto",                          # no OR INCOMPLETE index data -> resolves No
    "CRYPTOMINMAX.pdf": "crypto-minmax",
    "COMMODITIES.pdf": "commodities",                # no data -> most recent published price is used
    "COMMODITIESMINMAX.pdf": "commodities-minmax",
}

_NUM = r"\$?\s*\d[\d,]*(?:\.\d+)?"
_TIME = r"\d{1,2}(?::\d{2})? (?:AM|PM) (?:EST|EDT|ET)"
_DATE = r"[A-Z][a-z]+ \d{1,2}, \d{4}"
_METAL = r"(?P<metal>gold|silver|copper|platinum|palladium)"
_UNIT = r"USD/(?:t\.oz|ounce|Lbs)"
_BRTI = r"CF Benchmarks' (?:Bitcoin Real-Time Index \(BRTI\)|BRTI)"
_YES = r",? (?:then )?the market resolves to Yes\.?"


def _rx(body: str) -> "re.Pattern[str]":
    return re.compile(body + _YES, re.IGNORECASE)


_BTC_AT = _rx(rf"If the simple average of the sixty seconds of {_BRTI} before (?P<t1>{_TIME}) is "
              rf"(?P<op>above|below|between) (?P<a>{_NUM})(?:-(?P<b>{_NUM}))? at (?P<t2>{_TIME}) on (?P<date>{_DATE})")
_BTC_TARGET = _rx(rf"If the simple average of the sixty seconds of {_BRTI} before (?P<t1>{_TIME}) on (?P<date>{_DATE}) "
                  rf"is at least the simple average of the sixty seconds of {_BRTI} before {_TIME} on {_DATE}")
_BTC_THREE_WAY = _rx(rf"If the average of {_BRTI} over the 60 seconds before (?P<t1>{_TIME}) on (?P<date>{_DATE}) is "
                     rf"(?P<op>above|below|between) (?P<a>{_NUM})(?: and (?P<b>{_NUM}),? inclusive)?")
_METAL_AT = _rx(rf"If the close price of the 1-minute candlestick for {_METAL} on (?P<date>{_DATE}) at (?P<t1>{_TIME}) "
                rf"is (?P<op>above) (?P<a>{_NUM}) {_UNIT}")
_METAL_TARGET = _rx(rf"If the close price of the 1-minute candlestick for {_METAL} on (?P<date>{_DATE}) at (?P<t1>{_TIME}) "
                    rf"is at least the close price of the 1-minute Pyth (?P<metal2>[A-Z]+) candlestick at {_TIME} on {_DATE} {_UNIT}")
_METAL_THREE_WAY = _rx(rf"If Pyth Network's one-minute closing price per troy ounce of {_METAL} at (?P<t1>{_TIME}) on (?P<date>{_DATE}) "
                       rf"is (?P<op>above|below|between) (?P<a>{_NUM})(?: and (?P<b>{_NUM}) \(inclusive\))?")
_BTC_PATH = _rx(rf"If the trimmed mean of the CF BRTI for BTC is (?P<op>above|below) (?P<a>{_NUM}) "
                rf"for any minute after issuance and before (?P<t1>{_TIME}) on (?P<date>{_DATE})")
_METAL_PATH = _rx(rf"If any one-minute closing price for {_METAL} published by Pyth - [A-Za-z]+ is strictly (?P<op>above|below) "
                  rf"(?P<a>{_NUM}) per ounce (?P<since>after {_TIME} on {_DATE}) and before (?P<t1>{_TIME}) on (?P<date>{_DATE})")

_ROUNDED = re.compile(r"rounded to the nearest (\d) decimal places?\b", re.IGNORECASE)
_ROUND_TWO = re.compile(r"Round the closing price in US dollars per troy ounce to two decimal places\.", re.IGNORECASE)
_MONTHS = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}


def _clean(text: Optional[str]) -> str:
    t = (text or "").replace("\u2019", "'").replace("\u2018", "'").replace("\u2013", "-")
    return re.sub(r"\s+", " ", t).strip()


def _number(text: str) -> Decimal:
    return dec(re.sub(r"[$,\s]", "", text))


def _us_eastern_offset(local: datetime) -> Optional[int]:
    """UTC offset in hours of US Eastern wall time; None for the ambiguous / missing hour at a clock change."""
    def nth_sunday(month: int, n: int) -> datetime:
        d = datetime(local.year, month, 1)
        return d + timedelta(days=(6 - d.weekday()) % 7 + 7 * (n - 1))
    start = nth_sunday(3, 2) + timedelta(hours=2)
    end = nth_sunday(11, 1) + timedelta(hours=1)
    if start <= local < start + timedelta(hours=1) or end <= local < end + timedelta(hours=1):
        return None
    return -4 if start < local < end else -5


def eastern_to_utc(time_text: str, date_text: str) -> Optional[datetime]:
    """'3:00 AM EST', 'Dec 30, 2026' -> aware UTC datetime. None if it cannot be read unambiguously."""
    m = re.fullmatch(r"(\d{1,2})(?::(\d{2}))? (AM|PM) (EST|EDT|ET)", time_text.strip(), re.IGNORECASE)
    d = re.fullmatch(r"([A-Za-z]+) (\d{1,2}), (\d{4})", date_text.strip())
    if not m or not d or d.group(1)[:3].lower() not in _MONTHS:
        return None
    hour, minute = int(m.group(1)), int(m.group(2) or 0)
    if not (1 <= hour <= 12 and minute < 60):
        return None
    hour = hour % 12 + (12 if m.group(3).upper() == "PM" else 0)
    try:
        local = datetime(int(d.group(3)), _MONTHS[d.group(1)[:3].lower()], int(d.group(2)), hour, minute)
    except ValueError:
        return None
    zone = m.group(4).upper()
    offset = {"EST": -5, "EDT": -4}.get(zone)
    if offset is None:
        offset = _us_eastern_offset(local)
        if offset is None:
            return None
    return (local - timedelta(hours=offset)).replace(tzinfo=timezone.utc)


def _strikes(op: str, a: Optional[str], b: Optional[str]) -> Optional[YesSet]:
    if op == "between":
        if not a or not b:
            return None
        lo, hi = _number(a), _number(b)
        return YesSet.between(lo, hi) if lo < hi else None
    if b or not a:
        return None
    return YesSet.greater(_number(a)) if op == "above" else YesSet.less(_number(a))


def _fields_agree(yes: YesSet, market: Mapping[str, Any]) -> bool:
    """The strike in the text must equal the API's structured strike fields."""
    kind = market.get("strike_type")
    lo, hi = market.get("floor_strike"), market.get("cap_strike")
    lo = None if lo is None else dec(lo)
    hi = None if hi is None else dec(hi)
    if kind == "greater":
        return lo is not None and hi is None and yes == YesSet.greater(lo)
    if kind == "less":
        return hi is not None and lo is None and yes == YesSet.less(hi)
    if kind == "between":
        return lo is not None and hi is not None and yes == YesSet.between(lo, hi)
    return False


def parse_rule(market: Mapping[str, Any], terms_url: str) -> Optional[ParsedRule]:
    """Exact payoff definition of a market, or None if anything about it is not recognised."""
    terms = TERMS.get((terms_url or "").rsplit("/", 1)[-1])
    if terms is None:
        return None
    primary, secondary = _clean(market.get("rules_primary")), _clean(market.get("rules_secondary"))
    stated = _ROUNDED.search(secondary)
    rounding = Decimal(1).scaleb(-int(stated.group(1))) if stated else None
    if rounding is None and _ROUND_TWO.search(secondary):
        rounding = CENT

    def at_strike(m: "re.Match[str]", number: str, grid: Optional[Decimal], family: str, window: str = "") -> Optional[ParsedRule]:
        instant = eastern_to_utc(m["t1"], m["date"])
        yes = _strikes(m["op"].lower(), m["a"], m.groupdict().get("b"))
        if instant is None or yes is None or not _fields_agree(yes, market):
            return None
        return ParsedRule(number, instant, window, yes, grid, family)

    def at_target(m: "re.Match[str]", number: str) -> Optional[ParsedRule]:
        instant, floor = eastern_to_utc(m["t1"], m["date"]), market.get("floor_strike")
        if instant is None or floor is None or rounding is None:
            return None
        if market.get("strike_type") != "greater_or_equal" or market.get("cap_strike") is not None:
            return None
        # The target is itself a measured average shown rounded, so its exact position is uncertain by one grid step.
        return ParsedRule(number, instant, "", YesSet.at_least(dec(floor)), rounding, terms, strike_fuzz=rounding)

    if terms in ("btc", "crypto"):
        m = _BTC_AT.fullmatch(primary)
        if m:
            return at_strike(m, "BTC 60s BRTI average", rounding, terms) if m["t1"].upper() == m["t2"].upper() else None
        m = _BTC_THREE_WAY.fullmatch(primary)
        if m:
            return at_strike(m, "BTC 60s BRTI average", rounding, terms + "-3way")
        m = _BTC_TARGET.fullmatch(primary)
        if m:
            return at_target(m, "BTC 60s BRTI average")
    elif terms == "commodities" and rounding is not None:
        m = _METAL_AT.fullmatch(primary)
        if m:
            return at_strike(m, f"{m['metal'].lower()} 1-min Pyth close", rounding, terms)
        m = _METAL_TARGET.fullmatch(primary)
        if m:
            return at_target(m, f"{m['metal'].lower()} 1-min Pyth close") if m["metal"].lower() == m["metal2"].lower() else None
        m = _METAL_THREE_WAY.fullmatch(primary)
        if m:
            return at_strike(m, f"{m['metal'].lower()} 1-min Pyth close", rounding, terms + "-3way")
    elif terms in ("crypto-minmax", "commodities-minmax"):
        m = _BTC_PATH.fullmatch(primary) if terms == "crypto-minmax" else _METAL_PATH.fullmatch(primary)
        if m:
            # Extreme over a window. Only strikes of the same event that opened together watch the same window.
            what = "BTC" if terms == "crypto-minmax" else m["metal"].lower()
            kind = "high" if m["op"].lower() == "above" else "low"
            since = m.groupdict().get("since") or ""
            window = f"{kind}|{market.get('event_ticker')}|{market.get('open_time')}|{since}"
            return at_strike(m, f"{what} {kind} over window", rounding, terms, window)
    return None
