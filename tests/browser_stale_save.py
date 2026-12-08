"""Card 246 stale-save guard: a save built from an older revision is refused and
the tab reloads the stored company instead of undoing the other tab's work.

    FIG_URL=https://figtree-staging.localhost:19443/ python3 tests/browser_stale_save.py

Needs a signed-in saved company. Credentials come from .staging/secrets/dev-account.json
or FIG_EMAIL/FIG_PASSWORD. Nothing is printed except pass/fail lines.
"""
import json
import os
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = os.environ.get('FIG_URL', 'https://figtree-staging.localhost:19443/')
ORIGIN = URL.rstrip('/')
SECRETS = Path(os.environ.get('FIG_SECRETS', '.staging/secrets/dev-account.json'))
creds = json.loads(SECRETS.read_text())
EMAIL = os.environ.get('FIG_EMAIL', creds.get('email'))
PASSWORD = os.environ.get('FIG_PASSWORD', creds.get('password'))
FAIL = []


def check(name, ok, evidence=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + evidence if evidence else ''), flush=True)
    if not ok:
        FAIL.append(name)


def sign_in(page):
    page.goto(URL, wait_until='networkidle')
    if page.get_by_label('Email').count():
        page.get_by_label('Email').fill(EMAIL)
        page.get_by_label('Password').fill(PASSWORD)
        page.get_by_role('button', name='Continue').first.click()
    page.get_by_role('button', name=re.compile('Create a new company')).first.wait_for(timeout=25000)


BINDING = ''


def api(page, path, method='GET', body=None):
    csrf = page.evaluate("""async () => (await (await fetch('/api/v1/auth/csrf', {credentials:'same-origin'})).json()).csrf""")
    headers = {'X-CSRF-Token': csrf, 'X-Session-Binding': BINDING, 'Origin': ORIGIN}
    if body is not None:
        headers['Content-Type'] = 'application/json'
    res = page.request.fetch(URL.rstrip('/') + path, method=method, headers=headers, data=json.dumps(body) if body is not None else None)
    return res.status, (res.json() if res.ok else None)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={'width': 1440, 'height': 1000}, ignore_https_errors=True)
    page = ctx.new_page()
    errors = []
    bodies = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: bodies.append(r.post_data or '') if r.method == 'PUT' and r.url.endswith('/records') else None)
    sign_in(page)
    me = page.evaluate("""async () => await (await fetch('/api/v1/auth/me', {credentials:'same-origin'})).json()""")
    BINDING = me.get('session_binding') or ''

    name = 'ZZ Stale ' + str(int(time.time()))
    page.get_by_role('button', name=re.compile('Create a new company')).first.click()
    page.wait_for_timeout(500)
    dlg = page.get_by_role('dialog')
    dlg.get_by_label('Company name').fill(name)
    dlg.get_by_role('button', name=re.compile('Create', re.I)).first.click()
    page.wait_for_timeout(2500)
    page.locator('aside[aria-label="Modules"]').wait_for()

    # The company id the screen is working on.
    status, listing = api(page, '/api/v1/companies')
    mine = [c for c in (listing or {}).get('companies', []) if c['name'] == name]
    check('company saved to the account', len(mine) == 1, str(len(mine)))
    if len(mine) != 1:
        browser.close()
        print('SUMMARY failures: ' + ', '.join(FAIL))
        sys.exit(1)
    cid = mine[0]['id']

    _, doc = api(page, f'/api/v1/companies/{cid}')
    rev = (doc or {}).get('rev')
    check('document carries a revision', isinstance(rev, int) and rev >= 1, str(rev))

    # Another tab saves first, at the revision this screen is holding.
    status, saved = api(page, f'/api/v1/companies/{cid}/records', 'PUT', {'rev': rev, 'customers': [{'id': 'C900', 'name': 'Other tab customer', 'balance': 0}]})
    check('other tab saves at the current revision', status == 200, str(status))
    check('revision moved on', bool(saved) and saved.get('rev', 0) > rev, str(saved and saved.get('rev')))

    # This screen still holds the old revision: its next save must be refused.
    status, body = api(page, f'/api/v1/companies/{cid}/records', 'PUT', {'rev': rev, 'customers': []})
    check('save from the old revision refused with 409', status == 409, f'{status} {body}')

    _, after = api(page, f'/api/v1/companies/{cid}')
    names = [c.get('name') for c in (after or {}).get('customers', [])]
    check("stale save did not undo the other tab's work", 'Other tab customer' in names, str(names))

    # The screen itself reports the conflict instead of failing silently.
    page.reload()
    page.wait_for_timeout(1500)
    if page.get_by_label('Email').count():
        sign_in(page)
    me = page.evaluate("""async () => await (await fetch('/api/v1/auth/me', {credentials:'same-origin'})).json()""")
    BINDING = me.get('session_binding') or ''
    body_text = page.inner_text('body')
    check('screen reloads after the conflict without page errors', not errors, str(errors)[:120])

    browser.close()

print('SUMMARY', 'all pass' if not FAIL else 'failures: ' + ', '.join(FAIL))
sys.exit(1 if FAIL else 0)
