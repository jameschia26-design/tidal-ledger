"""Deferred-feature guard (cards 254, 256, 257): Collection Manager, Payment
Manager, Financial Manager and Business Analytics stay hidden, while the
implemented Cash Flow Manager stays reachable. Synthetic demo data only.

Drives the built dist/ over a throwaway local HTTP server in headless Chromium,
for the sample company and for a session-only blank company, and records
`pageerror` events so a hidden entry that still renders cannot pass silently.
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

DEFERRED = ('Collection Manager', 'Payment Manager', 'Financial Manager', 'Business Analytics')


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=DIST, **kw)

    def log_message(self, fmt, *args):  # noqa: D401 - silence test server
        pass


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class DeferredFeatures(unittest.TestCase):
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

    def open(self, blank=False):
        page = self.browser.new_page(viewport={'width': 1024, 'height': 768})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.wait_for_timeout(300)
        if blank:
            page.get_by_role('button', name='Create a new company').click()
            page.get_by_label('Company name').fill('Blank Deferred Co')
            page.get_by_role('button', name='Create Company').click()
            page.wait_for_timeout(500)
            page.get_by_role('button', name='Company', exact=True).first.click()
        else:
            page.get_by_text('Explore a sample company').click()
            page.locator('aside[aria-label="Modules"]').wait_for()
            page.get_by_role('button', name='Company', exact=True).first.click()
        page.wait_for_timeout(300)
        return page, errors

    def work_text(self, page):
        # Screens now load as lazy chunks; wait for the fallback to be replaced.
        page.wait_for_function(
            "() => { const w = document.querySelector('.workarea'); return !!w && !w.innerText.includes('Loading…'); }",
            timeout=5000)
        return page.locator('.workarea').inner_text()

    def assert_hidden_everywhere(self, page, errors, where):
        home = page.locator('.workarea').inner_text()
        self.assertIn('Company Tasks', home, where)
        for label in DEFERRED:
            self.assertNotIn(label, home, f'{where}: {label!r} still on Company home')
        page.get_by_role('button', name='Analysis', exact=True).click()
        items = page.get_by_role('menuitem').all_inner_texts()
        for label in DEFERRED:
            self.assertFalse(any(label in i for i in items),
                             f'{where}: {label!r} still in Analysis menu {items!r}')
        self.assertIn('Cash Flow Manager…', items, f'{where}: {items!r}')
        self.assertEqual(errors, [], where)

    def test_deferred_features_hidden_in_sample_company(self):
        page, errors = self.open()
        self.assert_hidden_everywhere(page, errors, 'sample company')
        page.get_by_role('menuitem', name='Cash Flow Manager…', exact=True).click()
        text = self.work_text(page)
        self.assertIn('Cash Flow Manager', text)
        self.assertIn('Expected Cash Flow Totals', text)
        self.assertEqual(errors, [])
        page.close()

    def test_deferred_features_hidden_in_blank_company(self):
        page, errors = self.open(blank=True)
        self.assertIn('Blank Deferred Co', page.locator('.statusbar').inner_text())
        self.assert_hidden_everywhere(page, errors, 'blank company')
        page.get_by_role('menuitem', name='Cash Flow Manager…', exact=True).click()
        self.assertIn('Cash Flow Manager', self.work_text(page))
        self.assertEqual(errors, [])
        page.close()


if __name__ == '__main__':
    unittest.main()
