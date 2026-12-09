"""Card 251 browser audit: File > Open Previous Company, Options > Start with Last Opened Company, File > Restore.

Standalone (not collected by pytest). Needs a running preview build:
    npm run preview -- --port 4511 --strictPort
    python3 tests/browser_card251.py            # FIG_URL defaults to http://127.0.0.1:4511
Synthetic data only. The /api/v1 backend is mocked in the browser (route interception); nothing reaches a server.
Exits 1 when any check fails or a page error fires.
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

URL = os.environ.get('FIG_URL', 'http://127.0.0.1:4511')
results = []
page_errors = []

RESTORE_FIXTURE = os.environ.get('RESTORE_FIXTURE', '/tmp/p5/251-restore.ptb')
SAMPLE = 'Synthetic Demo Co. — Dec 2026 (synthetic data only)'
EMAIL = 'tester@example.test'


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))


def company_doc(name, cid):
    return {
        'company': name, 'accounts': [{'id': '1000', 'desc': 'Cash', 'type': 'Asset', 'typeCode': 'A'}],
        'customers': [], 'vendors': [], 'employees': [], 'items': [], 'entries': [], 'balances': 'none',
    }


class Backend:
    """Mocks the auth and company API. `companies` is the list the account owns."""

    def __init__(self, companies, signed_in=True):
        self.companies = companies
        self.signed_in = signed_in
        self.docs = {c['id']: company_doc(c['name'], c['id']) for c in companies}

    def install(self, context):
        def handle(route):
            url = route.request.url
            path = url.split('/api/v1', 1)[-1].split('?')[0]
            if path == '/auth/me':
                if not self.signed_in:
                    return route.fulfill(status=401, content_type='application/json', body='{"error":"unauthenticated"}')
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({
                    'email': EMAIL, 'session_binding': 'binding-' + str(len(self.companies)), 'memberships': []}))
            if path == '/auth/csrf':
                return route.fulfill(status=200, content_type='application/json', body='{"csrf":"t"}')
            if path == '/auth/logout':
                self.signed_in = False
                return route.fulfill(status=200, content_type='application/json', body='{"status":"signed_out"}')
            if path == '/auth/invitations':
                return route.fulfill(status=200, content_type='application/json', body='{"invitations":[]}')
            if path == '/companies/deleted' and route.request.method == 'GET':
                return route.fulfill(status=200, content_type='application/json', body='{"companies":[]}')
            if path == '/companies' and route.request.method == 'GET':
                rows = [{'id': c['id'], 'name': c['name'], 'updatedAt': c['updatedAt'], 'accounts': 1, 'entries': 0} for c in self.companies]
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({'companies': rows}))
            if path.startswith('/companies/') and route.request.method == 'GET':
                cid = path.split('/')[2]
                if cid not in self.docs:
                    return route.fulfill(status=404, content_type='application/json', body='{"error":"not_found"}')
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(self.docs[cid]))
            # Writes and anything else: refuse loudly so a real write attempt shows up as a failure.
            return route.fulfill(status=501, content_type='application/json', body='{"error":"mock_no_write"}')
        context.route('**/api/v1/**', handle)


def open_menu(page, label):
    page.get_by_role('menubar').get_by_role('button', name=label, exact=True).click()
    page.wait_for_timeout(120)


def item(page, label):
    return page.locator('ul[role="menu"] button[role="menuitem"]', has_text=label).first


def item_state(page, label):
    el = item(page, label)
    return {'disabled': el.is_disabled(), 'title': el.get_attribute('title') or ''}


def close_menu(page):
    page.keyboard.press('Escape')
    page.wait_for_timeout(80)


def sweep_menus(page, label, menus):
    """Every File/Options entry is either live or disabled with a reason; no entry is dead."""
    for menu in menus:
        open_menu(page, menu)
        items = page.locator('ul[role="menu"] > li > button[role="menuitem"]')
        n = items.count()
        dead = []
        for i in range(n):
            el = items.nth(i)
            name = el.inner_text().strip()
            hint = (el.get_attribute('title') or '').strip()
            # A disabled entry must say why on screen; a hover tooltip alone is not a visible reason.
            if el.is_disabled() and (not hint or hint not in name):
                dead.append(f'{name.splitlines()[0]} [{hint or "no reason"}]')
            # The card removes "not in scope" hints; any entry still carrying one is a dead end.
            if 'not in scope' in hint.lower() and name in ('Open Previous Company', 'Restore…', 'Start with Last Opened Company'):
                dead.append(f'{name} [{hint}]')
        check(f'{label}: {menu} has {n} entries; none disabled without a reason', not dead, ', '.join(dead))
        close_menu(page)


def sign_in_page(page):
    page.get_by_role('button', name='Enter demo only').wait_for(timeout=20000)


def wait_app(page):
    page.wait_for_selector('.topmenu', timeout=20000)
    page.wait_for_timeout(250)


def open_sample(page):
    page.get_by_role('menubar').get_by_role('button', name='File', exact=True).click()
    page.wait_for_timeout(100)
    item(page, 'Open an Existing Company').click()
    page.wait_for_timeout(120)
    page.get_by_role('dialog').get_by_role('button', name='OK', exact=True).click()
    page.wait_for_timeout(250)


def main():
    failures_before = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        def new_page(backend):
            ctx = browser.new_context(viewport={'width': 1280, 'height': 860})
            if backend is not None:
                backend.install(ctx)
            page = ctx.new_page()
            page.on('pageerror', lambda e: page_errors.append(str(e)))
            return ctx, page

        # ---- Demo identity (no sign-in): sample company, then blank company ----
        ctx, page = new_page(None)
        page.goto(URL, wait_until='domcontentloaded')
        sign_in_page(page)
        page.get_by_role('button', name='Enter demo only').click()
        wait_app(page)
        open_menu(page, 'File')
        op = item_state(page, 'Open Previous Company')
        check('demo: Open Previous is disabled with a reason', op['disabled'] and op['title'] == 'No saved companies', str(op))
        close_menu(page)
        open_menu(page, 'Options')
        st = item_state(page, 'Start with Last Opened Company')
        check('demo: Start with Last is disabled with a reason', st['disabled'] and st['title'], str(st))
        close_menu(page)
        open_menu(page, 'File')
        rs = item_state(page, 'Restore…')
        check('demo: Restore is enabled (opens the import dialog)', not rs['disabled'], str(rs))
        close_menu(page)
        open_sample(page)
        page.wait_for_timeout(200)
        check('sample company opens', SAMPLE.split(' —')[0] in page.locator('.statusbar').inner_text())
        sweep_menus(page, 'sample', ('File', 'Options'))
        ctx.close()

        # ---- Blank company open (signed out, demo identity): menus must stay live and unhinted-dead ----
        ctx, page = new_page(None)
        page.goto(URL, wait_until='domcontentloaded')
        sign_in_page(page)
        page.get_by_role('button', name='Enter demo only').click()
        wait_app(page)
        page.get_by_role('button', name='Create a new company').click()
        page.wait_for_timeout(150)
        page.get_by_label('Company name').fill('Blank Co Synthetic')
        page.get_by_role('button', name='Create Company', exact=True).click()
        page.wait_for_timeout(300)
        check('blank company opens', 'Blank Co Synthetic' in page.locator('.statusbar').inner_text())
        sweep_menus(page, 'blank', ('File', 'Options'))
        ctx.close()

        # ---- Signed in, zero saved companies, then several ----
        for label, companies in (('zero saved companies', []),
                                 ('several saved companies', [
                                     {'id': 'co-old', 'name': 'Older Co', 'updatedAt': '2026-10-01T00:00:00Z'},
                                     {'id': 'co-new', 'name': 'Newest Co', 'updatedAt': '2026-12-07T09:00:00Z'},
                                     {'id': 'co-mid', 'name': 'Middle Co', 'updatedAt': '2026-11-15T00:00:00Z'},
                                 ])):
            backend = Backend(companies)
            ctx, page = new_page(backend)
            page.goto(URL, wait_until='domcontentloaded')
            wait_app(page)
            open_menu(page, 'File')
            page.wait_for_timeout(300)
            op = item_state(page, 'Open Previous Company')
            if not companies:
                check(f'{label}: Open Previous disabled with reason', op['disabled'] and op['title'] == 'No saved companies', str(op))
            else:
                check(f'{label}: Open Previous enabled', not op['disabled'], str(op))
                item(page, 'Open Previous Company').click()
                page.wait_for_timeout(400)
                status = page.locator('.statusbar').inner_text()
                check(f'{label}: opens the most recent (Newest Co)', 'Newest Co' in status, status[:120])
            close_menu(page)
            ctx.close()

        # ---- Last company deleted since: falls back with a note ----
        backend = Backend([{'id': 'co-a', 'name': 'Still Here', 'updatedAt': '2026-12-01T00:00:00Z'}])
        ctx, page = new_page(backend)
        page.goto(URL, wait_until='domcontentloaded')
        wait_app(page)
        page.evaluate(f"localStorage.setItem('fig-tree.lastCompany:{EMAIL}', 'co-gone')")
        page.evaluate(f"localStorage.setItem('fig-tree.startWithLast:{EMAIL}', '1')")
        page.reload(wait_until='domcontentloaded')
        wait_app(page)
        page.wait_for_timeout(400)
        note = page.locator('[role="status"], [role="alert"]').all_inner_texts()
        check('last company deleted: falls back to start page with a note', 'No company open' in page.locator('.statusbar').inner_text() and any('no longer saved' in n for n in note), str(note))
        ctx.close()

        # ---- Toggle on, reload, auto-open; toggle off, reload, start page ----
        backend = Backend([{'id': 'co-x', 'name': 'Toggle Co', 'updatedAt': '2026-12-01T00:00:00Z'}])
        ctx, page = new_page(backend)
        page.goto(URL, wait_until='domcontentloaded')
        wait_app(page)
        open_menu(page, 'File')
        page.wait_for_timeout(250)
        item(page, 'Open Previous Company').click()
        page.wait_for_timeout(400)
        check('remembers last opened (sign-in company)', 'Toggle Co' in page.locator('.statusbar').inner_text())
        open_menu(page, 'Options')
        item(page, 'Start with Last Opened Company').click()
        page.wait_for_timeout(200)
        page.reload(wait_until='domcontentloaded')
        wait_app(page)
        page.wait_for_timeout(600)
        check('toggle on survives reload and auto-opens', 'Toggle Co' in page.locator('.statusbar').inner_text(), page.locator('.statusbar').inner_text()[:120])
        open_menu(page, 'Options')
        check('toggle shows its checked state', item(page, 'Start with Last Opened Company').inner_text().startswith('✓'))
        item(page, 'Start with Last Opened Company').click()
        page.wait_for_timeout(120)
        page.reload(wait_until='domcontentloaded')
        wait_app(page)
        page.wait_for_timeout(600)
        check('toggle off survives reload: start page shown', 'No company open' in page.locator('.statusbar').inner_text())
        ctx.close()

        # ---- Sign-out then sign-in again keeps the toggle for the same account ----
        backend = Backend([{'id': 'co-y', 'name': 'Cycle Co', 'updatedAt': '2026-12-01T00:00:00Z'}])
        ctx, page = new_page(backend)
        page.goto(URL, wait_until='domcontentloaded')
        wait_app(page)
        page.evaluate(f"localStorage.setItem('fig-tree.lastCompany:{EMAIL}', 'co-y')")
        page.evaluate(f"localStorage.setItem('fig-tree.startWithLast:{EMAIL}', '1')")
        page.reload(wait_until='domcontentloaded')
        wait_app(page)
        page.wait_for_timeout(400)
        check('signed in: auto-open on sign-in', 'Cycle Co' in page.locator('.statusbar').inner_text())
        backend.signed_in = False
        page.get_by_role('button', name='Sign out', exact=True).first.click()
        page.wait_for_timeout(300)
        backend.signed_in = True
        sign_in_page(page)
        page.reload(wait_until='domcontentloaded')
        wait_app(page)
        page.wait_for_timeout(500)
        check('sign-out then sign-in: toggle still applies to the account', 'Cycle Co' in page.locator('.statusbar').inner_text(), page.locator('.statusbar').inner_text()[:120])
        ctx.close()

        # ---- Restore: opens the import dialog titled Restore from backup, not the demo JSON tab ----
        ctx, page = new_page(Backend([]))
        page.goto(URL, wait_until='domcontentloaded')
        wait_app(page)
        open_menu(page, 'File')
        # The menu item sets the picker mode; without clicking it the dialog would open as an Import.
        item(page, 'Restore…').click()
        page.wait_for_timeout(120)
        page.locator('input[aria-label="Choose a .ptb backup or Fig Tree company file"]').set_input_files(RESTORE_FIXTURE)
        # The dialog's accessible name includes the glyphs in its title bar, so match the visible title text.
        dlg = page.locator('[role="dialog"]', has_text='Restore from backup')
        try:
            dlg.first.wait_for(timeout=15000)
            check('Restore opens dialog titled Restore from backup', True)
        except Exception as exc:
            check('Restore opens dialog titled Restore from backup', False, str(exc)[:160])
        check('Restore dialog does not show the import title', page.locator('[role="dialog"]', has_text='Import Company Backup').count() == 0)
        ctx.close()
        browser.close()

    print(f'\npage errors: {len(page_errors)}')
    for e in page_errors:
        print('  ' + e)
    check('zero page errors across flows', not page_errors, '; '.join(page_errors)[:300])
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)} passed, {len(failed)} failed')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
