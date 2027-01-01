"""Turn Kalshi rule text into an exact payoff definition, or refuse.

Both the main rule and the explanatory text below it must match a known wording from start to end. Unknown wording
returns None and the market is ignored: if the exchange changes a rule, this tool stops trading that market instead
of guessing. Strikes and times found in the text must also agree with each other and with the API's own fields.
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

# The explanatory text (rules_secondary). It defines what is averaged, how it is rounded and what happens without data,
# so a single changed word must be enough to refuse the market.
_lit = re.escape
_NOTE_BTC = re.compile(
    _lit("Not all cryptocurrency price data is the same. While checking a source like Google or Coinbase may help guide your "
         "decision, the price used to determine this market is based on CF Benchmarks' corresponding Real Time Index (RTI). At the "
         "last minute before expiration, 60 RTI prices are collected. The official and final value is the average of these prices")
    + r"(?:, rounded to the nearest (?P<dp>\d) decimal places)?\.")
_NOTE_BTC_THREE_WAY = re.compile(
    _lit("The settlement price is the simple average of the 60 one-second readings of CF Benchmarks' Bitcoin Real-Time Index (BRTI) "
         "in the minute before ") + rf"(?P<t1>{_TIME})" + _lit(" on the specified date."))
_NOTE_BTC_PATH = re.compile(
    _lit("For each minute after issuance and before the cutoff, discard the highest and lowest 20% of CF Benchmarks' BRTI values for "
         "BTC in that minute and average the remaining 60%. If any minute's trimmed mean is ") + "(?P<op>above|below)"
    + _lit(" the strike, the market resolves to Yes even if the price later reverses. If data is unavailable or incomplete at "
           "expiration, affected strikes resolve to No."))
_NOTE_METAL = re.compile(
    r"The settlement value is rounded to the nearest (?P<dp>\d) decimal places\. "
    + _lit("When confirming the settlement value, note the close price for the 1-minute candlestick at a given time is the price at "
           "the end of the immediately preceding one-minute interval. For example, the candlestick timestamped 4:59 PM reflects "
           "trading during 4:59:00 PM to 4:59:59 PM and closes at 5:00:00 PM. If no data is published by the specified source agency "
           "for the specified time, then the most recently available published data will be used to resolve the market.") + "(?: NA)?")
_NOTE_METAL_THREE_WAY = re.compile(
    _lit("Use the 4:59 PM ET one-minute candle on Pyth Network's Metal.Index.") + "(?P<feed>1OZGOLD|SILVER)"
    + _lit("/USD feed, which closes at 5 PM ET. Round the closing price in US dollars per troy ounce to two decimal places. The middle "
           "range includes both endpoints. Earlier price moves do not count. Use a formal correction for a technical error issued "
           "within 24 hours of publication. If a system fault is acknowledged within 24 hours, use the delayed price if published "
           "within one week. If no price is published or expected within a week, use the most recent available data under the full "
           "rules."))
_NOTE_METAL_PATH = re.compile(
    r"Settlement uses the close of each one-minute candlestick from Pyth - [A-Za-z]+ \([A-Za-z]+\.Index\.\w+/USD, feed \d+\)\. An "
    rf"ounce is a troy ounce\. A candle counts if it closes (?P<since>after {_TIME} on {_DATE}) and before (?P<t1>{_TIME}) on "
    rf"(?P<date>{_DATE})\. The same window applies to every strike\.")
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
    primary, note = _clean(market.get("rules_primary")), _clean(market.get("rules_secondary"))

    def grid(n: "re.Match[str]") -> Optional[Decimal]:
        return Decimal(1).scaleb(-int(n["dp"])) if n["dp"] else None

    def at_strike(m: "re.Match[str]", number: str, rounding: Optional[Decimal], family: str, window: str = "") -> Optional[ParsedRule]:
        instant = eastern_to_utc(m["t1"], m["date"])
        yes = _strikes(m["op"].lower(), m["a"], m.groupdict().get("b"))
        if instant is None or yes is None or not _fields_agree(yes, market):
            return None
        return ParsedRule(number, instant, window, yes, rounding, family)

    def at_target(m: "re.Match[str]", number: str, rounding: Optional[Decimal]) -> Optional[ParsedRule]:
        instant, floor = eastern_to_utc(m["t1"], m["date"]), market.get("floor_strike")
        if instant is None or floor is None or rounding is None:
            return None
        if market.get("strike_type") != "greater_or_equal" or market.get("cap_strike") is not None:
            return None
        # The target is itself a measured average shown rounded, so its exact position is uncertain by one grid step.
        return ParsedRule(number, instant, "", YesSet.at_least(dec(floor)), rounding, terms, strike_fuzz=rounding)

    def both(rule: "re.Pattern[str]", text: "re.Pattern[str]"):
        m, n = rule.fullmatch(primary), text.fullmatch(note)
        return (m, n) if m and n else None

    same = lambda x, y: x.upper() == y.upper()
    if terms in ("btc", "crypto"):
        figure = "BTC 60s BRTI average"
        if f := both(_BTC_AT, _NOTE_BTC):
            return at_strike(f[0], figure, grid(f[1]), terms) if same(f[0]["t1"], f[0]["t2"]) else None
        if f := both(_BTC_TARGET, _NOTE_BTC):
            return at_target(f[0], figure, grid(f[1]))
        if f := both(_BTC_THREE_WAY, _NOTE_BTC_THREE_WAY):
            return at_strike(f[0], figure, None, terms + "-3way") if same(f[0]["t1"], f[1]["t1"]) else None
    elif terms == "commodities":
        if f := both(_METAL_AT, _NOTE_METAL):
            return at_strike(f[0], f"{f[0]['metal'].lower()} 1-min Pyth close", grid(f[1]), terms)
        if f := both(_METAL_TARGET, _NOTE_METAL):
            return at_target(f[0], f"{f[0]['metal'].lower()} 1-min Pyth close", grid(f[1])) if same(f[0]["metal"], f[0]["metal2"]) else None
        if f := both(_METAL_THREE_WAY, _NOTE_METAL_THREE_WAY):
            metal = f[0]["metal"].lower()
            if not same(f[0]["t1"], "5 PM ET") or {"1OZGOLD": "gold", "SILVER": "silver"}[f[1]["feed"]] != metal:
                return None
            return at_strike(f[0], f"{metal} 1-min Pyth close", CENT, terms + "-3way")
    else:
        btc = terms == "crypto-minmax"
        f = both(_BTC_PATH, _NOTE_BTC_PATH) if btc else both(_METAL_PATH, _NOTE_METAL_PATH)
        if f and (same(f[0]["op"], f[1]["op"]) if btc else all(same(f[0][k], f[1][k]) for k in ("since", "t1", "date"))):
            # Extreme over a window. Only strikes of the same event that opened together watch the same window.
            kind = "high" if f[0]["op"].lower() == "above" else "low"
            window = f"{kind}|{market.get('event_ticker')}|{market.get('open_time')}|{'' if btc else f[0]['since']}"
            return at_strike(f[0], f"{'BTC' if btc else f[0]['metal'].lower()} {kind} over window", None, terms, window)
    return None
