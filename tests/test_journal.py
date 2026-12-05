import unittest
from dataclasses import FrozenInstanceError
from datetime import date, datetime
from decimal import Decimal, localcontext

from journal import (Line, PostedEntry, Side, MAX_COEFFICIENT_DIGITS,
                     MAX_EXPONENT, MAX_LINES)


class JournalTests(unittest.TestCase):
    def line(self, side=Side.DEBIT, amount="1", account="Cash"):
        return Line(account, side, Decimal(amount))

    def test_balanced_multiple_lines_and_exact_arithmetic(self):
        with localcontext() as context:
            context.prec = 2
            entry = PostedEntry(date(2026, 1, 1), [
                self.line(amount="0.1"), self.line(amount="0.2"),
                self.line(Side.CREDIT, "0.3", "Sales"),
            ])
        self.assertEqual(len(entry.lines), 3)

    def test_precision_does_not_hide_imbalance(self):
        with localcontext() as context:
            context.prec = 2
            with self.assertRaises(ValueError):
                PostedEntry(date.today(), [self.line(amount="100.01"), self.line(Side.CREDIT, "100.02")])

    def test_invalid_amounts(self):
        for value in (Decimal("0"), Decimal("-1"), Decimal("NaN"), Decimal("sNaN"),
                      Decimal("Infinity"), Decimal("-Infinity"), 1, 1.0, "1", True):
            with self.subTest(value=value), self.assertRaises(ValueError):
                Line("Cash", Side.DEBIT, value)

    def test_amount_safety_limits(self):
        for value in (f"1e{MAX_EXPONENT}", f"1e-{MAX_EXPONENT}",
                      "9" * MAX_COEFFICIENT_DIGITS):
            with self.subTest(value=value):
                PostedEntry(date.today(), [self.line(amount=value), self.line(Side.CREDIT, value)])
        for value in (f"1e{MAX_EXPONENT + 1}", f"1e-{MAX_EXPONENT + 1}",
                      "9" * (MAX_COEFFICIENT_DIGITS + 1), "1e999999999", "1e-999999999"):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "safety limits"):
                self.line(amount=value)

    def test_line_safety_limit_and_infinite_iterator(self):
        debit, credit = self.line(), self.line(Side.CREDIT)
        lines = [debit, credit] * (MAX_LINES // 2)
        self.assertEqual(len(PostedEntry(date.today(), iter(lines)).lines), MAX_LINES)
        with self.assertRaisesRegex(ValueError, "too many"):
            PostedEntry(date.today(), iter(lines + [debit]))
        consumed = 0
        def infinite():
            nonlocal consumed
            while True:
                consumed += 1
                yield debit
        with self.assertRaisesRegex(ValueError, "too many"):
            PostedEntry(date.today(), infinite())
        self.assertEqual(consumed, MAX_LINES + 1)

    def test_invalid_accounts_and_sides(self):
        for account in ("", "  ", None, 1):
            with self.subTest(account=account), self.assertRaises(ValueError):
                Line(account, Side.DEBIT, Decimal("1"))
        for side in ("debit", None, 1):
            with self.subTest(side=side), self.assertRaises(ValueError):
                Line("Cash", side, Decimal("1"))

    def test_invalid_entries(self):
        debit = self.line()
        credit = self.line(Side.CREDIT)
        for lines in ([], [debit], [debit, debit], [credit, credit],
                      [debit, self.line(Side.CREDIT, "2")], [debit, None], None):
            with self.subTest(lines=lines), self.assertRaises(ValueError):
                PostedEntry(date.today(), lines)
        for day in (None, "2026-01-01", datetime.now()):
            with self.subTest(day=day), self.assertRaises(ValueError):
                PostedEntry(day, [debit, credit])

    def test_posted_record_is_immutable_and_copies_lines(self):
        lines = [self.line(), self.line(Side.CREDIT)]
        entry = PostedEntry(date.today(), lines)
        lines.clear()
        self.assertEqual(len(entry.lines), 2)
        with self.assertRaises(FrozenInstanceError):
            entry.lines = ()
        with self.assertRaises(FrozenInstanceError):
            entry.lines[0].amount = Decimal("2")
        with self.assertRaises(TypeError):
            entry.lines[0] = self.line()


if __name__ == "__main__":
    unittest.main()
