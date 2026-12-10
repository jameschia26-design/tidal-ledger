"""Seed balances reconcile with the supplied list export.

Synthetic company only: the seed written here carries invented account names and
invented amounts, so nothing private reaches the repository, a log or a report.
Skipped when dist/ has not been built.
"""
import http.server
import json
import os
import shutil
import socketserver
import tempfile
import threading
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover - environment without playwright
    sync_playwright = None

SEED = {
    "source": "synthetic.sample.ptb",
    "company": "SYNTHETIC SEED CO.",
    "accounts": [
        {"id": "1000", "desc": "Cash", "type": "Cash", "balance": 1250.0},
        {"id": "1100", "desc": "Accounts Receivable", "type": "Accounts Receivable", "balance": 600.0},
        {"id": "3000", "desc": "Owner Capital", "type": "Equity", "balance": -1850.0},
        {"id": "1010", "desc": "Bank Account", "type": "Bank", "balance": 0.0},
        {"id": "2100", "desc": "Accounts Payable", "type": "Accounts Payable"},
        {"id": "2200", "desc": "Sales Tax Payable", "type": "Sales Tax"},
        {"id": "4000", "desc": "Sales Income", "type": "Income"},
        {"id": "5000", "desc": "Operating Expenses", "type": "Expenses"},
    ],
    "customers": [{"id": "CUST-9", "name": "Sample Customer", "balance": 600.0}],
    "vendors": [{"name": "Sample Vendor"}],
    "employees": [{"id": "E-9", "name": "Sample Person", "payMethod": "Salary"}],
    "items": [{"id": "IT-1", "desc": "Example Item", "cls": "Stock", "price": 12.5, "cost": 8}],
    "entries": [{"date": "2026-12-15", "ref": "JE-7", "memo": "Opening cash", "lines": [
        {"account": "1000", "desc": "Opening cash", "debit": 250.0, "credit": 0.0},
        {"account": "3000", "desc": "Opening cash", "debit": 0.0, "credit": 250.0}]}],
    "balances": "imported",
    "note": "synthetic reconciliation fixture",
}


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=kw.pop('directory'), **kw)

    def log_message(self, fmt, *args):
        pass


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class SeedReconciliation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='figtree-seed-')
        site = os.path.join(cls.tmp, 'site')
        shutil.copytree(DIST, site)
        with open(os.path.join(site, 'seed.local.json'), 'w') as handle:
            json.dump(SEED, handle)
        cls.httpd = socketserver.TCPServer(('127.0.0.1', 0), lambda *a, **kw: _Quiet(*a, directory=site, **kw))
        cls.url = f'http://127.0.0.1:{cls.httpd.server_address[1]}/?seed=1'
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def demo(self):
        page = self.browser.new_page()
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Explore a sample company').click()
        page.wait_for_timeout(400)
        return page

    def trial_balance(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='General Ledger').click()
        page.locator('.sel-report', has_text='General Ledger Trial Balance').first.click()
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(400)
        view = page.locator('.workarea').inner_text()
        page.close()
        return view

    def test_banner_states_where_balances_came_from(self):
        page = self.demo()
        banner = page.locator('.notice').first.inner_text()
        self.assertIn('SYNTHETIC SEED CO.', banner)
        self.assertIn('list export', banner)
        self.assertNotIn('stay at zero', banner)
        page.close()

    def test_customer_list_shows_the_imported_party_balance(self):
        page = self.demo()
        page.get_by_text('Customers & Sales').first.click()
        page.wait_for_timeout(300)
        page.locator('.tile', has_text='Customers').first.click()
        page.wait_for_timeout(400)
        text = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('CUST-9', text)
        self.assertIn('Sample Customer', text)
        self.assertIn('600.00', text)

    def test_balance_sheet_groups_imported_accounts_by_type(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Financial Statements').click()
        page.get_by_text('<Standard> Balance Sheet', exact=True).first.click()
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(400)
        view = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('ASSETS', view)
        self.assertIn('Cash', view)
        self.assertIn('Accounts Receivable', view)
        self.assertIn('600.00', view)
        self.assertIn('1,850.00', view)

    def test_payroll_home_lists_imported_employees(self):
        page = self.demo()
        page.get_by_role('button', name='Employees & Payroll').first.click()
        page.wait_for_timeout(400)
        text = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('E-9', text)
        self.assertIn('Sample', text)
        self.assertIn('Person', text)
        self.assertIn('Salary', text)

    def test_general_journal_shows_the_imported_dated_entry(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='General Journal Entry').first.click()
        page.wait_for_timeout(400)
        text = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('12/15/2026', text)
        self.assertIn('250', text)

    def test_saving_an_invoice_posts_a_balanced_entry(self):
        page = self.demo()
        page.get_by_text('Customers & Sales').first.click()
        page.wait_for_timeout(300)
        page.locator('.tile', has_text='Sales Invoices').first.click()
        page.wait_for_timeout(400)
        page.get_by_label('Line 1 quantity').fill('2')
        page.get_by_label('Line 1 price').fill('50')
        page.get_by_role('button', name='Save invoice').click()
        page.wait_for_timeout(400)
        status = page.locator('.workarea [role=status]').last.inner_text()
        self.assertIn('Posted', status)
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='General Journal Entry').first.click()
        page.wait_for_timeout(400)
        text = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('INV', text)
        self.assertIn('100.00', text)

    def test_receipt_posts_and_lets_you_pick_the_cash_account(self):
        page = self.demo()
        page.get_by_text('Customers & Sales').first.click()
        page.wait_for_timeout(300)
        page.locator('.tile', has_text='Sales Invoices').first.click()
        page.wait_for_timeout(400)
        page.get_by_label('Line 1 quantity').fill('1')
        page.get_by_label('Line 1 price').fill('40')
        page.get_by_role('button', name='Save invoice').click()
        page.wait_for_timeout(300)
        page.locator('.tab', has_text='Receive Money').click()
        page.wait_for_timeout(400)
        page.get_by_label('Cash Account').select_option('1010')
        page.get_by_role('button', name='Pay', exact=True).first.click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Record receipt', exact=True).click()
        page.wait_for_timeout(400)
        status = page.locator('.workarea [role=status]').last.inner_text()
        self.assertIn('Receipt recorded', status)
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='General Journal Entry').first.click()
        page.wait_for_timeout(400)
        text = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('R00', text)

    def test_saving_a_bill_posts_a_balanced_entry(self):
        page = self.demo()
        page.get_by_role('button', name='Vendors & Purchases').first.click()
        page.wait_for_timeout(400)
        page.locator('.tile', has_text='Bills').first.click()
        page.wait_for_timeout(400)
        page.get_by_role('button', name='Vendor Bills').first.click()
        page.wait_for_timeout(400)
        page.get_by_label('Vendor invoice number').fill('VINV-77')
        page.get_by_label('Line 1 quantity').fill('3')
        page.get_by_label('Line 1 price').fill('20')
        page.get_by_role('button', name='Save bill').click()
        page.wait_for_timeout(400)
        status = page.locator('.workarea [role=status]').last.inner_text()
        self.assertIn('Posted', status)
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='General Journal Entry').first.click()
        page.wait_for_timeout(400)
        text = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('BILL', text)
        self.assertIn('60.00', text)

    def test_paying_a_bill_posts_a_payment(self):
        page = self.demo()
        page.get_by_role('button', name='Vendors & Purchases').first.click()
        page.wait_for_timeout(300)
        page.locator('.tile', has_text='Bills').first.click()
        page.wait_for_timeout(300)
        page.get_by_role('button', name='Vendor Bills').first.click()
        page.wait_for_timeout(300)
        page.get_by_label('Vendor invoice number').fill('VINV-88')
        page.get_by_label('Line 1 quantity').fill('2')
        page.get_by_label('Line 1 price').fill('30')
        page.get_by_role('button', name='Save bill').click()
        page.wait_for_timeout(300)
        page.get_by_role('button', name='Pay Bills').first.click()
        page.wait_for_timeout(300)
        page.get_by_role('button', name='Pay all open bills').click()
        page.get_by_role('button', name='Record payment').click()
        page.wait_for_timeout(400)
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='General Journal Entry').first.click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('PAY', text)

    def test_item_list_shows_imported_items(self):
        page = self.demo()
        page.get_by_role('button', name='Inventory & Services').first.click()
        page.wait_for_timeout(300)
        page.locator('.tile', has_text='Inventory Items').first.click()
        page.wait_for_timeout(400)
        text = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('IT-1', text)
        self.assertIn('Example Item', text)

    def test_aged_receivables_shows_the_imported_party_balance(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Accounts Receivable').click()
        page.get_by_text('Aged Receivables', exact=True).first.click()
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(400)
        view = page.locator('.workarea').inner_text()
        page.close()
        self.assertIn('Balance forward', view)
        self.assertIn('Sample Customer', view)
        self.assertIn('600.00', view)

    def test_trial_balance_shows_imported_balances_and_balances_out(self):
        view = self.trial_balance()
        self.assertIn('Cash', view)
        self.assertIn('Accounts Receivable', view)
        self.assertIn('Owner Capital', view)
        # Imported figures, not synthetic fixtures: 1,850.00 debit against 1,850.00 credit.
        self.assertGreaterEqual(view.count('1,850.00') + view.count('1850.00'), 3)
        self.assertIn('1,250.00', view)
        self.assertIn('600.00', view)
        for other in ('9,875.00', '12,500.00'):
            self.assertNotIn(other, view)


if __name__ == '__main__':
    unittest.main()
