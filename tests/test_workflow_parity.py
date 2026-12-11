"""Workflow-parity guard: the reference Peachtree layout elements matched from
captures must stay present. Synthetic demo data only.

Serves the built dist/ over a throwaway local HTTP server and drives the demo
flow in headless Chromium. Skipped when dist/ has not been built.
"""
import http.server
import os
import socketserver
import threading
import unittest

def norm(t):
    """Captured evidence labels say Peachtree; the app is branded Fig Tree."""
    return t.replace('Fig Tree', 'Peachtree')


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
class WorkflowParity(unittest.TestCase):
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

    def assert_order(self, text, labels, window):
        cursor = 0
        for label in labels:
            found = text.find(label, cursor)
            self.assertNotEqual(found, -1, f'{window}: {label!r} missing from {text!r}')
            cursor = found + len(label)

    def wait_text(self, page, text, timeout=5000):
        # A screen is a React.lazy chunk now, so wait for its content instead of a fixed delay.
        # innerText skips hidden elements, so a matching <option> does not satisfy the wait.
        page.wait_for_function(
            "text => (document.querySelector('.workarea')?.innerText ?? '').includes(text)",
            arg=text, timeout=timeout)

    def work_text(self, page, text):
        self.wait_text(page, text)
        return page.locator('.workarea').inner_text()

    def demo(self):
        page = self.browser.new_page(viewport={'width': 1024, 'height': 768})
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_text('Explore a sample company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        return page

    def test_startup_matches_c1(self):
        page = self.browser.new_page(viewport={'width': 1024, 'height': 768})
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        self.assertIn('Other Tasks:', page.locator('.startup-other').inner_text())
        menus = page.locator('.topmenu .menu-btn').all_inner_texts()
        self.assertEqual(menus, ['File', 'Options', 'Services', 'Help'])
        page.close()

    def test_menus_match_p18_p20_rf1(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        tasks = page.locator('.menu').first.inner_text()
        for entry in ('Quotes & Sales Orders', 'Sales/Invoicing', 'Receipts', 'Select for Deposit',
                      'Purchase Orders', 'Purchases/Receive Inventory', 'Bills', 'Write Checks',
                      'Account Register', 'General Journal Entry', 'Account Reconciliation', 'Void Checks'):
            self.assertIn(entry, norm(tasks))
        page.keyboard.press('Escape')
        page.get_by_role('button', name='Tasks', exact=True).click()
        # Four captured groups remain; the fifth held the Write Letters stub removed
        # under board card 262, so no empty group is left behind.
        self.assertEqual(page.locator('.menu[role="menu"] > li[role="separator"]').count(), 4,
                         'Tasks menu must keep four group separators after the Letters removal')
        # Deliberate removal (board cards 230, 254): Shipments and Proposals are gone.
        self.assertNotIn('Shipments', norm(tasks))
        self.assertNotIn('Proposals', norm(tasks))
        page.keyboard.press('Escape')
        page.get_by_role('button', name='Maintain', exact=True).click()
        maintain = page.locator('.menu').first.inner_text()
        for entry in ('Customers/Prospects', 'Vendors', 'Employees/Sales Reps', 'Payroll',
                      'Chart of Accounts', 'Budgets', 'Inventory Items', 'Item Prices', 'Job Costs',
                      'Fixed Assets', 'Company Information', 'Memorized Transactions',
                      'Default Information', 'Sales Taxes', 'Users'):
            self.assertIn(entry, norm(maintain))
        page.keyboard.press('Escape')
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        rf = page.locator('.menu').first.inner_text()
        for entry in ('Forms', 'Report Groups'):  # cards 231/257 removed Crystal Report Designer and the three deferred reports
            self.assertIn(entry, norm(rf))
        page.keyboard.press('Escape')
        page.get_by_role('button', name='Options', exact=True).click()
        options = page.locator('.menu').first.inner_text()
        for entry in ('Global', 'Start with Last Opened Company', 'Settings'):
            self.assertIn(entry, norm(options))
        # Card 249: Default Information has one home, under Maintain.
        self.assertNotIn('Default Information', norm(options))
        # Deliberate removals (board cards 219, 234): no system date or internet setup.
        self.assertNotIn('Change System Date', norm(options))
        self.assertNotIn('Define Internet Connection', norm(options))
        page.close()

    def test_menu_entries_land_on_the_captured_window(self):
        """Each captured Tasks/Lists entry must open its own window, not just the module home."""
        cases = [
            ('Tasks', 'Account Reconciliation…', 'Account Reconciliation'),
            ('Tasks', 'Write Checks…', 'Write Checks'),
            ('Tasks', 'Select for Deposit…', 'Select for Deposit'),
            ('Tasks', 'Account Register…', 'Account Register'),
            ('Tasks', 'Sales/Invoicing…', 'Sales Invoices'),
            ('Tasks', 'Enter Bills…', 'Vendor Bills'),
            ('Tasks', 'Inventory Adjustments…', 'Adjustments'),
            ('Tasks', 'Select for Payroll Entry…', 'Add earning'),
            ('Tasks', 'Credit Memos…', 'Net credit due'),
            ('Tasks', 'Vendor Credit Memos…', 'Other applied payments'),
            ('Lists', 'Chart of Accounts', 'Account List'),
        ]
        for menu, entry, target in cases:
            page = self.demo()
            page.get_by_role('button', name=menu, exact=True).click()
            if entry == 'Enter Bills…':
                page.get_by_role('menuitem', name='Bills').hover()
                page.wait_for_timeout(150)
            page.get_by_role('menuitem', name=entry, exact=True).click()
            self.wait_text(page, target)
            selected = page.get_by_role('tab', name=target, exact=True)
            if selected.count() == 0:
                self.assertIn(target, page.locator('.workarea').inner_text(), f'{entry} did not open {target}')
            page.close()

    def test_finance_charge_and_void_checks_match_p78_p79(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Finance Charge…', exact=True).click()
        text = self.work_text(page, 'Calculate Finance Charges')
        self.assert_order(text, ['Calculate Finance Charges', 'OK', 'Cancel', 'Help',
                                 'Starting Customer Only', 'Starting Customer:', 'Ending Customer:',
                                 'Type Mask', 'Date'], 'finance charge')
        page.close()

        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Void Checks…', exact=True).click()
        text = self.work_text(page, 'Void Existing Checks')
        self.assert_order(text, ['Void Existing Checks', 'Account ID:', 'Void Date:', 'Number', 'Date',
                                 'Source', 'Amount', 'Payee', 'Void', 'Close', 'Help'], 'void checks')
        page.close()

    def test_select_for_purchase_orders_matches_p82(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Select for Purchase Orders…', exact=True).click()
        text = self.work_text(page, 'Select for Purchase Orders - Filter Selection')
        self.assert_order(text, [
            'Select for Purchase Orders - Filter Selection', 'OK', 'Cancel', 'Help',
            'Select items with', 'Item ID:', 'Select:', 'Item Class:', 'Stock', 'Assembly',
            'Non-stock', 'Service', 'Labor', 'Item Type:', 'From:', 'To:',
            'And items with', 'Vendor ID:', 'Buyer ID:',
            'Display a list of items', 'Based on:', 'Quantity Available', 'Quantity On Hand',
            'As of:', 'And stock status:', 'Out of stock', 'Below minimum stock',
            'At or above minimum stock', 'And set order quantity to:',
            'Greater of reorder quantity and quantity needed to bring to minimum',
            'Bring quantity up to minimum stock', 'Reorder quantity',
            'Quantity needed to fill SOs only',
        ], 'select for purchase orders')
        page.close()

    def test_reconciliation_matches_p24(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Account Reconciliation…', exact=True).click()
        text = self.work_text(page, 'Account to Reconcile')
        for label in ('Account to Reconcile', 'Show', 'Statement Date', 'Uncleared', 'Cleared',
                      'Autocleared', 'New Bank Record', 'Interest Income', 'Service Charges',
                      'Statement Ending Balance', 'Outstanding Checks', 'Deposits in Transit',
                      'GL (System) Balance', 'Unreconciled Difference', 'Beginning Transactions'):
            self.assertIn(label, norm(text))
        for column in ('Status', 'Reference', 'Deposit/Bank Credit', 'Check/Bank Debit', 'Payee/Description'):
            self.assertIn(column, norm(text))
        for action in ('OK', 'Range', 'Print', 'Find', 'Row', 'Banking', 'Import', 'Detail', 'Adjust', 'Reports', 'Help'):
            self.assertIn(action, norm(text))
        self.assertNotIn('Discard changes', norm(text), 'recon has one exit: title-bar Close, not a toolbar Discard')
        page.close()

    def test_deposit_matches_p31(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Select for Deposit…', exact=True).click()
        text = self.work_text(page, 'Select for Deposit')
        for label in ('Select for Deposit', 'Account ID', 'Deposit Ticket Date', 'Deposit Ticket ID',
                      'Received From', 'Payment Method', 'Check/Ref No.', 'Total Cash',
                      'Total Checks', 'Total Other', 'Total Deposit'):
            self.assertIn(label, norm(text))
        page.close()

    def test_register_matches_p38(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Account Register…', exact=True).click()
        text = self.work_text(page, 'Account Register')
        for label in ('Account Register', 'Cash Account', 'Show transactions for', 'Sort By', 'Total'):
            self.assertIn(label, norm(text))
        for column in ('Edit', 'Date', 'Type', 'Reference', 'Payee/Paid By', 'GL Account', 'Memo',
                       'Payment', 'Receipt', 'Sales Tax', 'Balance'):
            self.assertIn(column, norm(text))
        for action in ('Select', 'Memorize', 'Refresh', 'Delete', 'Reconcile'):
            self.assertIn(action, norm(text))
        self.assertNotIn('Event', norm(text), 'card 262 removed the Event stub')
        self.assertNotIn('Recur', norm(text), 'card 262 removed the Recur stub')
        page.close()

    def test_report_view_matches_p48(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='General Ledger').click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(300)
        view = page.locator('.workarea').inner_text()
        for label in ('Close', 'Save', 'Print', 'Options', 'Columns', 'Fonts', 'Setup', 'Hide',
                      'Excel', 'PDF', 'Find', 'Help'):
            self.assertIn(label, norm(view))
        self.assertNotIn('E-mail', norm(view), 'card 260 hid the E-mail stub')
        for label in ('SYNTHETIC DEMO CO.', 'Filter Criteria includes:'):
            self.assertIn(label, norm(view))
        self.assertIn('For the Period From', norm(view))
        page.get_by_text('Close', exact=True).first.click()
        page.wait_for_timeout(150)
        page.get_by_role('button', name='Company Reports', exact=True).click()
        page.locator('.sel-report', has_text='Audit Trail Report').first.click()
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(300)
        audit = page.locator('.workarea').inner_text()
        for column in ('Date', 'Time', 'User Name', 'Action', 'Window Name', 'Transaction ID',
                       'Transaction Reference', 'Amount'):
            self.assertIn(column, norm(audit))
        self.assertIn('All Actions', norm(audit))
        page.close()

    def test_inventory_windows_match_p44_p45(self):
        page = self.demo()
        page.get_by_role('button', name='Inventory & Services').first.click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Inventory Items', exact=True).first.click()
        page.wait_for_timeout(200)
        page.get_by_role('tab', name='Adjustments', exact=True).click()
        page.wait_for_timeout(200)
        adj = page.locator('.workarea').inner_text()
        for label in ('Inventory Adjustments', 'Item ID', 'Reference', 'Name', 'Date', 'Job',
                      'GL Source acct', 'Unit cost', 'Quantity on-hand', 'Adjust quantity by',
                      'Reason to adjust', 'New quantity'):
            self.assertIn(label, norm(adj))
        for action in ('New', 'List', 'Save', 'Delete', 'Serial No', 'Help'):
            self.assertIn(action, norm(adj))
        page.get_by_role('tab', name='Build Assemblies', exact=True).click()
        page.wait_for_timeout(200)
        build = page.locator('.workarea').inner_text()
        for label in ('Build/Unbuild Assemblies', 'Item ID', 'Description', 'Date', 'Reference',
                      'Qty Available', 'Qty on Hand', 'Qty to Build', 'New Qty on Hand',
                      'Build', 'Unbuild', 'Components Used in Build', 'Qty Required',
                      'Supervisor', 'Reason'):
            self.assertIn(label, norm(build))
        page.close()

    def test_jobs_and_tickets_match_p42_p43(self):
        page = self.demo()
        page.get_by_role('button', name='Inventory & Services').first.click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Jobs', exact=True).first.click()
        jobs = self.work_text(page, 'Maintain Jobs')
        for label in ('Maintain Jobs', 'Job ID', 'Start Date', 'End Date', 'Inactive',
                      'Use phases to track job in more detail', 'General',
                      'Estimated Expenses & Revenue', 'Notes', 'Supervisor', 'For Customer',
                      'Job Address', 'Job Type', 'PO Number', 'Percent Complete',
                      'Job Beginning Balances', 'Customizable Fields', 'Second Contact',
                      'Special Instruct.', 'Site Phone #', 'Contract Date', 'Work Phone #'):
            self.assertIn(label, norm(jobs))
        page.get_by_role('tab', name='Tickets', exact=True).click()
        tickets = self.work_text(page, 'Timesheet')
        for label in ('Timesheet', 'Ticket Number', 'Whose Time Is To Be Billed?', 'Employee',
                      'Vendor', 'Why Is This Ticket Being Recorded?', 'Ticket Details',
                      'Activity Item', 'Invoice description', 'Time Details', 'Enter time',
                      'Calculate time', 'Duration', 'Start Timer', 'Billing Details',
                      'Billing status', 'Billing type', 'Billing rate', 'Payroll Details', 'Pay level'):
            self.assertIn(label, norm(tickets))
        page.close()

    def test_employee_maintain_matches_p40(self):
        page = self.demo()
        page.get_by_role('button', name='Employees & Payroll').first.click()
        page.wait_for_timeout(200)
        page.get_by_text('Employees', exact=True).first.click()
        page.wait_for_timeout(200)
        text = page.locator('.workarea').inner_text()
        for label in ('Maintain Employees & Sales Reps', 'Employee ID', 'Sales Rep', 'Inactive',
                      'General', 'Additional Info', 'Pay Info', 'Withholding Info',
                      'Vacation/Sick Time', 'Employee Fields', 'Company Fields',
                      'Add Photo', 'Employee Beginning Balances', 'Customizable Fields'):
            self.assertIn(label, norm(text))
        page.close()

    def _open_sales_reps(self, page):
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Employees/Sales Reps').hover()
        page.locator('li.menu-has-sub').filter(has_text='Employees/Sales Reps').get_by_role(
            'menuitem', name='Sales Reps…', exact=True).click()
        self.wait_text(page, 'Sales Reps (')

    def test_sales_reps_opens_the_combined_employee_window(self):
        """Card 245: Sales Reps… opens the one combined window, filtered to reps."""
        page = self.demo()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        self._open_sales_reps(page)
        work = page.locator('.workarea').inner_text()
        self.assertIn('Sales Reps (', work)
        self.assertIn('Maintain Employees & Sales Reps', work)
        self.assertIn('Commission %:', work)
        radios = page.locator('input[name="employee-kind"]')
        self.assertEqual([radios.nth(i).locator('..').inner_text() for i in range(radios.count())],
                         ['Employee', 'Sales Rep', 'Both'])
        self.assertFalse(radios.nth(0).is_checked())
        rows = page.locator('#employee-list tbody tr')
        ids = [rows.nth(i).locator('td').first.inner_text() for i in range(rows.count())]
        self.assertEqual(sorted(ids), ['E001', 'E004'], 'Sales Reps filter must hide plain employees')
        # Invoice/quote/order rep dropdowns list only reps.
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Customers & Sales').hover()
        page.get_by_role('menuitem', name='Sales Invoices', exact=True).click()
        page.get_by_label('Sales rep').first.wait_for()
        options = page.get_by_label('Sales rep').first.locator('option').all_inner_texts()
        self.assertEqual([o.split(' — ')[0] for o in options], ['E001', 'E004'])
        self.assertEqual(errors, [])
        page.close()

    def test_sales_reps_blank_company(self):
        """Card 245: a new company has no reps; nothing crashes and the dropdown says so."""
        page = self.browser.new_page(viewport={'width': 1024, 'height': 768})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_role('button', name='Create a new company').click()
        page.get_by_label('Company name').fill('Synthetic Blank Co.')
        page.get_by_role('button', name='Create Company', exact=True).click()
        page.wait_for_timeout(250)
        self._open_sales_reps(page)
        work = page.locator('.workarea').inner_text()
        self.assertIn('Sales Reps (0)', work)
        page.get_by_role('button', name='New Sales Rep', exact=True).click()
        self.wait_text(page, 'Maintain Employees & Sales Reps')
        self.assertIn('Maintain Employees & Sales Reps', page.locator('.workarea').inner_text())
        radios = page.locator('input[name="employee-kind"]')
        self.assertTrue(radios.nth(1).is_checked(), 'a new record in the rep view starts as a Sales Rep')
        self.assertIn('Commission %:', page.locator('.workarea').inner_text())
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Customers & Sales').hover()
        page.get_by_role('menuitem', name='Sales Invoices', exact=True).click()
        page.get_by_label('Sales rep').first.wait_for()
        options = page.get_by_label('Sales rep').first.locator('option').all_inner_texts()
        self.assertEqual(options, ['— none —'])
        self.assertEqual(errors, [])
        page.close()

    def test_customer_defaults_matches_p36(self):
        page = self.demo()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Customers…', exact=True).click()
        text = self.work_text(page, 'Customer Defaults')
        for label in ('Customer Defaults', 'Terms and Credit', 'Account Aging', 'Custom Fields',
                      'Finance Charges', 'Pay Methods', 'Standard Terms', 'Net due in',
                      'Discount in', 'Credit Limit', 'Credit Status', 'GL Link Accounts',
                      'GL Sales Account', 'Discount GL Account'):
            self.assertIn(label, norm(text))
        page.close()

    def test_default_information_windows_match_captures(self):
        page = self.demo()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        cases = [
            ('Vendors…', 'Vendor Defaults', ('Payment Terms', 'Account Aging', 'Custom Fields', '1099 Settings', 'Net due in', 'Discount %', 'Credit Limit', 'Expense Account')),
            ('Employees…', 'Employee Defaults', ('Pay method', 'Pay frequency')),
            ('Inventory Items…', 'Inventory Item Defaults', ('General', 'Ordering', 'GL Accts/Costing', 'Taxes/Shipping', 'Custom Fields', 'Price Levels', 'Default Item Class')),
            ('Jobs…', 'Job Defaults', ('Custom Fields',)),
            ('Statement/Invoices…', 'Statement/Invoices Defaults', ('Statement Print Options', 'Dunning Messages', 'Balances at least', 'Negative balances', 'Balance Forward')),
            ('General Ledger…', 'General Ledger Defaults', ('Rounding Account', 'Account Segments', 'Number')),
        ]
        for entry, title, labels in cases:
            page.get_by_role('button', name='Maintain', exact=True).click()
            page.get_by_role('menuitem', name='Default Information').hover()
            page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name=entry, exact=True).click()
            text = norm(self.work_text(page, title))
            self.assertIn(title, text)
            for label in labels:
                self.assertIn(label, text, f'{title}: {label}')
            if title == 'Job Defaults':
                self.assertEqual(page.get_by_label('Custom field 1 label').input_value(), 'Second Contact')
                self.assertEqual(page.get_by_label('Custom field 5 label').input_value(), 'Work Phone #')
            if title == 'General Ledger Defaults':
                page.get_by_role('tab', name='Account Segments').click()
                self.assertIn('Total Account Length', page.locator('.workarea').inner_text())
            if title in ('Statement/Invoices Defaults', 'General Ledger Defaults'):
                self.assertIn('not yet used', text, f'{title} must say it is stored only')
        self.assertEqual(errors, [])
        page.close()

    def test_defaults_remember_ok_and_discard(self):
        page = self.demo()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
        page.get_by_label('Net due in days').fill('45')
        page.get_by_role('button', name='OK', exact=True).click()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='General Ledger…', exact=True).click()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
        self.assertEqual(page.get_by_label('Net due in days').input_value(), '45')
        page.get_by_label('Net due in days').fill('99')
        page.get_by_role('button', name='Cancel', exact=True).click()
        self.assertEqual(page.get_by_label('Net due in days').input_value(), '45')
        page.close()

    def test_default_information_accounts_follow_the_session_chart(self):
        page = self.browser.new_page(viewport={'width': 1280, 'height': 900})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_text('Explore a sample company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()

        # Adding an account on the Account List must be offered by Default Information at once.
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Chart of Accounts', exact=True).click()
        page.wait_for_timeout(200)
        page.locator('section[aria-label="Account List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        dlg = page.locator('section[aria-label="Maintain Chart of Accounts"]')
        dlg.get_by_label('Account ID').fill('9500')
        dlg.get_by_label('Description').fill('Synthetic Session Account')
        dlg.get_by_label('Account type').select_option('Expense')
        dlg.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
        page.get_by_label('Expense account').wait_for()
        options = page.get_by_label('Expense account').locator('option').all_inner_texts()
        self.assertIn('9500 · Synthetic Session Account', options)
        page.get_by_role('button', name='Cancel', exact=True).click()

        # Deactivating an account the defaults point at is reported, never a silent blank.
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Chart of Accounts', exact=True).click()
        page.wait_for_timeout(200)
        page.locator('table[aria-label="Chart of accounts"] tr', has_text='5000').first.dblclick()
        page.wait_for_timeout(150)
        dlg = page.locator('section[aria-label="Maintain Chart of Accounts"]')
        dlg.get_by_label('Inactive').check()
        dlg.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(150)
        page.get_by_role('button', name='Vendors & Purchases').first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text='Vendors').first.click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='New', exact=True).first.click()
        page.wait_for_timeout(250)
        win = page.locator('section[aria-label="Maintain Vendors"]')
        self.assertEqual(win.get_by_label('Expense Account', exact=True).input_value(), '')
        self.assertIn('inactive; left blank', win.inner_text())
        self.assertEqual(errors, [])
        page.close()

    def test_blank_company_vendor_defaults_stay_empty(self):
        page = self.browser.new_page(viewport={'width': 1024, 'height': 768})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_role('button', name='Create a new company').click()
        page.get_by_label('Company name').fill('Synthetic Blank Defaults Co.')
        page.get_by_role('button', name='Create Company', exact=True).click()
        page.wait_for_timeout(250)
        # The defaults dialogs list this company's empty chart, not the sample's.
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
        page.get_by_label('Expense account').wait_for()
        options = page.get_by_label('Expense account').locator('option').all_inner_texts()
        self.assertEqual(options, ['<Undefined Account>'])
        page.get_by_role('button', name='Cancel', exact=True).click()

        page.get_by_role('button', name='Vendors & Purchases').first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text='Vendors').first.click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='New', exact=True).first.click()
        page.wait_for_timeout(250)
        self.assertEqual(page.get_by_label('Expense Account', exact=True).input_value(), '')
        self.assertEqual(page.get_by_label('1099 Type', exact=True).input_value(), 'None')
        page.get_by_role('tab', name='Purchase Info', exact=True).click()
        text = page.locator('.workarea').inner_text()
        for expected in ('Net due in 0 days', 'Discount in 0 days', 'Discount Percent: 0.00 %'):
            self.assertIn(expected, text)
        self.assertEqual(page.get_by_label('Credit Limit', exact=True).input_value(), '0.00')

        # Customer defaults start empty too; nothing is borrowed from the sample company.
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Customers…', exact=True).click()
        page.get_by_label('Net due in').wait_for()
        self.assertEqual(page.get_by_label('Net due in').input_value(), '')
        self.assertEqual(page.get_by_label('Credit Limit').input_value(), '')
        self.assertEqual(page.get_by_label('GL Sales Account').locator('option').all_inner_texts(), ['<Undefined Account>'])
        self.assertEqual(errors, [])
        page.close()

    def test_account_dialog_matches_p22(self):
        page = self.demo()
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Chart of Accounts', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='New', exact=True).first.click()
        page.wait_for_timeout(200)
        dialog = page.locator('.workarea').inner_text()
        for label in ('Maintain Chart of Accounts', 'Account ID', 'Inactive', 'Description',
                      'Account Type', 'Account Beginning Balances', 'Period History'):
            self.assertIn(label, norm(dialog))
        for column in ('Debits', 'Credits', 'Period Activity', 'Running Balance'):
            self.assertIn(column, norm(dialog))
        order = page.locator('.workarea').inner_text()
        self.assertLess(order.index('Delete'), order.index('Change ID'), 'capture order is Delete then Change ID')
        page.close()

    def test_company_menu_opens_its_own_view(self):
        page = self.demo()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Company Information…', exact=True).click()
        self.assertIn('Maintain Company Information', self.work_text(page, 'Maintain Company Information'))
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='System').hover()
        page.locator('li.menu-has-sub').filter(has_text='System').get_by_role('menuitem', name='Change Accounting Period…').click()
        self.assertIn('Open Accounting Periods', self.work_text(page, 'Open Accounting Periods'))
        page.close()

    def test_year_end_wizard_matches_p60(self):
        page = self.demo()
        page.get_by_role('button', name='Company', exact=True).first.click()
        page.wait_for_timeout(250)
        page.get_by_text('Year-End Wizard', exact=True).first.click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        for label in ('Year-End Wizard - Welcome', 'Welcome to the Peachtree Year-End Wizard',
                      'two open payroll tax years and two open fiscal years', 'Important',
                      'Current Open Years', 'Fiscal Years', 'Payroll Tax Years',
                      'January 1, 2026 to December 31, 2026', 'January 1, 2027 to December 31, 2027',
                      'Click Next to continue.', 'Back', 'Next', 'Cancel', 'Help'):
            self.assertIn(label, norm(text))
        page.close()

    def test_no_coach_tip_on_entry(self):
        # Card 338: the floating coach tip was removed; its sentence now lives in the journal-entry help topic.
        for button, marker in ((None, None), ('Customers & Sales', 'Customers, jobs, taxes, quotes'),
                               ('Vendors & Purchases', 'Vendors, purchase orders, receiving')):
            page = self.demo()
            if button:
                page.get_by_role('button', name=button).first.click()
                self.wait_text(page, marker)  # the home is confirmed open before absence is asserted
            name = button or 'Business'
            self.assertEqual(page.locator('[aria-label="Coach tip"]').count(), 0, f'coach tip shown on {name} home')
            self.assertEqual(page.get_by_text('Which accounts are affected?').count(), 0, f'coach text shown on {name} home')
            page.close()

    def test_services_menu_matches_p85(self):
        page = self.demo()
        page.get_by_role('button', name='Services', exact=True).click()
        menu = norm(page.locator('.menu').first.inner_text())
        # Deliberate removals (board cards 218, 220-228): every online-service entry is
        # gone; only the local backup inspector the reference does not have remains.
        expected = ['Local backup inspector']
        positions = [menu.index(label) for label in expected]
        self.assertEqual(positions, sorted(positions), f'services menu order drifted: {menu!r}')
        for removed in ('Check for Updates', 'My Peachtree Account', 'Credit Card Processing',
                        'Bill Pay', 'Remote Access', 'Web Site Creation & Storefront',
                        'Obsolescence Information', 'Web Transaction Center',
                        'PeachSync Wizard', 'Resource Center'):
            self.assertNotIn(removed, menu)
        page.close()

    def test_change_period_matches_p58(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='System').hover()
        page.locator('li.menu-has-sub').filter(has_text='System').get_by_role('menuitem', name='Change Accounting Period…').click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        for label in ('Change Accounting Period', 'Cancel', 'OK', 'Help', 'Open Accounting Periods',
                      'Current Accounting Period', 'Open Fiscal Years', 'Open Payroll Tax Years',
                      '01 - Jan 01, 2026 to Jan 31, 2026', '24 - Dec 01, 2027 to Dec 31, 2027',
                      'January 1, 2027 to December 31, 2027'):
            self.assertIn(label, norm(text))
        page.close()

    def open_change_period(self, page):
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='System').hover()
        page.locator('li.menu-has-sub').filter(has_text='System').get_by_role('menuitem', name='Change Accounting Period…').click()
        page.wait_for_timeout(300)

    def test_change_period_updates_the_shared_period_state(self):
        # 209: periods 13-24 used to be listed but missing from the shared PERIODS,
        # so OK did nothing; a closed period also became current without a warning.
        page = self.demo()
        self.open_change_period(page)
        page.get_by_role('option', name='15 - Mar 01, 2027 to Mar 31, 2027').click()
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(400)
        status = page.locator('.statusbar').inner_text()
        self.assertIn('Accounting period 15', status)
        self.assertIn('2027-03-01 to 2027-03-31', status)
        self.open_change_period(page)
        self.assertEqual(page.get_by_label('Current Accounting Period').input_value(),
                         '15 - Mar 01, 2027 to Mar 31, 2027')
        page.get_by_role('option', name='05 - May 01, 2026 to May 31, 2026').click()
        self.assertIn('Period 5 is Closed', page.get_by_role('status').first.inner_text())
        page.get_by_role('button', name='Cancel', exact=True).click()
        page.close()

    def test_banking_receive_money_opens_the_receipts_tab(self):
        # 209: the Banking tile fell through to a tab that does not exist.
        page = self.demo()
        page.get_by_role('button', name='Banking', exact=True).click()
        page.wait_for_timeout(200)
        page.locator('.tile').filter(has_text='Receive Money').click()
        page.wait_for_timeout(300)
        self.assertEqual(page.locator('.tab.active').inner_text(), 'Receive Money')
        self.assertIn('Receive Money', page.locator('h2').first.inner_text())
        page.close()

    def test_split_receipt_claims_a_journal_post_only_when_posted(self):
        # 208: a success string from the posting callback used to read as a failure.
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Receipts…', exact=True).click()
        page.get_by_role('tab', name='Apply Receipts').click()
        page.wait_for_timeout(200)
        page.get_by_label('Apply amount for INV001').fill('20')
        page.get_by_role('button', name='Record split receipt').click()
        page.wait_for_timeout(300)
        message = page.get_by_role('status').first.inner_text()
        self.assertIn('Applied 20.00 as A001 across 1 invoice(s). Posted to the general journal.', message)
        self.assertNotIn('failed', message)
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='General Journal Entry…', exact=True).click()
        page.wait_for_timeout(400)
        self.assertIn('A001-INV001', page.locator('.workarea').inner_text())
        page.close()

    def test_weekly_timesheet_matches_p81(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Time/Expense').hover()
        page.locator('li.menu-has-sub').filter(has_text='Time/Expense').get_by_role('menuitem', name='Weekly Timesheet…').click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        self.assert_order(text, ['Time Ticket Weekly Timesheet', 'Whose Time Is To Be Billed?', 'Employee',
                                 'Vendor', 'Employee ID:', 'Employee name:', 'Copy Last Week',
                                 'Timesheet Entry', 'Week including:', 'Previous Week', 'Next Week',
                                 'Customer / Job / Administrative?', 'Customer / Job ID', 'Activity Item ID',
                                 'Billing status', 'Billing type', 'Billing rate / amount', 'Pay level',
                                 'Mon', 'Total hours', 'Daily Hours',
                                 'represents a week of daily tickets'], 'weekly timesheet')
        page.close()

    def test_budgets_and_sales_taxes_match_p72_p74(self):
        page = self.demo()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Budgets…', exact=True).click()
        text = self.work_text(page, 'Maintain Budgets')
        pos = 0
        for label in ('Maintain Budgets', 'Budget Name:', 'Description:', 'Account Filters',
                      'Department Mask:', 'Show Inactive', 'View Fiscal Year:', 'Account ID',
                      'Account Name', 'Total', '1/31/26', '10/31/26'):
            found = text.find(label, pos)
            self.assertNotEqual(found, -1, f'{label} missing from the Maintain Budgets window')
            pos = found + len(label)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Sales Taxes…', exact=True).click()
        wizard = self.work_text(page, 'Sales Taxes')
        pos = 0
        for label in ('Sales Taxes', 'What would you like to do?', 'Set up a new sales tax',
                      'Edit an existing sales tax or sales tax agency',
                      'Delete a sales tax or sales tax agency',
                      'View all sales taxes and associated agencies', 'Close the sales tax wizard'):
            found = wizard.find(label, pos)
            self.assertNotEqual(found, -1, f'{label} missing from the sales tax wizard')
            pos = found + len(label)
        # Card 244: the wizard now continues to the captured new-tax page instead
        # of explaining that setup is out of scope.
        page.get_by_role('button', name='Next ›', exact=True).click()
        new_tax = self.work_text(page, 'Set Up New Sales Tax')
        for label in ('Set Up New Sales Tax',
                      'A sales tax is comprised of one or more individual rates for a state, locality, or other taxing agency.',
                      'What is the total rate that you will charge?',
                      'How many individual rates make up this total rate?',
                      '* = required field'):
            self.assertIn(label, new_tax)
        page.close()

    def test_action_items_and_payroll_wizard_match_p34_p35(self):
        page = self.demo()
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Action Items…', exact=True).click()
        items = self.work_text(page, 'Action Items')
        self.assertEqual(page.locator('section[aria-label="Action Items"]').get_by_role('button', name='Close', exact=True).count(), 1)
        for label in ('Action Items', 'Print', 'Delete', 'Options',
                      'Alert', 'Help', 'Alerts', 'To Do', 'Events',
                      'Date Entered', 'Alert For', 'Alert Condition',
                      "All To Do's and Events", 'Filtered to display event types'):
            self.assertIn(label, items)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Payroll').hover()
        page.locator('li.menu-has-sub').filter(has_text='Payroll').get_by_role('menuitem', name='Payroll Setup…', exact=True).click()
        wizard = self.work_text(page, 'Payroll Setup Wizard')
        for label in ('Payroll Setup Wizard', 'Home', 'Payroll Options', 'Company Information',
                      'Benefits', 'Taxes', 'Setup Complete', 'Help', 'Cancel',
                      'Save for Later', 'Next'):
            self.assertIn(label, wizard)
        page.close()

    def test_payroll_setup_options_and_company_info_match_p66_p70(self):
        page = self.demo()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Payroll').hover()
        page.locator('li.menu-has-sub').filter(has_text='Payroll').get_by_role('menuitem', name='Payroll Setup…', exact=True).click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='Payroll Options', exact=True).click()
        page.wait_for_timeout(150)
        options = page.locator('.workarea').inner_text()
        pos = 0
        # Page one is the Full Service / Do It Yourself choice.
        for label in ('Payroll Options', 'Full Service Payroll', 'Do It Yourself In-House',
                      'Call 1-800-336-1420 for more information.'):
            found = options.find(label, pos)
            self.assertNotEqual(found, -1, f'{label} missing from the payroll options page')
            pos = found + len(label)
        page.get_by_role('button', name='Next ›', exact=True).click()
        page.wait_for_timeout(150)
        inhouse = page.locator('.workarea').inner_text()
        pos = 0
        for label in ('Tax Update Service', 'Do It Yourself'):  # card 237 removed Register Now
            found = inhouse.find(label, pos)
            self.assertNotEqual(found, -1, f'{label} missing from the in-house options page')
            pos = found + len(label)
        page.get_by_role('button', name='Next ›', exact=True).click()
        page.wait_for_timeout(150)
        other = page.locator('.workarea').inner_text()
        pos = 0
        for label in ('Other Payroll Options', 'Direct Deposit', 'E-filing'):
            found = other.find(label, pos)
            self.assertNotEqual(found, -1, f'{label} missing from the other options page')
            pos = found + len(label)
        page.get_by_role('button', name='Company Information', exact=True).click()
        page.wait_for_timeout(150)
        company = page.locator('.workarea').inner_text()
        pos = 0
        for label in ('Company name:', 'Federal Employer ID:', 'State Employer ID:', 'State:',
                      'State Unemployment ID:', 'State Unemployment Rate:',
                      'Do you want to record employee meals and tips?', 'required field'):
            found = company.find(label, pos)
            self.assertNotEqual(found, -1, f'{label} missing from the company information page')
            pos = found + len(label)
        page.get_by_role('button', name='Next ›', exact=True).click()
        page.wait_for_timeout(150)
        self.assertIn('You must specify a State before continuing with payroll setup.',
                      page.locator('.workarea').inner_text())
        page.close()

    def test_reports_menu_matches_p55(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        menu = norm(page.locator('.menu').first.inner_text())
        expected = ['Forms', 'Accounts Receivable', 'Accounts Payable', 'Payroll', 'General Ledger',
                    'Financial Statements', 'Inventory', 'Jobs', 'Account Reconciliation',
                    'Time/Expense', 'Company', 'Crystal Reports', 'Report Groups']
        # Deliberate removals: card 231 removed Crystal Report Designer; card 257 hid
        # Internal Accounting Review, Daily Register and Report Styles until built.
        for gone in ('Crystal Report Designer', 'Internal Accounting Review', 'Daily Register', 'Report Styles'):
            self.assertNotIn(gone, menu)
        positions = [menu.index(label) for label in expected]
        self.assertEqual(positions, sorted(positions), f'menu order drifted: {menu!r}')
        page.get_by_role('menuitem', name='Report Groups…', exact=True).click()
        self.assertIn('Reports & Forms', self.work_text(page, 'Reports & Forms'))
        page.close()

    def test_forms_invoices_match_p93(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='General Ledger').click()
        page.wait_for_timeout(250)
        page.get_by_role('tab', name='Forms', exact=True).click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='Invoices and Packing Slips', exact=True).click()
        page.wait_for_timeout(200)
        text = page.locator('.workarea').inner_text()
        for form in ('Inv w/Freight & B/O Preprinted', 'Invoice', 'Invoice Continuous', 'Negative Invoice',
                     'Packing Slip', 'Service Invoice', 'Service Invoice w/ Item Detail'):
            self.assertIn(form, norm(text))
        page.close()

    def test_forms_credit_memos_match_p92(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='General Ledger').click()
        page.wait_for_timeout(250)
        page.get_by_role('tab', name='Forms', exact=True).click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='Credit Memos', exact=True).click()
        page.wait_for_timeout(200)
        text = page.locator('.workarea').inner_text()
        for label in ('Invoices and Packing Slips', 'Checks', 'Payroll Checks', 'Credit Memos',
                      'Credit Memo', 'Credit Memo Continuous',
                      'Order Peachtree Checks and Forms', 'Preview and Print', 'Customize'):
            self.assertIn(label, norm(text))
        self.assertEqual(page.locator('#form-description').input_value(), 'Use with plain paper.')
        page.close()

    def test_forms_tab_matches_p49(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='General Ledger').click()
        page.wait_for_timeout(250)
        page.get_by_role('tab', name='Forms', exact=True).click()
        page.wait_for_timeout(250)
        text = page.locator('.workarea').inner_text()
        for label in ('Form Types', 'Customer Statements', 'Employee Labels and Letters',
                      'Purchase Orders', 'Receipts and Deposits', 'Sales Orders',
                      'Sales Orders and Quotes', 'Tax Forms', 'Vendor Labels and Letters',
                      'New Letter Template', 'Forms', 'Description', 'Close', 'Delete', 'Copy', 'Help'):
            self.assertIn(label, norm(text))
        page.get_by_role('button', name='Vendor Labels and Letters').click()
        page.wait_for_timeout(200)
        vendor = page.locator('.workarea').inner_text()
        for form in ('Disputed Charge', 'Request Credit Increase', 'Vendor Labels 1 x 10',
                     'Vendor Labels 3 x 10', 'Vendor Labels Continuous'):
            self.assertIn(form, vendor)
        page.close()

    def test_financial_statement_and_inventory_report_lists_match_p88_p87(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Financial Statements…', exact=True).click()
        page.wait_for_timeout(250)
        fin = page.locator('.sel-list').inner_text()
        self.assertIn('Balance Sheets and Income Statements', fin)
        self.assertIn('Standard Balance Sheet showing assets, liabilities, and capital.', fin)
        self.assert_order(fin, [
            '<Standard> Balance Sheet',
            '<Standard> Balance Sheet/Budg.',
            '<Standard> Cash Flow',
            '<Standard> GL Account Summary',
            '<Standard> Income - 12 Period',
            '<Standard> Income 2 yrs',
            '<Standard> Income Stmt',
            '<Standard> Income/2 Budget-Per',
            '<Standard> Income/2 Budget-YTD',
            '<Standard> Income/Budget',
            '<Standard> Income/Budget-Per',
            '<Standard> Income/Budget-YTD',
            '<Standard> Income/Earnings',
            '<Standard> Retained Earnings',
            '<Standard> Stmnt Changes',
        ], 'Financial Statements')
        page.get_by_role('button', name='Inventory', exact=True).click()
        page.wait_for_timeout(250)
        inv = page.locator('.sel-list').inner_text()
        self.assertIn('Items and Services You Buy and Sell', inv)
        self.assertIn('Quantity on hand, minimum stocking level, and reorder quantity', inv)
        self.assert_order(inv, [
            'Assemblies Adjustment Journal',
            'Assembly List',
            'Bill of Materials Report',
            'Buyer Report',
            'Component Use List',
            'Cost of Goods Sold Journal',
            'Inventory Adjustment Journal',
            'Inventory Profitability Report',
            'Inventory Reorder Worksheet',
            'Inventory Stock Status Report',
            'Inventory Unit Activity Report',
            'Inventory Valuation Report',
            'Item Costing Report',
            'Item List',
            'Item Master List',
            'Item Price List',
            'Physical Inventory List',
        ], 'Inventory')
        page.close()

    def test_income_statement_output_matches_p90(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Financial Statements…', exact=True).click()
        page.wait_for_timeout(250)
        page.locator('.sel-report', has_text='<Standard> Income Stmt').first.click()
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        self.assert_order(text, [
            'Income Stmt', 'File', 'Edit', 'Go To', 'Window', 'Help',
            'Close', 'Save', 'Print', 'Options', 'Setup', 'Hide', 'Excel', 'PDF',
            'Preview', 'Design', 'Find', 'Help',
            'Current Month', 'Year to Date',
            'Revenues', 'Total Revenues', 'Cost of Sales', 'Total Cost of Sales', 'Gross Profit',
            'Expenses', 'Total Expenses', 'Net Income',
        ], 'income statement')
        self.assertIn('SYNTHETIC DEMO CO.', norm(text))
        self.assertIn('Income Statement', norm(text))
        # 209: the 24-month list must not push this year's report to Dec 2027.
        self.assertIn('For the Twelve Months Ending December 31, 2026', norm(text))
        page.close()

    def test_balance_sheet_output_matches_p91(self):
        page = self.demo()
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Financial Statements…', exact=True).click()
        page.wait_for_timeout(250)
        page.locator('.sel-report', has_text='<Standard> Balance Sheet').first.click()
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        self.assert_order(text, [
            'Balance Sheet', 'Close', 'Save', 'Print', 'Options', 'Setup', 'Hide', 'Excel', 'PDF',
            'Preview', 'Design', 'Find', 'Help',
            'ASSETS', 'Current Assets', 'Total Current Assets',
            'Property and Equipment', 'Total Property and Equipment',
            'Other Assets', 'Total Other Assets', 'Total Assets',
            'LIABILITIES AND CAPITAL', 'Current Liabilities', 'Total Current Liabilities',
            'Long-Term Liabilities', 'Total Long-Term Liabilities', 'Total Liabilities',
            'Capital', 'Total Capital', 'Total Liabilities and Capital',
        ], 'balance sheet')
        page.close()

    def test_company_information_matches_p52(self):
        page = self.demo()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Company Information…', exact=True).click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        for label in ('Maintain Company Information', 'Cancel', 'OK', 'Help', 'Company Name',
                      'Address', 'City', 'ST', 'Zip', 'Country', 'Telephone', 'Fax',
                      'State Employer ID', 'State Unemployment ID', 'Web Site', 'E-mail',
                      'Fed Employer ID', 'Form of Business',  # 'Directory' dropped: removed under card 236
                      'Posting Method', 'Accounting Method', 'Direct Deposit',
                      'Peachtree Managed Payroll'):
            self.assertIn(label, norm(text))
        page.close()

    def test_company_information_save_reaches_the_whole_workspace(self):
        """Card 265/267: an edit updates the open company, and the sample mode says so."""
        page = self.demo()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Company Information…', exact=True).click()
        page.wait_for_timeout(250)
        name_input = page.locator('.workarea input').first
        self.assertEqual(name_input.input_value(), 'Synthetic Demo Co.')
        name_input.fill('Synthetic Demo Co. Renamed')
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(250)
        status = page.locator('.statusbar').inner_text()
        self.assertIn('Synthetic Demo Co. Renamed', status)
        self.assertIn('Sample company: changes are not saved', page.locator('.workarea').inner_text())
        # Reopening the form keeps the edit, so the screen and the workspace agree.
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Company Information…', exact=True).click()
        page.wait_for_timeout(250)
        self.assertEqual(page.locator('.workarea input').first.input_value(), 'Synthetic Demo Co. Renamed')
        # Report headers read the same company record, so the rename reaches them too.
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Financial Statements…', exact=True).click()
        page.wait_for_timeout(250)
        page.locator('.sel-report', has_text='<Standard> Balance Sheet').first.click()
        page.get_by_role('button', name='Display', exact=True).first.click()
        page.wait_for_timeout(300)
        self.assertIn('SYNTHETIC DEMO CO. RENAMED', page.locator('.workarea').inner_text())
        page.close()

    def test_purchase_tiles_land_on_their_own_window(self):
        page = self.demo()
        page.get_by_role('button', name='Vendors & Purchases').first.click()
        page.wait_for_timeout(200)
        for tile, task in (('Receive Inventory', 'Receive Inventory'), ('Bills', 'Vendor Bills'), ('Pay Bills', 'Pay Bills')):
            page.get_by_role('button', name=tile, exact=True).first.click()
            page.wait_for_timeout(250)
            self.assertEqual(page.locator('.workarea p[aria-live] strong').inner_text(), task)
            page.get_by_role('button', name='Vendors & Purchases').first.click()
            page.wait_for_timeout(250)
        page.close()

    def test_customer_home_tiles_open_their_own_windows(self):
        cases = (('Sales Taxes', 'Set Up Sales Taxes'), ('Time and Expense Tickets', 'Time Ticket'), ('Finance Charges', 'Finance'),
                 ('Quotes', 'Quotes'), ('Sales Orders', 'Sales Orders'), ('Sales Invoices', 'Sales Invoices'))
        page = self.demo()
        page.get_by_role('button', name='Customers & Sales').first.click()
        page.wait_for_timeout(200)
        for tile, marker in cases:
            page.locator('.tile', has_text=tile).first.click()
            page.wait_for_timeout(300)
            self.assertIn(marker, norm(page.locator('.workarea').inner_text()), f'{tile} opened the wrong window')
            page.get_by_role('button', name='Customers & Sales').first.click()
            page.wait_for_timeout(250)
        page.close()

    def test_purchase_order_entry_matches_p63(self):
        page = self.demo()
        page.get_by_role('button', name='Vendors & Purchases').first.click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Purchase Orders').first.click()
        text = self.work_text(page, 'Purchase Order')
        pos = 0
        for label in ('Purchase Order', 'Remit to:', 'Ship to:', 'Good thru:', 'PO No.:',
                      'Discount amount', 'Terms', 'Ship via', 'A/P account', 'Quantity',
                      'Received', 'Item', 'Description', 'GL Account', 'Unit Price', 'Amount',
                      'Job', 'Purchase order total:'):
            found = text.find(label, pos)
            self.assertNotEqual(found, -1, f'{label} missing from the purchase order window')
            pos = found + len(label)
        page.close()

    def test_customer_list_and_maintain(self):
        page = self.demo()
        page.get_by_role('button', name='Customers & Sales').first.click()
        page.get_by_role('button', name='Customers', exact=True).first.click()
        text = self.work_text(page, 'Customer ID')
        for column in ('Customer ID', 'Customer Name', 'Contact', 'Telephone 1', 'Type', 'Balance'):
            self.assertIn(column, norm(text))
        self.assertRegex(text, r'Customers Listed: \d+')
        tabs = page.locator('[role="tab"]').all_inner_texts()
        for tab in ('General', 'Contacts', 'Addresses', 'History', 'Sales Info', 'Payment & Credit'):
            self.assertIn(tab, tabs)
        page.close()

    def test_general_journal_entry(self):
        page = self.demo()
        page.get_by_role('button', name='General Journal Entry').first.click()
        page.get_by_role('button', name='New').first.click()
        text = page.locator('.workarea').inner_text()
        for column in ('Account', 'Description', 'Debit', 'Credit', 'Job'):
            self.assertIn(column, norm(text))
        self.assertIn('Out of Balance:', norm(text))
        page.close()

    def test_account_list(self):
        page = self.demo()
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Chart of Accounts', exact=True).click()
        text = self.work_text(page, 'Account ID')
        for column in ('Account ID', 'Description', 'Type', 'Running Balance'):
            self.assertIn(column, norm(text))
        self.assertRegex(text, r'Accounts listed: \d+')
        page.close()

    def test_item_maintain(self):
        page = self.demo()
        page.get_by_role('button', name='Inventory & Services').first.click()
        page.get_by_role('button', name='Inventory Items').first.click()
        text = self.work_text(page, 'General')
        tabs = page.locator('[role="tab"]').all_inner_texts()
        for tab in ('General', 'Custom Fields', 'History', 'Bill of Materials', 'Item Attributes', 'Serial Numbers'):
            self.assertIn(tab, tabs)
        self.assertIn('Subject to Commission', norm(text))
        self.assertIn('Cost Method', norm(text))
        page.close()

    def test_company_home(self):
        page = self.demo()
        page.get_by_role('button', name='Company').first.click()
        text = self.work_text(page, 'Company Tasks')
        for panel in ('Company Tasks', 'Data Maintenance', 'Year-End Wizard',
                      'Recently Used Financial Stmts', 'Company Reports',
                      'Revenue: Year to Date', 'Company Information'):
            self.assertIn(panel, norm(text))
        page.close()

    def test_payroll_home(self):
        page = self.demo()
        page.get_by_role('button', name='Employees & Payroll').first.click()
        text = self.work_text(page, 'Recently Used Employee Reports')
        for tile in ('Employees', 'Users', '1099s', 'Payroll Setup', 'Time and Expense Tickets',
                     'Pay Employees', 'Direct Deposit', 'Print Payroll Checks', 'Void Checks',
                     'Recently Used Employee Reports'):
            self.assertIn(tile, norm(text))
        page.close()


    def test_cash_flow_manager_matches_p84(self):
        page = self.demo()
        page.get_by_role('button', name='Analysis', exact=True).click()
        page.get_by_role('menuitem', name='Cash Flow Manager…', exact=True).click()
        text = self.work_text(page, 'Cash Flow Manager')
        self.assert_order(text, [
            'Cash Flow Manager', 'Time frame:', 'Next 14 days',
            'Change Cash Flow Settings', 'Starting Cash', 'Expected Incoming Cash',
            'Expected Outgoing Cash', 'Select:', 'All', 'None', '+ Add new row',
            'Include', 'Details', 'Account ID', 'Description', 'Starting Balance', 'Total:',
            'Expected Cash Flow Totals', 'Starting cash:', 'Incoming:', 'Outgoing:',
            'Ending cash:', 'Balance', 'Incoming', 'Outgoing',
            'How can I improve my cash flow?',
        ], 'cash flow manager')
        page.close()


if __name__ == '__main__':
    unittest.main()
