"""Card 247 browser proof: fixed assets on the Fig Tree preview (synthetic data only).

Run with the preview up:  npm run preview -- --port 4277 --strictPort
Then:                     python3 tests/browser_fixed_assets.py http://127.0.0.1:4277

Scenarios
1. Demo only -> Explore a sample company -> Maintain > Fixed Assets.
2. Create an asset with a spaced ID, edit it, run depreciation twice (one row only).
3. Create a second asset whose ID differs only by case/space: save is refused.
4. Legacy duplicates: a saved company whose register holds two rows with the same ID.
   The saved company is served through the app's own open path (getCompany ->
   applyCompanyDoc) by a Playwright route, because the UI cannot create duplicates.
   Edit the second row; the first must be unchanged and both rows must remain.
Every scenario asserts zero page errors.
"""
import json, sys
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4277'
errors = []


def watch(page):
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.on('console', lambda m: errors.append(f'console: {m.text}') if m.type == 'error' and 'Failed to load resource' not in m.text else None)


def open_fixed_assets(page):
    page.goto(BASE)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_role('button', name='Explore a sample company').click()
    page.wait_for_timeout(500)
    page.get_by_role('button', name='Maintain', exact=True).click()
    page.get_by_role('menuitem', name='Fixed Assets').click()
    expect(page.get_by_role('heading', name='Fixed Assets', exact=True)).to_be_visible()


def register_rows(page):
    # The register is the second grid; read ID and accumulated per row.
    grids = page.locator('table.grid')
    return grids.nth(1).locator('tbody tr')


def edit_row(page, index):
    # Edit button of the Nth row of the Maintain grid; works on builds with and without row labels.
    page.locator('table.grid').nth(0).locator('tbody tr').nth(index).get_by_role('button', name='Edit').click()


def open_report(page, group_menu, report_name):
    page.get_by_role('button', name='Reports & Forms', exact=True).click()
    page.get_by_role('menuitem', name=group_menu).click()
    page.get_by_role('button', name=report_name).click()
    page.get_by_role('button', name='Display', exact=True).click()
    expect(page.locator('table.grid').first).to_be_visible()
    expect(page.locator('body')).to_contain_text(f'{report_name} · Page 1')


def report_rows(page):
    return page.locator('table.grid tbody tr')


def new_asset(page, asset_id, description='Synthetic test asset'):
    page.get_by_role('button', name='New asset').click()
    page.get_by_label('Asset ID').fill(asset_id)
    page.get_by_label('Description').fill(description)
    page.get_by_label('Life (months)').fill('60')
    page.get_by_label('Cost').fill('6000')
    page.get_by_label('Date acquired').fill('2026-06-01')
    page.get_by_role('button', name='Save asset').click()


def scenario_spaced_id_and_duplicate_refusal(browser):
    page = browser.new_page()
    watch(page)
    open_fixed_assets(page)
    # Scenario 2: spaced ID, edit, run twice (one row only).
    new_asset(page, '  SPC100  ')
    expect(page.get_by_role('status').filter(has_text='Saved SPC100')).to_be_visible()
    edit_row(page, 1)
    page.get_by_label('Description').fill('Synthetic spaced asset, edited')
    page.get_by_role('button', name='Save asset').click()
    expect(page.get_by_role('status').filter(has_text='Saved SPC100')).to_be_visible()
    page.get_by_label('Depreciation month').fill('2026-12')
    page.get_by_role('button', name='Run depreciation').click()
    expect(page.get_by_role('status').filter(has_text='SPC100 100.00')).to_be_visible()
    page.get_by_role('button', name='Run depreciation').click()
    expect(page.get_by_role('status').filter(has_text='SPC100: 2026-12 already posted')).to_be_visible()
    # The sample asset FA001 was posted by the first run; the second run posts nothing new.
    expect(page.get_by_role('status').filter(has_text='Nothing posted')).to_be_visible()
    # The sample asset FA001 comes from the demo register, not a saved company: it must edit too.
    edit_row(page, 0)
    page.get_by_label('Description').fill('Synthetic delivery van, edited')
    page.get_by_role('button', name='Save asset').click()
    expect(page.get_by_role('status').filter(has_text='Saved FA001')).to_be_visible()
    expect(register_rows(page).nth(0)).to_contain_text('Synthetic delivery van, edited')
    # Scenario 3: a second asset whose ID differs only by case/space is refused.
    new_asset(page, ' spc100 ', 'Synthetic duplicate attempt')
    expect(page.get_by_role('alert')).to_contain_text('already used by another asset')
    # Closed period (2026-11 is before the current 2026-12): declining posts nothing, accepting posts.
    page.get_by_label('Depreciation month').fill('2026-11')
    answers = iter([False, True])
    page.once('dialog', lambda d: d.accept() if next(answers) else d.dismiss())
    page.get_by_role('button', name='Run depreciation').click()
    expect(page.get_by_role('status').filter(has_text='you cancelled')).to_be_visible()
    page.once('dialog', lambda d: d.accept())
    page.get_by_role('button', name='Run depreciation').click()
    expect(page.get_by_role('status').filter(has_text='Posted depreciation for')).to_be_visible()
    expect(page.get_by_role('status').filter(has_text='SPC100 100.00')).to_be_visible()
    # The Fixed Asset Register report carries the same figures as the register:
    # FA001 24,000 cost, 720 accumulated (two months at 360); SPC100 6,000 cost,
    # 200 accumulated (2026-12 and the accepted 2026-11 run at 100).
    open_report(page, 'General Ledger…', 'Fixed Asset Register')
    rows = report_rows(page)
    expect(rows).to_have_count(3)  # FA001, SPC100, TOTAL
    expect(rows.nth(0)).to_contain_text('FA001')
    expect(rows.nth(0)).to_contain_text('720.00')
    expect(rows.nth(1)).to_contain_text('SPC100')
    expect(rows.nth(1)).to_contain_text('200.00')
    total = page.locator('tr.total-row').inner_text().replace(',', '')
    assert '30000.00' in total and '920.00' in total, total
    page.close()


LEGACY = {
    'company': 'LEGACY DUP CO', 'accounts': [
        {'id': '1500', 'desc': 'Synthetic Equipment', 'type': 'Fixed Assets', 'typeCode': ''},
        {'id': '1550', 'desc': 'Synthetic Accumulated Depreciation', 'type': 'Accumulated Depreciation', 'typeCode': ''},
        {'id': '6500', 'desc': 'Synthetic Depreciation Expense', 'type': 'Expense', 'typeCode': ''},
    ],
    'customers': [], 'vendors': [], 'employees': [], 'items': [], 'entries': [], 'balances': 'none',
    'fixedAssets': [
        {'id': 'LEG1', 'description': 'Legacy first', 'cls': '', 'dateAcquired': '2026-01-01', 'cost': 1200, 'salvage': 0, 'lifeMonths': 12,
         'method': 'Straight-line', 'assetAccount': '1500', 'accumDepAccount': '1550', 'expenseAccount': '6500', 'accumulated': 0},
        {'id': 'LEG1', 'description': 'Legacy second', 'cls': '', 'dateAcquired': '2026-01-01', 'cost': 2400, 'salvage': 0, 'lifeMonths': 24,
         'method': 'Straight-line', 'assetAccount': '1500', 'accumDepAccount': '1550', 'expenseAccount': '6500', 'accumulated': 0},
    ],
}


LEGACY_SPACED = {
    'company': 'LEGACY SPACE CO', 'accounts': LEGACY['accounts'],
    'customers': [], 'vendors': [], 'employees': [], 'items': [], 'balances': 'none',
    # Old code keyed by the raw ID, so the journal holds dep- SP9 -2026-12 (note the spaces).
    'entries': [{'key': 'dep- SP9 -2026-12', 'date': '2026-12-31', 'ref': 'DEP- SP9 -2026-12', 'memo': 'Depreciation  SP9  2026-12', 'posted': True,
                 'lines': [{'account': '6500', 'desc': 'Depreciation', 'debit': 100, 'credit': 0}, {'account': '1550', 'desc': 'Accum', 'debit': 0, 'credit': 100}]}],
    'fixedAssets': [
        {'id': ' SP9 ', 'description': 'Legacy spaced', 'cls': '', 'dateAcquired': '2026-01-01', 'cost': 1200, 'salvage': 0, 'lifeMonths': 12,
         'method': 'Straight-line', 'assetAccount': '1500', 'accumDepAccount': '1550', 'expenseAccount': '6500', 'accumulated': 100},
    ],
}


def scenario_legacy_spaced_id(browser):
    ctx = browser.new_context()
    page = ctx.new_page()
    watch(page)
    puts = []
    user = {'email': 'synthetic@example.test', 'session_binding': 'synthetic-binding', 'memberships': []}

    def handle(route, request):
        path = request.url.split('/api/v1', 1)[-1]
        if path == '/auth/csrf':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'csrf': 'synthetic-csrf'}))
        if path == '/auth/me':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(user))
        if path == '/companies/deleted' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body='{"companies":[]}')
        if path == '/companies' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'companies': [
                {'id': 'SPACE-1', 'name': 'LEGACY SPACE CO', 'updatedAt': '2026-12-07T00:00:00Z', 'accounts': 3, 'entries': 1}]}))
        if path == '/companies/SPACE-1' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(LEGACY_SPACED))
        if path == '/companies/SPACE-1/records' and request.method == 'PUT':
            puts.append(request.post_data_json)
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'id': 'SPACE-1', 'name': 'LEGACY SPACE CO'}))
        return route.fulfill(status=404, content_type='application/json', body='{"error":"not_found"}')

    page.route('**/api/v1/**', handle)
    page.goto(BASE)
    page.wait_for_timeout(800)
    page.locator('button.startup-btn', has_text='Open an existing company').click()
    page.locator('[role=dialog] select').select_option('saved:SPACE-1')
    page.get_by_role('button', name='OK').click()
    expect(page.get_by_role('status').filter(has_text='Opened')).to_be_visible()
    page.get_by_role('button', name='Maintain', exact=True).click()
    page.get_by_role('menuitem', name='Fixed Assets').click()
    # Edit the legacy spaced-ID asset (save trims the ID), then run the month it already posted.
    edit_row(page, 0)
    page.get_by_label('Description').fill('Legacy spaced, edited')
    page.get_by_role('button', name='Save asset').click()
    expect(page.get_by_role('status').filter(has_text='Saved SP9')).to_be_visible()
    page.get_by_label('Depreciation month').fill('2026-12')
    page.get_by_role('button', name='Run depreciation').click()
    status = page.get_by_role('status').filter(has_text='Depreciation').or_(page.get_by_role('status').filter(has_text='Nothing posted')).first.text_content()
    print(f'  legacy-spaced run status: {status}')
    expect(page.get_by_role('status').filter(has_text='SP9: 2026-12 already posted')).to_be_visible()
    page.wait_for_timeout(900)
    saved = [b for b in puts if b and b.get('entries') is not None]
    assert saved, 'no entries autosave captured'
    keys = [e.get('key') for e in saved[-1]['entries']]
    assert keys.count('dep- SP9 -2026-12') + keys.count('dep-SP9-2026-12') == 1, keys
    page.close()
    ctx.close()


def scenario_legacy_duplicates(browser):
    """A signed-in company whose register holds two rows with one ID (legacy data).

    The session, company list and company document are served by Playwright routes
    that return synthetic JSON; the app then opens the company through its own
    getCompany -> applyCompanyDoc path. Autosaved PUT bodies are captured to check
    what would persist.
    """
    ctx = browser.new_context()
    page = ctx.new_page()
    watch(page)
    puts = []
    user = {'email': 'synthetic@example.test', 'session_binding': 'synthetic-binding', 'memberships': []}

    def handle(route, request):
        url = request.url
        path = url.split('/api/v1', 1)[-1]
        if path == '/auth/csrf':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'csrf': 'synthetic-csrf'}))
        if path == '/auth/me':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(user))
        if path == '/companies/deleted' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body='{"companies":[]}')
        if path == '/companies' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'companies': [
                {'id': 'LEGACY-1', 'name': 'LEGACY DUP CO', 'updatedAt': '2026-12-07T00:00:00Z', 'accounts': 3, 'entries': 0}]}))
        if path == '/companies/LEGACY-1' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(LEGACY))
        if path == '/companies/LEGACY-1/records' and request.method == 'PUT':
            puts.append(request.post_data_json)
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'id': 'LEGACY-1', 'name': 'LEGACY DUP CO'}))
        return route.fulfill(status=404, content_type='application/json', body='{"error":"not_found"}')

    page.route('**/api/v1/**', handle)
    page.goto(BASE)
    # The app's own session check reads /auth/me on load; the routes above answer it.
    expect(page.locator('button.startup-btn', has_text='Open an existing company')).to_be_visible()
    page.locator('button.startup-btn', has_text='Open an existing company').click()
    page.locator('[role=dialog] select').select_option('saved:LEGACY-1')
    page.get_by_role('button', name='OK').click()
    expect(page.get_by_role('status').filter(has_text='Opened')).to_be_visible()
    page.get_by_role('button', name='Maintain', exact=True).click()
    page.get_by_role('menuitem', name='Fixed Assets').click()
    rows = register_rows(page)
    expect(rows).to_have_count(2)
    # Edit the second duplicate only. The first row must not change.
    edit_row(page, 1)
    page.get_by_label('Description').fill('Legacy second, renamed')
    page.get_by_role('button', name='Save asset').click()
    expect(page.get_by_role('status').filter(has_text='Saved LEG1')).to_be_visible()
    rows = register_rows(page)
    expect(rows).to_have_count(2)
    expect(rows.nth(0)).to_contain_text('Legacy first')
    expect(rows.nth(1)).to_contain_text('Legacy second, renamed')
    # Both duplicates stay visible and flagged.
    expect(rows.nth(0)).to_contain_text('(duplicate ID)')
    expect(rows.nth(1)).to_contain_text('(duplicate ID)')
    # Autosave persisted both rows, in order, with the first unchanged.
    page.wait_for_timeout(900)
    saved = [b for b in puts if b and b.get('fixedAssets')]
    assert saved, 'no fixedAssets autosave captured'
    last = saved[-1]['fixedAssets']
    assert len(last) == 2, last
    assert last[0]['description'] == 'Legacy first', last[0]
    assert last[1]['description'] == 'Legacy second, renamed', last[1]
    page.close()
    ctx.close()


# A legacy pair that HAS posted depreciation: one journal row keyed by the shared ID
# and both rows carrying accumulated depreciation. Before the stable asset key this
# pair could never be renamed, and neither row could ever be depreciated again.
LEGACY_PAID = {
    'company': 'LEGACY PAID CO', 'accounts': LEGACY['accounts'],
    'customers': [], 'vendors': [], 'employees': [], 'items': [], 'balances': 'none',
    # Two journal rows carry the same key: the ID alone cannot say which row posted.
    'entries': [{'key': 'dep-LEG1-2026-11', 'date': '2026-11-30', 'ref': 'DEP-LEG1-2026-11',
                 'memo': 'Depreciation LEG1 2026-11', 'posted': True,
                 'lines': [{'account': '6500', 'desc': 'Depreciation LEG1', 'debit': 200, 'credit': 0},
                           {'account': '1550', 'desc': 'Accumulated depreciation LEG1', 'debit': 0, 'credit': 200}]},
                {'key': 'dep-LEG1-2026-11', 'date': '2026-11-30', 'ref': 'DEP-LEG1-2026-11',
                 'memo': 'Depreciation LEG1 2026-11', 'posted': True,
                 'lines': [{'account': '6500', 'desc': 'Depreciation LEG1', 'debit': 100, 'credit': 0},
                           {'account': '1550', 'desc': 'Accumulated depreciation LEG1', 'debit': 0, 'credit': 100}]}],
    'fixedAssets': [
        {'id': 'LEG1', 'description': 'Legacy paid first', 'cls': '', 'dateAcquired': '2026-01-01', 'cost': 2400, 'salvage': 0,
         'lifeMonths': 12, 'method': 'Straight-line', 'assetAccount': '1500', 'accumDepAccount': '1550', 'expenseAccount': '6500', 'accumulated': 200},
        {'id': 'LEG1', 'description': 'Legacy paid second', 'cls': '', 'dateAcquired': '2026-01-01', 'cost': 1200, 'salvage': 0,
         'lifeMonths': 12, 'method': 'Straight-line', 'assetAccount': '1500', 'accumDepAccount': '1550', 'expenseAccount': '6500', 'accumulated': 100},
    ],
}


def scenario_legacy_duplicates_depreciated(browser):
    """Rename a legacy duplicate pair that has already posted depreciation.

    The served company is the app's own saved-company path; each autosaved PUT is
    merged back into the served document, so a reload is a real save/reopen round trip.
    """
    ctx = browser.new_context()
    page = ctx.new_page()
    watch(page)
    puts = []
    state = {'doc': json.loads(json.dumps(LEGACY_PAID))}
    user = {'email': 'synthetic@example.test', 'session_binding': 'synthetic-binding', 'memberships': []}

    def handle(route, request):
        path = request.url.split('/api/v1', 1)[-1]
        if path == '/auth/csrf':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'csrf': 'synthetic-csrf'}))
        if path == '/auth/me':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(user))
        if path == '/companies/deleted' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body='{"companies":[]}')
        if path == '/companies' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'companies': [
                {'id': 'PAID-1', 'name': 'LEGACY PAID CO', 'updatedAt': '2026-12-07T00:00:00Z', 'accounts': 3, 'entries': 1}]}))
        if path == '/companies/PAID-1' and request.method == 'GET':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(state['doc']))
        if path == '/companies/PAID-1/records' and request.method == 'PUT':
            body = request.post_data_json
            puts.append(body)
            for k in ('fixedAssets', 'entries'):
                if body.get(k) is not None:
                    state['doc'][k] = body[k]
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'id': 'PAID-1', 'name': 'LEGACY PAID CO'}))
        return route.fulfill(status=404, content_type='application/json', body='{"error":"not_found"}')

    def open_company():
        page.goto(BASE)
        page.wait_for_timeout(600)
        page.locator('button.startup-btn', has_text='Open an existing company').click()
        page.locator('[role=dialog] select').select_option('saved:PAID-1')
        page.get_by_role('button', name='OK').click()
        expect(page.get_by_role('status').filter(has_text='Opened')).to_be_visible()
        page.get_by_role('button', name='Maintain', exact=True).click()
        page.get_by_role('menuitem', name='Fixed Assets').click()
        expect(page.get_by_role('heading', name='Fixed Assets', exact=True)).to_be_visible()

    page.route('**/api/v1/**', handle)
    open_company()
    rows = register_rows(page)
    expect(rows).to_have_count(2)
    expect(rows.nth(0)).to_contain_text('(duplicate ID)')
    # Rename the second row: refused before the stable asset key existed.
    edit_row(page, 1)
    page.get_by_label('Asset ID').fill('LEG2')
    page.get_by_role('button', name='Save asset').click()
    expect(page.get_by_role('status').filter(has_text='Saved LEG2')).to_be_visible()
    expect(page.locator('p.alert')).to_have_count(0)
    expect(rows.nth(0)).not_to_contain_text('(duplicate ID)')
    # Both journal rows for the shared ID are now attributed, one per row, so the month
    # they already posted is not posted again for either row.
    page.get_by_label('Depreciation month').fill('2026-11')
    page.get_by_role('button', name='Run depreciation').click()
    # The shared 2026-11 entry may belong to either duplicate, so both rows are held and neither posts it.
    expect(page.get_by_role('status').filter(has_text='LEG1: 2026-11 held')).to_be_visible()
    expect(page.get_by_role('status').filter(has_text='LEG2: 2026-11 held')).to_be_visible()
    # The next month posts once for each row.
    page.get_by_label('Depreciation month').fill('2026-12')
    page.get_by_role('button', name='Run depreciation').click()
    expect(page.get_by_role('status').filter(has_text='LEG1 200.00')).to_be_visible()
    expect(page.get_by_role('status').filter(has_text='LEG2 100.00')).to_be_visible()
    page.wait_for_timeout(900)
    saved = [b for b in puts if b and b.get('fixedAssets')]
    assert saved, 'no fixedAssets autosave captured'
    assets = saved[-1]['fixedAssets']
    assert [a['id'] for a in assets] == ['LEG1', 'LEG2'], assets
    assert [a['assetKey'] for a in assets] == ['LEG1', 'LEG1#2'], assets
    assert [a['accumulated'] for a in assets] == [400, 200], assets
    keys = [e.get('key') for e in saved[-1]['entries']]
    # The two legacy 2026-11 entries are kept exactly as they were (neither is handed to a row by order),
    # and each row posts 2026-12 once under its own key.
    assert keys.count('dep-LEG1-2026-11') == 2, keys
    assert 'dep-LEG1#2-2026-11' not in keys, keys
    for k in ('dep-LEG1-2026-12', 'dep-LEG1#2-2026-12'):
        assert keys.count(k) == 1, (k, keys)
    # Report totals match the register: 3,600 cost, 600 accumulated.
    open_report(page, 'General Ledger…', 'Fixed Asset Register')
    rows = report_rows(page)
    expect(rows).to_have_count(3)
    total = page.locator('tr.total-row').inner_text().replace(',', '')
    assert '3600.00' in total and '600.00' in total, total
    # Save/reopen: the saved document is served back and nothing is posted twice.
    open_company()
    expect(register_rows(page)).to_have_count(2)
    expect(register_rows(page).nth(1)).to_contain_text('LEG2')
    page.get_by_label('Depreciation month').fill('2026-12')
    page.get_by_role('button', name='Run depreciation').click()
    expect(page.get_by_role('status').filter(has_text='Nothing posted')).to_be_visible()
    page.close()
    ctx.close()


SCENARIOS = {
    'spaced': scenario_spaced_id_and_duplicate_refusal,
    'legacy-duplicates': scenario_legacy_duplicates,
    'legacy-spaced': scenario_legacy_spaced_id,
    'legacy-paid-duplicates': scenario_legacy_duplicates_depreciated,
}


def main():
    # Optional second argument runs one scenario, so a single failure can be recorded on its own.
    names = [sys.argv[2]] if len(sys.argv) > 2 else list(SCENARIOS)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for name in names:
            try:
                SCENARIOS[name](browser)
                print(f'PASS {name}')
            except Exception as exc:
                import traceback
                where = [l for l in traceback.extract_tb(exc.__traceback__) if 'browser_fixed_assets' in l.filename]
                line = where[-1].lineno if where else '?'
                print(f'FAIL {name} at line {line}: {str(exc).splitlines()[0]}')
                errors.append(f'{name} failed')
        browser.close()
    if errors:
        print('PAGE ERRORS / FAILURES:', *errors, sep='\n  ')
        sys.exit(1)
    print('browser scenarios passed; page errors: 0')


if __name__ == '__main__':
    main()
