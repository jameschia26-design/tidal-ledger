"""Reconcile one observed synthetic fixture across chart/journal exports."""

import unittest
from datetime import date
from decimal import Decimal

from chart_of_accounts_csv import parse as parse_chart
from general_journal_csv import HEADER, Row, parse
from journal import Line, PostedEntry, Side
from trial_balance import trial_balance


class SyntheticFixtureTests(unittest.TestCase):
    def test_observed_journal_date_ranges(self):
        # docs/CSV_EXPORT_INVESTIGATION.md: transcribed outputs, not exported files.
        header = ",".join(HEADER) + "\n"
        self.assertEqual(parse(header), [])  # Dec 1–4 showed a header and no visible rows.
        rows = parse(header +
            "12/5/26,,,2,1000,Synthetic funding,1250.00,,FALSE,26,1,FALSE,0,0\n"
            "12/5/26,,,2,3000,Synthetic funding,-1250.00,,FALSE,26,1,FALSE,0,0\n")
        self.assertEqual(rows, [
            Row(date(2026, 12, 5), "1000", "Synthetic funding", Decimal("1250.00")),
            Row(date(2026, 12, 5), "3000", "Synthetic funding", Decimal("-1250.00")),
        ])
        entry = PostedEntry(date(2026, 12, 5), (
            Line("1000", Side.DEBIT, Decimal("1250.00")),
            Line("3000", Side.CREDIT, Decimal("1250.00")),
        ))
        # trial_balance is an as-of calculation, not a journal range filter.
        excluded = trial_balance([entry], date(2026, 12, 4))
        self.assertEqual((excluded.accounts, excluded.total_debit, excluded.total_credit), ((), 0, 0))
        included = trial_balance([entry], date(2026, 12, 5))
        self.assertEqual([(r.account, r.debit - r.credit) for r in included.accounts],
                         [(r.account, r.amount) for r in rows])
        self.assertEqual((included.total_debit, included.total_credit),
                         (Decimal("1250.00"), Decimal("1250.00")))
        # These observations concern only this fixture, not general export parity.

    def test_observed_chart_and_trial_balance(self):
        # docs/CSV_EXPORT_INVESTIGATION.md: observed chart balances, signed debit-positive.
        # Literal transcribed from the observed header and rows, not an exported file.
        accounts = parse_chart("""Account ID,Account Description,Account Type,Inactive,Tax Code,Next Check Number,Current Balance,1099 Settings
1000,Synthetic Cash,0,FALSE,,,1250.00,0
3000,Synthetic Capital,16,FALSE,,,-1250.00,0
3100,Synthetic Retained Earnings,18,FALSE,,,0.00,0
""")
        chart = {a.id: a.balance for a in accounts}
        self.assertEqual([(a.id, a.description, a.balance) for a in accounts], [
            ("1000", "Synthetic Cash", Decimal("1250.00")),
            ("3000", "Synthetic Capital", Decimal("-1250.00")),
            ("3100", "Synthetic Retained Earnings", Decimal("0.00")),
        ])
        # Literal transcribed from the observed header and rows, not an exported file.
        rows = parse("""Date,Reference,Date Clear in Bank Rec,Number of Distributions,G/L Account,Description,Amount,Job ID,Used for Reimbursable Expenses,Transaction Period,Transaction Number,Consolidated Transaction,Recur Number,Recur Frequency
12/5/26,,,2,1000,Synthetic funding,1250.00,,FALSE,26,1,FALSE,0,0
12/5/26,,,2,3000,Synthetic funding,-1250.00,,FALSE,26,1,FALSE,0,0
""")
        self.assertEqual([(row.date, row.account, row.description, row.amount) for row in rows], [
            (date(2026, 12, 5), "1000", "Synthetic funding", Decimal("1250.00")),
            (date(2026, 12, 5), "3000", "Synthetic funding", Decimal("-1250.00")),
        ])
        # This known entry is constructed separately; no general CSV grouping is inferred.
        entry = PostedEntry(date(2026, 12, 5), (
            Line("1000", Side.DEBIT, Decimal("1250.00")),
            Line("3000", Side.CREDIT, Decimal("1250.00")),
        ))
        result = trial_balance([entry], date(2026, 12, 31))

        # Chart includes zero-balance 3100; the observed report and this journal do not.
        balances = {row.account: row.debit - row.credit for row in result.accounts}
        parsed_balances = {row.account: row.amount for row in rows}
        self.assertEqual(len(parsed_balances), len(rows))  # Unique accounts in this fixture only.
        self.assertEqual(parsed_balances, {account: amount for account, amount in chart.items() if amount})
        self.assertEqual(parsed_balances, balances)
        self.assertEqual(chart["3100"], 0)
        self.assertNotIn("3100", balances)
        # docs/synthetic-clone-attempt.md: report displayed these rows and totals.
        self.assertEqual([(row.account, row.debit, row.credit) for row in result.accounts],
                         [("1000", Decimal("1250.00"), 0),
                          ("3000", 0, Decimal("1250.00"))])
        self.assertEqual((result.total_debit, result.total_credit),
                         (Decimal("1250.00"), Decimal("1250.00")))
        self.assertEqual(result.as_of, date(2026, 12, 31))


if __name__ == "__main__":
    unittest.main()
