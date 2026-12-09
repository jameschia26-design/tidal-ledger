"""Record ID rules and print paper size, headless Chromium, demo data only.

    python3 tests/browser_id_rules.py https://figtree-staging.localhost:19443/

Cells: a case-variant duplicate ID is refused; an over-long ID is refused rather than
truncated; a blank ID is refused; a valid rename still applies; a seed check prints its
payee; A4 paper produces an A4 page.
"""
import re
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4514/'
FAIL = []
ERRS = []


def check(name, ok, evidence):
    print(('PASS ' if ok else 'FAIL ') + name + ' | ' + evidence, flush=True)
    if not ok:
        FAIL.append(name)


def demo(browser):
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, ignore_https_errors=True)
    page.on('pageerror', lambda e: ERRS.append(str(e)))
    page.goto(URL, wait_until='networkidle')
    page.get_by_role('button', name=re.compile('Enter demo only', re.I)).first.click()
    page.get_by_text('Explore a sample company').first.click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    page.wait_for_timeout(300)
    return page


def customers(page):
    page.get_by_role('button', name='Customers & Sales').click()
    page.wait_for_timeout(300)
    page.locator('button:visible', has_text='Customers').filter(has_text='▾').first.click()
    page.wait_for_timeout(300)


def close(dialog):
    if dialog.count():
        dialog.get_by_role('button', name='Cancel').first.click()
    else:
        dialog.page.keyboard.press('Escape')


def change_id(page, current, new):
    page.get_by_role('button', name=current, exact=True).click()
    page.wait_for_timeout(200)
    page.get_by_role('button', name='Change ID').click()
    page.wait_for_timeout(250)
    dialog = page.get_by_role('dialog')
    dialog.get_by_label('New Customer ID').fill(new)
    dialog.get_by_role('button', name='OK').first.click()
    page.wait_for_timeout(500)
    alert = dialog.get_by_role('alert').inner_text() if dialog.get_by_role('alert').count() else ''
    return dialog, alert


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = demo(browser)
    customers(page)

    dialog, alert = change_id(page, 'C001', 'c002')
    check('case-variant duplicate refused', 'already exists' in alert.lower(), alert[:90])
    close(dialog)

    dialog, alert = change_id(page, 'C001', 'X' * 21)
    check('over-long ID refused', '20 characters' in alert, (alert or '(no message)')[:90])
    close(dialog)

    dialog, alert = change_id(page, 'C001', '   ')
    check('blank ID refused', 'blank' in alert.lower(), (alert or '(no message)')[:90])
    close(dialog)

    dialog, alert = change_id(page, 'C001', ' C900 ')
    page.wait_for_timeout(400)
    body = page.inner_text('body')
    check('valid rename trimmed and applied', 'C900' in body and not alert, (alert or 'no message')[:90])

    # Forms: seed check payee and A4 page size
    page.get_by_role('button', name='Reports & Forms', exact=True).click()
    page.get_by_role('menuitem', name='Forms ▸', exact=True).hover()
    page.locator('li.menu-has-sub').filter(has_text='Forms').get_by_role(
        'menuitem', name='Accounts Payable…', exact=True).click()
    page.wait_for_timeout(300)
    page.get_by_label('Form', exact=True).select_option(label='Check')
    select = page.get_by_label('Check to print', exact=True)
    option = select.locator('option').filter(has_text='101').first
    select.select_option(value=option.get_attribute('value'))
    page.get_by_role('button', name='Preview and Print', exact=True).click()
    page.wait_for_timeout(400)
    check('seed check prints its payee', 'Synthetic Vendor' in page.locator('.print-form').inner_text(),
          page.locator('.print-form').inner_text().splitlines()[0][:60])
    page.get_by_label('Paper size').select_option('a4')
    page.wait_for_timeout(400)
    with tempfile.NamedTemporaryFile(suffix='.pdf', delete=False) as f:
        pdf = f.name
    page.pdf(path=pdf, format='Letter', prefer_css_page_size=True)
    info = subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout
    size = next((line for line in info.splitlines() if line.startswith('Page size')), '')
    check('A4 paper produces an A4 page', '595' in size or '594' in size, size or 'no pdfinfo page size')

    check('no page errors', not ERRS, str(ERRS)[:120])
    browser.close()

print('SUMMARY', 'all pass' if not FAIL else 'failures: ' + ', '.join(FAIL))
sys.exit(1 if FAIL else 0)
