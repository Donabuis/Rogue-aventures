"""Append-only record of every trade, written so that a crash cannot hide a position.

Row types, one JSON object per line:
  start    written before the first order of a package
  result   what became of it
  settled  what it actually paid once the markets resolved
"""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Callable, Dict, IO, List, Mapping, Optional

from .execute import Outcome
from .model import Package
from .money import ZERO


class JournalError(RuntimeError):
    pass


def lock(path: str) -> IO[str]:
    """Hold an exclusive lock for as long as the returned file stays open. The system drops it if the program dies."""
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    f = open(path + ".lock", "a+")
    try:
        if os.name == "nt":
            import msvcrt
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        raise JournalError("another watcher is already running with this journal; two would ignore each other's limits") from None
    return f


class Journal:
    def __init__(self, path: str, log: Callable[[str], None] = print) -> None:
        self.path = path
        self.rows: List[Dict[str, Any]] = []
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        lines = open(path, encoding="utf-8").read().splitlines() if os.path.exists(path) else []
        for i, line in enumerate(lines):
            if not line.strip():
                continue
            try:
                self.rows.append(json.loads(line))
            except ValueError:
                if i != len(lines) - 1:
                    raise JournalError(f"{path} is damaged at line {i + 1}; repair or move the file before continuing") from None
                log(f"note: the last line of {path} was cut off (power loss?) and is ignored")
                with open(path, "a", encoding="utf-8") as f:
                    f.write("\n")

    def _write(self, row: Dict[str, Any]) -> Dict[str, Any]:
        self.rows.append(row)
        with open(self.path, "a", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")
            f.flush()
            os.fsync(f.fileno())
        return row

    def start(self, p: Package, now: Optional[datetime] = None) -> str:
        key = uuid.uuid4().hex[:12]
        self._write({"type": "start", "id": key, "time": _stamp(now),
                     "legs": [[leg.ticker, leg.side.value, str(leg.price), str(leg.qty)] for leg in p.legs]})
        return key

    def finish(self, key: str, o: Outcome, now: Optional[datetime] = None) -> Dict[str, Any]:
        fills = [{"ticker": leg.ticker, "side": leg.side.value, "qty": str(f.qty), "value": str(f.value), "fee": str(f.fee)}
                 for leg, f in o.fills]
        return self._write({
            "type": "result", "id": key, "time": _stamp(now), "status": o.status, "reason": o.reason,
            "group": o.package.group.label, "close": o.package.group.close_time.isoformat(),
            "legs": [[leg.ticker, leg.side.value, str(leg.price), str(leg.qty)] for leg in o.package.legs],
            "fills": fills, "paid": str(sum((f.value + f.fee for _, f in o.fills), ZERO)),
            "guaranteed": str(o.guaranteed), "realized": str(o.realized), "rescue_estimate": str(o.estimated_rescue)})

    def results(self) -> List[Dict[str, Any]]:
        return [r for r in self.rows if r["type"] == "result"]

    def unfinished(self) -> List[Dict[str, Any]]:
        """Packages that were started but never reported back: the program died in the middle."""
        over = {r["id"] for r in self.rows if r["type"] != "start"}
        return [r for r in self.rows if r["type"] == "start" and r["id"] not in over]

    def acknowledge(self, now: Optional[datetime] = None) -> None:
        for r in self.unfinished():
            self._write({"type": "checked", "id": r["id"], "time": _stamp(now)})

    def settled(self) -> Dict[str, Dict[str, Any]]:
        return {r["id"]: r for r in self.rows if r["type"] == "settled"}

    def holding(self) -> List[Dict[str, Any]]:
        """Packages that hold contracts and have not been paid out yet."""
        over = self.settled()
        return [r for r in self.results() if r["fills"] and r["id"] not in over]

    def positions(self) -> Dict[str, Decimal]:
        out: Dict[str, Decimal] = {}
        for r in self.holding():
            for f in r["fills"]:
                out[f["ticker"]] = out.get(f["ticker"], ZERO) + Decimal(f["qty"])
        return out

    def open_outlay(self) -> Decimal:
        return sum((Decimal(r["paid"]) for r in self.holding()), ZERO)

    def lost_today(self, now: datetime) -> Decimal:
        """Losses of any kind booked today (UTC): rescues, positions left one-sided, and packages that paid too little."""
        loss = ZERO
        for r in self.rows:
            if datetime.fromisoformat(r["time"]).date() != now.date():
                continue
            if r["type"] == "result":
                loss -= min(ZERO, Decimal(r["realized"]) + min(ZERO, Decimal(r["guaranteed"])))
            elif r["type"] == "settled":
                loss -= min(ZERO, Decimal(r["profit"]) - min(ZERO, Decimal(r["promised"])))
        return loss

    def settle(self, results: Callable[[List[str]], Mapping[str, str]], now: datetime) -> List[Dict[str, Any]]:
        """Book the real outcome of every package whose markets have resolved. Returns the newly settled rows."""
        due = [r for r in self.holding() if datetime.fromisoformat(r["close"]) + timedelta(minutes=2) < now]
        if not due:
            return []
        outcome = results(sorted({f["ticker"] for r in due for f in r["fills"]}))
        out = []
        for r in due:
            if all(outcome.get(f["ticker"]) in ("yes", "no") for f in r["fills"]):
                paid = Decimal(r["paid"])
                payout = sum((Decimal(f["qty"]) for f in r["fills"] if outcome[f["ticker"]] == f["side"]), ZERO)
                out.append(self._write({"type": "settled", "id": r["id"], "time": _stamp(now), "payout": str(payout),
                                        "profit": str(payout - paid), "promised": r["guaranteed"]}))
        return out


def broken(row: Mapping[str, Any]) -> bool:
    """A settled package that made less than was promised: the model is wrong about something."""
    return Decimal(row["profit"]) < Decimal(row["promised"])


def _stamp(now: Optional[datetime]) -> str:
    return (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
