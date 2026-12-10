"""Card 255: printed forms (invoice, credit memo, customer statement, check).

Serves the built dist/ and drives headless Chromium. Asserts that the Forms menu
lists only the forms that have a layout, that the sample invoice prints the same
totals the Sales Invoices list shows, and that a voided check prints VOID. Synthetic
demo data only. Skipped when dist/ is not built.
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


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=DIST, **kw)

    def log_message(self, fmt, *args):  # noqa: D401 - silence test server
        pass


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class FormsPrint(unittest.TestCase):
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

    def sample(self, width=1024):
        page = self.browser.new_page(viewport={'width': width, 'height': 768})
        self.errors = []
        page.on('pageerror', lambda e: self.errors.append(str(e)))
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_text('Explore a sample company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        page.wait_for_timeout(250)
        return page

    def test_forms_menu_lists_only_forms_with_a_layout(self):
        page = self.sample()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Forms ▸', exact=True).hover()
        forms_menu = page.locator('li.menu-has-sub').filter(has_text='Forms').locator('ul.submenu')
        items = [t.strip() for t in forms_menu.locator('button[role="menuitem"]').all_inner_texts()]
        self.assertEqual(items, ['Accounts Receivable…', 'Accounts Payable…'],
                         'Forms must list only the groups that have a printable layout')
        for label in ('Payroll…', 'General Ledger…', 'Financial Statements…', 'Inventory…', 'Jobs…',
                      'Account Reconciliation…', 'Time/Expense…', 'Company…'):
            self.assertNotIn(label, items)
        for el in forms_menu.locator('button[role="menuitem"]').all():
            self.assertTrue(el.is_enabled(), f'{el.inner_text()} must open a window, not a disabled hint')
        self.assertEqual(self.errors, [])
        page.close()

    def test_sample_invoice_prints_the_listed_totals(self):
        page = self.sample()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Sales/Invoicing…', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role('tab', name='Sales Invoices', exact=True).click()
        page.wait_for_timeout(200)
        row = page.locator('table.grid').last.locator('tr', has_text='INV001')
        self.assertIn('106.00', row.inner_text())
        page.get_by_role('button', name='Print INV001', exact=True).click()
        page.wait_for_timeout(250)
        form = page.locator('.print-form').inner_text()
        for label, amount in (('Invoice total', '106.00'), ('Less receipts', '50.00'), ('Balance due', '56.00')):
            self.assertIn(label, form)
            self.assertIn(amount, form)
        self.assertNotIn('undefined', form)
        self.assertEqual(self.errors, [])
        page.close()

    def test_voided_check_prints_void_not_a_live_check(self):
        # Void a register row, then print it from Reports & Forms > Accounts Payable > Check.
        # At 1024px the register icon column overlaps (pre-existing on main), so use 1400px.
        page = self.sample(width=1400)
        page.locator('button.nav-btn', has_text='Banking').click()
        page.wait_for_timeout(200)
        page.get_by_role('tab', name='Account Register', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Void 102', exact=True).click()
        page.wait_for_timeout(100)
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Forms ▸', exact=True).hover()
        page.locator('li.menu-has-sub').filter(has_text='Forms').get_by_role('menuitem', name='Accounts Payable…', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_label('Check to print').select_option(label=page.get_by_label('Check to print').locator('option').filter(has_text='102').first.inner_text())
        page.get_by_role('button', name='Preview and Print', exact=True).click()
        page.wait_for_timeout(250)
        form = page.locator('.print-form').inner_text()
        self.assertIn('VOID', form)
        self.assertNotIn('150.00', form)
        self.assertEqual(self.errors, [])
        page.close()

if __name__ == '__main__':
    unittest.main()
