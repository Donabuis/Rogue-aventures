"""Trading-fee bounds. Overstating a fee only skips a trade; understating one can turn a lock into a loss.

Where the numbers come from
  * Rate: Kalshi's "Fee Rounding" page works an example (buy, revenue -$0.055, model fee $0.00363825) that
    0.07 x contracts x P x (1 - P) reproduces exactly. The official fee-schedule PDF is not readable by
    automated clients, so check it in a browser before trading real money.
  * Rounding: same page. Each fill pays ceil(model fee, $0.000001) plus whatever re-aligns the balance to the
    member's grid q ($0.0001 for direct members); overpayment accumulates per order and is rebated in steps of q.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from fractions import Fraction

from .model import FeeSpec
from .money import MICRO, ONE, ZERO, ceil_to, is_multiple

QUADRATIC_TAKER_TYPES = frozenset({"quadratic", "quadratic_with_maker_fees", "quadratic_with_combo_maker_fees"})
SMALLEST_FILL = Decimal("0.01")   # contracts


class UnsupportedFee(ValueError):
    """A fee structure this tool cannot bound. Callers must skip the market."""


@dataclass(frozen=True)
class FeeModel:
    taker_rate: Decimal = Decimal("0.07")
    balance_precision: Decimal = Decimal("0.0001")
    max_fills_per_leg: int = 200

    def __post_init__(self) -> None:
        if self.taker_rate < 0 or self.balance_precision <= 0 or self.max_fills_per_leg < 1:
            raise ValueError("invalid fee model parameters")

    def rate(self, spec: FeeSpec) -> Decimal:
        if spec.fee_type not in QUADRATIC_TAKER_TYPES:
            raise UnsupportedFee(f"fee_type {spec.fee_type!r} is not supported")
        rate = self.taker_rate * spec.multiplier
        # A fill below the limit price must never cost more than the bound computed at the limit:
        # d/dP [P + r P (1 - P)] = 1 + r (1 - 2P) stays positive only for r < 1.
        if not (ZERO <= rate < ONE):
            raise UnsupportedFee(f"effective fee rate {rate} cannot be bounded")
        return rate

    def unit_cost(self, price: Decimal, spec: FeeSpec) -> Fraction:
        """Price plus unrounded fee per contract. Used to search, never to approve."""
        p = Fraction(price)
        return p + Fraction(self.rate(spec)) * p * (1 - p)

    def order_fee_bound(self, qty: Decimal, price: Decimal, spec: FeeSpec, whole_cents: bool) -> Decimal:
        """Upper bound on fees for buying `qty` contracts with limit `price` (together with cost = qty x price).

        whole_cents: every price on this market is a whole cent. Then any fill, down to 0.01 contracts, moves the
        balance by a multiple of q, so each fill's fee is a positive multiple of q, a rebate of q is never blocked,
        and at most q stays unrebated per order. Otherwise allow a full q of rounding on every fill.
        """
        if qty <= 0 or not (ZERO < price < ONE):
            raise ValueError("qty must be positive and price strictly between 0 and 1")
        n, q = self.max_fills_per_leg, self.balance_precision
        aligned = whole_cents and is_multiple(SMALLEST_FILL * SMALLEST_FILL, q)
        rounding = n * MICRO + (q if aligned else n * q)
        return ceil_to(self.rate(spec) * qty * price * (ONE - price), MICRO) + rounding
