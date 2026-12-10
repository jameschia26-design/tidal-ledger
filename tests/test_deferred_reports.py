"""Card 257 regression: the deferred reports stay hidden, with no dead entry.

Serves the built dist/ and drives headless Chromium in the sample company and
in a session-only synthetic blank company. Daily Register, Internal Accounting
Review and Report Styles must not appear on Company home, the Account List, the
General Journal List or the Reports & Forms menu, Report Groups must still
open, and both flows must raise no page errors. Synthetic data only; skipped
when dist/ has not been built.
"""

import http.server
import os
import socketserver
import threading
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover - environment without playwright
    sync_playwright = None

GONE = ("Daily Register", "Internal Accounting Review", "Report Styles")


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=DIST, **kw)

    def log_message(self, fmt, *args):  # noqa: D401 - silence test server
        pass


@unittest.skipUnless(os.path.isdir(DIST), "dist/ not built")
@unittest.skipUnless(sync_playwright, "playwright not installed")
class DeferredReports(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = socketserver.TCPServer(("127.0.0.1", 0), _Quiet)
        cls.url = f"http://127.0.0.1:{cls.httpd.server_address[1]}/"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        assert sync_playwright is not None
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def new_page(self):
        page = self.browser.new_page(viewport={"width": 1024, "height": 768})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        return page, errors

    def enter_demo(self, page):
        page.goto(self.url)
        page.get_by_role("button", name="Enter demo only").click()
        page.get_by_role("button", name="Open an existing company").wait_for()

    def sample(self):
        page, errors = self.new_page()
        self.enter_demo(page)
        page.get_by_text("Explore a sample company").click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        page.wait_for_timeout(250)
        return page, errors

    def blank(self):
        page, errors = self.new_page()
        self.enter_demo(page)
        page.get_by_role("button", name="File", exact=True).click()
        page.get_by_role("menuitem", name="New Company…", exact=True).click()
        page.get_by_label("Company name").fill("Synthetic Blank Co.")
        page.get_by_role("button", name="Create Company").click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        page.wait_for_timeout(250)
        return page, errors

    def work_text(self, page):
        # Screens now load as lazy chunks; wait for the fallback to be replaced.
        page.wait_for_function(
            "() => { const w = document.querySelector('.workarea'); return !!w && !w.innerText.includes('Loading…'); }",
            timeout=5000,
        )
        return page.locator(".workarea").inner_text()

    def assert_gone(self, text, where):
        for label in GONE:
            self.assertNotIn(label, text, f"{where}: {label} is still offered")

    def walk(self, page):
        # Company home: only the three remaining company reports, no deferred rows.
        page.get_by_role("button", name="Company", exact=True).first.click()
        home = self.work_text(page)
        self.assertIn("Company Reports", home)
        for kept in ("General Ledger", "Audit Trail Report", "Find Transactions Report"):
            self.assertIn(kept, home, f"Company home lost {kept}")
        self.assert_gone(home, "Company home")
        self.assertNotIn("Print Daily Register", page.content())
        self.assertNotIn("Print Internal Accounting Review", page.content())

        # Account List: no Internal Accounting Review placement shortcut.
        page.get_by_role("button", name="Lists", exact=True).click()
        page.get_by_role("menuitem", name="Chart of Accounts", exact=True).click()
        accounts = self.work_text(page)
        self.assertIn("Account List", accounts)
        self.assert_gone(accounts, "Account List")

        # General Journal List: no Internal Accounting Review placement shortcut.
        page.get_by_role("button", name="Lists", exact=True).click()
        page.get_by_role("menuitem", name="General Journal Entries", exact=True).click()
        journal = self.work_text(page)
        self.assertIn("General Journal List", journal)
        self.assert_gone(journal, "General Journal List")

        # Reports & Forms: menu clean, Report Groups still opens.
        page.get_by_role("button", name="Reports & Forms", exact=True).click()
        menu = page.locator(".menu").first.inner_text()
        self.assert_gone(menu, "Reports & Forms menu")
        self.assertIn("Report Groups", menu)
        page.get_by_role("menuitem", name="Report Groups…", exact=True).click()
        # The redesign changed heading case; the point is that the window is the deferred report pane.
        self.assertIn("reports & forms", self.work_text(page).lower())

    def test_sample_company_hides_deferred_reports(self):
        page, errors = self.sample()
        try:
            self.walk(page)
        finally:
            page.close()
        self.assertEqual(errors, [], f"sample company page errors: {errors}")

    def test_blank_company_hides_deferred_reports(self):
        page, errors = self.blank()
        try:
            self.assertIn("Synthetic Blank Co.", page.locator("body").inner_text())
            self.walk(page)
        finally:
            page.close()
        self.assertEqual(errors, [], f"blank company page errors: {errors}")


if __name__ == "__main__":
    unittest.main()
