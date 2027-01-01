"""Kalshi REST client: public market data, and signed account/order calls when a key is supplied."""
from __future__ import annotations

import base64
import json
import time
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence
from urllib.parse import urlsplit

import requests

from .feed import SeriesInfo

USER_AGENT = "kalshi-arb/0.1"


@dataclass(frozen=True)
class Environment:
    name: str
    read_url: str
    write_url: str


PROD = Environment("prod", "https://external-api-read.kalshi.com/trade-api/v2", "https://external-api.kalshi.com/trade-api/v2")
DEMO = Environment("demo", "https://external-api-read.demo.kalshi.co/trade-api/v2", "https://external-api.demo.kalshi.co/trade-api/v2")


class ApiError(RuntimeError):
    """A request that was definitely refused."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(f"HTTP {status} {code}: {message}")
        self.status, self.code = status, code


class UnknownOutcome(RuntimeError):
    """The exchange may or may not have acted on the request (timeout, dropped connection, 408, 5xx)."""


class Signer:
    """Signs requests with the account holder's own key. The key never leaves this machine."""

    def __init__(self, key_id: str, private_key_pem: bytes) -> None:
        from cryptography.hazmat.primitives.serialization import load_pem_private_key
        self.key_id = key_id
        self._key = load_pem_private_key(private_key_pem, password=None)

    def headers(self, method: str, url: str, now_ms: Optional[int] = None) -> Dict[str, str]:
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import padding
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        stamp = str(now_ms if now_ms is not None else int(time.time() * 1000))
        message = f"{stamp}{method}{urlsplit(url).path}".encode()
        if isinstance(self._key, Ed25519PrivateKey):
            signature = self._key.sign(message)
        else:
            signature = self._key.sign(message, padding.PSS(mgf=padding.MGF1(hashes.SHA256()),
                                                            salt_length=padding.PSS.DIGEST_LENGTH), hashes.SHA256())
        return {"KALSHI-ACCESS-KEY": self.key_id, "KALSHI-ACCESS-TIMESTAMP": stamp,
                "KALSHI-ACCESS-SIGNATURE": base64.b64encode(signature).decode()}


def _error_code(body: Any) -> "tuple[str, str]":
    err = body.get("error") if isinstance(body, Mapping) and isinstance(body.get("error"), Mapping) else body
    if not isinstance(err, Mapping):
        return "unknown", str(err)[:200]
    return str(err.get("code") or "unknown"), " ".join(str(err.get(k) or "") for k in ("message", "details")).strip()


def _seconds(header: Optional[str]) -> float:
    try:
        return float(header or 0)
    except ValueError:        # Retry-After may also be a date
        return 0.0


class Client:
    def __init__(self, env: Environment = PROD, signer: Optional[Signer] = None, timeout: float = 10.0,
                 min_interval: float = 0.25, session: Optional[requests.Session] = None, attempts: int = 8) -> None:
        self.env, self.signer, self.timeout, self.min_interval, self.attempts = env, signer, timeout, min_interval, attempts
        self.http = session or requests.Session()
        self.http.headers.update({"User-Agent": USER_AGENT, "Accept": "application/json"})
        self._last_get = 0.0

    # ---- reads -------------------------------------------------------------------------------------------------
    def get(self, path: str, params: Any = None, signed: bool = False, attempts: Optional[int] = None) -> Dict[str, Any]:
        """GET with pacing and back-off. Reads are safe to repeat, so temporary failures are retried."""
        url, delay, attempts = self.env.read_url + path, 1.0, attempts or self.attempts
        for attempt in range(1, attempts + 1):
            wait = self._last_get + self.min_interval - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            self._last_get = time.monotonic()
            try:
                r = self.http.get(url, params=params, timeout=self.timeout,
                                  headers=self._sign("GET", url) if signed or self.signer else None)
            except requests.RequestException as e:
                if attempt == attempts:
                    raise UnknownOutcome(f"GET {path}: {e}") from e
                time.sleep(delay)
                delay = min(delay * 2, 30)
                continue
            if r.status_code == 200:
                try:
                    return json.loads(r.text, parse_float=Decimal)
                except ValueError as e:
                    if attempt == attempts:
                        raise UnknownOutcome(f"GET {path}: unreadable reply") from e
            if (r.status_code in (200, 429) or r.status_code >= 500) and attempt < attempts:
                full_again = _seconds(r.headers.get("X-RateLimit-Reset"))
                if r.status_code == 429 and full_again:
                    time.sleep(min(full_again, 10.0))     # documented: no penalty, the allowance simply refills
                else:
                    time.sleep(min(30.0, max(delay, _seconds(r.headers.get("Retry-After")))))
                    delay = min(delay * 2, 30)
                continue
            raise self._refusal(r, path)
        raise AssertionError("unreachable")

    def series(self, ticker: str) -> SeriesInfo:
        return SeriesInfo.from_api(self.get(f"/series/{ticker}")["series"])

    def events(self, series: str, status: str = "open", max_events: int = 200, page_size: int = 20,
               attempts: Optional[int] = None, **extra: Any) -> List[Dict[str, Any]]:
        """Events with their markets. Small pages: one event can carry almost 200 markets, and huge replies get refused."""
        out: List[Dict[str, Any]] = []
        cursor = ""
        while len(out) < max_events:
            params = {"series_ticker": series, "status": status, "with_nested_markets": "true",
                      "limit": min(page_size, max_events - len(out)), **extra}
            if cursor:
                params["cursor"] = cursor
            page = self.get("/events", params, attempts=attempts)
            out += page.get("events") or []
            cursor = page.get("cursor") or ""
            if not cursor or not page.get("events"):
                break
        return out

    def orderbooks(self, tickers: Sequence[str]) -> Dict[str, Mapping[str, Any]]:
        """Current books for up to 100 markets, read in ONE call so that they belong to the same moment.

        Only a few retries: a slow answer is worthless here, and callers have their own plan for a missing one.
        """
        if not 1 <= len(tickers) <= 100:
            raise ValueError("between 1 and 100 tickers per call")
        page = self.get("/markets/orderbooks", [("tickers", t) for t in tickers], attempts=3)
        return {b["ticker"]: b.get("orderbook_fp") or {} for b in page.get("orderbooks") or []}

    def markets(self, tickers: Sequence[str]) -> List[Mapping[str, Any]]:
        """Current records (strike, status, result ...) of specific markets."""
        out: List[Mapping[str, Any]] = []
        for i in range(0, len(tickers), 100):
            page = self.get("/markets", {"tickers": ",".join(tickers[i:i + 100]), "limit": 1000})
            out += page.get("markets") or []
        return out

    def candlesticks(self, tickers: Sequence[str], start_ts: int, end_ts: int) -> Dict[str, List[Mapping[str, Any]]]:
        page = self.get("/markets/candlesticks", {"market_tickers": ",".join(tickers), "start_ts": start_ts,
                                                  "end_ts": end_ts, "period_interval": 1})
        return {m["market_ticker"]: m.get("candlesticks") or [] for m in page.get("markets") or []}

    def scheduled_fee_changes(self, series: Iterable[str]) -> List[Mapping[str, Any]]:
        wanted = set(series)
        rows = self.get("/series/fee_changes").get("series_fee_change_arr") or []
        return [r for r in rows if r.get("series_ticker") in wanted]

    def shard_is_trading(self, exchange_index: int) -> bool:
        s = self.get("/exchange/status")
        for row in s.get("exchange_index_statuses") or []:
            if row.get("exchange_index") == exchange_index:
                return bool(row.get("exchange_active") and row.get("trading_active"))
        return False

    # ---- signed calls ------------------------------------------------------------------------------------------
    def _sign(self, method: str, url: str) -> Dict[str, str]:
        if self.signer is None:
            raise PermissionError("this call needs an API key")
        return self.signer.headers(method, url)

    def _refusal(self, r: requests.Response, path: str = "") -> ApiError:
        try:
            code, message = _error_code(r.json())
        except ValueError:
            code, message = "unreadable_response", r.text[:200]
        return ApiError(r.status_code, code, f"{message} {path}".strip())

    def balance(self, exchange_index: int) -> Decimal:
        """Cash an order can spend: the primary subaccount's balance on the market's own exchange shard."""
        params = {"exchange_index": exchange_index, "subaccount": 0}
        return Decimal(self.get("/portfolio/balance", params, signed=True)["balance_dollars"])

    def positions(self) -> Dict[str, Decimal]:
        """Open positions: positive = YES contracts, negative = NO contracts."""
        out: Dict[str, Decimal] = {}
        cursor = ""
        while True:
            params: Dict[str, Any] = {"limit": 200, "count_filter": "position"}
            if cursor:
                params["cursor"] = cursor
            page = self.get("/portfolio/positions", params, signed=True)
            for p in page.get("market_positions") or []:
                out[p["ticker"]] = Decimal(p["position_fp"])
            cursor = page.get("cursor") or ""
            if not cursor:
                return {t: q for t, q in out.items() if q != 0}

    def find_order(self, ticker: str, client_order_id: str) -> Optional[Mapping[str, Any]]:
        for o in self.get("/portfolio/orders", {"ticker": ticker, "limit": 200}, signed=True).get("orders") or []:
            if o.get("client_order_id") == client_order_id:
                return o
        return None

    def create_order(self, body: Mapping[str, Any]) -> Dict[str, Any]:
        """POST one order. Never retried here: a lost reply does not mean a lost order."""
        url = self.env.write_url + "/portfolio/events/orders"
        try:
            r = self.http.post(url, data=json.dumps(body), timeout=self.timeout,
                               headers={**self._sign("POST", url), "Content-Type": "application/json"})
        except requests.RequestException as e:
            raise UnknownOutcome(f"order on {body.get('ticker')}: {e}") from e
        if r.status_code == 201:
            try:
                return json.loads(r.text, parse_float=Decimal)
            except ValueError as e:
                raise UnknownOutcome(f"order on {body.get('ticker')}: accepted, but the reply was unreadable") from e
        error = self._refusal(r)
        # Every order carries a new id, so "already exists" also means the exchange has seen this very order.
        if r.status_code == 408 or r.status_code >= 500 or error.code in ("order_in_progress", "order_already_exists"):
            raise UnknownOutcome(str(error))
        raise error
