import unittest
from decimal import Decimal

from chart_of_accounts_csv import HEADER, Account, parse

HEADER_LINE = ','.join(HEADER)
ROWS = ('1000,Synthetic Cash,0,FALSE,,,1250.00,0\n'
        '3000,Synthetic Capital,16,FALSE,,,-1250.00,0\n'
        '3100,Synthetic Retained Earnings,18,FALSE,,,0.00,0\n')
FIXTURE = HEADER_LINE + '\n' + ROWS


class ChartCSVTests(unittest.TestCase):
    def test_fixture(self):
        self.assertEqual(parse(FIXTURE), [
            Account('1000', 'Synthetic Cash', Decimal('1250.00')),
            Account('3000', 'Synthetic Capital', Decimal('-1250.00')),
            Account('3100', 'Synthetic Retained Earnings', Decimal('0.00')),
        ])

    def test_empty(self):
        self.assertEqual(parse(HEADER_LINE + '\n'), [])

    def test_bad_input(self):
        cases = ['', FIXTURE.replace('Account ID', 'ID'),
                 FIXTURE.replace('1000,Synthetic Cash', ','),
                 FIXTURE.replace(',1250.00,', ',,'),
                 FIXTURE.replace(',FALSE,,,', ',FALSE,X,,'),
                 FIXTURE.replace(',0\n', ',X\n'),
                 FIXTURE + 'bad\n',
                 FIXTURE.replace('1250.00', '9' * 101 + '.00'),
                 FIXTURE.replace('1000,Synthetic Cash', '3000,Duplicate')]
        for value in cases:
            with self.subTest(value=value[:80]), self.assertRaises(ValueError):
                parse(value)


if __name__ == '__main__':
    unittest.main()
