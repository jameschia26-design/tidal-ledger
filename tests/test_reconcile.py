import unittest
from datetime import date
from decimal import Decimal

from reconcile import Reconciliation, reconcile

CHART = """Account ID,Account Description,Account Type,Inactive,Tax Code,Next Check Number,Current Balance,1099 Settings
1000,Synthetic Cash,0,FALSE,,,1250.00,0
3000,Synthetic Capital,16,FALSE,,,-1250.00,0
3100,Synthetic Retained Earnings,18,FALSE,,,0.00,0
"""
JOURNAL = """Date,Reference,Date Clear in Bank Rec,Number of Distributions,G/L Account,Description,Amount,Job ID,Used for Reimbursable Expenses,Transaction Period,Transaction Number,Consolidated Transaction,Recur Number,Recur Frequency
12/5/26,,,2,1000,Synthetic funding,1250.00,,FALSE,26,1,FALSE,0,0
12/5/26,,,2,3000,Synthetic funding,-1250.00,,FALSE,26,1,FALSE,0,0
"""


class ReconcileTests(unittest.TestCase):
    def test_fixture(self):
        result = reconcile(CHART, JOURNAL, date(2026, 12, 31))
        self.assertIsInstance(result, Reconciliation)
        self.assertEqual(result.as_of, date(2026, 12, 31))
        self.assertEqual(
            result.journal_sums, (("1000", Decimal("1250.00")), ("3000", Decimal("-1250.00")))
        )
        self.assertEqual(
            (result.total_debit, result.total_credit), (Decimal("1250.00"), Decimal("1250.00"))
        )
        self.assertEqual(len(result.chart), 3)

    def test_as_of_filters_future_rows(self):
        result = reconcile(CHART, JOURNAL, date(2026, 12, 5))
        self.assertEqual(result.total_debit, Decimal("1250.00"))
        with self.assertRaisesRegex(ValueError, "no journal rows"):
            reconcile(CHART, JOURNAL, date(2026, 12, 4))

    def test_mismatch(self):
        bad_chart = CHART.replace(
            "3000,Synthetic Capital,16,FALSE,,,-1250.00,0",
            "3000,Synthetic Capital,16,FALSE,,,-1249.00,0",
        )
        with self.assertRaisesRegex(ValueError, "differs|missing|net"):
            reconcile(bad_chart, JOURNAL, date(2026, 12, 31))

    def test_unbalanced_journal(self):
        bad = JOURNAL.replace(
            "12/5/26,,,2,3000,Synthetic funding,-1250.00,,FALSE,26,1,FALSE,0,0",
            "12/5/26,,,2,3000,Synthetic funding,-1249.00,,FALSE,26,1,FALSE,0,0",
        )
        with self.assertRaises(ValueError):
            reconcile(CHART, bad, date(2026, 12, 31))

    def test_invalid_as_of(self):
        with self.assertRaises(ValueError):
            reconcile(CHART, JOURNAL, "2026-12-31")  # type: ignore[arg-type]


if __name__ == "__main__":
    unittest.main()
