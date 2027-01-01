"""Command line: scan, watch, report, replay, check."""
from __future__ import annotations

import argparse
import os
import sys
import time
from datetime import datetime, timezone
from decimal import Decimal
from typing import Dict, List, Optional

from .api import DEMO, PROD, ApiError, Client, Signer, UnknownOutcome
from .engine import Limits, find_packages, nearest_miss
from .execute import Exchange, Executor, KalshiExchange, PaperExchange, RiskLimits
from .fees import FeeModel
from .journal import Journal, payout
from .model import Package
from .replay import replay
from .scanner import ASSETS, Scanner, in_maintenance

SHARD = 2                     # exchange shard that lists crypto and commodities
STOP_FILE = "STOP"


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
    found, misses, markets, groups = [], [], set(), 0
    for group, table in scanner.sweep():
        groups += 0 if group.assumptions else 1
        markets |= set(table)
        found += find_packages(group, table, fees, limits)
        if not group.assumptions:
            near = nearest_miss(group, table, fees, a.max_legs)
            if near is not None:
                misses.append((float(near.weight), group.label, [f"{e.side.value.upper()} {e.ticker}@{e.price:f}" for e in near.edges]))
    strict = [p for p in found if p.strict]
    known = {p.signature for p in strict}
    other = [p for p in found if not p.strict and p.signature not in known]
    print(f"{datetime.now(timezone.utc):%Y-%m-%d %H:%M:%S}Z  checked {len(markets)} markets in {groups} groups")
    print(f"\nLocked-in profits: {len(strict)}")
    for p in strict:
        print(describe(p))
    print(f"\nWould be locked if an extra assumption held: {len(other)}")
    for p in other[:5]:
        print(describe(p))
    print("\nClosest misses (what each $1-payout set would LOSE right now, fees included):")
    for cost, label, legs in sorted(misses)[:5]:
        print(f"  {cost * 100:6.2f}c  {label}  {' + '.join(legs)}")
    return 0


def cmd_watch(a: argparse.Namespace) -> int:
    if a.mode == "live" and not a.yes_trade_real_money:
        raise SystemExit("live mode spends real money. Add --yes-trade-real-money once paper and demo runs satisfy you.")
    client, fees = _client(a.mode), FeeModel()
    limits = Limits(max_legs=a.max_legs, max_outlay=a.max_per_trade)
    risk = RiskLimits(max_open_outlay=a.max_total, max_rescue_loss=a.max_rescue_loss, max_daily_loss=a.max_daily_loss)
    exchange: Exchange = PaperExchange(client, fees) if a.mode == "paper" else KalshiExchange(client, SHARD)
    journal = Journal(os.path.join(a.journal, f"{a.mode}.jsonl"))
    scanner, executor = Scanner(client, _series(a.assets), horizon_hours=a.horizon), Executor(exchange, fees, limits, risk)
    end = time.monotonic() + a.minutes * 60 if a.minutes else float("inf")
    sweeps = checks = 0
    last = time.monotonic()
    print(f"watching in {a.mode.upper()} mode; create a file named {STOP_FILE} or press Ctrl-C to stop", flush=True)
    while time.monotonic() < end and not os.path.exists(STOP_FILE):
        now = datetime.now(timezone.utc)
        if journal.lost_today(now) >= risk.max_daily_loss:
            print("daily loss limit reached, stopping")
            return 3
        try:
            if in_maintenance(now):
                time.sleep(30)
                continue
            scanner.refresh()
            for group, table in scanner.sweep():
                checks += 1
                for p in find_packages(group, table, fees, limits, max_packages=1):
                    print(f"{datetime.now(timezone.utc):%H:%M:%S}Z FOUND\n{describe(p)}", flush=True)
                    out = executor.execute(p, table, journal.open_outlay(now))
                    if out.status != "skipped":
                        journal.add(out)
                    print(f"      => {out.status}: {out.reason}; locked ${out.guaranteed:.4f}, realized ${out.realized:.4f}", flush=True)
                    if out.status == "halted":
                        print("STOPPED. Check your Kalshi account before starting again.")
                        return 2
        except (ApiError, UnknownOutcome) as e:
            print(f"{now:%H:%M:%S}Z market data problem, retrying: {e}", flush=True)
            time.sleep(5)
        sweeps += 1
        if time.monotonic() - last > 300:
            last = time.monotonic()
            print(f"{datetime.now(timezone.utc):%H:%M:%S}Z still watching: {sweeps} sweeps, {checks} group checks, "
                  f"{len(journal.holding())} packages held in total", flush=True)
    print(f"stopped after {sweeps} sweeps and {checks} group checks; {len(journal.rows)} attempts on record")
    return 0


def cmd_report(a: argparse.Namespace) -> int:
    journal = Journal(os.path.join(a.journal, f"{a.mode}.jsonl"))
    client = Client(DEMO if a.mode == "demo" else PROD)
    tickers = sorted({f["ticker"] for r in journal.holding() for f in r["fills"]})
    results: Dict[str, str] = {}
    for i in range(0, len(tickers), 100):
        page = client.get("/markets", {"tickers": ",".join(tickers[i:i + 100]), "limit": 1000})
        results.update({m["ticker"]: m.get("result") or "" for m in page.get("markets") or []})
    counts: Dict[str, int] = {}
    settled = promised = actual = Decimal(0)
    broken = 0
    for r in journal.rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
        paid = payout(r, results) if r["fills"] else None
        if paid is not None:
            settled += 1
            profit = paid - Decimal(r["paid"])
            promised, actual = promised + Decimal(r["guaranteed"]), actual + profit
            broken += profit < Decimal(r["guaranteed"])
    print(f"{a.mode}: attempts by result {counts or 'none yet'}")
    print(f"settled packages {settled}; promised at least ${promised:.4f}, actually made ${actual:.4f}; broken promises: {broken}")
    print(f"lost on half-filled packages: ${-sum((min(Decimal(0), Decimal(r['realized'])) for r in journal.rows), Decimal(0)):.4f}")
    return 1 if broken else 0


def cmd_replay(a: argparse.Namespace) -> int:
    for asset in [x.strip() for x in a.assets.split(",")]:
        r = replay(Client(PROD), _series(asset), a.hours, log=lambda s: print("  " + s, flush=True) if a.verbose else None)
        print(f"{asset}: {r.instants} settlement times, {r.group_minutes} group-minutes; locks: {len(r.strict)} "
              f"(+{len(r.relaxed)} needing an assumption)")
        for h in sorted(r.strict, key=lambda h: -h.edge)[:5]:
            print(f"   {datetime.fromtimestamp(h.minute, timezone.utc):%m-%d %H:%M}Z  {float(h.edge) * 100:.2f}c per $1: "
                  + " + ".join(f"{leg.side.value.upper()} {leg.ticker}@{leg.price:f}" for leg in h.package.legs))
    return 0


def cmd_check(a: argparse.Namespace) -> int:
    client = _client(a.mode)
    print(f"{a.mode}: crypto/commodities trading open: {client.shard_is_trading(SHARD)}")
    print(f"cash available for these markets: ${client.balance(SHARD)}")
    print(f"open positions: {len(client.positions())}")
    print("key works. If the cash is $0, move money to the 'Crypto & Commodities' exchange index on Kalshi first.")
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m kalshi_arb", description="Find (and optionally take) locked-in profits on "
                                     "Kalshi Bitcoin and metals markets. No command places real orders unless you run "
                                     "'watch --mode live --yes-trade-real-money'.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    def add(name: str, fn, text: str) -> argparse.ArgumentParser:
        p = sub.add_parser(name, help=text)
        p.set_defaults(fn=fn)
        p.add_argument("--assets", default="btc,gold,silver,copper,platinum,palladium", help="comma-separated")
        return p

    p = add("scan", cmd_scan, "look once and print what is there")
    p.add_argument("--demo", action="store_true")
    p.add_argument("--horizon", type=float, default=30, help="only markets closing within this many hours")
    p.add_argument("--max-legs", type=int, default=3)
    p.add_argument("--max-per-trade", type=Decimal, default=Decimal(25))
    p = add("watch", cmd_watch, "keep looking and trade what is found (paper money by default)")
    p.add_argument("--mode", choices=["paper", "demo", "live"], default="paper")
    p.add_argument("--yes-trade-real-money", action="store_true")
    p.add_argument("--minutes", type=float, default=0, help="stop after this long; 0 = run until stopped")
    p.add_argument("--horizon", type=float, default=30)
    p.add_argument("--max-legs", type=int, default=3)
    p.add_argument("--max-per-trade", type=Decimal, default=Decimal(25), help="dollars per package, fees included")
    p.add_argument("--max-total", type=Decimal, default=Decimal(100), help="dollars tied up at once")
    p.add_argument("--max-rescue-loss", type=Decimal, default=Decimal(1), help="largest acceptable loss on a half-filled package")
    p.add_argument("--max-daily-loss", type=Decimal, default=Decimal(3))
    p.add_argument("--journal", default="journal")
    p = add("report", cmd_report, "compare promised with actual results")
    p.add_argument("--mode", choices=["paper", "demo", "live"], default="paper")
    p.add_argument("--journal", default="journal")
    p = add("replay", cmd_replay, "measure how often locks existed in past quotes")
    p.add_argument("--hours", type=int, default=12)
    p.add_argument("--verbose", action="store_true")
    p = add("check", cmd_check, "test your API key and show the usable balance")
    p.add_argument("--mode", choices=["demo", "live"], default="demo")
    a = parser.parse_args(argv)
    try:
        return a.fn(a)
    except KeyboardInterrupt:
        print("\nstopped")
        return 130
    except (ApiError, UnknownOutcome, PermissionError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
