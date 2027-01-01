"""Command line: scan, watch, report, replay, check."""
from __future__ import annotations

import argparse
import os
import signal
import sys
import time
import traceback
from dataclasses import replace
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, List, Mapping, Optional, Tuple

from .api import DEMO, PROD, ApiError, Client, Signer, UnknownOutcome
from .engine import Limits, find_packages, nearest_miss
from .execute import Exchange, Executor, KalshiExchange, PaperExchange, RiskLimits
from .fees import FeeModel
from .journal import Journal, JournalError, broken, lock
from .model import Group, Market, Package
from .money import ZERO
from .replay import replay
from .scanner import ASSETS, Scanner, in_maintenance

SHARD = 2                     # exchange shard that lists crypto and commodities
COOL_DOWN = {"locked": 0, "missed": 20, "skipped": 120, "rescued": 900}     # seconds before trying the same legs again


def _series(text: str) -> List[str]:
    names = [a.strip().lower() for a in text.split(",") if a.strip()]
    unknown = [a for a in names if a not in ASSETS]
    if unknown or not names:
        raise SystemExit(f"unknown asset(s) {unknown}; choose from {', '.join(ASSETS)}")
    return [s for a in names for s in ASSETS[a]]


def _signer() -> Signer:
    key_id, path = os.environ.get("KALSHI_KEY_ID"), os.environ.get("KALSHI_KEY_FILE")
    if not key_id or not path:
        raise SystemExit("set KALSHI_KEY_ID and KALSHI_KEY_FILE (path of the private key file) first; see README.md")
    with open(path, "rb") as f:
        return Signer(key_id, f.read())


def _client(mode: str) -> Client:
    if mode == "paper":
        return Client(PROD)
    return Client(DEMO if mode == "demo" else PROD, _signer())


def describe(p: Package) -> str:
    v = p.verdict
    legs = "\n".join(f"      buy {leg.qty:f} {leg.side.value.upper():3s} {leg.ticker}  at ${leg.price:f} or better" for leg in p.legs)
    tail = "" if p.strict else "\n      NOT TRADED, relies on: " + "; ".join(p.group.assumptions)
    return (f"  {p.group.label}\n{legs}\n      cost ${v.cost:f} + fees up to ${v.fee_bound:.4f}; pays at least ${v.worst_payoff:f} "
            f"-> locked profit ${v.worst_profit:.4f} ({v.roi * 100:.2f}%), worst case: {v.worst_case}{tail}")


def cmd_scan(a: argparse.Namespace) -> int:
    client, fees = Client(DEMO if a.demo else PROD), FeeModel()
    scanner = Scanner(client, _series(a.assets), relaxed=True, horizon_hours=a.horizon)
    scanner.refresh()
    limits = Limits(max_legs=a.max_legs, max_outlay=a.max_per_trade)
    found: List[Package] = []
    misses: List[Tuple[float, str, str]] = []
    markets, groups = set(), 0
    for group, table in scanner.sweep():
        markets |= set(table)
        found += find_packages(group, table, fees, limits)
        if group.assumptions:
            continue
        groups += 1
        near = nearest_miss(group, table, fees, a.max_legs)
        if near is not None and near.weight > 0:
            misses.append((float(near.weight), group.label, " + ".join(f"{e.side.value.upper()} {e.ticker}@{e.price:f}" for e in near.edges)))
    strict = [p for p in found if p.strict]
    known = {p.signature for p in strict}
    other = [p for p in found if not p.strict and p.signature not in known]
    unread = f"; {scanner.failures} groups could not be read" if scanner.failures else ""
    print(f"{datetime.now(timezone.utc):%Y-%m-%d %H:%M:%S}Z  checked {len(markets)} markets in {groups} groups{unread}")
    print(f"\nLocked-in profits: {len(strict)}")
    for p in strict:
        print(describe(p))
    print(f"\nWould be locked if an extra assumption held: {len(other)}")
    for p in other[:5]:
        print(describe(p))
    print("\nClosest misses (what one contract of each would LOSE right now, fees included):")
    for cost, label, legs in sorted(misses)[:5]:
        print(f"  {cost * 100:6.2f}c  {label}  {legs}")
    return 0


def _stop_file() -> Optional[str]:
    """A file called STOP in the current folder, whatever its case or extension (Windows likes to add .txt)."""
    return next((os.path.abspath(n) for n in os.listdir(".") if os.path.splitext(n)[0].lower() == "stop"), None)


class Watcher:
    """The trading loop. Every reason to stop is checked again immediately before each trade."""

    def __init__(self, a: argparse.Namespace) -> None:
        self.a = a
        client, self.fees = _client(a.mode), FeeModel()
        path = os.path.join(a.journal, f"{a.mode}.jsonl")
        self._lock = lock(path)
        self.journal = Journal(path)
        self._crash_check()
        self.limits = Limits(max_legs=a.max_legs, max_outlay=a.max_per_trade)
        self.risk = RiskLimits(max_open_outlay=a.max_total, max_rescue_loss=a.max_rescue_loss, max_daily_loss=a.max_daily_loss)
        exchange: Exchange = (PaperExchange(client, self.fees, self.journal.positions()) if a.mode == "paper"
                              else KalshiExchange(client, SHARD))
        self.client = client
        self.scanner = Scanner(client, _series(a.assets), horizon_hours=a.horizon)
        self.executor = Executor(exchange, self.fees, self.limits, self.risk, recheck=self.scanner.recheck)
        self.end = time.monotonic() + a.minutes * 60 if a.minutes else float("inf")
        self.interrupts = 0
        self.halted = ""
        self.quiet_until: Dict[Any, float] = {}
        self.sweeps = self.checks = self.failed = 0

    def _crash_check(self) -> None:
        lost = self.journal.unfinished()
        if not lost:
            return
        if self.a.mode != "paper" and not self.a.account_checked:
            legs = "; ".join(f"{q} {side.upper()} {t}" for r in lost for t, side, _, q in r["legs"])
            raise SystemExit(f"The last run stopped in the middle of a trade. Look in your Kalshi account for: {legs}\n"
                             "Sell anything one-sided by hand, then start again with --account-checked.")
        self.journal.acknowledge()

    def on_signal(self, *_: Any) -> None:
        self.interrupts += 1
        if self.interrupts > 1:
            raise KeyboardInterrupt
        print("\nstopping as soon as the current step is finished (press Ctrl-C again to force)", flush=True)

    def reason_to_stop(self) -> str:
        if self.halted:
            return self.halted
        if self.interrupts:
            return "interrupted"
        if time.monotonic() >= self.end:
            return "time is up"
        stop = _stop_file()
        if stop:
            return f"found {stop}"
        # Each trade may risk only what is left of the limit, so it is never passed; stop once the rest is too small to use.
        if self.journal.lost_today(datetime.now(timezone.utc)) >= self.risk.max_daily_loss * Decimal("0.9"):
            return "daily loss limit reached"
        return ""

    def settle(self) -> None:
        """Book finished markets. One broken promise means the model is wrong somewhere, so stop."""
        def results(tickers: List[str]) -> Mapping[str, str]:
            return {m["ticker"]: m.get("result") or "" for m in self.client.markets(tickers)}
        for row in self.journal.settle(results, datetime.now(timezone.utc)):
            print(f"      settled: made ${Decimal(row['profit']):.4f}, promised at least ${Decimal(row['promised']):.4f}", flush=True)
            if broken(row):
                self.halted = "a settled package paid less than promised, so something about the rules was misread"

    def trade(self, group: Group, table: Mapping[str, Market]) -> None:
        room = self.risk.max_open_outlay - self.journal.open_outlay()
        if room < 1:
            return
        limits = replace(self.limits, max_outlay=min(self.limits.max_outlay, room))
        for p in find_packages(group, table, self.fees, limits, max_packages=3):
            if self.quiet_until.get(p.signature, 0) > time.monotonic():
                continue
            if self.reason_to_stop() or in_maintenance(datetime.now(timezone.utc)):
                return
            print(f"{datetime.now(timezone.utc):%H:%M:%S}Z FOUND\n{describe(p)}", flush=True)
            left = self.risk.max_daily_loss - self.journal.lost_today(datetime.now(timezone.utc))
            key = self.journal.start(p)
            out = self.executor.execute(p, table, self.journal.open_outlay(), rescue_cap=left)
            self.journal.finish(key, out)
            self.quiet_until[p.signature] = time.monotonic() + COOL_DOWN.get(out.status, 0)
            print(f"      => {out.status}: {out.reason}; locked ${out.guaranteed:.4f}, realized ${out.realized:.4f}", flush=True)
            if out.status == "halted":
                self.halted = out.reason
                return

    def run(self) -> int:
        folder = os.path.abspath(".")
        print(f"watching in {self.a.mode.upper()} mode. To stop: press Ctrl-C, or create a file named STOP in {folder}", flush=True)
        previous = signal.signal(signal.SIGINT, self.on_signal)
        problems, last_note, last_settle = 0, time.monotonic(), float("-inf")
        try:
            while not self.reason_to_stop():
                if in_maintenance(datetime.now(timezone.utc)):
                    time.sleep(5)
                    continue
                try:
                    self.scanner.refresh()
                    if time.monotonic() - last_settle > 120:
                        last_settle = time.monotonic()
                        self.settle()
                    seen = 0
                    for group, table in self.scanner.sweep():
                        seen += 1
                        if self.reason_to_stop():
                            break
                        self.trade(group, table)
                    self.checks += seen
                    self.failed += self.scanner.failures
                    self.sweeps += self.scanner.failures == 0
                    problems = 0
                    if not seen:
                        time.sleep(1)       # nothing open or nothing readable: do not spin
                except (ApiError, UnknownOutcome) as e:
                    problems += 1
                    if problems in (1, 10, 100):
                        print(f"{datetime.now(timezone.utc):%H:%M:%S}Z market data problem, retrying: {e}", flush=True)
                    time.sleep(5)
                except Exception:
                    problems += 1
                    traceback.print_exc()
                    if problems >= 5:
                        self.halted = "repeated unexpected errors (see above)"
                    time.sleep(5)
                if time.monotonic() - last_note > 300:
                    last_note = time.monotonic()
                    print(f"{datetime.now(timezone.utc):%H:%M:%S}Z still watching: {self.sweeps} complete sweeps, {self.checks} group "
                          f"checks, {self.failed} failed reads, {len(self.journal.holding())} packages waiting to settle", flush=True)
        finally:
            signal.signal(signal.SIGINT, previous)
        print(f"stopped: {self.reason_to_stop()}. {self.sweeps} complete sweeps, {self.checks} group checks, {self.failed} failed reads.")
        if self.halted:
            print("Check your Kalshi account before starting again.")
        return 2 if self.halted else 0


def cmd_watch(a: argparse.Namespace) -> int:
    if a.mode == "live" and not a.yes_trade_real_money:
        raise SystemExit("live mode spends real money. Add --yes-trade-real-money once paper and demo runs satisfy you.")
    stop = _stop_file()
    if stop:
        raise SystemExit(f"delete {stop} first; that file tells the watcher to stop")
    return Watcher(a).run()


def cmd_report(a: argparse.Namespace) -> int:
    path = os.path.join(a.journal, f"{a.mode}.jsonl")
    if not os.path.exists(path):
        print(f"no {a.mode} trades on record in {os.path.abspath(a.journal)}")
        return 0
    journal, client = Journal(path), Client(DEMO if a.mode == "demo" else PROD)
    rows = {r["id"]: r for r in journal.results()}
    held = [r for r in rows.values() if r["fills"]]
    results = {m["ticker"]: m.get("result") or "" for m in client.markets(sorted({f["ticker"] for r in held for f in r["fills"]}))} if held else {}
    counts: Dict[str, int] = {}
    for r in rows.values():
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    promised = made = spent = ZERO
    settled = failures = 0
    for r in (r for r in held if r["status"] in ("locked", "rescued")):
        if all(results.get(f["ticker"]) in ("yes", "no") for f in r["fills"]):
            profit = sum((Decimal(f["qty"]) for f in r["fills"] if results[f["ticker"]] == f["side"]), ZERO) - Decimal(r["paid"])
            settled, promised, made, spent = settled + 1, promised + Decimal(r["guaranteed"]), made + profit, spent + Decimal(r["paid"])
            failures += profit < Decimal(r["guaranteed"])
    lost = -sum((Decimal(r["realized"]) for r in rows.values()), ZERO)
    print(f"{a.mode}: attempts by result: {counts or 'none yet'}")
    print(f"packages settled: {settled} (${spent:.2f} invested), still waiting: {len(held) - settled}")
    print(f"promised at least ${promised:.4f}, actually made ${made:.4f}; packages that paid less than promised: {failures}")
    print(f"lost selling back half-filled packages: ${lost:.4f}")
    print(f"total: ${made - lost:.4f}")
    for r in rows.values():
        if r["status"] == "halted":
            print(f"HALTED {r['time']}: {r['reason']}")
    return 1 if failures else 0


def cmd_replay(a: argparse.Namespace) -> int:
    for asset in [x.strip() for x in a.assets.split(",")]:
        r = replay(Client(PROD, min_interval=0.9, timeout=30, attempts=40), _series(asset), a.hours,
                   log=(lambda s: print("  " + s, flush=True)) if a.verbose else (lambda s: None))
        strict, relaxed = r.distinct(r.strict), r.distinct(r.relaxed)
        print(f"{asset}: {r.instants} settlement times, {r.group_minutes} checks (one per group and minute). "
              f"Different locks: {len(strict)}, plus {len(relaxed)} that need an extra assumption")
        for hits in strict[:10]:
            best = max(hits, key=lambda h: h.edge)
            print(f"   {datetime.fromtimestamp(best.minute, timezone.utc):%m-%d %H:%M}Z  {float(best.edge) * 100:.2f}c per set for {len(hits)} min: "
                  + " + ".join(f"{leg.side.value.upper()} {leg.ticker}@{leg.price:f}" for leg in best.package.legs))
    return 0


def cmd_check(a: argparse.Namespace) -> int:
    client = _client(a.mode)
    print(f"{a.mode}: crypto/commodities trading open: {client.shard_is_trading(SHARD)}")
    print(f"cash available for these markets: ${client.balance(SHARD)}")
    print(f"open positions: {len(client.positions())}")
    print("key works. If the cash is $0, move money to the 'Crypto & Commodities' exchange index on Kalshi first.")
    return 0


def _money(text: str) -> Decimal:
    try:
        value = Decimal(text.replace("$", "").strip())
    except InvalidOperation:
        value = ZERO
    if not value.is_finite() or value <= 0:
        raise argparse.ArgumentTypeError(f"{text!r} is not an amount above zero, such as 25 or 12.50")
    return value


def _count(text: str) -> int:
    if not text.isdigit() or not 2 <= int(text) <= 8:
        raise argparse.ArgumentTypeError("use a whole number from 2 to 8")
    return int(text)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m kalshi_arb", description="Find (and optionally take) locked-in profits on "
                                     "Kalshi Bitcoin and metals markets. No command places real orders unless you run "
                                     "'watch --mode live --yes-trade-real-money'.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    def add(name: str, fn: Any, text: str, assets: bool = True) -> argparse.ArgumentParser:
        p = sub.add_parser(name, help=text)
        p.set_defaults(fn=fn)
        if assets:
            p.add_argument("--assets", default="btc,gold,silver,copper,platinum,palladium", help="comma-separated")
        return p

    p = add("scan", cmd_scan, "look once and print what is there")
    p.add_argument("--demo", action="store_true")
    p.add_argument("--horizon", type=float, default=30, help="only markets closing within this many hours")
    p.add_argument("--max-legs", type=_count, default=4)
    p.add_argument("--max-per-trade", type=_money, default=Decimal(25))
    p = add("watch", cmd_watch, "keep looking and trade what is found (paper money by default)")
    p.add_argument("--mode", choices=["paper", "demo", "live"], default="paper")
    p.add_argument("--yes-trade-real-money", action="store_true")
    p.add_argument("--account-checked", action="store_true", help="after a crash: you looked at your account and sold any leftovers")
    p.add_argument("--minutes", type=float, default=0, help="stop after this long; 0 = run until stopped")
    p.add_argument("--horizon", type=float, default=30)
    p.add_argument("--max-legs", type=_count, default=4)
    p.add_argument("--max-per-trade", type=_money, default=Decimal(25), help="dollars per package, fees included")
    p.add_argument("--max-total", type=_money, default=Decimal(100), help="dollars tied up at once")
    p.add_argument("--max-rescue-loss", type=_money, default=Decimal(1), help="planned cap on the loss from a half-filled package")
    p.add_argument("--max-daily-loss", type=_money, default=Decimal(3), help="stop for the day after losing this much, for any reason")
    p.add_argument("--journal", default="journal", help="folder for the trade records")
    p = add("report", cmd_report, "compare promised with actual results", assets=False)
    p.add_argument("--mode", choices=["paper", "demo", "live"], default="paper")
    p.add_argument("--journal", default="journal")
    p = add("replay", cmd_replay, "measure how often locks existed in past quotes")
    p.add_argument("--hours", type=int, default=12)
    p.add_argument("--verbose", action="store_true")
    p = add("check", cmd_check, "test your API key and show the usable balance", assets=False)
    p.add_argument("--mode", choices=["demo", "live"], default="demo")
    a = parser.parse_args(argv)
    try:
        return a.fn(a)
    except KeyboardInterrupt:
        print("\nstopped by force. If a trade was in progress, check your Kalshi account.")
        return 130
    except (ApiError, UnknownOutcome, PermissionError, JournalError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
