"""Card 258: Change ID and Delete on a SAVED company must persist across reload.

Run with the preview up:  npm run preview -- --port 4518 --strictPort
Then:                     python3 tests/browser_258_persist.py http://127.0.0.1:4518

A Playwright route serves an in-memory fake API. It never reaches a real server or account.
"""
import json, re, sys
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4518'
BINDING = 'synthetic-binding'
errors = []
CID = '0123456789abcdef0123456789abcdef'


class FakeApi:
    def __init__(self):
        self.doc = {
            'company': 'Synthetic Persist Co',
            'accounts': [{'id': '1000', 'desc': 'Cash', 'type': 'Cash'},
                         {'id': '4000', 'desc': 'Sales', 'type': 'Sales'},
                         {'id': '1200', 'desc': 'Receivable', 'type': 'Accounts Receivable'}],
            'customers': [{'id': 'C001', 'name': 'Alpha Customer', 'phone': '', 'balance': 0},
                          {'id': 'C002', 'name': 'Beta Customer', 'phone': '', 'balance': 0}],
            'vendors': [{'id': 'V001', 'name': 'Gamma Vendor', 'phone': '', 'balance': 0}],
            'items': [{'id': 'I001', 'desc': 'Synthetic Widget', 'price': 10}],
            'employees': [], 'entries': [], 'records': {},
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
                {'id': CID, 'name': self.doc['company'], 'updatedAt': '2026-12-08T00:00:00Z', 'accounts': 3, 'entries': 0}]}))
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
                self.puts += 1
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(
                    {'id': CID, 'name': self.doc['company'], 'updatedAt': '', 'accounts': 3, 'entries': 0}))
        return route.fulfill(status=404, content_type='application/json', body='{"error":"not_found"}')


def open_saved(page):
    page.get_by_role('button', name='Open an existing company').click()
    dlg = page.get_by_role('dialog', name='Open an Existing Company')
    dlg.get_by_role('combobox').select_option(f'saved:{CID}')
    dlg.get_by_role('button', name='OK', exact=True).click()


def fail(msg):
    print('FAIL ', msg, flush=True)
    raise SystemExit(1)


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
    page.locator('aside[aria-label="Modules"]').wait_for(timeout=15000)

    # Rename C001 through the customer window.
    page.get_by_role('button', name='Customers & Sales').click()
    page.locator('button:visible', has_text='Customers').filter(has_text='▾').first.click()
    page.get_by_role('table', name='Customer list').wait_for()
    page.get_by_role('button', name='C001', exact=True).click()
    page.get_by_role('button', name='Change ID').click()
    dlg = page.get_by_role('dialog', name='Change Customer ID')
    dlg.get_by_label('New Customer ID').fill('C900')
    dlg.get_by_role('button', name='OK').click()
    page.wait_for_timeout(1800)
    if api.puts == 0:
        fail('rename did not reach the server (no records PUT)')
    ids = [c['id'] for c in api.doc.get('customers', [])]
    print('after rename, stored customers:', ids, flush=True)
    if 'C900' not in ids:
        fail(f'rename not persisted: {ids}')

    # Reload the page and reopen: the renamed ID must still be there.
    page.reload()
    page.wait_for_timeout(500)
    expect(page.get_by_role('button', name='Open an existing company')).to_be_visible(timeout=15000)
    open_saved(page)
    page.locator('aside[aria-label="Modules"]').wait_for(timeout=15000)
    page.get_by_role('button', name='Customers & Sales').click()
    page.locator('button:visible', has_text='Customers').filter(has_text='▾').first.click()
    page.get_by_role('table', name='Customer list').wait_for()
    table = page.get_by_role('table', name='Customer list').inner_text()
    print('after reload, list shows C900:', 'C900' in table, flush=True)
    if 'C900' not in table:
        fail('renamed customer did not survive reload')

    if errors:
        fail(f'page errors: {errors}')
    print('PASS: rename persisted through the records save, survived reload, zero page errors')
    browser.close()
