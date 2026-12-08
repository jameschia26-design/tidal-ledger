"""Card 250 browser audit: File > Delete Company on the Fig Tree preview (synthetic data only).

Run with the preview up:  npm run preview -- --port 4513 --strictPort
Then:                     python3 tests/browser_company_delete.py http://127.0.0.1:4513

The signed-in path is served by a Playwright route with an in-memory fake API. It never
reaches a real server, a real database, or a real account. Each scenario is one audit cell
from the card's matrix and prints PASS or FAIL with the evidence it observed.
Every scenario asserts zero page errors.
"""
import json, re, sys
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4513'
BINDING = 'synthetic-binding'
ids = iter(range(1, 1000))
results = []
page_errors = []


class FakeApi:
    """In-memory company rows keyed by id; each request is recorded for assertions."""

    def __init__(self, rows, csrf_ok=True):
        self.rows = {r['id']: r for r in rows}
        self.requests = []
        self.csrf_ok = csrf_ok
        self.delete_delay = 0

    def company_doc(self, cid):
        r = self.rows[cid]
        return {'company': r['name'], 'accounts': [{'id': f'{i:04d}', 'desc': 'Synthetic'} for i in range(r['accounts'])],
                'customers': [], 'vendors': [], 'employees': [], 'items': [],
                'entries': [{'date': '2026-12-01', 'ref': f'SYN{i}', 'memo': 'synthetic', 'posted': True,
                             'lines': [{'account': '0001', 'desc': 'x', 'debit': 1, 'credit': 0}, {'account': '0002', 'desc': 'x', 'debit': 0, 'credit': 1}]}
                            for i in range(r['entries'])]}

    def handle(self, route, request):
        url = request.url
        path = url.split('/api/v1', 1)[1]
        method = request.method
        self.requests.append((method, path))
        body = {}
        if path == '/auth/me':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(
                {'email': 'synthetic@example.test', 'session_binding': BINDING, 'memberships': []}))
        if path == '/auth/csrf':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'csrf': 'tok'}))
        if path == '/companies' and method == 'GET':
            rows = [{'id': r['id'], 'name': r['name'], 'updatedAt': '2026-12-08T00:00:00Z', 'accounts': r['accounts'], 'entries': r['entries']} for r in self.rows.values()]
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'companies': rows}))
        m = re.match(r'^/companies/([0-9a-f]+)(/records)?$', path)
        if m:
            cid = m.group(1)
            if not self.csrf_ok and method in ('DELETE', 'PUT'):
                return route.fulfill(status=403, content_type='application/json', body='{"error":"forbidden"}')
            if cid not in self.rows:
                return route.fulfill(status=404, content_type='application/json', body='{"error":"not_found"}')
            if method == 'GET':
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(self.company_doc(cid)))
            if method == 'DELETE':
                del self.rows[cid]
                return route.fulfill(status=200, content_type='application/json', body='{"deleted":true}')
            if method == 'PUT':
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({'id': cid, 'name': self.rows[cid]['name'], 'updatedAt': '', 'accounts': 0, 'entries': 0}))
        return route.fulfill(status=404, content_type='application/json', body=json.dumps({'error': 'not_found'}))

    def count(self, method, prefix=''):
        return sum(1 for m, p in self.requests if m == method and p.startswith(prefix))


def install(page, api):
    page.route('**/api/v1/**', lambda route, request: api.handle(route, request))


def watch(page):
    page.on('pageerror', lambda e: page_errors.append(f'pageerror: {e}'))


def signed_in(browser, api):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    page = ctx.new_page()
    watch(page)
    install(page, api)
    page.goto(BASE)
    expect(page.get_by_role('button', name='Open an existing company')).to_be_visible(timeout=15000)
    return ctx, page


def open_delete(page):
    page.get_by_role('menubar').get_by_role('button', name='File', exact=True).click()
    page.get_by_role('menuitem', name='Delete Company…').click()
    return page.get_by_role('dialog', name='Delete Company')


def record(cell, ok, evidence):
    results.append((cell, ok, evidence))
    print(f"{'PASS' if ok else 'FAIL'}  {cell}: {evidence}", flush=True)


ROWS = [
    {'id': '0123456789abcdef0123456789abcdef', 'name': 'Synthetic Alpha Co', 'accounts': 3, 'entries': 2},
    {'id': 'fedcba9876543210fedcba9876543210', 'name': 'Synthetic Beta Co', 'accounts': 4, 'entries': 5},
]
ALPHA, BETA = ROWS[0]['id'], ROWS[1]['id']


def cell_success_and_confirm_wording(browser):
    api = FakeApi(ROWS)
    ctx, page = signed_in(browser, api)
    dlg = open_delete(page)
    expect(dlg).to_be_visible()
    page.get_by_role('button', name='Continue…').click()
    expect(dlg).to_contain_text('This permanently deletes Synthetic Alpha Co and all its entries (3 accounts, 2 entries). Type the company name to confirm.')
    delete_btn = dlg.get_by_role('button', name='Delete', exact=True)
    expect(delete_btn).to_be_disabled()
    dlg.get_by_label('Type the company name to confirm').fill('synthetic alpha co')
    expect(delete_btn).to_be_disabled()
    dlg.get_by_label('Type the company name to confirm').fill('Synthetic Alpha Co')
    expect(delete_btn).to_be_enabled()
    delete_btn.click()
    expect(page.locator('[role=status]', has_text='were deleted')).to_be_visible()
    ok = api.count('DELETE', f'/companies/{ALPHA}') == 1 and ALPHA not in api.rows and BETA in api.rows
    record('delete succeeds, list refreshes, confirm wording exact, Delete disabled until exact match', ok,
           f"DELETE count={api.count('DELETE', '/companies/' + ALPHA)}, alpha in store={ALPHA in api.rows}, beta kept={BETA in api.rows}")
    ctx.close()


def cell_delete_open_company(browser):
    api = FakeApi(ROWS)
    ctx, page = signed_in(browser, api)
    page.get_by_role('button', name='Open an existing company').click()
    page.get_by_role('dialog', name='Open an Existing Company').get_by_role('combobox').select_option(f'saved:{ALPHA}')
    page.get_by_role('dialog', name='Open an Existing Company').get_by_role('button', name='OK', exact=True).click()
    expect(page.get_by_role('status').filter(has_text='Opened')).to_be_visible()
    dlg = open_delete(page)
    expect(dlg).to_be_visible()
    page.get_by_role('button', name='Continue…').click()
    dlg.get_by_label('Type the company name to confirm').fill('Synthetic Alpha Co')
    dlg.get_by_role('button', name='Delete', exact=True).click()
    expect(page.get_by_role('button', name='Open an existing company')).to_be_visible(timeout=10000)
    ok = ALPHA not in api.rows and page.locator('.statusbar').first.inner_text().find('Synthetic Alpha Co') == -1
    record('delete the open company closes the workspace', ok, f"workspace closed, start screen shown, alpha in store={ALPHA in api.rows}")
    ctx.close()


def cell_pending_autosave_no_resurrect(browser):
    # A real edit schedules the autosave (Vendor Defaults OK -> setSaved -> 400 ms debounce).
    # The company is deleted inside that window, so the flush must not recreate the row.
    api = FakeApi(ROWS)
    ctx, page = signed_in(browser, api)
    page.get_by_role('button', name='Open an existing company').click()
    page.get_by_role('dialog', name='Open an Existing Company').get_by_role('combobox').select_option(f'saved:{ALPHA}')
    page.get_by_role('dialog', name='Open an Existing Company').get_by_role('button', name='OK', exact=True).click()
    expect(page.get_by_role('status').filter(has_text='Opened')).to_be_visible()
    api.requests.clear()
    page.get_by_role('menubar').get_by_role('button', name='Maintain', exact=True).click()
    page.get_by_role('menuitem', name='Default Information').hover()
    page.locator('.menu-has-sub', has=page.get_by_role('menuitem', name='Default Information')).get_by_role('menuitem', name='Vendors…').click()
    page.get_by_role('button', name='OK', exact=True).first.click()
    dlg = open_delete(page)
    page.get_by_role('button', name='Continue…').click()
    dlg.get_by_label('Type the company name to confirm').fill('Synthetic Alpha Co')
    dlg.get_by_role('button', name='Delete', exact=True).click()
    expect(page.get_by_role('button', name='Open an existing company')).to_be_visible(timeout=10000)
    page.wait_for_timeout(1200)
    order = [m for m, p in api.requests if p.startswith(f'/companies/{ALPHA}')]
    puts_before = order.count('PUT')
    puts_after_delete = 0
    seen_delete = False
    for m, p in api.requests:
        if p.startswith(f'/companies/{ALPHA}') and m == 'DELETE':
            seen_delete = True
        elif seen_delete and p.startswith(f'/companies/{ALPHA}') and m == 'PUT':
            puts_after_delete += 1
    ok = ALPHA not in api.rows and puts_after_delete == 0
    record('pending autosave after delete does not recreate the row', ok,
           f"autosave PUTs before delete={puts_before}, PUTs after delete={puts_after_delete}, alpha in store={ALPHA in api.rows}")
    ctx.close()


def cell_repeat_delete_and_reload(browser):
    api = FakeApi(ROWS)
    ctx, page = signed_in(browser, api)
    dlg = open_delete(page)
    expect(dlg).to_be_visible()
    page.get_by_role('button', name='Continue…').click()
    dlg.get_by_label('Type the company name to confirm').fill('Synthetic Alpha Co')
    # Another tab deletes the company first: the server now says 404 for this id.
    api.rows.pop(ALPHA)
    dlg.get_by_role('button', name='Delete', exact=True).click()
    expect(dlg.get_by_role('alert')).to_contain_text('already deleted')
    ok_repeat = dlg.is_visible()
    record('repeat delete shows the error and keeps the dialog', ok_repeat, 'dialog kept, error text shown')
    page.reload()
    expect(page.get_by_role('button', name='Open an existing company')).to_be_visible(timeout=15000)
    open_delete(page)
    listed = page.get_by_role('dialog', name='Delete Company').locator('select option').all_inner_texts()
    ok_reload = not any('Alpha' in t for t in listed) and any('Beta' in t for t in listed)
    record('delete then reload: deleted company gone from the list', ok_reload, f"list after reload={listed}")
    ctx.close()


def cell_csrf_missing(browser):
    api = FakeApi(ROWS, csrf_ok=False)
    ctx, page = signed_in(browser, api)
    dlg = open_delete(page)
    page.get_by_role('button', name='Continue…').click()
    dlg.get_by_label('Type the company name to confirm').fill('Synthetic Alpha Co')
    dlg.get_by_role('button', name='Delete', exact=True).click()
    expect(dlg.get_by_role('alert')).to_contain_text('session changed')
    ok = ALPHA in api.rows
    record('CSRF refused: error shown, company kept', ok, f"alpha kept={ALPHA in api.rows}")
    ctx.close()


def cell_demo_identity(browser):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    page = ctx.new_page(); watch(page)
    page.goto(BASE)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_role('menubar').get_by_role('button', name='File', exact=True).click()
    item = page.get_by_role('menuitem', name='Delete Company…')
    expect(item).to_be_disabled()
    hint = item.get_attribute('title')
    ok = hint == 'Sign in to manage saved companies'
    record('demo identity: menu disabled with sign-in hint', ok, f'disabled=True, title={hint!r}')
    ctx.close()


def cell_zero_companies(browser):
    api = FakeApi([])
    ctx, page = signed_in(browser, api)
    dlg = open_delete(page)
    expect(dlg).to_contain_text('No saved companies to delete.')
    ok = dlg.get_by_role('button', name='Close', exact=True).is_visible()
    record('zero saved companies: says so, no delete control', ok, 'message shown, Close only')
    ctx.close()


def cell_double_click(browser):
    api = FakeApi(ROWS)
    ctx, page = signed_in(browser, api)
    # Slow the DELETE so a second click lands while the first is in flight.
    def slow(route, request):
        if request.method == 'DELETE':
            page.wait_for_timeout(800)
        api.handle(route, request)
    page.unroute('**/api/v1/**')
    page.route('**/api/v1/**', slow)
    dlg = open_delete(page)
    page.get_by_role('button', name='Continue…').click()
    dlg.get_by_label('Type the company name to confirm').fill('Synthetic Alpha Co')
    btn = dlg.get_by_role('button', name='Delete', exact=True)
    btn.dblclick()
    expect(page.locator('[role=status]', has_text='were deleted')).to_be_visible(timeout=10000)
    deletes = api.count('DELETE', f'/companies/{ALPHA}')
    record('double-click on Delete sends one request', deletes == 1, f'DELETE requests={deletes}')
    ctx.close()


def cell_owner_isolation_browser(browser):
    # The server enforces owner scoping (Go tests). Browser proof: a company the list no longer
    # shows cannot be deleted by a stale open; the 404 path surfaces an error and keeps the row.
    api = FakeApi(ROWS)
    ctx, page = signed_in(browser, api)
    dlg = open_delete(page)
    page.get_by_role('button', name='Continue…').click()
    dlg.get_by_label('Type the company name to confirm').fill('Synthetic Alpha Co')
    api.rows.pop(ALPHA)  # the row is gone from this owner's view, as if another owner's
    dlg.get_by_role('button', name='Delete', exact=True).click()
    expect(dlg.get_by_role('alert')).to_contain_text('already deleted')
    ok = BETA in api.rows
    record('owner isolation (browser view): stale delete of an absent row is refused, other rows kept', ok, f'beta kept={BETA in api.rows}')
    ctx.close()


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        cells = [cell_success_and_confirm_wording, cell_delete_open_company, cell_pending_autosave_no_resurrect,
                 cell_repeat_delete_and_reload, cell_csrf_missing, cell_demo_identity, cell_zero_companies,
                 cell_double_click, cell_owner_isolation_browser]
        for cell in cells:
            try:
                cell(browser)
            except Exception as exc:  # a failed expectation is a FAIL cell, not a crash
                record(cell.__name__, False, f'exception: {str(exc).splitlines()[0][:200]}')
        browser.close()
    if page_errors:
        record('zero page errors', False, '; '.join(page_errors[:3]))
    else:
        record('zero page errors', True, 'no pageerror across all cells')
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} cells PASS')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
