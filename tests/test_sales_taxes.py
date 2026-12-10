"""Card 244: the Sales Taxes / Sales Tax Agencies lists and the split-agency tax model.

Serves the built dist/ and drives headless Chromium in the sample company and in
a session-only blank company. Checks the captured View All Sales Taxes layout,
create/edit/delete of a synthetic tax and its agencies, invoice tax by rate with
posting to each agency's payable account, a zero-rate tax, and no page errors.
Synthetic data only; skipped when dist/ has not been built.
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

TABLE_HEADINGS = ('Sales Tax Name', 'Sales Tax ID', 'Rate', 'Tax Freight',
                  'Sales Tax Agency Name', 'Sales Tax Agency ID', 'Vendor', 'Account')


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=DIST, **kw)

    def log_message(self, fmt, *args):  # noqa: D401 - silence test server
        pass


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class SalesTaxes(unittest.TestCase):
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

    def open_sales_taxes_list(self, page, entry='Sales Taxes'):
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Customers & Sales ▸', exact=True).hover()
        page.locator('li.menu-has-sub').filter(has_text='Customers & Sales').get_by_role(
            'menuitem', name=entry, exact=True).click()
        page.wait_for_timeout(250)

    def open_invoices(self, page):
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Sales/Invoicing…', exact=True).click()
        page.wait_for_timeout(250)

    def workbook(self, page):
        # Screens now load as lazy chunks; wait for the fallback to be replaced.
        page.wait_for_function(
            "() => { const w = document.querySelector('.workarea'); return !!w && !w.innerText.includes('Loading…'); }",
            timeout=5000)
        return page.locator('.workarea').inner_text()

    def create_tax(self, page, name, tax_id, rate, agencies):
        page.get_by_role('button', name='New tax', exact=True).click()
        page.wait_for_timeout(150)
        page.get_by_label('Sales tax name').fill(name)
        page.get_by_label('Sales tax ID').fill(tax_id)
        page.get_by_label('Total rate').fill(rate)
        page.get_by_label('Number of individual rates').select_option(str(len(agencies)))
        page.get_by_role('button', name='Next ›', exact=True).click()
        page.wait_for_timeout(150)
        for i, (aname, aid, arate, account) in enumerate(agencies, start=1):
            page.get_by_label(f'Agency {i} name').fill(aname)
            page.get_by_label(f'Agency {i} ID').fill(aid)
            page.get_by_label(f'Agency {i} rate').fill(arate)
            page.get_by_label(f'Agency {i} account').select_option(account)
        page.get_by_role('button', name='Finish', exact=True).click()
        page.wait_for_timeout(200)

    def save_invoice_with_tax(self, page, tax_id):
        page.get_by_label('Sales tax', exact=True).select_option(tax_id)
        page.wait_for_timeout(150)
        amount = page.get_by_label('Tax amount').input_value()
        page.get_by_role('button', name='Save invoice', exact=True).click()
        page.wait_for_timeout(250)
        return amount

    def journal_lines(self, page):
        page.get_by_role('button', name='Journal', exact=True).click()
        page.wait_for_timeout(300)
        return page.locator('table[aria-label="Entry lines"]').inner_text()

    def test_view_all_matches_captured_layout(self):
        page, errors = self.sample()
        self.open_sales_taxes_list(page)
        text = self.workbook(page)
        self.assertIn('View All Sales Taxes', text)
        self.assertIn('Select a sales tax in the first table below. The associated sales tax agencies appear in the bottom table.', text)
        for heading in TABLE_HEADINGS:
            self.assertIn(heading, text)
        # Master rows and the selected tax's agency rows.
        for value in ('Synthetic City & County Tax', 'TAX001', 'Synthetic State Tax', 'TAX002',
                      'Sales Tax Agencies for Synthetic City & County Tax Sales Tax',
                      'Synthetic City Tax', 'TA001', 'Synthetic County Tax', 'TA002',
                      '2200 Synthetic Sales Tax Payable', '2210 Synthetic County Tax Payable'):
            self.assertIn(value, text)
        # Tax freight column carries the flag, not an empty cell.
        self.assertIn('Tax Freight', text)
        self.assertEqual(errors, [])
        page.close()

    def test_agencies_list_entry_opens_the_same_window(self):
        page, errors = self.sample()
        self.open_sales_taxes_list(page, 'Sales Tax Agencies')
        self.assertIn('View All Sales Taxes', self.workbook(page))
        self.assertNotIn('not modelled', self.workbook(page))
        self.assertEqual(errors, [])
        page.close()

    def test_cancel_prompt_matches_p316(self):
        page, errors = self.sample()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Sales Taxes…', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Cancel', exact=True).click()
        prompt = page.get_by_role('alertdialog', name='Cancel Sales Taxes wizard').inner_text()
        self.assertIn('Are you sure you want to cancel the Sales Taxes wizard?', prompt)
        page.get_by_role('button', name='No', exact=True).click()
        self.assertIn('What would you like to do?', self.workbook(page))
        self.assertEqual(errors, [])
        page.close()

    def test_create_edit_delete_tax_and_agency(self):
        page, errors = self.sample()
        self.open_sales_taxes_list(page)
        self.create_tax(page, 'Synthetic Split Tax', 'TSPLIT', '7.5', [
            ('Synthetic Split City', 'AGT1', '5', '2200'),
            ('Synthetic Split County', 'AGT2', '2.5', '2210'),
        ])
        text = self.workbook(page)
        self.assertIn('Synthetic Split Tax', text)
        self.assertIn('Sales Tax Agencies for Synthetic Split Tax Sales Tax', text)
        self.assertIn('Synthetic Split City', text)

        # Edit the selected agency's rate; the parent tax rate follows the agency sum.
        page.get_by_role('button', name='Select sales tax agency Synthetic Split County', exact=True).click()
        page.get_by_role('button', name='Edit agency', exact=True).click()
        page.get_by_label('Agency rate', exact=True).fill('2')
        page.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(200)
        text = self.workbook(page)
        self.assertIn('Synthetic Split County', text)

        # Delete that agency: the tax rate becomes the remaining 5%.
        page.get_by_role('button', name='Select sales tax agency Synthetic Split County', exact=True).click()
        page.get_by_role('button', name='Delete agency', exact=True).click()
        page.wait_for_timeout(200)
        self.assertNotIn('Synthetic Split County', page.locator('.workarea table').nth(1).inner_text())

        # Rename the tax, then delete it and its remaining agency.
        page.get_by_role('button', name='Select sales tax Synthetic Split Tax', exact=True).click()
        page.get_by_role('button', name='Edit tax', exact=True).click()
        page.get_by_label('Name', exact=True).fill('Synthetic Renamed Tax')
        page.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(200)
        self.assertIn('Synthetic Renamed Tax', self.workbook(page))
        page.get_by_role('button', name='Delete tax', exact=True).click()
        page.wait_for_timeout(200)
        self.assertNotIn('Synthetic Renamed Tax', page.locator('.workarea table').nth(0).inner_text())
        self.assertNotIn('Synthetic Split City', page.locator('.workarea table').nth(1).inner_text())
        self.assertEqual(errors, [])
        page.close()

    def test_invoice_tax_rate_posts_to_each_agency_account(self):
        page, errors = self.sample()
        self.open_invoices(page)
        self.assertEqual(self.save_invoice_with_tax(page, 'TAX001'), '1.50')
        self.assertIn('Posted', self.workbook(page))
        lines = self.journal_lines(page)
        self.assertIn('2200', lines)
        self.assertIn('2210', lines)
        self.assertIn('1.00', lines)
        self.assertIn('0.50', lines)
        self.assertEqual(errors, [])
        page.close()

    def test_zero_rate_tax_computes_zero_and_posts_no_tax_line(self):
        page, errors = self.sample()
        self.open_sales_taxes_list(page)
        self.create_tax(page, 'Synthetic Zero Tax', 'ZTAX', '0', [('Synthetic Zero Agency', 'ZAGT', '0', '2200')])
        self.open_invoices(page)
        self.assertEqual(self.save_invoice_with_tax(page, 'ZTAX'), '0.00')
        lines = self.journal_lines(page)
        self.assertNotIn('2200', lines)
        self.assertEqual(errors, [])
        page.close()

    def test_sales_tax_summary_report_uses_agency_lines(self):
        page, errors = self.sample()
        self.open_invoices(page)
        self.save_invoice_with_tax(page, 'TAX001')
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Accounts Receivable…', exact=True).click()
        page.wait_for_timeout(300)
        page.get_by_text('Sales Tax Summary', exact=True).click()
        page.get_by_role('button', name='Display', exact=True).click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        self.assertIn('Sales Tax Agency', text)
        self.assertIn('Synthetic City Tax', text)
        self.assertIn('Synthetic County Tax', text)
        self.assertIn('1.00', text)
        self.assertIn('0.50', text)
        self.assertIn('TOTAL', text)
        self.assertNotIn('Synthetic State Tax', text)
        self.assertEqual(errors, [])
        page.close()

    def test_blank_company_shows_empty_tax_tables(self):
        page, errors = self.blank()
        self.open_sales_taxes_list(page)
        text = self.workbook(page)
        self.assertIn('View All Sales Taxes', text)
        self.assertIn('No sales taxes are set up in this company.', text)
        self.assertIn('Sales Tax Agencies for <Sales Tax Name> Sales Tax', text)
        self.assertIn('Select a sales tax to see its agencies.', text)
        self.assertNotIn('not modelled', text)
        self.assertEqual(errors, [])
        page.close()


if __name__ == '__main__':
    unittest.main()
