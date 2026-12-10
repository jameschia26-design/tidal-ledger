"""New Company and .ptb import, in a real browser against the built app.

Builds a synthetic .ptb (ZIP with printable chart/party records) so no real
company data is stored in the repository. Requires dist/ and Playwright.
"""
import http.server, os, shutil, socketserver, struct, tempfile, threading, unittest, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=kw.pop('directory'), **kw)

    def log_message(self, fmt, *args): pass


def make_forged_ptb(path):
    good = path + '.good'
    make_ptb(good)
    with open(good, 'rb') as f:
        data = bytearray(f.read())
    os.unlink(good)
    for sig, size_at in ((b'PK\x03\x04', 22), (b'PK\x01\x02', 24)):
        at = data.index(sig)
        struct.pack_into('<I', data, at + size_at, 10)
    with open(path, 'wb') as f:
        f.write(data)


def make_junk_ptb(path):
    """A backup whose party pages carry binary noise before the real records."""
    chart = b'\x00'.join([b'CASH', b'1000', b'Cash', b'4000', b'Sales'])
    cust = b'\x00'.join([b'M#4', b'ACME CUSTOMER', b'%$g'])
    vend = b'\x00'.join([b'v,O#4', b'ACME VENDOR', b'z]A', b'OTHER VENDOR'])
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('CHART.DAT', chart)
        z.writestr('CUSTOMER.DAT', cust)
        z.writestr('VENDOR.DAT', vend)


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

    def test_blank_company_modules_do_not_crash(self):
        errors = []
        self.page.on('pageerror', lambda e: errors.append(str(e)))
        self.page.get_by_role('button', name='Create a new company').click()
        self.page.get_by_label('Company name').fill('Blank Modules Co')
        self.page.get_by_role('button', name='Create Company').click()
        self.page.wait_for_timeout(400)
        for nav in ['Customers & Sales', 'Vendors & Purchases', 'Inventory & Services', 'Employees & Payroll', 'Banking', 'Company']:
            self.page.get_by_role('button', name=nav, exact=True).click()
            self.page.wait_for_timeout(200)
        self.page.get_by_role('button', name='Inventory & Services', exact=True).click()
        self.page.locator('.tile').filter(has_text='Jobs').first.click()
        self.page.wait_for_timeout(300)
        for tab in ['Phases', 'Tickets', 'Cost']:
            self.page.get_by_role('tab', name=tab, exact=True).click()
            self.page.wait_for_timeout(150)
        self.assertEqual(errors, [])

    def test_logo_file_dialogs_and_window_controls(self):
        self.page.get_by_role('button', name='Explore a sample company').click()
        self.page.wait_for_timeout(300)
        self.assertEqual(self.page.locator('.topmenu-app').evaluate('(e) => e.tagName'), 'BUTTON')
        self.page.get_by_role('button', name='Customers & Sales', exact=True).click()
        self.page.locator('.tile').filter(has_text='Customers').first.click()
        self.page.wait_for_timeout(300)
        self.page.locator('button[data-window="max"]').first.click()
        self.assertEqual(self.page.locator('section.win-max').count(), 1)
        self.page.locator('button[data-window="min"]').first.click()
        self.assertEqual(self.page.locator('section.win-min').count(), 1)
        self.page.get_by_role('button', name='File', exact=True).click()
        self.page.get_by_role('menuitem', name='New Company…').click()
        self.assertEqual(self.page.get_by_role('dialog').count(), 1)
        self.page.get_by_role('button', name='Cancel', exact=True).click()
        self.page.locator('.topmenu-app').first.click()
        self.assertEqual(self.page.locator('.hero').count(), 1)

    def test_forged_zip_size_is_rejected(self):
        forged = os.path.join(self.tmp, 'Forged Co.ptb')
        make_forged_ptb(forged)
        self.page.get_by_role('button', name='File', exact=True).click()
        self.page.get_by_role('menuitem', name='Import Backup (.ptb)…').click()
        self.page.set_input_files('input[aria-label="Choose a .ptb backup or Fig Tree company file"]', forged)
        self.page.wait_for_timeout(1500)
        text = self.page.locator('.alert').first.inner_text()
        self.assertTrue('size does not match' in text or 'beyond its declared size' in text, text)
        self.assertNotIn('Forged Co', self.page.locator('.statusbar').inner_text())

    def test_gutter_on_new_company(self):
        self.page.get_by_role('button', name='Create a new company').click()
        dialog = self.page.locator('.dialog').bounding_box()
        field = self.page.get_by_label('Company name').bounding_box()
        self.assertGreaterEqual(field['x'] - dialog['x'], 12)
        self.assertGreaterEqual(dialog['x'] + dialog['width'] - (field['x'] + field['width']), 12)

    def test_ptb_import_drops_binary_junk_from_parties(self):
        junk = os.path.join(self.tmp, 'Junk Co.ptb')
        make_junk_ptb(junk)
        self.page.get_by_role('button', name='File', exact=True).click()
        self.page.get_by_role('menuitem', name='Import Backup (.ptb)…').click()
        self.page.set_input_files('input[aria-label="Choose a .ptb backup or Fig Tree company file"]', junk)
        self.page.get_by_role('dialog', name='Import Company Backup').wait_for(timeout=30000)
        # The junk runs are dropped before the counts are shown.
        note = self.page.get_by_role('dialog', name='Import Company Backup').inner_text()
        self.assertIn('2 vendors', note)
        self.assertIn('1 customer', note)
        self.page.get_by_role('button', name='Open in This Session').click()
        self.page.wait_for_timeout(500)
        self.page.get_by_role('button', name='Vendors & Purchases', exact=True).click()
        self.page.locator('.tile').filter(has_text='Vendors').first.click()
        self.page.wait_for_timeout(400)
        table = self.page.locator('table').inner_text()
        self.assertIn('ACME VENDOR', table)
        self.assertNotIn('v,O#4', table)
        self.assertNotIn('z]A', table)

    def test_ptb_import_fills_chart_and_parties(self):
        self.page.get_by_role('button', name='File', exact=True).click()
        self.page.get_by_role('menuitem', name='Import Backup (.ptb)…').click()
        self.page.set_input_files('input[aria-label="Choose a .ptb backup or Fig Tree company file"]', self.ptb)
        self.page.get_by_role('dialog', name='Import Company Backup').wait_for(timeout=30000)
        self.page.get_by_role('button', name='Open in This Session').click()
        self.page.wait_for_timeout(500)
        self.assertIn('Synthetic Co', self.page.locator('.statusbar').inner_text())
        self.page.get_by_role('button', name='Maintain', exact=True).click()
        self.page.get_by_role('menuitem', name='Chart of Accounts').click()
        self.page.wait_for_timeout(400)
        table = self.page.locator('table').inner_text()
        self.assertIn('Cash', table)
        self.assertNotIn('No accounts match', table)


if __name__ == '__main__':
    unittest.main()
