"""Exact decimal helpers. Binary floats are rejected everywhere money or strikes are handled."""
from __future__ import annotations

from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from fractions import Fraction

ZERO = Decimal(0)
ONE = Decimal(1)
MICRO = Decimal("0.000001")  # finest fee granularity the exchange documents


def dec(x) -> Decimal:
    """Convert an int / str / Decimal to a finite Decimal. Floats raise: parse JSON with parse_float=Decimal."""
    if isinstance(x, Decimal):
        d = x
    elif isinstance(x, bool):
        raise TypeError("bool is not a number here")
    elif isinstance(x, int):
        d = Decimal(x)
    elif isinstance(x, str):
        d = Decimal(x.strip())
    elif isinstance(x, float):
        raise TypeError("binary float rejected; parse JSON with parse_float=Decimal")
    else:
        raise TypeError(f"cannot convert {type(x).__name__} to Decimal")
    if not d.is_finite():
        raise ValueError(f"non-finite number: {x!r}")
    return d


def floor_to(x: Decimal, quantum: Decimal) -> Decimal:
    """Largest multiple of quantum that is <= x."""
    if quantum <= 0:
        raise ValueError("quantum must be positive")
    return (x / quantum).to_integral_value(rounding=ROUND_FLOOR) * quantum


def ceil_to(x: Decimal, quantum: Decimal) -> Decimal:
    """Smallest multiple of quantum that is >= x."""
    if quantum <= 0:
        raise ValueError("quantum must be positive")
    return (x / quantum).to_integral_value(rounding=ROUND_CEILING) * quantum


def is_multiple(x: Decimal, quantum: Decimal) -> bool:
    return floor_to(x, quantum) == x


def frac(x: Decimal) -> Fraction:
    """Exact rational value of a Decimal."""
    return Fraction(x)
