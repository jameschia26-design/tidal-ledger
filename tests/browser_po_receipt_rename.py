"""D1: Change ID for a purchase order and a goods receipt on a SAVED company.

Run with the preview up:  npm run preview -- --port 4540 --strictPort
Then:                     FIGTREE_URL=http://127.0.0.1:4540 python3 tests/browser_po_receipt_rename.py

A Playwright route serves an in-memory fake API. It never reaches a real server or account.
"""
import json, re, sys, os
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('FIGTREE_URL') or (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4540')
BINDING = 'synthetic-binding'
errors = []
CID = '0123456789abcdef0123456789abcdef'
failures = []


class FakeApi:
    def __init__(self):
        self.doc = {
            'company': 'Synthetic PO Co',
            'accounts': [{'id': '1000', 'desc': 'Cash', 'type': 'Cash'},
                         {'id': '2100', 'desc': 'Payable', 'type': 'Accounts Payable'},
                         {'id': '1200', 'desc': 'Receivable', 'type': 'Accounts Receivable'},
                         {'id': '5000', 'desc': 'Purchases', 'type': 'Cost of Sales'}],
            'customers': [{'id': 'C001', 'name': 'Alpha Customer', 'phone': '', 'balance': 0}],
            'vendors': [{'id': 'V001', 'name': 'Gamma Vendor', 'phone': '', 'balance': 0}],
            'items': [{'id': 'I001', 'desc': 'Synthetic Widget', 'price': 10}],
            'employees': [], 'entries': [], 'records': {
                # A saved company holds no sample documents, so seed one PO, one receipt and the bill
                # that names the PO. Synthetic rows only.
                'purchase.orders': [{'id': 'PO002', 'vendor': 'V001', 'date': '2026-12-04', 'status': 'Open', 'lines': [{'item': 'I001', 'qty': 5, 'price': 4}]},
                                    {'id': 'PO003', 'vendor': 'V001', 'date': '2026-12-04', 'status': 'Open', 'lines': [{'item': 'I001', 'qty': 1, 'price': 4}]}],
                'purchase.bills': [{'id': 'BILL001', 'vendor': 'V001', 'invoiceNo': 'VINV-1', 'date': '2026-12-04', 'amount': 20, 'po': 'PO002', 'lines': [{'item': 'I001', 'qty': 5, 'price': 4}]}],
                'purchase.receipts': [{'id': 'GR001', 'po': 'PO002', 'date': '2026-12-04', 'lines': [{'item': 'I001', 'qty': 5, 'price': 4}]}],
            },
        }
        self.puts = 0

    def handle(self, route, request):
        path = request.url.split('/api/v1', 1)[1]
        method = request.method
        if path == '/auth/me':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(
                {'email': 'synthetic@example.test', 'session_binding': BINDING, 'memberships': []}))
        if path == '/auth/csrf':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'csrf': 'tok'}))
        if path == '/companies/deleted' and method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body='{"companies":[]}')
        if path == '/companies' and method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'companies': [
                {'id': CID, 'name': self.doc['company'], 'updatedAt': '2026-12-08T00:00:00Z', 'accounts': 4, 'entries': 0}]}))
        m = re.match(r'^/companies/([0-9a-f]+)(/records)?$', path)
        if m:
            if method == 'GET':
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(self.doc))
            if method == 'PUT' and m.group(2):
                body = json.loads(request.post_data or '{}')
                # The server applies the sections the browser sends; mirror that here.
                for k in ('customers', 'vendors', 'items', 'employees'):
                    if k in body and body[k] is not None:
                        self.doc[k] = body[k]
                if isinstance(body.get('records'), dict):
                    self.doc['records'].update(body['records'])
                self.puts += 1
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(
                    {'id': CID, 'name': self.doc['company'], 'updatedAt': '', 'accounts': 4, 'entries': 0}))
        return route.fulfill(status=404, content_type='application/json', body='{"error":"not_found"}')


def open_saved(page):
    page.get_by_role('button', name='Open an existing company').click()
    dlg = page.get_by_role('dialog', name='Open an Existing Company')
    dlg.get_by_role('combobox').select_option(f'saved:{CID}')
    dlg.get_by_role('button', name='OK', exact=True).click()
    page.locator('aside[aria-label="Modules"]').wait_for(timeout=15000)


def purchases(page, tile):
    page.locator('aside[aria-label="Modules"]').get_by_role('button', name='Vendors & Purchases').click()
    page.wait_for_timeout(200)
    page.locator('button:visible', has_text=tile).filter(has_text='▾').first.click()
    page.wait_for_timeout(150)


def check(name, cond, detail=''):
    if cond:
        print('PASS ', name, flush=True)
    else:
        print('FAIL ', name, detail, flush=True)
        failures.append(name)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    api = FakeApi()
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/api/v1/**', lambda route, request: api.handle(route, request))
    page.goto(BASE)
    expect(page.get_by_role('button', name='Open an existing company')).to_be_visible(timeout=15000)
    open_saved(page)

    # --- Purchase order: trim, refuse blank and duplicate, then rename. ---
    purchases(page, 'Purchase Orders')
    page.get_by_role('button', name='Change PO002 ID', exact=True).wait_for()
    page.get_by_role('button', name='Change PO002 ID', exact=True).click()
    dlg = page.get_by_role('dialog', name='Change PO ID')
    dlg.get_by_label('New PO ID').fill('   ')
    dlg.get_by_role('button', name='OK').click()
    check('blank PO id refused', 'cannot be blank' in dlg.get_by_role('alert').inner_text(), dlg.inner_text())
    dlg.get_by_label('New PO ID').fill('PO003')
    dlg.get_by_role('button', name='OK').click()
    check('duplicate PO id refused', 'already exists' in dlg.get_by_role('alert').inner_text(), dlg.inner_text())
    dlg.get_by_label('New PO ID').fill('  PO902  ')
    dlg.get_by_role('button', name='OK').click()
    page.wait_for_timeout(1800)
    check('rename reported', 'Renamed purchase order PO002 to PO902' in page.locator('body').inner_text())
    ids = [o['id'] for o in api.doc['records'].get('purchase.orders', [])]
    check('PO rename reached the saved records', 'PO902' in ids, str(ids))
    grs = api.doc['records'].get('purchase.receipts', [])
    check('goods receipt follows the renamed PO', any(g.get('po') == 'PO902' for g in grs), json.dumps(grs))

    # --- Reload: the renamed order must still be there. ---
    page.reload()
    expect(page.get_by_role('button', name='Open an existing company')).to_be_visible(timeout=15000)
    open_saved(page)
    purchases(page, 'Purchase Orders')
    page.wait_for_timeout(300)
    body = page.locator('body').inner_text()
    check('PO902 survived reload', 'PO902' in body)
    check('PO002 gone after reload', 'PO002' not in body, body[:400])

    # --- Goods receipt: rename, persist, reload. ---
    purchases(page, 'Receive Inventory')
    page.get_by_role('button', name='Change GR001 ID', exact=True).wait_for()
    page.get_by_role('button', name='Change GR001 ID', exact=True).click()
    dlg = page.get_by_role('dialog', name='Change Receipt ID')
    dlg.get_by_label('New Receipt ID').fill(' GR901 ')
    dlg.get_by_role('button', name='OK').click()
    page.wait_for_timeout(1800)
    check('receipt rename reported', 'Renamed goods receipt GR001 to GR901' in page.locator('body').inner_text())
    rids = [g['id'] for g in api.doc['records'].get('purchase.receipts', [])]
    check('receipt rename reached the saved records', 'GR901' in rids, str(rids))

    page.reload()
    expect(page.get_by_role('button', name='Open an existing company')).to_be_visible(timeout=15000)
    open_saved(page)
    purchases(page, 'Receive Inventory')
    page.wait_for_timeout(300)
    body = page.locator('body').inner_text()
    check('GR901 survived reload', 'GR901' in body)
    check('GR001 gone after reload', 'GR001' not in body, body[:400])

    if errors:
        failures.append(f'page errors: {errors}')
    browser.close()

if failures:
    print('FAIL')
    for f in failures:
        print(' -', f)
    sys.exit(1)
print('PASS: PO and receipt Change ID trim, refuse blank and duplicate, and survive reload on a saved company; zero page errors')
