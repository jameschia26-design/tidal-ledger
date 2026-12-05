"""Import synthetic Peachtree CSV exports into posted entries. Synthetic-only.

Same grouping rule as reconcile.py: rows group by (date, description).
One two-line fixture does not prove general Peachtree grouping.
Not a .ptb backup importer.
"""

from collections import defaultdict
from datetime import date
from decimal import Decimal

from chart_of_accounts_csv import parse as parse_chart
from general_journal_csv import parse as parse_journal
from journal import Line, PostedEntry, Side
from trial_balance import TrialBalance, trial_balance

MAX_GROUPS = 10_000


def import_exports(chart_text: str, journal_text: str, as_of: date) -> tuple[tuple[PostedEntry, ...], TrialBalance]:
    if type(as_of) is not date:
        raise ValueError('as_of must be a date')
    accounts = parse_chart(chart_text)
    rows = [r for r in parse_journal(journal_text) if r.date <= as_of]
    if not rows:
        raise ValueError('no journal rows on or before as_of')
    chart_map = {a.id: a.balance for a in accounts}
    sums: dict[str, Decimal] = defaultdict(lambda: Decimal('0.00'))
    for r in rows:
        if r.amount == 0:
            raise ValueError('unobserved zero amount')
        sums[r.account] += r.amount
    if sum(sums.values(), Decimal('0.00')) != 0:
        raise ValueError('journal does not net to zero')
    for acct, total in sums.items():
        if acct not in chart_map:
            raise ValueError('journal account missing from chart')
        if total != chart_map[acct]:
            raise ValueError('journal sum differs from chart balance')
    groups: dict[tuple, list] = defaultdict(list)
    for r in rows:
        groups[(r.date, r.description)].append(r)
    if len(groups) > MAX_GROUPS:
        raise ValueError('too many entry groups')
    entries = []
    for (day, _), grp in sorted(groups.items()):
        if len(grp) < 2:
            raise ValueError('ungrouped journal row')
        entries.append(PostedEntry(day, tuple(
            Line(g.account, Side.DEBIT if g.amount > 0 else Side.CREDIT, abs(g.amount))
            for g in grp)))
    result = trial_balance(entries, as_of)
    tb_map = {a.account: a.debit - a.credit for a in result.accounts}
    for acct, total in sums.items():
        if tb_map.get(acct) != total:
            raise ValueError('trial balance differs from journal')
    return tuple(entries), result
