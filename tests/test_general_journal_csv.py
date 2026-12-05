import unittest
from datetime import date
from decimal import Decimal

from general_journal_csv import HEADER, MAX_TEXT, Row, parse

HEADER_LINE = ','.join(HEADER)
ROWS = ('12/5/26,,,2,1000,Synthetic funding,1250.00,,FALSE,26,1,FALSE,0,0\n'
        '12/5/26,,,2,3000,Synthetic funding,-1250.00,,FALSE,26,1,FALSE,0,0\n')
FIXTURE = HEADER_LINE + '\n' + ROWS


class GeneralJournalCSVTests(unittest.TestCase):
    def test_fixture(self):
        self.assertEqual(parse(FIXTURE), [
            Row(date(2026, 12, 5), '1000', 'Synthetic funding', Decimal('1250.00')),
            Row(date(2026, 12, 5), '3000', 'Synthetic funding', Decimal('-1250.00')),
        ])

    def test_quoting(self):
        rows = parse(FIXTURE.replace('Synthetic funding', '"Synthetic, ""funding"""'))
        self.assertEqual(rows[0].description, 'Synthetic, "funding"')
        for bad in ('Synthetic" funding', '"Synthetic funding', '"Synthetic"x'):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                parse(FIXTURE.replace('Synthetic funding', bad))

    def test_bad_input(self):
        cases = ['', FIXTURE.replace('G/L Account', 'Account'),
                 FIXTURE.replace(',1000,', ',,'), FIXTURE.replace(',1250.00,', ',,'),
                 FIXTURE.replace('FALSE,26', 'TRUE,26'), FIXTURE + 'bad\n',
                 'x' * (MAX_TEXT + 1), FIXTURE.replace('1250.00', '9' * 101 + '.00')]
        for value in cases:
            with self.subTest(value=value[:80]), self.assertRaises(ValueError):
                parse(value)

    def test_dates_and_amounts(self):
        for day in ('2/30/26', '13/1/26', '12/5/25', '2026-12-05', ''):
            with self.subTest(day=day), self.assertRaises(ValueError):
                parse(FIXTURE.replace('12/5/26', day))
        for amount in ('NaN', 'Infinity', '-Infinity', '1e3', '1', '+1.00', '1.000', ''):
            with self.subTest(amount=amount), self.assertRaises(ValueError):
                parse(FIXTURE.replace('1250.00', amount))


if __name__ == '__main__':
    unittest.main()
