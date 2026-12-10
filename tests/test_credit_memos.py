"""Cards 242/243: customer and vendor credit memos.

Serves the built dist/ and drives headless Chromium. In the sample company it
checks both captured forms, saves a synthetic credit memo, applies it to the
invoice/bill, and confirms the open balance drops and the ledger shows the
credit. In a session-only blank company it checks the forms open with empty
lists and no page error. Synthetic data only; skipped when dist/ is not built.
"""
import http.server
import os
import socketserver
import threading
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover - environment without playwright
    sync_playwright = None

CUSTOMER_LABELS = (
    'Credit Memo', 'Customer ID', 'Bill to', 'Credit No.', 'Customer PO', 'Terms',
    'Sales rep', 'Return authorization', 'Quantity', 'Item', 'Description',
    'Unit Price', 'Tax', 'Amount', 'Job', 'Sales tax', 'Freight',
    'Other applied receipts', 'Credit applied to invoice', 'Credit total',
    'Net credit due', 'Apply to Invoice', 'Apply to Sales',
)
VENDOR_LABELS = (
    'Vendor Credit Memo', 'Vendor ID', 'Remit to', 'Credit No.', 'Terms',
    'Return authorization', 'A/P account', 'Quantity', 'Item', 'Description',
    'GL Account', 'Unit Price', 'Amount', 'Job', 'Other applied payments',
    'Credit applied to invoice', 'Credit total', 'Net credit due',
    'Apply to Invoice', 'Apply to Purchases',
)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=DIST, **kw)

    def log_message(self, fmt, *args):  # noqa: D401 - silence test server
        pass


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class CreditMemos(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = socketserver.TCPServer(('127.0.0.1', 0), _Quiet)
        cls.url = f'http://127.0.0.1:{cls.httpd.server_address[1]}/'
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def new_page(self):
        page = self.browser.new_page(viewport={'width': 1024, 'height': 768})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('dialog', lambda d: d.accept())
        return page, errors

    def sample(self):
        page, errors = self.new_page()
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_text('Explore a sample company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        page.wait_for_timeout(250)
        return page, errors

    def blank(self):
        page, errors = self.new_page()
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_role('button', name='File', exact=True).click()
        page.get_by_role('menuitem', name='New Company…', exact=True).click()
        page.get_by_label('Company name').fill('Synthetic Blank Co.')
        page.get_by_role('button', name='Create Company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        page.wait_for_timeout(250)
        return page, errors

    def open_lists(self, page, group, entry):
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name=f'{group} ▸', exact=True).hover()
        page.locator('li.menu-has-sub').filter(has_text=group).get_by_role(
            'menuitem', name=entry, exact=True).click()
        page.wait_for_timeout(250)

    def workbook(self, page):
        # Screens now load as lazy chunks; wait for the fallback to be replaced.
        page.wait_for_function(
            "() => { const w = document.querySelector('.workarea'); return !!w && !w.innerText.includes('Loading…'); }",
            timeout=5000)
        return page.locator('.workarea').inner_text()

    def assert_labels(self, page, labels):
        text = self.workbook(page)
        for label in labels:
            self.assertIn(label, text)

    def test_customer_credit_memo_applies_to_invoice(self):
        page, errors = self.sample()
        self.open_lists(page, 'Customers & Sales', 'Credit Memos')
        self.assert_labels(page, CUSTOMER_LABELS)
        self.assertNotIn('not modelled', self.workbook(page))

        page.get_by_label('Credit line 1 quantity').fill('4')
        page.get_by_label('Sales tax', exact=True).select_option('TAX001')
        page.wait_for_timeout(100)
        # INV001: 100 net + 6 tax = 106, 50 already received -> 56 open.
        page.get_by_label('Invoice to apply the credit to').select_option('INV001')
        page.wait_for_timeout(100)
        self.assertIn('56.00', page.locator('.entry-card').inner_text())
        page.get_by_role('button', name='Save credit memo', exact=True).click()
        page.wait_for_timeout(250)

        memo_row = page.locator('table.grid').last.locator('tr', has_text='CM001')
        text = memo_row.inner_text()
        self.assertIn('INV001', text)
        self.assertIn('56.00', text)   # applied: capped at the open balance
        self.assertIn('50.00', text)   # excess stays unapplied
        self.assertIn('Posted CM001 to the general journal.', self.workbook(page))

        page.get_by_role('tab', name='Sales Invoices', exact=True).click()
        page.wait_for_timeout(200)
        invoice_row = page.locator('table.grid').last.locator('tr', has_text='INV001')
        self.assertIn('Paid', invoice_row.inner_text())

        page.get_by_role('tab', name='Customer Ledgers', exact=True).click()
        page.wait_for_timeout(200)
        ledger = page.locator('table.grid').last.locator('tr', has_text='CM001').inner_text()
        self.assertIn('Credit memo', ledger)
        self.assertIn('106.00', ledger)
        self.assertEqual(errors, [])
        page.close()

    def test_vendor_credit_memo_applies_to_bill(self):
        page, errors = self.sample()
        self.open_lists(page, 'Vendors & Purchases', 'Vendor Credit Memos')
        self.assert_labels(page, VENDOR_LABELS)

        page.get_by_label('Vendor credit line 1 quantity').fill('2')
        page.get_by_label('Vendor credit line 1 unit price').fill('30')
        page.get_by_label('Bill to apply the vendor credit to').select_option('BILL001')
        page.wait_for_timeout(100)
        page.get_by_role('button', name='Save vendor credit', exact=True).click()
        page.wait_for_timeout(250)

        memo_row = page.locator('table.grid').last.locator('tr', has_text='VCM001')
        text = memo_row.inner_text()
        self.assertIn('BILL001', text)
        self.assertIn('60.00', text)
        # The synthetic chart carries a purchases account, so the credit posts.
        self.assertIn('Posted VCM001 to the general journal.', self.workbook(page))

        page.locator('.taskmap .tile').filter(has_text='Vendor Bills').click()
        page.wait_for_timeout(200)
        bill_row = page.locator('table.grid').last.locator('tr', has_text='BILL001')
        self.assertIn('80.00', bill_row.inner_text())  # 240 bill - 100 paid - 60 credit

        page.locator('.taskmap .tile').filter(has_text='Vendor Ledgers').click()
        page.wait_for_timeout(200)
        ledger = page.locator('table.grid').last.locator('tr', has_text='VCM001').inner_text()
        self.assertIn('Credit memo', ledger)
        self.assertIn('60.00', ledger)
        self.assertEqual(errors, [])
        page.close()

    def test_task_menus_open_the_forms(self):
        page, errors = self.sample()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Credit Memos…', exact=True).click()
        page.wait_for_timeout(250)
        self.assertIn('Net credit due', self.workbook(page))
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Vendor Credit Memos…', exact=True).click()
        page.wait_for_timeout(250)
        self.assertIn('Other applied payments', self.workbook(page))
        self.assertEqual(errors, [])
        page.close()

    def test_blank_company_forms_open_with_empty_lists(self):
        page, errors = self.blank()
        self.open_lists(page, 'Customers & Sales', 'Credit Memos')
        self.assert_labels(page, CUSTOMER_LABELS)
        self.assertIn('No credit memos match', self.workbook(page))
        self.assertNotIn('not modelled', self.workbook(page))
        self.open_lists(page, 'Vendors & Purchases', 'Vendor Credit Memos')
        self.assert_labels(page, VENDOR_LABELS)
        self.assertIn('No vendor credit memos match', self.workbook(page))
        self.assertEqual(errors, [])
        page.close()


if __name__ == '__main__':
    unittest.main()
