"""Append-only record of every attempt, and the running totals the risk limits need."""
from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional

from .execute import Outcome
from .money import ZERO
from .model import Side


class Journal:
    def __init__(self, path: str) -> None:
        self.path, self.rows = path, []  # type: str, List[Dict[str, Any]]
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        if os.path.exists(path):
            with open(path) as f:
                self.rows = [json.loads(line) for line in f if line.strip()]

    def add(self, o: Outcome, now: Optional[datetime] = None) -> Dict[str, Any]:
        fills = [{"ticker": leg.ticker, "side": leg.side.value, "qty": str(f.qty), "value": str(f.value), "fee": str(f.fee)}
                 for leg, f in o.fills]
        row = {"time": (now or datetime.now(timezone.utc)).isoformat(timespec="seconds"), "status": o.status, "reason": o.reason,
               "group": o.package.group.label, "close": o.package.group.close_time.isoformat(),
               "legs": [[leg.ticker, leg.side.value, str(leg.price), str(leg.qty)] for leg in o.package.legs],
               "fills": fills, "paid": str(sum((f.value + f.fee for _, f in o.fills), ZERO)),
               "guaranteed": str(o.guaranteed), "realized": str(o.realized), "rescue_estimate": str(o.estimated_rescue)}
        self.rows.append(row)
        with open(self.path, "a") as f:
            f.write(json.dumps(row) + "\n")
        return row

    def holding(self) -> List[Dict[str, Any]]:
        return [r for r in self.rows if r["fills"]]

    def open_outlay(self, now: datetime) -> Decimal:
        """Money in packages that have probably not been paid out yet."""
        return sum((Decimal(r["paid"]) for r in self.holding()
                    if datetime.fromisoformat(r["close"]) + timedelta(hours=2) > now), ZERO)

    def lost_today(self, now: datetime) -> Decimal:
        today = [r for r in self.rows if datetime.fromisoformat(r["time"]).date() == now.date()]
        return -sum((min(ZERO, Decimal(r["realized"])) + min(ZERO, Decimal(r["guaranteed"])) for r in today), ZERO)


def payout(row: Dict[str, Any], results: Dict[str, str]) -> Optional[Decimal]:
    """What a held package actually paid, or None while any leg is undecided."""
    total = ZERO
    for f in row["fills"]:
        result = results.get(f["ticker"])
        if result not in (Side.YES.value, Side.NO.value):
            return None
        if result == f["side"]:
            total += Decimal(f["qty"])
    return total
