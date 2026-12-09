"""Card 248 guard: a Run now on a template never repeats the only existing invoice number.

Sole existing invoice INV002 in a saved (synthetic) company; Run now must create INV003,
and the saved invoice list must hold two distinct ids. Fails on the pre-repair build
(ddb50bf), where a list-length counter handed out INV002 again.

Run against a served build (default http://127.0.0.1:4308/):
    python3 tests/memorized_collision_browser.py http://127.0.0.1:4308/
Synthetic data only; the API is stubbed in the browser, nothing leaves the machine.
"""
import json
import sys

from playwright.sync_api import sync_playwright

url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4308/'
CID = '0123456789abcdef0123456789abcdef'
ACCOUNTS = [
    {'id': '1000', 'desc': 'Synthetic Cash', 'type': 'Cash'},
    {'id': '1100', 'desc': 'Synthetic Receivables', 'type': 'Accounts Receivable'},
    {'id': '2100', 'desc': 'Synthetic Payables', 'type': 'Accounts Payable'},
    {'id': '4000', 'desc': 'Synthetic Sales', 'type': 'Income'},
]
doc = {
    'company': 'Collision Test Co', 'accounts': ACCOUNTS,
    'customers': [{'id': 'C1', 'name': 'Synthetic Customer', 'balance': 0}],
    'vendors': [{'id': 'V1', 'name': 'Synthetic Vendor', 'balance': 0}],
    'employees': [], 'items': [{'id': 'I1', 'desc': 'Synthetic Item', 'price': 25, 'cost': 10}],
    'entries': [], 'salesTaxes': [], 'taxAgencies': [],
    'memorized': [{'id': 'MEM001', 'name': 'Collision', 'kind': 'invoice', 'frequency': 'monthly',
                   'nextDate': '2026-12-06', 'body': {'customer': 'C1', 'lines': [{'item': 'I1', 'qty': 1, 'price': 25}]}}],
    'records': {'sales.invoices': [{'id': 'INV002', 'customer': 'C1', 'date': '2026-01-01', 'quote': '', 'tax': 0,
                                    'lines': [{'item': 'I1', 'qty': 1, 'price': 25}]}]},
}
errors = []


def api(route):
    req = route.request
    path = req.url.split('/api/v1', 1)[1].split('?')[0]

    def send(body, status=200):
        route.fulfill(status=status, content_type='application/json', body=json.dumps(body))
    if path == '/auth/me':
        return send({'email': 'tester@example.invalid', 'session_binding': 'bound'})
    if path == '/auth/csrf':
        return send({'csrf': 'token'})
    if path == '/companies/deleted':
        return send({'companies': []})
    if path == '/companies':
        return send({'companies': [{'id': CID, 'name': doc['company'], 'updatedAt': '2026-12-07T00:00:00Z',
                                    'accounts': len(ACCOUNTS), 'entries': 0}]})
    if path == '/companies/' + CID and req.method == 'GET':
        return send(doc)
    if path == '/companies/' + CID + '/records' and req.method == 'PUT':
        for k, v in req.post_data_json.items():
            if k == 'records':
                doc.setdefault(k, {}).update(v)
            else:
                doc[k] = v
        return send({'id': CID, 'name': doc['company']})
    return send({'error': 'not_found'}, 404)


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1440, 'height': 1000})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/api/v1/**', api)
    page.goto(url)
    page.get_by_role('button', name='Open an existing company', exact=True).click()
    page.locator('.dialog select').select_option('saved:' + CID)
    page.get_by_role('button', name='OK', exact=True).click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    page.get_by_role('button', name='Maintain', exact=True).click()
    page.get_by_role('menuitem', name='Memorized Transactions').hover()
    page.get_by_role('menuitem', name='Sales Invoices…', exact=True).click()
    page.get_by_role('button', name='Run now', exact=True).first.click()
    page.wait_for_timeout(600)
    status = page.locator('p[role="status"], p[role="alert"]').first.inner_text()
    ids = [i['id'] for i in doc['records']['sales.invoices']]
    print('STATUS:', status)
    print('INVOICE IDS:', ids)
    assert 'Created invoice INV003' in status, status
    assert ids == ['INV002', 'INV003'], ids
    assert not errors, errors
    print('PASS memorized collision guard')
    browser.close()
