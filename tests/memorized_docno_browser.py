"""Browser proof for card 248 numbering: Run now never reuses a document number.

Run against a served build (default http://127.0.0.1:4278):
    python3 tests/memorized_docno_browser.py http://127.0.0.1:4278/
Synthetic sample company only. Requires Playwright with Chromium installed.
"""
import sys

from playwright.sync_api import sync_playwright, expect

url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4278/'
errors = []


def open_sample(page):
    page.goto(url)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_role('button', name='Open an existing company').wait_for()
    page.get_by_text('Explore a sample company').click()
    page.locator('aside[aria-label="Modules"]').wait_for()


def open_memorized(page):
    page.get_by_role('button', name='Maintain', exact=True).click()
    page.get_by_role('menuitem', name='Memorized Transactions').hover()
    page.locator('li.menu-has-sub').filter(has_text='Memorized Transactions').get_by_role('menuitem', name='Sales Invoices…').click()
    expect(page.locator('h1', has_text='Memorized Transactions')).to_be_visible()


def run_now(page, name):
    row = page.locator('tr', has=page.get_by_text(name, exact=True))
    row.get_by_role('button', name='Run now').click()
    page.wait_for_timeout(200)
    return page.locator('p[role="status"], p[role="alert"]').first.inner_text()


def go_sales_invoices(page):
    page.get_by_role('button', name='Tasks', exact=True).click()
    page.get_by_role('menuitem', name='Sales/Invoicing…', exact=True).click()
    expect(page.locator('.tab.active', has_text='Sales Invoices')).to_be_visible()


def memorize_invoice(page, name):
    go_sales_invoices(page)
    page.once('dialog', lambda d: d.accept(name))
    page.get_by_role('button', name='Memorize', exact=True).click()
    page.wait_for_timeout(200)


def invoice_ids(page):
    return page.evaluate("() => [...document.querySelectorAll('table.grid tbody tr td:first-child')].map(td => td.textContent)")


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1280, 'height': 900})
    page.on('pageerror', lambda e: errors.append(str(e)))
    open_sample(page)
    open_memorized(page)

    # The sample has INV001 and INV002, so the first run must take INV003.
    msg = run_now(page, 'Monthly stock invoice')
    assert 'Created invoice INV003' in msg, msg

    # Two more runs take fresh numbers; the template's next date has moved past.
    msg = run_now(page, 'Monthly stock invoice')
    assert 'Created invoice INV004' in msg, msg
    msg = run_now(page, 'Monthly stock invoice')
    assert 'Created invoice INV005' in msg, msg

    # Refusal: inactivate the template's sales tax (TAX001), then Run now must refuse
    # and consume no number.
    page.get_by_role('button', name='Lists', exact=True).click()
    page.get_by_role('menuitem', name='Customers & Sales ▸', exact=True).hover()
    page.locator('li.menu-has-sub').filter(has_text='Customers & Sales').get_by_role('menuitem', name='Sales Taxes', exact=True).click()
    page.wait_for_timeout(250)
    page.get_by_role('button', name='Select sales tax Synthetic City & County Tax', exact=True).click()
    page.get_by_role('button', name='Edit tax', exact=True).click()
    page.get_by_label('Inactive', exact=True).check()
    page.get_by_role('button', name='Save', exact=True).click()
    page.wait_for_timeout(200)
    open_memorized(page)
    msg = run_now(page, 'Monthly stock invoice')
    assert 'sales tax TAX001 is no longer in this company, so nothing was posted.' in msg, msg

    # The next run is still INV006 (refused run took nothing).
    go_sales_invoices(page)
    ids = invoice_ids(page)
    dup = sorted({i for i in ids if ids.count(i) > 1})
    assert not dup, f'duplicate invoice numbers {dup} in {ids}'
    assert 'INV003' in ids and 'INV004' in ids and 'INV005' in ids, ids
    assert 'INV006' not in ids, ids

    # Template ids: memorize A (MEM002), delete the sample template (MEM001), then
    # memorize B. With length-based ids B takes MEM002 again, so B's id collides with
    # A's; deleting B then removes A too. Each template must keep a unique id.
    memorize_invoice(page, 'Template A')
    open_memorized(page)
    page.once('dialog', lambda d: d.accept())
    page.locator('tr', has=page.get_by_text('Monthly stock invoice', exact=True)).get_by_role('button', name='Delete', exact=True).click()
    page.wait_for_timeout(200)
    memorize_invoice(page, 'Template B')
    open_memorized(page)
    names = page.locator('table.grid tbody tr td:first-child').all_inner_texts()
    assert 'Template A' in names and 'Template B' in names, f'templates missing before delete: {names}'
    page.once('dialog', lambda d: d.accept())
    page.locator('tr', has=page.get_by_text('Template B', exact=True)).get_by_role('button', name='Delete', exact=True).click()
    page.wait_for_timeout(200)
    names = page.locator('table.grid tbody tr td:first-child').all_inner_texts()
    assert 'Template A' in names, f'Template A vanished after deleting Template B: {names}'

    browser.close()

assert not errors, f'page errors: {errors}'
print('OK: INV003 INV004 INV005 created unique; refused run consumed no number; no duplicates; zero page errors')
