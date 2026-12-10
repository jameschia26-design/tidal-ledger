"""Seeded smoke test: every module home and report group must load without a page error.

Synthetic seed only. Skipped when dist/ has not been built.
"""
import http.server, json, os, shutil, socketserver, tempfile, threading, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

SEED = {
    "company": "SMOKE SEED CO.",
    "accounts": [{"id": "1000", "desc": "Cash", "type": "Cash", "balance": 10.0}],
    "customers": [{"id": "C-1", "name": "Sample Customer", "balance": 5.0}],
    "vendors": [{"id": "V-1", "name": "Sample Vendor", "balance": -5.0}],
    "employees": [{"id": "E-1", "name": "Sample Person", "payMethod": "Hourly"}],
    "items": [{"id": "IT-1", "desc": "Sample Item", "cls": "Stock", "price": 1.0, "cost": 0.5}],
    "balances": "imported",
}
MODULES = ('Customers & Sales', 'Vendors & Purchases', 'Inventory & Services',
           'Employees & Payroll', 'Banking', 'Company', 'Business Status')
GROUPS = ('General Ledger', 'Financial Statements', 'Accounts Receivable',
          'Accounts Payable', 'Inventory', 'Payroll')


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=kw.pop('directory'), **kw)

    def log_message(self, fmt, *args): pass


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class SeededSmoke(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='figtree-smoke-')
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
        cls.browser.close(); cls.pw.stop(); cls.httpd.shutdown(); cls.httpd.server_close()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_modules_and_report_groups_load_cleanly(self):
        page = self.browser.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Explore a sample company').click()
        page.wait_for_timeout(600)
        for nav in MODULES:
            page.get_by_role('button', name=nav).first.click()
            page.wait_for_timeout(250)
        for group in GROUPS:
            page.get_by_role('button', name='Reports & Forms', exact=True).click()
            page.get_by_role('menuitem', name=group).click()
            page.wait_for_timeout(250)
        page.close()
        # A missing backend answers 404 for the session probe; that is not a page error.
        self.assertEqual([e for e in errors if 'Failed to load resource' not in e], [])


if __name__ == '__main__':
    unittest.main()
