"""Cards 252, 259 and 263: print stylesheet, working Print/Excel/Reports buttons
and the Journal button on documents.

Serves the built dist/ over a throwaway local HTTP server and drives the demo
flow in headless Chromium. Synthetic demo data only. Skipped when dist/ has not
been built.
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
class PrintAndJournal(unittest.TestCase):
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

    def demo(self):
        page = self.browser.new_page(viewport={'width': 1024, 'height': 768})
        self.errors = []
        page.on('pageerror', lambda e: self.errors.append(str(e)))
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_text('Explore a sample company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        return page

    def close(self, page):
        self.assertEqual(self.errors, [], 'page errors while driving the preview')
        page.close()

    def display(self, page, group, report):
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name=f'{group}…', exact=True).click()
        page.wait_for_timeout(250)
        page.locator('.sel-report', has_text=report).first.click()
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(300)

    def test_print_media_hides_app_chrome(self):
        page = self.demo()
        self.display(page, 'Financial Statements', '<Standard> Balance Sheet')
        page.emulate_media(media='print')
        self.assertFalse(page.locator('.topmenu').is_visible(), 'menu bar must not print')
        self.assertFalse(page.locator('.navpane').is_visible(), 'navigation must not print')
        self.assertFalse(page.locator('.statusbar').is_visible(), 'status bar must not print')
        self.assertTrue(page.get_by_text('Total Assets').first.is_visible(), 'report body must print')
        page.emulate_media(media='screen')
        self.assertTrue(page.locator('.topmenu').is_visible())
        self.close(page)

    def open_window(self, page, menu, entry, sub=None):
        page.get_by_role('button', name=menu, exact=True).click()
        if sub:
            page.get_by_role('menuitem', name=sub).hover()
            page.wait_for_timeout(150)
        page.get_by_role('menuitem', name=entry, exact=True).click()
        page.wait_for_timeout(250)

    def test_no_unavailable_titles_left_in_wired_windows(self):
        page = self.demo()
        for menu, sub, entry in (('Analysis', None, 'Cash Flow Manager…'), ('Maintain', None, 'Budgets…'),
                                 ('Tasks', 'Time/Expense', 'Weekly Timesheet…')):
            self.open_window(page, menu, entry, sub)
            dialog = page.get_by_role('dialog')
            if dialog.count():
                dialog.get_by_role('button', name='Close', exact=True).last.click()
            titles = page.locator('.workarea button[title]').evaluate_all('(els) => els.map(e => e.title)')
            self.assertFalse([t for t in titles if 'not available in this preview' in t],
                             f'{entry} still advertises an unavailable control: {titles}')
        self.close(page)

    def test_cash_flow_excel_writes_the_visible_rows(self):
        page = self.demo()
        self.open_window(page, 'Analysis', 'Cash Flow Manager…')
        page.get_by_role('dialog').get_by_role('button', name='Close', exact=True).last.click()
        window = page.get_by_role('region', name='Cash Flow Manager')
        print_btn = window.locator('button[title^="Print:"]')
        self.assertFalse(print_btn.is_disabled(), 'Print must be wired to the browser print dialog')
        with page.expect_download() as caught:
            window.get_by_role('button', name='Excel', exact=True).click()
        download = caught.value
        self.assertEqual(download.suggested_filename, 'cash-flow.csv')
        with open(download.path(), encoding='utf-8') as f:
            text = f.read().splitlines()
        self.assertEqual(text[0], 'Cash Flow Manager,Starting Cash')
        self.assertEqual(text[1], 'Account ID,Description,Starting Balance')
        self.assertTrue(any(line.startswith('Total,') for line in text), 'CSV must carry the on-screen total')
        self.close(page)

    def test_budgets_excel_and_reports_are_wired(self):
        page = self.demo()
        self.open_window(page, 'Maintain', 'Budgets…')
        window = page.get_by_role('region', name='Maintain Budgets')
        with page.expect_download() as caught:
            window.get_by_role('button', name='Excel', exact=True).click()
        self.assertEqual(caught.value.suggested_filename, 'budgets.csv')
        with open(caught.value.path(), encoding='utf-8') as f:
            header = f.read()
        self.assertTrue(header.startswith('Account ID,Account Name,Total,1/31/26'))
        window.locator('button[title^="Reports:"]').click()
        # The report is a lazy chunk; wait for it instead of a fixed delay.
        page.wait_for_function("() => (document.querySelector('.workarea')?.innerText ?? '').includes('Report')", timeout=5000)
        self.assertIn('Report', page.locator('.workarea').inner_text())
        self.close(page)

    def test_receipt_journal_button_shows_the_posted_entry(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Receipts…', exact=True).click()
        page.wait_for_timeout(250)
        journal = page.get_by_role('button', name='Journal', exact=True)
        self.assertTrue(journal.is_disabled(), 'no receipt has posted yet')
        self.assertEqual(journal.get_attribute('title'), 'This document has no journal entry')
        page.get_by_role('button', name='Pay', exact=True).first.click()
        page.get_by_role('button', name='Record receipt', exact=True).click()
        page.wait_for_timeout(250)
        status = page.locator('.ok[role="status"]').first.inner_text()
        self.assertIn('general journal', status)
        journal = page.get_by_role('button', name='Journal', exact=True)
        self.assertFalse(journal.is_disabled(), 'the receipt posted, so its entry must be reachable')
        journal.click()
        page.wait_for_timeout(250)
        detail = page.get_by_role('region', name='General Journal List')
        self.assertIn('R00', detail.inner_text())
        lines = detail.get_by_role('table', name='Entry lines')
        self.assertTrue(lines.is_visible(), 'the posted entry lines must be shown')
        amount = lambda t: float(t.replace('$', '').replace(',', ''))
        totals = [amount(t) for t in lines.locator('tfoot .num').all_inner_texts()]
        self.assertGreater(totals[0], 0)
        self.assertEqual(totals[0], totals[1], 'entry must balance')
        self.close(page)

if __name__ == '__main__':
    unittest.main()
