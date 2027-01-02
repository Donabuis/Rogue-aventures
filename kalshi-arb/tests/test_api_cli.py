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
from kalshi_arb.execute import Fill, KalshiExchange, Outcome, PaperExchange
from kalshi_arb.fees import FeeModel
from kalshi_arb.journal import Journal, JournalError, broken, lock
from kalshi_arb.model import Leg, Package, Side, Verdict
from kalshi_arb.replay import replay, set_quotes
from kalshi_arb.scanner import in_maintenance


def pem(key):
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())


class Fake:
    """Programmable server. `script` maps (method, path) to a list of (status, body) replies; 'drop' closes the socket."""

    def __init__(self):
        fake = self
        self.script, self.seen, self.raw, self.headers = {}, [], {}, {}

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
                data = fake.raw.pop(path, None) or json.dumps(out).encode()
                self.send_response(status)
                for k, v in fake.headers.get(path, {}).items():
                    self.send_header(k, v)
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


@pytest.mark.parametrize("lost", [("drop", {}), (503, {"error": {"code": "service_unavailable"}}), (409, {"error": {"code": "order_in_progress"}}),
                                  (409, {"error": {"code": "order_already_exists"}}), (201, {"order_id": "no counts"}), (201, [])])
def test_lost_reply_is_looked_up_and_never_resent(fake, lost):
    fake.script[("POST", "/portfolio/events/orders")] = [lost]

    def orders(query, _):
        cid = json.loads(fake.seen[0][3])["client_order_id"]
        return {"orders": [{"client_order_id": cid, "status": "executed", "fill_count_fp": "5.00", "taker_fees_dollars": "0.08"}]}
    fake.script[("GET", "/portfolio/orders")] = [(200, {"orders": []}), (200, orders)]
    fill = trader(fake).buy(market("T", YesSet.greater(D(1))), Side.NO, D(5), D("0.31"))
    assert (fill.qty, fill.value, fill.fee) == (D(5), D("1.5500"), D("0.08"))      # valued at the limit: never understated
    assert sum(m == "POST" for m, *_ in fake.seen) == 1


def positions(*rows):
    return {"market_positions": [{"ticker": t, "position_fp": q} for t, q in rows], "cursor": ""}


def test_lost_order_that_shows_up_only_as_a_position(fake):
    fake.script[("POST", "/portfolio/events/orders")] = [("drop", {})]
    fake.script[("GET", "/portfolio/orders")] = [(200, {"orders": []})]
    fake.script[("GET", "/portfolio/positions")] = [(200, positions()), (200, positions(("T", "-5.00")))]
    fill = trader(fake).buy(market("T", YesSet.greater(D(1))), Side.NO, D(5), D("0.31"))
    assert fill.qty == 5 and fill.value == D("1.55") and fill.fee > 0 and fill.estimated


def test_lost_sale_is_worked_out_from_what_is_left(fake):
    fake.script[("POST", "/portfolio/events/orders")] = [("drop", {})]
    fake.script[("GET", "/portfolio/orders")] = [(200, {"orders": []})]
    fake.script[("GET", "/portfolio/positions")] = [(200, positions(("T", "2.00")))]
    assert trader(fake).sell(market("T", YesSet.greater(D(1))), Side.YES, D(5), D("0.31")).qty == 3


def test_order_that_never_appears_anywhere_was_not_placed(fake):
    fake.script[("POST", "/portfolio/events/orders")] = [("drop", {})]
    fake.script[("GET", "/portfolio/orders")] = [(200, {"orders": []})]
    fake.script[("GET", "/portfolio/positions")] = [(200, positions())]
    assert trader(fake).buy(market("T", YesSet.greater(D(1))), Side.YES, D(5), D("0.31")).qty == 0


def test_order_is_unconfirmed_only_if_the_account_cannot_be_read(fake):
    fake.script[("POST", "/portfolio/events/orders")] = [("drop", {})]
    fake.script[("GET", "/portfolio/orders")] = [(401, {"error": {"code": "unauthorized"}})]
    with pytest.raises(UnknownOutcome):
        trader(fake).buy(market("T", YesSet.greater(D(1))), Side.YES, D(5), D("0.31"))


def test_cash_check_reads_only_the_primary_account_on_the_right_shard(fake):
    fake.script[("GET", "/portfolio/balance")] = [(200, {"balance_dollars": "12.3400"})]
    assert trader(fake).cash() == D("12.34")
    assert parse_qs(urlsplit(fake.seen[0][1]).query) == {"exchange_index": ["2"], "subaccount": ["0"]}


def test_reads_are_retried_and_refusals_are_not(fake):
    c = Client(fake.env, min_interval=0)
    fake.script[("GET", "/x")] = [(429, {}), (503, {}), ("drop", {}), (200, {"v": 1.25})]
    assert c.get("/x") == {"v": D("1.25")}
    fake.script[("GET", "/html")] = [(200, None), (200, {"ok": True})]
    fake.raw["/html"] = b"<html>busy</html>"
    assert c.get("/html") == {"ok": True}
    fake.headers["/dated"] = {"Retry-After": "Fri, 01 Jan 2027 23:00:00 GMT"}
    fake.script[("GET", "/dated")] = [(503, {}), (200, {"ok": True})]
    assert c.get("/dated") == {"ok": True}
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


NOW = datetime(2026, 12, 30, 9, tzinfo=timezone.utc)


def bought(p):
    return [(p.legs[0], Fill(D(10), D(4), D("0.17"))), (p.legs[1], Fill(D(10), D(5), D("0.18")))]


def test_journal_follows_a_package_from_start_to_settlement(tmp_path):
    p, path = package(NOW + timedelta(hours=1)), str(tmp_path / "j" / "paper.jsonl")
    j = Journal(path)
    j.finish(j.start(p, NOW), Outcome("locked", "", p, bought(p), guaranteed=D("0.65")), NOW)
    j.finish(j.start(p, NOW), Outcome("rescued", "", p, [], realized=D("-0.40")), NOW)
    j = Journal(path)                                                        # survives a restart
    assert j.open_outlay() == D("9.35") and j.positions() == {"A": 10, "B": 10} and j.lost_today(NOW) == D("0.40")
    assert j.settle(lambda t: {"A": "yes", "B": "yes"}, NOW) == []           # markets still open
    later = NOW + timedelta(hours=2)
    assert j.settle(lambda t: {"A": "yes", "B": ""}, later) == []            # one still undecided
    (row,) = j.settle(lambda t: {"A": "no", "B": "no"}, later)
    assert D(row["profit"]) == D("0.65") and not broken(row)
    assert j.open_outlay() == 0 and j.positions() == {} and j.lost_today(later) == D("0.40")


def test_a_lock_that_pays_too_little_counts_as_a_loss_and_is_flagged(tmp_path):
    p, j = package(NOW + timedelta(hours=1)), Journal(str(tmp_path / "x.jsonl"))
    j.finish(j.start(p, NOW), Outcome("locked", "", p, bought(p), guaranteed=D("0.65")), NOW)
    (row,) = j.settle(lambda t: {"A": "no", "B": "yes"}, NOW + timedelta(hours=2))
    assert broken(row) and j.lost_today(NOW) == D("9.35") and j.lost_today(NOW + timedelta(days=1)) == 0


def test_a_one_sided_position_counts_as_lost_until_it_settles(tmp_path):
    p, j = package(NOW + timedelta(hours=1)), Journal(str(tmp_path / "x.jsonl"))
    j.finish(j.start(p, NOW), Outcome("halted", "HOLDING", p, bought(p)[:1], guaranteed=D("-4.17")), NOW)
    assert j.lost_today(NOW) == D("4.17")
    (row,) = j.settle(lambda t: {"A": "no"}, NOW + timedelta(hours=2))
    assert j.lost_today(NOW) == D("4.17") and not broken(row)                # not counted twice


def test_journal_damage(tmp_path):
    p, path = package(NOW), str(tmp_path / "x.jsonl")
    Journal(path).start(p, NOW)
    with open(path, "a") as f:
        f.write('{"type": "resu')
    said = []
    j = Journal(path, log=said.append)
    assert len(j.rows) == 1 and "cut off" in said[0] and len(j.unfinished()) == 1
    j.acknowledge()
    with pytest.raises(JournalError, match="damaged at line 2"):
        Journal(path)


def test_two_watchers_cannot_share_a_journal(tmp_path):
    first = lock(str(tmp_path / "live.jsonl"))
    with pytest.raises(JournalError):
        lock(str(tmp_path / "live.jsonl"))
    first.close()
    lock(str(tmp_path / "live.jsonl")).close()


class FeedClient:
    """Just enough of Client for the real Scanner. Names in `down` cannot be read."""

    def __init__(self, names):
        from helpers import fixture, series
        self.data, self.infos = fixture()["open"], {n: series(n) for n in names}
        self.down, self.changes, self.books_read = set(), [], 0

    def series(self, name):
        if name not in self.infos:
            raise ApiError(404, "not_found", name)
        return self.infos[name]

    def scheduled_fee_changes(self, names):
        return self.changes

    def events(self, name, status, **kw):
        if name in self.down:
            raise ApiError(429, "too_many_requests", "")
        e = json.loads(json.dumps(self.data[name], default=str))
        for m in e["markets"]:
            stamp = (datetime.now(timezone.utc) + timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
            local = stamp - timedelta(hours=5)
            when, day = f"{local:%I %p} EST".lstrip("0"), f"{local:%b} {local.day}, {local.year}"
            m["rules_primary"] = m["rules_primary"].replace("3 AM EST", when).replace("Dec 30, 2026", day)
            m["close_time"] = f"{stamp:%Y-%m-%dT%H:%M:%SZ}"
        return [e]

    def orderbooks(self, tickers):
        self.books_read += 1
        return {}


def scanner(client, names, said):
    from kalshi_arb.scanner import Scanner
    return Scanner(client, names, log=said.append)


def test_scanner_keeps_watching_prices_when_a_list_cannot_be_read():
    c, said = FeedClient(["KXBTC", "KXBTCD"]), []
    s = scanner(c, ["KXBTC", "KXBTCD", "KXGONE"], said)
    assert "KXGONE" in said[0]                                   # a series Kalshi dropped is skipped, not fatal
    s.refresh()
    assert len(list(s.sweep())) == 1 and c.books_read == 1
    c.down = {"KXBTC", "KXBTCD"}
    s._due = dict.fromkeys(s._due, float("-inf"))
    s.refresh()
    assert len(list(s.sweep())) == 1 and c.books_read == 2
    empty = scanner(c, ["KXBTC"], said)
    with pytest.raises(ApiError):
        empty.refresh()                                          # nothing known at all: say so


def test_scanner_stays_out_while_a_fee_change_is_pending_and_learns_the_new_fee():
    from dataclasses import replace
    c, said = FeedClient(["KXBTC", "KXBTCD"]), []
    s = scanner(c, ["KXBTC", "KXBTCD"], said)
    c.changes = [{"series_ticker": "KXBTC", "scheduled_ts": "2027-01-02T00:00:00Z"}]
    s.refresh()
    assert s.by_series["KXBTC"] == [] and s.by_series["KXBTCD"] and any("not trading KXBTC" in x for x in said)
    c.changes, s._fees_due = [], float("-inf")
    c.infos["KXBTC"] = replace(c.infos["KXBTC"], fee=replace(c.infos["KXBTC"].fee, multiplier=D(2)))
    s.refresh()
    assert {m.fee.multiplier for m in s.by_series["KXBTC"]} == {D(2)}


def test_scanner_reports_markets_it_no_longer_understands():
    c, said = FeedClient(["KXBTC"]), []
    c.data["KXBTC"]["markets"][0]["rules_secondary"] += " New sentence."
    scanner(c, ["KXBTC"], said).refresh()
    assert any("KXBTC: ignoring 1 markets" in x for x in said)


class StubScanner:
    """Offers the same crossed pair in `groups` different groups on every sweep."""
    groups = 1

    def __init__(self, client, series, **kw):
        self.failures = 0

    def refresh(self):
        pass

    def recheck(self, tickers):
        return {t: self.tables[t] for t in tickers}

    def sweep(self):
        from kalshi_arb.feed import apply_orderbook
        from test_execute import book
        self.tables = {}
        for i in range(self.groups):
            ms = [market(f"LOW{i}", YesSet.greater(D(100))), market(f"HIGH{i}", YesSet.greater(D(200)))]
            for m, b in zip(ms, (book("0.38", "0.40", ask_size=60), book("0.50", "0.52"))):
                apply_orderbook(m, b)
                m.close_time = datetime.now(timezone.utc) + timedelta(hours=1)
            self.tables.update({m.ticker: m for m in ms})
            g = group(ms)
            yield type(g)(f"g{i}", g.label, None, True, g.views, ms[0].close_time), {m.ticker: m for m in ms}


@pytest.fixture
def desk(monkeypatch, tmp_path):
    """The real watch command with a stub market feed and a simulated exchange in place of paper trading."""
    from test_execute import SimExchange, book
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("kalshi_arb.cli.Scanner", StubScanner)
    monkeypatch.setattr("kalshi_arb.cli.in_maintenance", lambda now: False)
    monkeypatch.setattr("kalshi_arb.cli.time.sleep", lambda s: None)
    monkeypatch.setattr("kalshi_arb.execute.time.sleep", lambda s: None)
    state = type("Desk", (), {})()
    state.exchange = SimExchange({f"{n}{i}": b for i in range(12) for n, b in (("LOW", book("0.38", "0.40", ask_size=60)), ("HIGH", book("0.50", "0.52")))})
    monkeypatch.setattr("kalshi_arb.cli.PaperExchange", lambda *a: state.exchange)
    monkeypatch.setattr(StubScanner, "groups", 12)
    return state


def spoil_second_legs(ex):
    original = ex.buy

    def buy(m, side, qty, limit):
        if m.ticker.startswith("HIGH"):
            ex.state[m.ticker]["yes_dollars"] = [["0.20", "500"]]
        return original(m, side, qty, limit)
    ex.buy = buy


def test_daily_loss_limit_holds_within_a_single_sweep(desk, capsys):
    spoil_second_legs(desk.exchange)
    start = desk.exchange.money
    assert main(["watch", "--minutes", "1"]) == 0
    assert "daily loss limit reached" in capsys.readouterr().out
    assert D(-3) <= desk.exchange.money - start < D("-1.5")


def test_stop_file_is_honoured_before_the_next_trade(desk, capsys, tmp_path):
    original = desk.exchange.buy

    def buy(m, *a):
        (tmp_path / "Stop.txt").write_text("")
        return original(m, *a)
    desk.exchange.buy = buy
    assert main(["watch", "--minutes", "1"]) == 0
    assert "Stop.txt" in capsys.readouterr().out and len(Journal("journal/paper.jsonl").results()) == 1
    with pytest.raises(SystemExit, match="delete .*Stop.txt first"):
        main(["watch"])


def test_ctrl_c_between_two_legs_still_finishes_the_package(desk, capsys):
    import os
    import signal
    original, hit = desk.exchange.buy, []

    def buy(m, *a):
        if m.ticker.startswith("HIGH") and not hit:
            hit.append(1)
            os.kill(os.getpid(), signal.SIGINT)
        return original(m, *a)
    desk.exchange.buy = buy
    assert main(["watch"]) == 0
    (row,) = Journal("journal/paper.jsonl").results()
    assert row["status"] == "locked" and "interrupted" in capsys.readouterr().out


def test_money_limit_covers_everything_open(desk):
    main(["watch", "--minutes", "0.02", "--max-total", "60"])
    j = Journal("journal/paper.jsonl")
    assert D(50) < j.open_outlay() <= 60


def test_restart_after_a_crash_in_mid_trade_needs_a_look_at_the_account(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "key.pem").write_bytes(pem(RSA_KEY))
    monkeypatch.setenv("KALSHI_KEY_ID", "k")
    monkeypatch.setenv("KALSHI_KEY_FILE", "key.pem")
    monkeypatch.setattr("kalshi_arb.cli.Scanner", StubScanner)
    monkeypatch.setattr(StubScanner, "groups", 0)
    Journal("journal/live.jsonl").start(package(NOW), NOW)
    args = ["watch", "--mode", "live", "--yes-trade-real-money", "--minutes", "0.0001"]
    with pytest.raises(SystemExit, match="10 YES A; 10 NO B"):
        main(args)
    assert main(args + ["--account-checked"]) == 0
    assert main(args) == 0


@pytest.mark.parametrize("args", [["--max-per-trade", "0"], ["--max-per-trade", "nan"], ["--max-per-trade", "25,50"], ["--max-daily-loss", "-1"],
                                  ["--max-legs", "0"]])
def test_bad_limits_are_explained(args, capsys):
    with pytest.raises(SystemExit):
        main(["watch", *args])
    assert "amount above zero" in capsys.readouterr().err or args[0] == "--max-legs"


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
    assert r.instants == 1 and r.strict == [] and len(r.relaxed) == 1        # this pair needs complete index data
    legs = {(l.ticker, l.side) for l in r.relaxed[0].package.legs}
    assert legs == {("KXBTC5M", Side.YES), ("KXBTC15M", Side.NO)} and D("0.15") < r.relaxed[0].edge < D("0.20")


@pytest.mark.parametrize("value", ["", None, "Above $48,700", "NaN"])
def test_replay_copes_with_settlement_values_that_are_not_numbers(value):
    class Odd(ReplayClient):
        def events(self, *a, **kw):
            (e,) = super().events(*a, **kw)
            e["markets"][0]["expiration_value"] = value
            return [e]
    r = replay(Odd(), ["KXBTC15M", "KXBTC5M"], 1, now=datetime(2026, 12, 30, 7, 40, tzinfo=timezone.utc), log=lambda s: None)
    assert len(r.relaxed) == 1


def test_replay_counts_a_lasting_lock_once():
    from kalshi_arb.replay import Hit, ReplayResult
    strict, other = package(NOW), package(NOW)
    relaxed = Package(type(strict.group)("r", strict.group.label, None, True, strict.group.views, NOW, ("x",)), strict.legs, strict.verdict)
    only = Package(relaxed.group, strict.legs[:1], strict.verdict)
    r = ReplayResult(strict=[Hit(60, strict.group, strict), Hit(120, strict.group, other)],
                     relaxed=[Hit(60, relaxed.group, relaxed), Hit(60, only.group, only)])
    assert [len(h) for h in r.distinct(r.strict)] == [2] and [h[0].package for h in r.distinct(r.relaxed)] == [only]


def test_crossed_or_missing_candles_are_ignored():
    ms = [market("A", YesSet.greater(D(1))), market("B", YesSet.greater(D(1)))]
    assert set_quotes(ms, {"A": {60: (D("0.6"), D("0.5"))}}, 60) == 0 and ms[0].yes_asks == ()


assert T0 and Limits     # shared helpers imported for clarity
