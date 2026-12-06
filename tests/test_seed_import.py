"""Seed importer checks. Synthetic fixtures only: no real company data here."""
import tempfile
import unittest
from pathlib import Path

import seed_import as si


class Pairing(unittest.TestCase):
    def test_pairs_number_with_heading(self):
        runs = ['1000', 'Cash', '2000', 'Accounts Payable']
        self.assertEqual(si.pair_accounts(runs), {'1000': 'Cash', '2000': 'Accounts Payable'})

    def test_keeps_first_heading_for_repeated_number(self):
        runs = ['4010', 'Sales', '4010', 'Sales duplicate']
        self.assertEqual(si.pair_accounts(runs), {'4010': 'Sales'})

    def test_rejects_non_accounts(self):
        runs = ['1234567', 'Too long', '99', 'Too short', '1000', '12.5', '2222', '  ']
        self.assertEqual(si.pair_accounts(runs), {})

    def test_accepts_dashed_sub_accounts(self):
        self.assertEqual(si.pair_accounts(['7245-2', 'Travel']), {'7245-2': 'Travel'})


class Typing(unittest.TestCase):
    def test_known_headings_map_to_report_types(self):
        cases = {
            'Sales - Cash': 'Income',
            'Cost of Sales - Freight': 'Cost of Sales',
            'Amount due from related party': 'Accounts Receivable',
            'Trade payables': 'Accounts Payable',
            'Accumulated depreciation': 'Accumulated Depreciation',
            'Term loan': 'Long Term Liabilities',
            'Share capital': 'Equity',
            'Bank charges': 'Cash',
            'Rental': 'Expense',
        }
        for heading, expected in cases.items():
            self.assertEqual(si.infer_type(heading), expected, heading)

    def test_unknown_heading_stays_unclassified(self):
        self.assertEqual(si.infer_type('Suspense zzz'), 'Unclassified')


class Parties(unittest.TestCase):
    def test_dedupes_case_insensitively_and_drops_junk(self):
        names = si.party_names(['ACME Pte Ltd', 'acme pte ltd', '12', 'AB', 'Beta Co'])
        self.assertEqual(names, ['ACME Pte Ltd', 'Beta Co'])


class Identity(unittest.TestCase):
    def test_company_name_comes_from_the_backup_file_name(self):
        from pathlib import Path
        self.assertEqual(si.company_name(Path('EXAMPLE CO_ LTD_-110126.ptb')), 'EXAMPLE CO LTD')
        self.assertEqual(si.company_name(Path('Sample Company.ptb')), 'Sample Company')


class Reconciliation(unittest.TestCase):
    SEED = {
        'accounts': [
            {'id': '1100', 'desc': 'Accounts Receivable', 'type': 'Accounts Receivable', 'balance': 1500.0},
            {'id': '2100', 'desc': 'Accounts Payable', 'type': 'Accounts Payable', 'balance': -700.0},
            {'id': '1000', 'desc': 'Cash', 'type': 'Cash', 'balance': 800.0},
        ],
        'customers': [{'name': 'A', 'balance': 1000.0}, {'name': 'B', 'balance': 500.0}],
        'vendors': [{'name': 'C', 'balance': -700.0}],
    }

    def test_control_accounts_agree_with_party_balances(self):
        checks = {label: agrees for label, agrees, _, _ in si.reconciliation_checks(self.SEED)}
        self.assertEqual(checks, {'accounts receivable': True, 'accounts payable': True})

    def test_mismatch_is_reported(self):
        seed = {**self.SEED, 'customers': [{'name': 'A', 'balance': 1000.0}]}
        checks = {label: agrees for label, agrees, _, _ in si.reconciliation_checks(seed)}
        self.assertFalse(checks['accounts receivable'])

    def test_missing_side_is_skipped_not_guessed(self):
        seed = {**self.SEED, 'customers': [{'name': 'A'}]}
        labels = [label for label, _, _, _ in si.reconciliation_checks(seed)]
        self.assertEqual(labels, ['accounts payable'])


if __name__ == '__main__':
    unittest.main()


class Balances(unittest.TestCase):
    def _csv(self, text):
        handle = tempfile.NamedTemporaryFile('w', suffix='.csv', delete=False, newline='')
        handle.write(text)
        handle.close()
        return Path(handle.name)

    def test_money_cells(self):
        self.assertEqual(si.parse_money('1,250.00'), 1250.0)
        self.assertEqual(si.parse_money('(40.50)'), -40.5)
        self.assertEqual(si.parse_money('$ 12'), 12.0)
        self.assertIsNone(si.parse_money(''))
        self.assertIsNone(si.parse_money('-'))
        self.assertIsNone(si.parse_money('n/a'))

    def test_debit_credit_export_nets_to_balance(self):
        path = self._csv('Account ID,Description,Debit,Credit\n1000,Cash,1250.00,\n3000,Capital,,1250.00\n')
        self.assertEqual(si.balances_from_csv(path), {'1000': 1250.0, '3000': -1250.0})

    def test_balance_column_export(self):
        path = self._csv('Account No,Account Description,Balance\n1000,Cash,"1,250.00"\n')
        self.assertEqual(si.balances_from_csv(path), {'1000': 1250.0})

    def test_party_export_reads_ids_and_balances(self):
        path = self._csv('Customer ID,Customer Name,Balance\nCUST-1,Example Customer,"1,200.00"\n,No Name Row,\n')
        self.assertEqual(si.parties_from_csv(path),
                         [{'name': 'Example Customer', 'id': 'CUST-1', 'balance': 1200.0}])

    def test_party_export_without_names_fails_closed(self):
        path = self._csv('ID,Amount\n1,5\n')
        with self.assertRaises(SystemExit):
            si.parties_from_csv(path)

    def test_spelled_types_come_from_the_export(self):
        path = self._csv('Account ID,Account Type\n1100,Accounts Receivable\n1000,CASH\n9999,2\n')
        self.assertEqual(si.types_from_csv(path), {'1100': 'Accounts Receivable', '1000': 'Cash'})

    def test_type_column_absent_is_not_an_error(self):
        path = self._csv('Account ID,Balance\n1000,5.00\n')
        self.assertEqual(si.types_from_csv(path), {})

    def test_employee_export_reads_ids_and_pay_methods(self):
        path = self._csv('Employee ID,Employee Name,Pay Method\nE-9,Example Person,Salary\n,No Name Row,Salary\n')
        self.assertEqual(si.employees_from_csv(path),
                         [{'name': 'Example Person', 'id': 'E-9', 'payMethod': 'Salary'}])

    def test_employee_export_without_names_fails_closed(self):
        path = self._csv('ID,Method\n1,Salary\n')
        with self.assertRaises(SystemExit):
            si.employees_from_csv(path)

    def test_item_export_reads_ids_prices_and_classes(self):
        path = self._csv('Item ID,Item Description,Item Class,Price,Cost\nIT-1,Example Item,Stock,"12.50","8.00"\n,No Id Row,Stock,1.00,1.00\n')
        self.assertEqual(si.items_from_csv(path),
                         [{'desc': 'Example Item', 'id': 'IT-1', 'cls': 'Stock', 'price': 12.5, 'cost': 8.0}])

    def test_item_export_without_descriptions_fails_closed(self):
        path = self._csv('ID,Price\n1,5.00\n')
        with self.assertRaises(SystemExit):
            si.items_from_csv(path)

    def test_journal_export_groups_balanced_rows(self):
        path = self._csv('Date,Reference,Number of Distributions,G/L Account,Description,Amount,Transaction Number\n'
                         '1/31/27,JE-7,2,1000,Opening cash,250.00,7\n'
                         '1/31/27,JE-7,2,3000,Opening capital,-250.00,7\n')
        entries = si.entries_from_csv(path)
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]['date'], '2027-01-31')
        self.assertEqual(entries[0]['lines'][0], {'account': '1000', 'desc': 'Opening cash', 'debit': 250.0, 'credit': 0.0})
        self.assertEqual(entries[0]['lines'][1]['credit'], 250.0)

    def test_unbalanced_journal_export_fails_closed(self):
        path = self._csv('Date,G/L Account,Description,Amount\n1/31/27,1000,Cash,250.00\n')
        with self.assertRaises(SystemExit):
            si.entries_from_csv(path)

    def test_journal_export_rejects_unreadable_dates(self):
        path = self._csv('Date,G/L Account,Description,Amount\n31/31/27,1000,Cash,0.00\n')
        with self.assertRaises(SystemExit):
            si.entries_from_csv(path)

    def test_unreadable_header_fails_closed(self):
        path = self._csv('Name,Amount\nCash,10\n')
        with self.assertRaises(SystemExit):
            si.balances_from_csv(path)

    def test_unreadable_balance_cell_fails_closed(self):
        path = self._csv('Account ID,Balance\n1000,not-money\n')
        with self.assertRaises(SystemExit):
            si.balances_from_csv(path)

    def test_unreadable_debit_cell_fails_closed(self):
        path = self._csv('Account ID,Debit,Credit\n1000,not-money,\n')
        with self.assertRaises(SystemExit):
            si.balances_from_csv(path)

    def test_blank_amount_cells_are_zero(self):
        path = self._csv('Account ID,Debit,Credit\n1000,,\n')
        self.assertEqual(si.balances_from_csv(path), {'1000': 0.0})


class Reconciliation(unittest.TestCase):
    SEED = {
        'accounts': [
            {'id': '1100', 'desc': 'Accounts Receivable', 'type': 'Accounts Receivable', 'balance': 1500.0},
            {'id': '2100', 'desc': 'Accounts Payable', 'type': 'Accounts Payable', 'balance': -700.0},
            {'id': '1000', 'desc': 'Cash', 'type': 'Cash', 'balance': 800.0},
        ],
        'customers': [{'name': 'A', 'balance': 1000.0}, {'name': 'B', 'balance': 500.0}],
        'vendors': [{'name': 'C', 'balance': -700.0}],
    }

    def test_control_accounts_agree_with_party_balances(self):
        checks = {label: agrees for label, agrees, _, _ in si.reconciliation_checks(self.SEED)}
        self.assertEqual(checks, {'accounts receivable': True, 'accounts payable': True})

    def test_mismatch_is_reported(self):
        seed = {**self.SEED, 'customers': [{'name': 'A', 'balance': 1000.0}]}
        checks = {label: agrees for label, agrees, _, _ in si.reconciliation_checks(seed)}
        self.assertFalse(checks['accounts receivable'])

    def test_missing_side_is_skipped_not_guessed(self):
        seed = {**self.SEED, 'customers': [{'name': 'A'}]}
        labels = [label for label, _, _, _ in si.reconciliation_checks(seed)]
        self.assertEqual(labels, ['accounts payable'])


if __name__ == '__main__':
    unittest.main()
