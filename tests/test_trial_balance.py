import unittest
from datetime import date, datetime
from decimal import Decimal, localcontext
from fractions import Fraction
from itertools import count, repeat

from journal import Line, PostedEntry, Side
from trial_balance import MAX_ENTRIES, trial_balance


def entry(day, debit, credit, amount):
    return PostedEntry(day, (Line(debit, Side.DEBIT, Decimal(amount)),
                             Line(credit, Side.CREDIT, Decimal(amount))))


class TrialBalanceTests(unittest.TestCase):
    def test_dates_netting_order_totals_and_exactness(self):
        cutoff = date(2025, 2, 1)
        entries = [entry(date(2025, 1, 1), "Cash", "Sales", "100.01"),
                   entry(cutoff, "Sales", "Cash", "30.005"),
                   entry(cutoff, "Zero", "Cash", "1"),
                   entry(cutoff, "Cash", "Zero", "1"),
                   entry(date(2025, 2, 2), "Cash", "Sales", "999")]
        with localcontext() as ctx:
            ctx.prec = 2
            result = trial_balance(reversed(entries), cutoff)
        self.assertEqual([a.account for a in result.accounts], ["Cash", "Sales", "Zero"])
        self.assertEqual([(a.debit, a.credit) for a in result.accounts],
                         [(Fraction(14001, 200), 0), (0, Fraction(14001, 200)), (0, 0)])
        self.assertEqual(result.total_debit, Fraction(14001, 200))
        self.assertEqual(result.total_credit, result.total_debit)
        self.assertEqual(result.as_of, cutoff)

    def test_empty_and_no_implicit_opening(self):
        result = trial_balance([entry(date(2025, 1, 2), "A", "B", "1")], date(2025, 1, 1))
        self.assertEqual(result.accounts, ())
        self.assertEqual((result.total_debit, result.total_credit), (0, 0))

    def test_entry_limit_and_bounded_consumption(self):
        cutoff = date(2025, 1, 1)
        future = entry(date(2025, 1, 2), "A", "B", "1")
        self.assertEqual(trial_balance(repeat(future, MAX_ENTRIES), cutoff).accounts, ())
        for size in (MAX_ENTRIES + 1, None):
            consumed = []
            def entries():
                for index in (range(size) if size is not None else count()):
                    consumed.append(index)
                    yield future
            with self.subTest(size=size), self.assertRaisesRegex(ValueError, "at most"):
                trial_balance(entries(), cutoff)
            self.assertEqual(len(consumed), MAX_ENTRIES + 1)

    def test_invalid_inputs(self):
        with self.assertRaises(ValueError):
            trial_balance([], datetime(2025, 1, 1))
        with self.assertRaises(ValueError):
            trial_balance([object()], date(2025, 1, 1))


if __name__ == "__main__":
    unittest.main()
