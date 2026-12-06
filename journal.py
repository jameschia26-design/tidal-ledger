"""Local in-memory double-entry journal domain; not Peachtree parity.

Amounts are positive Decimal values. Safety limits (not Peachtree rules) allow
at most 100 coefficient digits, an exponent from -100 to 100, and 1000 lines.
Posting creates an immutable record; storage and account management are out of scope.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from enum import Enum
from fractions import Fraction
from itertools import islice


# ponytail: Resource ceilings, not accounting rules; revisit with measured workloads.
MAX_COEFFICIENT_DIGITS = 100
MAX_EXPONENT = 100
MAX_LINES = 1000


class Side(Enum):
    DEBIT = "debit"
    CREDIT = "credit"


@dataclass(frozen=True, slots=True)
class Line:
    account: str
    side: Side
    amount: Decimal

    def __post_init__(self):
        if type(self.account) is not str or not self.account.strip():
            raise ValueError("account must be a nonblank string")
        if not isinstance(self.side, Side):
            raise ValueError("side must be a Side")
        if type(self.amount) is not Decimal or not self.amount.is_finite() or self.amount <= 0:
            raise ValueError("amount must be a finite positive Decimal")
        _, digits, exponent = self.amount.as_tuple()
        if len(digits) > MAX_COEFFICIENT_DIGITS or abs(exponent) > MAX_EXPONENT:
            raise ValueError("amount exceeds safety limits")


@dataclass(frozen=True, slots=True)
class PostedEntry:
    date: date
    lines: tuple[Line, ...]

    def __post_init__(self):
        if type(self.date) is not date:
            raise ValueError("date must be a date")
        # Copy mutable input before validation so later caller changes cannot alter a post.
        try:
            lines = tuple(islice(self.lines, MAX_LINES + 1))
        except TypeError as exc:
            raise ValueError("lines must be iterable") from exc
        if len(lines) > MAX_LINES:
            raise ValueError("too many journal lines")
        if len(lines) < 2 or any(type(line) is not Line for line in lines):
            raise ValueError("at least two journal lines are required")
        debit = sum((Fraction(line.amount) for line in lines if line.side is Side.DEBIT), Fraction())
        credit = sum((Fraction(line.amount) for line in lines if line.side is Side.CREDIT), Fraction())
        if debit == 0 or debit != credit:
            raise ValueError("debits and credits must balance")
        object.__setattr__(self, "lines", lines)
