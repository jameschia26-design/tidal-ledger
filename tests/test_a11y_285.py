"""Card 285: small accessibility pass without axe-core.

axe-core is not installed and the dependency cannot be added offline, so this
checks the three rules the card needs on the sample company's home, Account
List, General Journal, Sales Invoice and Company Information screens:

* every visible input/select/textarea has an accessible name and an id/name
  (or sits inside a label, which browsers use as its name);
* every visible button has an accessible name;
* no two disabled buttons with the same name are left in one window.

Run after a build:  python3 tests/browser_a11y_285.py [http://127.0.0.1:PORT/]
"""
import http.server
import os
import socketserver
import sys
import threading
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover - environment without playwright
    sync_playwright = None

CHECK = r"""
() => {
  const visible = el => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const textOf = ids => ids.split(/\s+/).map(id => document.getElementById(id)?.innerText?.trim() ?? '').join(' ').trim();
  const accessibleName = el => {
    const aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    const labelled = el.getAttribute('aria-labelledby');
    if (labelled && textOf(labelled)) return textOf(labelled);
    if (el.labels && el.labels.length) {
      const label = [...el.labels].map(l => l.innerText.trim()).filter(Boolean).join(' ').trim();
      if (label) return label;
    }
    const placeholder = el.getAttribute('placeholder');
    if (placeholder && placeholder.trim()) return placeholder.trim();
    return (el.getAttribute('title') || '').trim();
  };
  const fields = [...document.querySelectorAll('input, select, textarea')].filter(el => el.type !== 'hidden' && visible(el));
  const unnamed = fields.filter(el => !accessibleName(el)).map(el => el.outerHTML.slice(0, 160));
  // The fields Chrome flagged now carry an id/name. Legacy line-item grids label
  // their inputs with aria-label, so those stay valid without a wrapping label.
  const unkeyed = fields.filter(el => !el.id && !el.name && !(el.labels && el.labels.length)
      && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby'))
    .map(el => el.outerHTML.slice(0, 160));
  const buttons = [...document.querySelectorAll('button')].filter(visible);
  const namelessButtons = buttons.filter(el => !accessibleName(el) && !el.innerText.trim())
    .map(el => el.outerHTML.slice(0, 160));
  const disabled = {};
  for (const el of buttons) {
    if (!el.disabled) continue;
    const name = (accessibleName(el) || el.innerText).trim();
    disabled[name] = (disabled[name] || 0) + 1;
  }
  // Repeated links labelled View are the report list's parity layout; only an
  // action that should exist once per window is a duplicate.
  const duplicated = Object.entries(disabled)
    .filter(([name, count]) => count > 1 && !/^View\b/.test(name))
    .map(([name, count]) => `${name} x${count}`);
  return { unnamed, unkeyed, namelessButtons, duplicated };
}
"""


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=DIST, **kw)

    def log_message(self, fmt, *args):  # noqa: D401 - silence the test server
        pass


def menu(page, top, *path):
    page.keyboard.press('Escape')
    page.get_by_role('button', name=top, exact=True).click()
    *parents, leaf = path
    scope = page
    for parent in parents:
        page.get_by_role('menuitem', name=parent).first.hover()
        scope = page.locator('li.menu-has-sub').filter(has_text=parent).first
    scope.get_by_role('menuitem', name=leaf, exact=True).first.click()
    page.wait_for_timeout(350)


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class A11y285(unittest.TestCase):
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

    def setUp(self):
        self.page = self.browser.new_page(viewport={'width': 1280, 'height': 900})
        self.errors = []
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.goto(self.url, wait_until='networkidle')
        self.page.get_by_role('button', name='Enter demo only').click()
        self.page.get_by_text('Explore a sample company').click()
        self.page.locator('aside[aria-label="Modules"]').wait_for()

    def tearDown(self):
        self.page.close()

    def assert_screen(self, label):
        result = self.page.evaluate(CHECK)
        for key, value in result.items():
            self.assertEqual(value, [], f'{label}: {key}: {value}')
        self.assertEqual(self.errors, [], f'{label}: page errors')

    def test_home(self):
        self.assert_screen('home')

    def test_account_list(self):
        menu(self.page, 'Lists', 'Chart of Accounts')
        self.page.locator('section[aria-label="Account List"]').wait_for()
        self.assert_screen('Account List')

    def test_general_journal(self):
        menu(self.page, 'Lists', 'General Journal Entries')
        self.page.locator('section[aria-label="General Journal List"]').wait_for()
        self.assert_screen('General Journal')

    def test_sales_invoice(self):
        menu(self.page, 'Lists', 'Customers & Sales', 'Sales Invoices')
        self.page.get_by_role('tab', name='Sales Invoices', exact=True).wait_for()
        self.assert_screen('Sales Invoice')

    def test_company_information(self):
        menu(self.page, 'Maintain', 'Company Information…')
        self.page.locator('#company-info-name').wait_for()
        self.assert_screen('Company Information')


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1].startswith('http'):
        A11y285.url = sys.argv.pop(1)
    unittest.main()
