"""New Company and .ptb import, in a real browser against the built app.

Builds a synthetic .ptb (ZIP with printable chart/party records) so no real
company data is stored in the repository. Requires dist/ and Playwright.
"""
import http.server, os, shutil, socketserver, tempfile, threading, unittest, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=kw.pop('directory'), **kw)

    def log_message(self, *a): pass


def make_ptb(path):
    chart = b'\x00'.join([b'CASH', b'1000', b'Cash', b'4000', b'Sales', b'5000', b'Rent'])
    cust = b'\x00'.join([b'ACME CUSTOMER', b'OTHER CUSTOMER'])
    vend = b'\x00'.join([b'ACME VENDOR', b'OTHER VENDOR'])
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('CHART.DAT', chart)
        z.writestr('CUSTOMER.DAT', cust)
        z.writestr('VENDOR.DAT', vend)


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class NewCompanyAndImport(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='figtree-import-')
        site = os.path.join(cls.tmp, 'site')
        shutil.copytree(DIST, site)
        cls.ptb = os.path.join(cls.tmp, 'Synthetic Co.ptb')
        make_ptb(cls.ptb)
        cls.httpd = socketserver.TCPServer(('127.0.0.1', 0), lambda *a, **kw: _Quiet(*a, directory=site, **kw))
        cls.url = f'http://127.0.0.1:{cls.httpd.server_address[1]}/'
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close(); cls.pw.stop(); cls.httpd.shutdown(); cls.httpd.server_close()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.page = self.browser.new_page()
        self.page.goto(self.url)
        self.page.get_by_role('button', name='Enter demo only').click()
        self.page.wait_for_timeout(300)

    def tearDown(self):
        self.page.close()

    def test_new_company_creates_a_blank_company(self):
        self.page.get_by_role('button', name='Create a new company').click()
        self.page.get_by_label('Company name').fill('Test Blank Co')
        self.page.get_by_role('button', name='Create Company').click()
        self.page.wait_for_timeout(500)
        self.assertIn('Test Blank Co', self.page.locator('.statusbar').inner_text())
        self.page.get_by_role('button', name='Maintain', exact=True).click()
        self.page.get_by_role('menuitem', name='Chart of Accounts').click()
        self.page.wait_for_timeout(400)
        self.assertIn('No accounts match', self.page.locator('table').inner_text())

    def test_ptb_import_fills_chart_and_parties(self):
        self.page.get_by_role('button', name='File', exact=True).click()
        self.page.get_by_role('menuitem', name='Import Backup (.ptb)…').click()
        self.page.set_input_files('input[aria-label="Choose a .ptb backup"]', self.ptb)
        self.page.wait_for_timeout(1500)
        self.assertIn('Synthetic Co', self.page.locator('.statusbar').inner_text())
        self.page.get_by_role('button', name='Maintain', exact=True).click()
        self.page.get_by_role('menuitem', name='Chart of Accounts').click()
        self.page.wait_for_timeout(400)
        table = self.page.locator('table').inner_text()
        self.assertIn('Cash', table)
        self.assertNotIn('No accounts match', table)


if __name__ == '__main__':
    unittest.main()
