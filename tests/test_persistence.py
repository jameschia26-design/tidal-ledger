"""Cards 242-249: edits made in a signed-in company are saved and come back on reopen.

Serves the built dist/ and drives headless Chromium against a small in-memory
stand-in for the company API (same routes the Go server exposes). A synthetic blank
company is created, edited on every screen those cards touched, closed and
reopened from the saved list; the stand-in must hold the edits and the reopened
app must show them. Also proves a credit memo the chart cannot post is not saved
and never lowers a bill or invoice. Synthetic data only; skipped without dist/.
"""
import http.server
import json
import os
import socketserver
import threading
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover
    sync_playwright = None

CID = '0123456789abcdef0123456789abcdef'
TID = 'fedcba9876543210fedcba9876543210'

ACCOUNTS = [
    {'id': '1000', 'desc': 'Synthetic Cash', 'type': 'Cash'},
    {'id': '1100', 'desc': 'Synthetic Receivables', 'type': 'Accounts Receivable'},
    {'id': '2100', 'desc': 'Synthetic Payables', 'type': 'Accounts Payable'},
    {'id': '2200', 'desc': 'Synthetic Tax Payable', 'type': 'Other Current Liabilities'},
    {'id': '4000', 'desc': 'Synthetic Sales', 'type': 'Income'},
    {'id': '5000', 'desc': 'Synthetic Purchases', 'type': 'Cost of Sales'},
]


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=DIST, **kw)

    def log_message(self, fmt, *args):
        pass


def seed_doc(accounts):
    return {
        'company': 'Persist Test Co', 'rev': 1, 'accounts': accounts,
        'customers': [{'id': 'C1', 'name': 'Synthetic Customer', 'balance': 0}],
        'vendors': [{'id': 'V1', 'name': 'Synthetic Vendor', 'balance': 0}],
        'employees': [], 'items': [{'id': 'I1', 'desc': 'Synthetic Item', 'price': 25, 'cost': 10}],
        'entries': [],
        'salesTaxes': [], 'taxAgencies': [],
    }


def invoice(ident, **extra):
    doc = {
        'id': ident, 'customer': 'C1', 'date': '2026-12-01', 'quote': '', 'order': '',
        'tax': 0, 'lines': [{'item': 'I1', 'qty': 1, 'price': 25}], 'credits': [], 'po': '',
    }
    doc.update(extra)
    return doc


def merge_pay_checks(stored, incoming):
    key = lambda c: (str(c.get('checkNo') or '').strip().upper().lstrip('0') + '|' + str(c.get('date') or '')
                     + '|' + str(c.get('id') or '') + '|' + str(c.get('gross') or '') + '|' + str(c.get('net') or ''))
    out = list(stored or [])
    used = [False] * len(out)
    for check in incoming or []:
        want = key(check)
        matched = False
        for i, old in enumerate(out):
            if not used[i] and key(old) == want:
                used[i] = True
                out[i] = {**old, 'void': check.get('void')}
                matched = True
                break
        if not matched:
            out.append(check)
            used.append(True)
    return out


def apply_records(doc, body):
    """Mirror Go applyRecords: a missing section is kept, a sent one replaces it."""
    for key in ('accounts', 'employees', 'salesTaxes', 'taxAgencies', 'creditMemos', 'vendorCreditMemos',
                'entries', 'defaults', 'memorized', 'fixedAssets', 'payrollTaxes',
                'customers', 'vendors', 'items'):
        if body.get(key) is not None:
            doc[key] = body[key]
    if body.get('payChecks') is not None:
        doc['payChecks'] = merge_pay_checks(doc.get('payChecks'), body['payChecks'])
    if body.get('records'):
        doc.setdefault('records', {}).update(body['records'])


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class Persistence(unittest.TestCase):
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

    def signed_in_page(self, doc, deleted=None):
        """A page whose /api/v1 calls are answered by an in-memory company store."""
        store = {'doc': doc, 'puts': 0, 'fail_next': False, 'deleted': deleted or [],
                 'delay_put': 0, 'last_put_rev': None}
        page = self.browser.new_page(viewport={'width': 1280, 'height': 900})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('dialog', lambda d: d.accept())

        def api(route):
            req = route.request
            path = req.url.split('/api/v1', 1)[1].split('?')[0]
            body = req.post_data_json if req.post_data else None

            def send(data, status=200):
                route.fulfill(status=status, content_type='application/json', body=json.dumps(data))
            if path == '/auth/me':
                return send({'email': 'tester@example.invalid', 'session_binding': 'bound',
                             'memberships': [{'tenant': TID, 'role': 'admin'}]})
            if path == '/auth/csrf':
                return send({'csrf': 'token'})
            summary = {'id': CID, 'tenantId': TID, 'name': store['doc']['company'], 'updatedAt': '2026-12-07T00:00:00Z',
                       'accounts': len(store['doc']['accounts']), 'entries': len(store['doc']['entries'])}
            if path == f'/tenants/{TID}/members' and req.method == 'GET':
                return send({'members': [{'userId': 'user-1', 'email': 'tester@example.invalid', 'role': 'admin', 'active': True}],
                             'invitations': []})
            if path.startswith(f'/tenants/{TID}/members/') and req.method == 'POST':
                return send({'status': 'removed' if path.endswith('/remove') else 'updated'})
            if path == '/companies/deleted' and req.method == 'GET':
                return send({'companies': store['deleted']})
            if path == '/companies' and req.method == 'GET':
                return send({'companies': [summary]})
            if path == '/companies' and req.method == 'POST':
                store['doc'] = body
                return send(summary)
            if path == f'/companies/{CID}' and req.method == 'GET':
                return send(store['doc'])
            if path == f'/companies/{CID}/records' and req.method == 'PUT':
                if store['delay_put']:
                    time.sleep(store['delay_put'])
                if store['fail_next']:
                    store['fail_next'] = False
                    return send({'error': 'unavailable'}, 503)
                rev = body.get('rev')
                store['last_put_rev'] = rev
                if rev is None:
                    return send({'error': 'bad_request'}, 400)
                if rev != store['doc'].get('rev', 0):
                    return send({'error': 'stale'}, 409)
                store['puts'] += 1
                patch = body.get('entryPatch') or {}
                if patch.get('upsert') or patch.get('delete'):
                    dead = {str(k).strip() for k in (patch.get('delete') or []) if str(k).strip()}
                    out, index = [], {}
                    for e in store['doc'].get('entries', []):
                        key = str(e.get('key') or '').strip()
                        if key and key in dead:
                            continue
                        if key:
                            index[key] = len(out)
                        out.append(e)
                    for e in (patch.get('upsert') or []):
                        key = str(e.get('key') or '').strip()
                        if key and key in index:
                            out[index[key]] = e
                        else:
                            if key:
                                index[key] = len(out)
                            out.append(e)
                    store['doc']['entries'] = out
                apply_records(store['doc'], body)
                store['doc']['rev'] = store['doc'].get('rev', 0) + 1
                summary['rev'] = store['doc']['rev']
                return send(summary)
            return send({'error': 'not_found'}, 404)

        page.route('**/api/v1/**', api)
        page.goto(self.url)
        page.get_by_role('button', name='Open an existing company').wait_for()
        return page, errors, store

    def open_saved(self, page):
        page.get_by_role('button', name='Open an existing company').click()
        page.locator('.dialog select').select_option(f'saved:{CID}')
        page.get_by_role('button', name='OK', exact=True).click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        page.wait_for_timeout(300)

    def close_and_reopen(self, page):
        # Close is refused while a save is in flight; retry briefly instead of assuming a fixed delay.
        for _ in range(20):
            page.get_by_role('button', name='File', exact=True).click()
            page.get_by_role('menuitem', name='Close Company', exact=True).click()
            try:
                page.get_by_role('button', name='Open an existing company').wait_for(timeout=500)
                break
            except Exception:
                page.keyboard.press('Escape')
                page.wait_for_timeout(250)
        self.open_saved(page)

    def go_sales(self, page, tab):
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Sales/Invoicing…', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role('tab', name=tab, exact=True).click()
        page.wait_for_timeout(200)

    def test_deleted_list_does_not_block_active_companies(self):
        """Card 279: recently deleted companies load beside the active list, not instead of it."""
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS), deleted=[{
            'id': 'fedcba9876543210fedcba9876543210', 'name': 'Synthetic Gone Co',
            'updatedAt': '2026-12-07T00:00:00Z', 'accounts': 2, 'entries': 3,
            'deletedAt': '2026-12-08T00:00:00Z'}])
        page.get_by_role('button', name='Open an existing company').click()
        dialog = page.get_by_role('dialog', name='Open an Existing Company')
        dialog.locator('select').select_option(f'saved:{CID}')
        self.assertIn('Persist Test Co', dialog.locator('select').inner_text())
        self.assertIn('Synthetic Gone Co', dialog.inner_text())
        dialog.get_by_role('button', name='OK', exact=True).click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        self.assertEqual(errors, [])
        page.close()

    def test_rep_and_tax_edits_survive_navigation_and_reopen(self):
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)

        # Sales rep: create, edit commission and inactive, leave and come back.
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Employees/Sales Reps').hover()
        page.get_by_role('menuitem', name='Sales Reps…', exact=True).click()
        page.get_by_role('button', name='New Sales Rep', exact=True).click()
        page.get_by_label('Employee ID', exact=True).fill('REP1')
        page.get_by_label('First', exact=True).fill('Synthetic')
        page.get_by_label('Last', exact=True).fill('Seller')
        page.get_by_label('Commission percent').fill('12.34')
        page.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(300)
        self.go_sales(page, 'Sales Invoices')
        self.assertIn('REP1', page.get_by_label('Sales rep').inner_text(), 'a new rep must reach the invoice form')

        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Employees/Sales Reps').hover()
        page.get_by_role('menuitem', name='Sales Reps…', exact=True).click()
        self.assertEqual(page.get_by_label('Commission percent').input_value(), '12.34')
        page.get_by_label('Inactive', exact=True).check()
        page.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(300)
        self.go_sales(page, 'Sales Invoices')
        self.assertNotIn('REP1', page.get_by_label('Sales rep').inner_text(), 'an inactive rep is not offered')

        # Sales tax: create, mark inactive, then it leaves the invoice tax list.
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Customers & Sales ▸', exact=True).hover()
        page.locator('li.menu-has-sub').filter(has_text='Customers & Sales').get_by_role(
            'menuitem', name='Sales Taxes', exact=True).click()
        page.get_by_role('button', name='New tax', exact=True).click()
        page.get_by_label('Sales tax name').fill('Synthetic Persist Tax')
        page.get_by_label('Sales tax ID').fill('PTAX')
        page.get_by_label('Total rate').fill('7.125')
        page.get_by_role('button', name='Next ›', exact=True).click()
        page.get_by_label('Agency 1 name').fill('Synthetic Persist Agency')
        page.get_by_label('Agency 1 ID').fill('PAG')
        page.get_by_label('Agency 1 rate').fill('7.125')
        page.get_by_label('Agency 1 account').select_option('2200')
        page.get_by_role('button', name='Finish', exact=True).click()
        page.wait_for_timeout(300)
        self.assertIn('saved to this company', page.locator('.workarea').inner_text())
        page.get_by_role('button', name='Edit tax', exact=True).click()
        page.get_by_label('Inactive', exact=True).check()
        page.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(300)
        self.assertIn('(inactive)', page.locator('.workarea').inner_text())
        page.wait_for_timeout(700)

        self.assertEqual(store['doc']['employees'][0]['commission'], 12.34)
        self.assertTrue(store['doc']['employees'][0]['inactive'])
        self.assertTrue(store['doc']['salesTaxes'][0]['inactive'])
        self.assertEqual(store['doc']['taxAgencies'][0]['rate'], 7.125)

        self.close_and_reopen(page)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Employees/Sales Reps').hover()
        page.get_by_role('menuitem', name='Sales Reps…', exact=True).click()
        self.assertEqual(page.get_by_label('Commission percent').input_value(), '12.34')
        self.assertTrue(page.get_by_label('Inactive', exact=True).is_checked())
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Customers & Sales ▸', exact=True).hover()
        page.locator('li.menu-has-sub').filter(has_text='Customers & Sales').get_by_role(
            'menuitem', name='Sales Taxes', exact=True).click()
        text = page.locator('.workarea').inner_text()
        self.assertIn('Synthetic Persist Tax', text)
        self.assertIn('(inactive)', text)
        self.assertEqual(errors, [])
        page.close()

    def test_chart_account_edit_survives_reopen(self):
        """Card 272: an account added on the Account List is saved with the company."""
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Chart of Accounts', exact=True).click()
        page.wait_for_timeout(250)
        page.locator('section[aria-label="Account List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        dlg = page.locator('section[aria-label="Maintain Chart of Accounts"]')
        dlg.get_by_label('Account ID').fill('1010')
        dlg.get_by_label('Description').fill('Synthetic Petty Cash')
        dlg.get_by_label('Account type').select_option('Cash')
        dlg.get_by_role('button', name='Save', exact=True).click()
        self.assertIn('Saved 1010 to this company.', dlg.inner_text())
        page.wait_for_timeout(900)
        saved = {a['id']: a for a in store['doc']['accounts']}
        self.assertIn('1010', saved)
        self.assertEqual(saved['1010']['desc'], 'Synthetic Petty Cash')

        self.close_and_reopen(page)
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Chart of Accounts', exact=True).click()
        page.wait_for_timeout(250)
        text = page.locator('section[aria-label="Account List"]').inner_text()
        self.assertIn('1010', text)
        self.assertIn('Synthetic Petty Cash', text)
        self.assertEqual(errors, [])
        page.close()

    def test_default_information_survives_reopen(self):
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
        page.get_by_label('Net due in days').fill('45')
        page.get_by_label('Discount percent').fill('1.50')
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(900)
        self.assertEqual(store['doc']['defaults']['vendors']['netDays'], '45')
        self.assertEqual(store['doc']['defaults']['vendors']['discPct'], '1.50')

        self.close_and_reopen(page)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
        self.assertEqual(page.get_by_label('Net due in days').input_value(), '45')
        self.assertEqual(page.get_by_label('Discount percent').input_value(), '1.50')
        self.assertEqual(errors, [])
        page.close()

    def go_new_vendor(self, page):
        page.get_by_role('button', name='Vendors & Purchases').first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text='Vendors').first.click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='New', exact=True).first.click()
        page.wait_for_timeout(250)

    def test_vendor_defaults_reach_new_vendor(self):
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
        page.get_by_label('Net due in days').fill('45')
        page.get_by_label('Discount in days').fill('8')
        page.get_by_label('Discount percent').fill('1.50')
        page.get_by_label('Credit limit').fill('7,500.00')
        page.get_by_label('Expense account').select_option('5000')
        page.get_by_role('tab', name='1099 Settings', exact=True).click()
        page.get_by_label('1099 setting for 5000').select_option('MISC')
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(900)
        self.assertEqual(store['doc']['defaults']['vendors']['netDays'], '45')
        self.assertEqual(store['doc']['defaults']['vendors']['expenseAccount'], '5000')
        self.assertEqual(store['doc']['defaults']['vendors']['type1099']['5000'], 'MISC')

        self.go_new_vendor(page)
        self.assertEqual(page.get_by_label('Expense Account', exact=True).input_value(), '5000 · Synthetic Purchases')
        self.assertEqual(page.get_by_label('1099 Type', exact=True).input_value(), 'MISC')
        page.get_by_role('tab', name='Purchase Info', exact=True).click()
        text = page.locator('.workarea').inner_text()
        for expected in ('Net due in 45 days', 'Discount in 8 days', 'Discount Percent: 1.50 %'):
            self.assertIn(expected, text)
        self.assertEqual(page.get_by_label('Credit Limit', exact=True).input_value(), '7,500.00')

        # The saved defaults come back with the company, not just this session.
        self.close_and_reopen(page)
        self.go_new_vendor(page)
        self.assertEqual(page.get_by_label('Expense Account', exact=True).input_value(), '5000 · Synthetic Purchases')
        self.assertEqual(page.get_by_label('1099 Type', exact=True).input_value(), 'MISC')
        page.get_by_role('tab', name='Purchase Info', exact=True).click()
        self.assertIn('Net due in 45 days', page.locator('.workarea').inner_text())
        self.assertEqual(errors, [])
        page.close()

    def test_missing_default_account_is_reported_not_silent(self):
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
        page.get_by_label('Expense account').select_option('5000')
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(900)
        # Delete the account from the saved chart, then open the company fresh.
        store['doc']['defaults']['vendors']['expenseAccount'] = '9999'
        page.reload()
        page.get_by_role('button', name='Open an existing company').wait_for()
        self.open_saved(page)
        self.go_new_vendor(page)
        self.assertEqual(page.get_by_label('Expense Account', exact=True).input_value(), '')
        self.assertIn('Default account 9999 is not in this chart; left blank', page.locator('.workarea').inner_text())
        self.assertEqual(errors, [])
        page.close()

    def test_1099_fallback_uses_only_the_selected_account(self):
        """Card 249: a 1099 setting for another account never reaches a new vendor."""
        # Unmatched: expense 4000 has no 1099 setting; missing: 9999 is not in the chart. 5000 is NEC in both.
        for expense in ('4000', '9999'):
            doc = seed_doc(ACCOUNTS)
            doc['defaults'] = {'vendors': {'expenseAccount': expense, 'type1099': {'5000': 'NEC'}}}
            page, errors, store = self.signed_in_page(doc)
            self.open_saved(page)
            self.go_new_vendor(page)
            self.assertEqual(page.get_by_label('1099 Type', exact=True).input_value(), 'None', f'list New, expense {expense}')
            page.locator('section[aria-label="Maintain Vendors"]').get_by_role('button', name='New', exact=True).click()
            page.wait_for_timeout(250)
            self.assertEqual(page.get_by_label('1099 Type', exact=True).input_value(), 'None', f'window New, expense {expense}')
            self.assertEqual(errors, [])
            page.close()

    def go_new_customer(self, page):
        page.get_by_role('button', name='Customers & Sales').first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text='Customers').first.click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='New', exact=True).first.click()
        page.wait_for_timeout(250)

    def test_customer_defaults_reach_new_customer_and_survive_reopen(self):
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Customers…', exact=True).click()
        page.get_by_label('Net due in').fill('20')
        page.get_by_label('Discount Percent').fill('2.00')
        page.get_by_label('Credit Limit').fill('8,000.00')
        page.get_by_label('Credit Status').select_option('Hold Over Limit')
        page.get_by_label('GL Sales Account').select_option('4000 · Synthetic Sales')
        page.get_by_role('tab', name='Custom Fields', exact=True).click()
        page.get_by_label('1. Field label').fill('Project')
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(900)
        self.assertEqual(store['doc']['defaults']['customers']['netDays'], '20')
        self.assertEqual(store['doc']['defaults']['customers']['glSales'], '4000 · Synthetic Sales')

        def check_customer():
            win = page.locator('section[aria-label="Maintain Customers"]')
            self.assertIn('Project', win.inner_text())
            self.assertEqual(win.get_by_label('Expense Account', exact=True).count(), 0, 'a customer never reads vendor defaults')
            win.get_by_role('tab', name='Sales Info', exact=True).click()
            self.assertEqual(win.get_by_label('GL sales account', exact=True).input_value(), '4000 · Synthetic Sales')
            win.get_by_role('tab', name='Payment & Credit', exact=True).click()
            text = win.inner_text()
            for expected in ('Net due in 20 days', 'Discount Percent: 2.00 %', 'Credit status: Hold Over Limit'):
                self.assertIn(expected, text)
            self.assertEqual(win.get_by_label('Credit Limit', exact=True).input_value(), '8,000.00')

        self.go_new_customer(page)
        check_customer()
        self.close_and_reopen(page)
        self.go_new_customer(page)
        check_customer()
        self.assertEqual(errors, [])
        page.close()

    def test_item_employee_and_job_defaults_survive_reopen(self):
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Inventory Items…', exact=True).click()
        page.get_by_label('Default item class').select_option('Non-stock')
        page.get_by_role('tab', name='GL Accts/Costing', exact=True).click()
        page.get_by_label('Non-stock sales account').select_option('4000')
        page.get_by_role('button', name='OK', exact=True).click()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Employees…', exact=True).click()
        page.get_by_label('Default pay method').select_option('Salary')
        page.get_by_label('Default pay frequency').select_option('Monthly')
        page.get_by_role('button', name='OK', exact=True).click()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Default Information').hover()
        page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Jobs…', exact=True).click()
        page.get_by_label('Custom field 1 label').fill('Synthetic Site')
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(900)
        self.assertEqual(store['doc']['defaults']['items']['defaultClass'], 'Non-stock')
        self.assertEqual(store['doc']['defaults']['employees']['payMethod'], 'Salary')
        self.assertEqual(store['doc']['defaults']['jobs']['custom']['labels'][0], 'Synthetic Site')

        self.close_and_reopen(page)
        page.get_by_role('button', name='Inventory & Services').first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text='Inventory Items').first.click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='New Item', exact=True).click()
        page.wait_for_timeout(250)
        iwin = page.locator('section[aria-label="Maintain Inventory Items"]')
        self.assertEqual(iwin.get_by_label('Item class').input_value(), 'Non-stock')
        self.assertEqual(iwin.get_by_label('GL Sales Acct:').input_value(), '4000')

        page.get_by_role('button', name='Employees & Payroll').first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text='Employees').first.click()
        page.wait_for_timeout(250)
        page.get_by_role('button', name='New Employee', exact=True).click()
        page.wait_for_timeout(250)
        page.get_by_role('tab', name='Pay Info', exact=True).click()
        work = page.locator('.workarea')
        self.assertEqual(work.locator('label', has_text='Pay method').locator('select').input_value(), 'Salary')
        self.assertEqual(work.locator('label', has_text='Pay frequency').locator('select').input_value(), 'Monthly')

        page.get_by_role('button', name='Customers & Sales').first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text='Jobs').first.click()
        page.wait_for_timeout(250)
        self.assertIn('Synthetic Site', page.locator('section[aria-label="Maintain Jobs"]').inner_text())
        self.assertEqual(errors, [])
        page.close()

    def test_credit_memo_applied_amount_survives_reopen(self):
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        self.go_sales(page, 'Sales Invoices')
        page.get_by_role('button', name='Save invoice', exact=True).click()
        page.wait_for_timeout(300)
        self.go_sales(page, 'Credit Memos')
        page.get_by_label('Credit line 1 quantity').fill('1')
        page.get_by_label('Invoice to apply the credit to').select_option('INV001')
        page.get_by_role('button', name='Save credit memo', exact=True).click()
        page.wait_for_timeout(300)
        row = page.locator('table.grid').last.locator('tr', has_text='CM001').inner_text()
        self.assertIn('INV001', row)
        page.wait_for_timeout(700)
        self.assertEqual(len(store['doc']['creditMemos']), 1)
        self.assertEqual(store['doc']['records']['sales.invoices'][0]['credits'][0]['amount'], 25)
        self.assertTrue(any(e['ref'] == 'CM001' for e in store['doc']['entries']))

        self.close_and_reopen(page)
        self.go_sales(page, 'Credit Memos')
        row = page.locator('table.grid').last.locator('tr', has_text='CM001').inner_text()
        cells = [c.strip() for c in row.split('\t')]
        self.assertIn('25.00', cells, f'applied amount lost on reopen: {cells}')
        self.assertIn('INV001', cells)
        self.assertEqual(errors, [])
        page.close()

    def test_unpostable_credit_is_not_saved_and_leaves_balances_alone(self):
        # A chart with no receivable, payable, income or expense accounts cannot post.
        page, errors, store = self.signed_in_page(seed_doc([ACCOUNTS[0]]))
        self.open_saved(page)
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Customers & Sales ▸', exact=True).hover()
        page.locator('li.menu-has-sub').filter(has_text='Customers & Sales').get_by_role(
            'menuitem', name='Credit Memos', exact=True).click()
        page.get_by_label('Credit line 1 quantity').fill('1')
        page.get_by_role('button', name='Save credit memo', exact=True).click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        self.assertIn('Credit memo not saved', text)
        self.assertIn('No accounts receivable account', text)
        self.assertIn('No credit memos match', text)
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Vendors & Purchases ▸', exact=True).hover()
        page.locator('li.menu-has-sub').filter(has_text='Vendors & Purchases').get_by_role(
            'menuitem', name='Vendor Credit Memos', exact=True).click()
        page.get_by_label('Vendor credit line 1 quantity').fill('1')
        page.get_by_label('Vendor credit line 1 unit price').fill('30')
        page.get_by_role('button', name='Save vendor credit', exact=True).click()
        page.wait_for_timeout(300)
        text = page.locator('.workarea').inner_text()
        self.assertIn('Vendor credit not saved', text)
        self.assertIn('No vendor credit memos match', text)
        page.wait_for_timeout(700)
        self.assertFalse(store['doc'].get('creditMemos'))
        self.assertFalse(store['doc'].get('vendorCreditMemos'))
        self.assertEqual(errors, [])
        page.close()

    def test_quick_edits_coalesce_and_all_survive(self):
        """Card 273: three fast edits send ordered revisioned saves; all three land."""
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        store['doc']['rev'] = 1
        self.go_sales(page, 'Sales Invoices')
        for i in range(3):
            page.get_by_role('button', name='Save invoice', exact=True).click()
            page.wait_for_timeout(600)
        page.wait_for_timeout(2500)
        self.assertEqual(len(store['doc']['records']['sales.invoices']), 3, store['doc']['records'].get('sales.invoices'))
        self.assertEqual(store['doc']['rev'], 4, store['doc'].get('rev'))
        self.close_and_reopen(page)
        names = [r['id'] for r in store['doc']['records']['sales.invoices']]
        self.assertEqual(len(names), 3, 'all three quick edits are still there after reopen')
        self.assertEqual(errors, [])
        page.close()

    def test_retry_merges_remote_addition_with_local_edit(self):
        """Card 273: Retry merges instead of overwriting another device's new invoice."""
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        store['doc'].setdefault('records', {})['sales.invoices'] = [invoice('INV900')]
        store['doc']['rev'] = 2  # another tab saved after this screen opened
        self.go_sales(page, 'Sales Invoices')
        page.get_by_role('button', name='Save invoice', exact=True).click()
        page.wait_for_timeout(1200)
        body = page.locator('body').inner_text()
        self.assertIn('changed in another tab', body)
        self.assertIn('Retry to merge them with the saved version', body)
        page.get_by_role('button', name='Retry', exact=True).click()
        page.wait_for_timeout(2000)
        ids = [r['id'] for r in store['doc']['records']['sales.invoices']]
        self.assertIn('INV900', ids, 'the other device addition is preserved')
        self.assertEqual(len(ids), 2, ids)
        self.assertTrue(any(i.startswith('INV') and i != 'INV900' for i in ids), 'the local invoice is saved too')
        self.assertEqual(store['doc']['rev'], 3)
        table = page.locator('table.grid').last.inner_text()
        self.assertIn('INV900', table, 'the merged remote row reaches the open screen')
        self.assertIn('All changes saved', page.locator('.statusbar').inner_text())
        self.assertEqual(errors, [])
        page.close()

    def test_retry_merges_different_fields_on_the_same_invoice(self):
        """Card 273: one side changes PO, the other applies a credit; both survive."""
        doc = seed_doc(ACCOUNTS)
        doc['records'] = {'sales.invoices': [invoice('INV001')]}
        page, errors, store = self.signed_in_page(doc)
        self.open_saved(page)
        store['doc']['records']['sales.invoices'][0]['po'] = 'REMOTE-PO'
        store['doc']['rev'] = 2
        self.go_sales(page, 'Credit Memos')
        page.get_by_label('Credit line 1 quantity').fill('1')
        page.get_by_label('Invoice to apply the credit to').select_option('INV001')
        page.get_by_role('button', name='Save credit memo', exact=True).click()
        page.wait_for_timeout(1200)
        page.get_by_role('button', name='Retry', exact=True).click()
        page.wait_for_timeout(2000)
        saved = store['doc']['records']['sales.invoices'][0]
        self.assertEqual(saved['po'], 'REMOTE-PO', 'the other device field is kept')
        self.assertEqual(saved['credits'][0]['amount'], 25, 'the local credit application is kept')
        self.assertEqual(len(store['doc']['creditMemos']), 1)
        self.assertIn('All changes saved', page.locator('.statusbar').inner_text())
        self.assertEqual(errors, [])
        page.close()

    def test_same_field_conflict_refuses_and_keeps_the_local_copy(self):
        """Card 273: both sides changed the same field. Nothing is sent; Retry stays available."""
        doc = seed_doc(ACCOUNTS)
        doc['records'] = {'sales.invoices': [invoice('INV001')]}
        page, errors, store = self.signed_in_page(doc)
        self.open_saved(page)
        store['doc']['records']['sales.invoices'][0]['credits'] = [{'id': 'CMREMOTE', 'amount': 5}]
        store['doc']['rev'] = 2
        self.go_sales(page, 'Credit Memos')
        page.get_by_label('Credit line 1 quantity').fill('1')
        page.get_by_label('Invoice to apply the credit to').select_option('INV001')
        page.get_by_role('button', name='Save credit memo', exact=True).click()
        page.wait_for_timeout(1200)
        page.get_by_role('button', name='Retry', exact=True).click()
        page.wait_for_timeout(1800)
        self.assertEqual(store['puts'], 0, 'a conflict sends no PUT at all')
        self.assertEqual(store['doc']['records']['sales.invoices'][0]['credits'], [{'id': 'CMREMOTE', 'amount': 5}],
                         'the saved invoice is untouched')
        body = page.locator('body').inner_text()
        for expected in ('records.sales.invoices', 'INV001', 'credits', 'Nothing was overwritten',
                         'Retry to merge them with the saved version'):
            self.assertIn(expected, body)
        self.assertIn('CM001', body, 'the local credit memo is still on screen')
        self.assertEqual(page.get_by_role('button', name='Retry', exact=True).count(), 1,
                         'Retry remains available for the kept copy')
        self.assertEqual(errors, [])
        page.close()

    def test_close_company_refuses_while_a_save_is_in_flight(self):
        """Card 273: leaving waits for the save, then goes through."""
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        self.go_sales(page, 'Sales Invoices')
        store['delay_put'] = 1.5
        page.evaluate("""() => {
          const save = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save invoice');
          save.click();
          setTimeout(() => {
            const file = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'File');
            file.click();
            setTimeout(() => {
              const item = [...document.querySelectorAll('[role=\"menuitem\"]')].find(b => b.textContent.trim() === 'Close Company');
              item.click();
            }, 100);
          }, 250);
        }""")
        page.wait_for_timeout(2600)
        self.assertIn('Changes are still being saved', page.locator('body').inner_text())
        self.assertTrue(page.locator('aside[aria-label=\"Modules\"]').is_visible(), 'the company stays open')
        self.assertIn('Persist Test Co', page.locator('.statusbar').inner_text())
        self.assertIn('All changes saved', page.locator('.statusbar').inner_text())
        page.get_by_role('button', name='File', exact=True).click()
        page.get_by_role('menuitem', name='Close Company', exact=True).click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        self.assertEqual(errors, [])
        page.close()

    def test_page_show_ack_uses_the_saved_revision_for_the_next_edit(self):
        """Card 273: a keepalive save records its revision; the next edit starts from it."""
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        self.go_sales(page, 'Sales Invoices')
        ack_key = f'figtree.save-ack:bound:{CID}'
        page.evaluate("""() => {
          const save = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save invoice');
          save.click();
          setTimeout(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })), 100);
        }""")
        page.wait_for_function('k => sessionStorage.getItem(k) !== null', arg=ack_key)
        ack = json.loads(page.evaluate('k => sessionStorage.getItem(k)', ack_key))
        self.assertEqual(store['puts'], 1, 'the keepalive save reached the store')
        self.assertEqual(ack['rev'], store['doc']['rev'])
        page.evaluate("() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))")
        page.wait_for_timeout(300)
        self.assertIn('All changes saved', page.locator('.statusbar').inner_text())
        page.get_by_role('button', name='Save invoice', exact=True).click()
        page.wait_for_timeout(1200)
        self.assertEqual(store['last_put_rev'], ack['rev'], 'the next edit sends the acknowledged revision')
        self.assertEqual(store['doc']['rev'], ack['rev'] + 1)
        self.assertEqual(errors, [])
        page.close()

    def test_failed_save_is_reported_and_retried_on_next_edit(self):
        page, errors, store = self.signed_in_page(seed_doc(ACCOUNTS))
        self.open_saved(page)
        store['fail_next'] = True
        self.go_sales(page, 'Sales Invoices')
        page.get_by_role('button', name='Save invoice', exact=True).click()
        page.wait_for_timeout(1200)
        self.assertIn('Changes could not be saved', page.locator('body').inner_text())
        self.assertEqual(store['puts'], 0)
        page.get_by_role('button', name='Save invoice', exact=True).click()
        page.wait_for_timeout(1200)
        self.assertGreaterEqual(store['puts'], 1)
        self.assertNotIn('Changes could not be saved', page.locator('body').inner_text())
        self.assertEqual(len(store['doc']['records']['sales.invoices']), 2, 'the retry carries every edit, not just the last')
        page.close()


if __name__ == '__main__':
    unittest.main()
