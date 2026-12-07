"""Browser proof for card 248: every memorized journal run takes a fresh reference number.

Run against a served build (default http://127.0.0.1:4298):
    python3 tests/memorized_journal_browser.py http://127.0.0.1:4298/
Synthetic sample company only. Requires Playwright with Chromium installed.
"""
import sys

from playwright.sync_api import sync_playwright, expect

url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4298/'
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


def memorize_journal(page, name, ref):
    page.get_by_role('button', name='Tasks', exact=True).click()
    page.get_by_role('menuitem', name='General Journal Entry…', exact=True).click()
    page.wait_for_timeout(250)
    page.get_by_role('button', name='New', exact=True).first.click()
    page.wait_for_timeout(200)
    accounts = page.eval_on_selector_all('select[aria-label="Line 1 account"] option', 'os => os.map(o => o.value)')
    page.select_option('select[aria-label="Line 1 account"]', accounts[1])
    page.fill('input[aria-label="Line 1 description"]', 'Audit debit')
    page.fill('input[aria-label="Line 1 debit"]', '100')
    page.select_option('select[aria-label="Line 2 account"]', accounts[2])
    page.fill('input[aria-label="Line 2 description"]', 'Audit credit')
    page.fill('input[aria-label="Line 2 credit"]', '100')
    page.fill('input[aria-label="Reference"]', ref)
    page.once('dialog', lambda d: d.accept(name))
    page.get_by_role('button', name='Memorize', exact=True).click()
    page.wait_for_timeout(250)


def run_now(page, name):
    page.locator('tr', has=page.get_by_text(name, exact=True)).get_by_role('button', name='Run now').click()
    page.wait_for_timeout(250)
    return page.locator('p[role="status"], p[role="alert"]').first.inner_text()


def journal_refs(page):
    page.get_by_role('button', name='Lists', exact=True).click()
    page.get_by_role('menuitem', name='General Journal Entries', exact=True).click()
    page.wait_for_timeout(300)
    page.select_option('select[aria-label="Date range"]', 'All Dates')
    page.wait_for_timeout(250)
    return page.evaluate(
        """() => [...document.querySelectorAll('table.grid tbody tr')]
                 .map(tr => tr.querySelector('td')?.textContent.trim()).filter(Boolean)""")


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1400, 'height': 950})
    page.on('pageerror', lambda e: errors.append(str(e)))
    open_sample(page)
    # A template saved with a typed reference must still not hand that number to every run.
    memorize_journal(page, 'Audit journal', 'AUDITREF')
    open_memorized(page)
    first = run_now(page, 'Audit journal')
    second = run_now(page, 'Audit journal')
    assert 'Posted journal' in first and 'Posted journal' in second, (first, second)
    first_ref = first.split('Posted journal ')[1].split(' dated ')[0]
    second_ref = second.split('Posted journal ')[1].split(' dated ')[0]
    assert first_ref != second_ref, f'both runs posted as {first_ref}'
    assert first_ref != 'AUDITREF' and second_ref != 'AUDITREF', f'a run reused the saved reference: {(first_ref, second_ref)}'

    refs = journal_refs(page)
    dup = sorted({r for r in refs if refs.count(r) > 1})
    assert not dup, f'duplicate journal references {dup} in {refs}'
    assert first_ref in refs and second_ref in refs, f'missing journal rows {first_ref} {second_ref} in {refs}'

    browser.close()

assert not errors, f'page errors: {errors}'
print(f'OK: two journal runs posted as {first_ref} and {second_ref}; no duplicate references; zero page errors')
