"""In-memory trial balance from supplied journal entries; not Peachtree parity.

Only supplied entries contribute, including any explicitly supplied opening entries.
Amounts are exact Fractions; accounts are grouped by their exact, case-sensitive name.
"""

from dataclasses import dataclass
from datetime import date
from fractions import Fraction

from journal import PostedEntry, Side

# Resource safeguard, not a Peachtree limit; raise if measured workloads require it.
MAX_ENTRIES = 10_000


@dataclass(frozen=True, slots=True)
class AccountBalance:
    account: str
    debit: Fraction
    credit: Fraction


@dataclass(frozen=True, slots=True)
class TrialBalance:
    as_of: date
    accounts: tuple[AccountBalance, ...]
    total_debit: Fraction
    total_credit: Fraction


def trial_balance(entries, as_of: date) -> TrialBalance:
    """Net entries through as_of; reject more than MAX_ENTRIES as a resource safeguard."""
    if type(as_of) is not date:
        raise ValueError("as_of must be a date")
    balances = {}
    for index, entry in enumerate(entries):
        if index >= MAX_ENTRIES:
            raise ValueError(f"entries must contain at most {MAX_ENTRIES} records")
        if type(entry) is not PostedEntry:
            raise ValueError("entries must contain only PostedEntry records")
        if entry.date > as_of:
            continue
        for line in entry.lines:
            amount = Fraction(line.amount)
            balances[line.account] = balances.get(line.account, Fraction()) + (
                amount if line.side is Side.DEBIT else -amount
            )
    zero = Fraction()
    accounts = tuple(
        AccountBalance(account, max(balance, zero), max(-balance, zero))
        for account, balance in sorted(balances.items())
    )
    return TrialBalance(as_of, accounts, sum((a.debit for a in accounts), zero),
                        sum((a.credit for a in accounts), zero))
