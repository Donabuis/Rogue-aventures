"""The HTTP layer against a local stand-in for Kalshi: signatures, order bodies, retries, lost replies, paper trading."""
import base64
import json
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ed25519, padding, rsa
from helpers import D, T0, YesSet, group, market

from kalshi_arb.api import ApiError, Client, Environment, Signer, UnknownOutcome
from kalshi_arb.cli import main
from kalshi_arb.engine import Limits
from kalshi_arb.execute import KalshiExchange, Outcome, PaperExchange
from kalshi_arb.fees import FeeModel
from kalshi_arb.journal import Journal, payout
from kalshi_arb.model import Leg, Package, Side, Verdict
from kalshi_arb.replay import replay, set_quotes
from kalshi_arb.scanner import in_maintenance


def pem(key):
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())


class Fake:
    """Programmable server. `script` maps (method, path) to a list of (status, body) replies; 'drop' closes the socket."""

    def __init__(self):
        fake = self
        self.script, self.seen = {}, []

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):
                pass

            def _serve(self, method):
                path = urlsplit(self.path).path.replace("/trade-api/v2", "")
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                fake.seen.append((method, self.path, dict(self.headers), body))
                replies = fake.script.get((method, path), [(404, {"error": {"code": "not_found", "message": ""}})])
                status, out = replies.pop(0) if len(replies) > 1 else replies[0]
                if callable(out):
                    out = out(parse_qs(urlsplit(self.path).query), body)
                if status == "drop":
                    self.close_connection = True
                    self.connection.close()
                    return
                data = json.dumps(out).encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                self._serve("GET")

            def do_POST(self):
                self._serve("POST")

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{self.server.server_port}/trade-api/v2"
        self.env = Environment("test", base, base)


@pytest.fixture
def fake(monkeypatch):
    monkeypatch.setenv("NO_PROXY", "*")
    monkeypatch.setattr("kalshi_arb.api.time.sleep", lambda s: None)
    f = Fake()
    yield f
    f.server.shutdown()


RSA_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def trader(fake):
    return KalshiExchange(Client(fake.env, Signer("key-1", pem(RSA_KEY)), min_interval=0), 2, sleep=lambda s: None)


def test_signature_covers_timestamp_method_and_path_without_query():
    url = "https://x.example/trade-api/v2/portfolio/orders?limit=5"
    expected = b"1703123456789GET/trade-api/v2/portfolio/orders"
    h = Signer("abc", pem(RSA_KEY)).headers("GET", url, now_ms=1703123456789)
    RSA_KEY.public_key().verify(base64.b64decode(h["KALSHI-ACCESS-SIGNATURE"]), expected,
                                padding.PSS(padding.MGF1(hashes.SHA256()), padding.PSS.DIGEST_LENGTH), hashes.SHA256())
    assert h["KALSHI-ACCESS-KEY"] == "abc" and h["KALSHI-ACCESS-TIMESTAMP"] == "1703123456789"
    ed = ed25519.Ed25519PrivateKey.generate()
    h = Signer("abc", pem(ed)).headers("GET", url, now_ms=1703123456789)
    ed.public_key().verify(base64.b64decode(h["KALSHI-ACCESS-SIGNATURE"]), expected)


@pytest.mark.parametrize("buy,side,limit,book_side,yes_price", [
    (True, Side.YES, "0.42", "bid", "0.4200"), (True, Side.NO, "0.31", "ask", "0.6900"),
    (False, Side.YES, "0.40", "ask", "0.4000"), (False, Side.NO, "0.25", "bid", "0.7500")])
def test_order_bodies_follow_the_v2_schema(buy, side, limit, book_side, yes_price):
    b = KalshiExchange.order_body("T", buy, side, D(10), D(limit))
    assert (b["side"], b["price"], b["count"]) == (book_side, yes_price, "10.00")
    assert b["time_in_force"] == ("fill_or_kill" if buy else "immediate_or_cancel") and b.get("reduce_only") == (None if buy else True)
    assert b["self_trade_prevention_type"] == "taker_at_cross" and len(b["client_order_id"]) == 36
    assert set(b) <= {"ticker", "client_order_id", "side", "count", "price", "time_in_force", "self_trade_prevention_type", "reduce_only"}


def test_buying_no_reports_the_no_side_cost(fake):
    fake.script[("POST", "/portfolio/events/orders")] = [(201, {"order_id": "o", "fill_count": "10.00", "remaining_count": "0.00",
                                                                "average_fill_price": "0.7000", "average_fee_paid": "0.0147", "ts_ms": 1})]
    fill = trader(fake).buy(market("T", YesSet.greater(D(1))), Side.NO, D(10), D("0.31"))
    assert (fill.qty, fill.value, fill.fee) == (D(10), D("3.0000"), D("0.1470"))
    method, _, headers, _ = fake.seen[0]
    assert method == "POST" and headers["KALSHI-ACCESS-KEY"] == "key-1"


def test_killed_order_is_a_refusal_not_an_unknown(fake):
    fake.script[("POST", "/portfolio/events/orders")] = [(409, {"error": {"code": "fill_or_kill_insufficient_resting_volume", "message": "x"}})]
    with pytest.raises(ApiError) as e:
        trader(fake).buy(market("T", YesSet.greater(D(1))), Side.YES, D(1), D("0.5"))
    assert e.value.code == "fill_or_kill_insufficient_resting_volume" and len(fake.seen) == 1


@pytest.mark.parametrize("lost", [("drop", {}), (503, {"error": {"code": "service_unavailable"}}), (409, {"error": {"code": "order_in_progress"}})])
def test_lost_reply_is_looked_up_and_never_resent(fake, lost):
    fake.script[("POST", "/portfolio/events/orders")] = [lost]

    def orders(query, _):
        cid = json.loads(fake.seen[0][3])["client_order_id"]
        return {"orders": [{"client_order_id": cid, "status": "executed", "fill_count_fp": "5.00", "taker_fees_dollars": "0.08"}]}
    fake.script[("GET", "/portfolio/orders")] = [(200, {"orders": []}), (200, orders)]
    fill = trader(fake).buy(market("T", YesSet.greater(D(1))), Side.NO, D(5), D("0.31"))
    assert (fill.qty, fill.value, fill.fee) == (D(5), D("1.5500"), D("0.08"))      # valued at the limit: never understated
    assert sum(m == "POST" for m, *_ in fake.seen) == 1


def test_unconfirmable_order_raises(fake):
    fake.script[("POST", "/portfolio/events/orders")] = [("drop", {})]
    fake.script[("GET", "/portfolio/orders")] = [(200, {"orders": []})]
    with pytest.raises(UnknownOutcome):
        trader(fake).buy(market("T", YesSet.greater(D(1))), Side.YES, D(5), D("0.31"))


def test_reads_are_retried_and_refusals_are_not(fake):
    c = Client(fake.env, min_interval=0)
    fake.script[("GET", "/x")] = [(429, {}), (503, {}), ("drop", {}), (200, {"v": 1.25})]
    assert c.get("/x") == {"v": D("1.25")}
    fake.script[("GET", "/y")] = [(400, {"error": {"code": "bad_request", "message": "no"}})]
    with pytest.raises(ApiError):
        c.get("/y")
    assert sum("/y" in p for _, p, *_ in fake.seen) == 1


def test_paper_exchange_trades_only_against_what_is_really_on_offer(fake):
    fake.script[("GET", "/markets/orderbooks")] = [(200, {"orderbooks": [{"ticker": "T", "orderbook_fp": {
        "yes_dollars": [["0.40", "30"]], "no_dollars": [["0.50", "7"], ["0.55", "5"]]}}]})]
    ex, m = PaperExchange(Client(fake.env, min_interval=0), FeeModel()), market("T", YesSet.greater(D(1)))
    assert ex.buy(m, Side.YES, D(10), D("0.50")).value == 5 * D("0.45") + 5 * D("0.50")
    assert ex.held(["T"]) == {"T": D(10)}
    with pytest.raises(ApiError):
        ex.buy(m, Side.YES, D(13), D("0.50"))
    assert ex.sell(m, Side.YES, D(10), D("0.40")).value == D("4.0") and ex.held(["T"]) == {}


def package(close):
    ms = [market("A", YesSet.greater(D(1))), market("B", YesSet.greater(D(2)))]
    legs = (Leg("A", Side.YES, D("0.4"), D(10)), Leg("B", Side.NO, D("0.5"), D(10)))
    g = group(ms)
    return Package(type(g)(g.key, g.label, None, True, g.views, close), legs, Verdict(D(9), D("0.4"), D(10), D(20), "", 1))


def test_journal_totals_and_payouts(tmp_path):
    from kalshi_arb.execute import Fill
    now = datetime(2026, 12, 30, 9, tzinfo=timezone.utc)
    p = package(now + timedelta(hours=1))
    fills = [(p.legs[0], Fill(D(10), D(4), D("0.17"))), (p.legs[1], Fill(D(10), D(5), D("0.18")))]
    j = Journal(str(tmp_path / "j" / "paper.jsonl"))
    j.add(Outcome("locked", "", p, fills, guaranteed=D("0.65")), now)
    j.add(Outcome("rescued", "", p, [], realized=D("-0.40")), now)
    j = Journal(j.path)                                           # survives a restart
    assert j.open_outlay(now) == D("9.35") and j.open_outlay(now + timedelta(hours=4)) == 0
    assert j.lost_today(now) == D("0.40") and j.lost_today(now + timedelta(days=1)) == 0
    assert payout(j.rows[0], {"A": "yes", "B": "no"}) == 20 and payout(j.rows[0], {"A": "no", "B": "no"}) == 10
    assert payout(j.rows[0], {"A": "yes", "B": ""}) is None


def test_live_mode_needs_the_explicit_flag_and_keys(monkeypatch):
    for var in ("KALSHI_KEY_ID", "KALSHI_KEY_FILE"):
        monkeypatch.delenv(var, raising=False)
    with pytest.raises(SystemExit) as e:
        main(["watch", "--mode", "live"])
    assert "real money" in str(e.value)
    with pytest.raises(SystemExit) as e:
        main(["watch", "--mode", "live", "--yes-trade-real-money"])
    assert "KALSHI_KEY_ID" in str(e.value)


def test_maintenance_window():
    at = lambda *a: datetime(*a, tzinfo=timezone.utc)
    assert in_maintenance(at(2026, 12, 31, 8, 0)) and in_maintenance(at(2026, 12, 31, 7, 51)) and in_maintenance(at(2026, 7, 2, 7, 30))
    assert not in_maintenance(at(2026, 12, 31, 7, 45)) and not in_maintenance(at(2026, 12, 31, 10, 6)) and not in_maintenance(at(2026, 12, 30, 8, 0))


class ReplayClient:
    """Serves one settled 5-minute / 15-minute pair whose quotes cross for exactly one minute."""

    def series(self, name):
        from helpers import series
        return series("KXBTC15M").__class__(name, series("KXBTC15M").fee, series("KXBTC15M").terms_url, 2)

    def events(self, name, status, max_events, **kw):
        import copy
        from helpers import fixture
        e = copy.deepcopy(fixture()["open"]["KXBTC15M"])
        m = e["markets"][0]
        m.update(ticker=name, expiration_value="48600.00", result="yes", floor_strike=D("48573.12") if name == "KXBTC15M" else D("48500.00"),
                 open_time="2026-12-30T07:25:00Z", status="finalized")
        e["event_ticker"] = name
        return [e]

    def candlesticks(self, tickers, start, end):
        def row(ts, bid, ask):
            return {"end_period_ts": ts, "yes_bid": {"close_dollars": bid}, "yes_ask": {"close_dollars": ask}}
        bad = start + 120
        return {t: [row(ts, *(("0.80", "0.82") if t == "KXBTC15M" or ts != bad else ("0.50", "0.60"))) for ts in range(start + 60, end + 60, 60)]
                for t in tickers}


def test_replay_finds_a_planted_lock_and_nothing_else():
    r = replay(ReplayClient(), ["KXBTC15M", "KXBTC5M"], 1, now=datetime(2026, 12, 30, 7, 40, tzinfo=timezone.utc), log=lambda s: None)
    assert r.instants == 1 and len(r.strict) == 1
    legs = {(l.ticker, l.side) for l in r.strict[0].package.legs}
    assert legs == {("KXBTC5M", Side.YES), ("KXBTC15M", Side.NO)} and D("0.15") < r.strict[0].edge < D("0.20")


def test_crossed_or_missing_candles_are_ignored():
    ms = [market("A", YesSet.greater(D(1))), market("B", YesSet.greater(D(1)))]
    assert set_quotes(ms, {"A": {60: (D("0.6"), D("0.5"))}}, 60) == 0 and ms[0].yes_asks == ()


assert T0 and Limits     # shared helpers imported for clarity
