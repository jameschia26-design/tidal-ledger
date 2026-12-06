import unittest
from datetime import date
from decimal import Decimal

from importer import import_exports

CHART = """Account ID,Account Description,Account Type,Inactive,Tax Code,Next Check Number,Current Balance,1099 Settings
1000,Synthetic Cash,0,FALSE,,,1250.00,0
3000,Synthetic Capital,16,FALSE,,,-1250.00,0
3100,Synthetic Retained Earnings,18,FALSE,,,0.00,0
"""
JOURNAL = """Date,Reference,Date Clear in Bank Rec,Number of Distributions,G/L Account,Description,Amount,Job ID,Used for Reimbursable Expenses,Transaction Period,Transaction Number,Consolidated Transaction,Recur Number,Recur Frequency
12/5/26,,,2,1000,Synthetic funding,1250.00,,FALSE,26,1,FALSE,0,0
12/5/26,,,2,3000,Synthetic funding,-1250.00,,FALSE,26,1,FALSE,0,0
"""


class ImporterTests(unittest.TestCase):
    def test_fixture(self):
        entries, tb = import_exports(CHART, JOURNAL, date(2026, 12, 31))
        self.assertEqual(len(entries), 1)
        self.assertEqual((tb.total_debit, tb.total_credit), (Decimal("1250"), Decimal("1250")))

    def test_filters_future(self):
        entries, tb = import_exports(CHART, JOURNAL, date(2026, 12, 5))
        self.assertEqual(len(entries), 1)
        with self.assertRaisesRegex(ValueError, "no journal rows"):
            import_exports(CHART, JOURNAL, date(2026, 12, 4))

    def test_two_groups(self):
        chart = CHART.replace("1250.00,0\n3000", "1500.00,0\n3000").replace(
            "3000,Synthetic Capital,16,FALSE,,,-1250.00,0",
            "3000,Synthetic Capital,16,FALSE,,,-1500.00,0")
        journal = JOURNAL + (
            "12/6/26,,,2,1000,Second funding,250.00,,FALSE,26,1,FALSE,0,0\n"
            "12/6/26,,,2,3000,Second funding,-250.00,,FALSE,26,1,FALSE,0,0\n")
        entries, tb = import_exports(chart, journal, date(2026, 12, 31))
        self.assertEqual(len(entries), 2)
        self.assertEqual([e.date.isoformat() for e in entries], ["2026-12-05", "2026-12-06"])
        self.assertEqual((tb.total_debit, tb.total_credit), (Decimal("1500"), Decimal("1500")))

    def test_mismatch(self):
        bad = CHART.replace("-1250.00,0", "-1249.00,0")
        with self.assertRaisesRegex(ValueError, "differs|missing|net"):
            import_exports(bad, JOURNAL, date(2026, 12, 31))


if __name__ == "__main__":
    unittest.main()
