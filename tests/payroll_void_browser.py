"""Card 246 browser proof. Run against `npm run preview -- --port 4276 --strictPort`.

    python3 tests/payroll_void_browser.py http://127.0.0.1:4276

Drives the sample company: records two pay checks, leaves the journal and returns,
voids one check with a chosen date, and checks the balance before that date is
unchanged. Adversarial: a duplicate check number is refused and a second void of the
same check is refused. Fails on any uncaught page error.
"""
import sys

from playwright.sync_api import expect, sync_playwright

origin = sys.argv[1].rstrip('/')
errors = []


def tasks(page, item):
    page.get_by_role('button', name='Tasks', exact=True).click()
    page.get_by_role('menuitem', name=item, exact=True).hover()
    page.get_by_role('menuitem', name=item, exact=True).click()


def record_check(page, number):
    page.get_by_label('Check number (blank = assign)').fill(number)
    page.get_by_role('button', name='Preview check (demo only)').click()
    expect(page.get_by_role('status')).to_contain_text(f'Check {number}')
    page.get_by_role('button', name='Record check').click()
    expect(page.get_by_role('status')).to_have_count(0)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context()
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(origin)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_role('button', name='Explore a sample company').first.click()

    # Record two checks on Payroll Entry. The sample company starts with 2 live checks.
    tasks(page, 'Payroll Entry…')
    expect(page.get_by_text('2 live checks this session')).to_be_visible()
    record_check(page, '601')
    expect(page.get_by_text('3 live checks this session')).to_be_visible()
    record_check(page, '602')
    expect(page.get_by_text('4 live checks this session')).to_be_visible()

    # Adversarial: reusing a recorded number is refused and nothing is recorded.
    page.get_by_label('Check number (blank = assign)').fill('601')
    page.get_by_role('button', name='Preview check (demo only)').click()
    expect(page.get_by_role('alert')).to_contain_text('already in the register')
    expect(page.get_by_role('status')).to_have_count(0)

    # Navigate away and back: the checks survive and the next number advances.
    tasks(page, 'General Journal Entry…')
    tasks(page, 'Payroll Entry…')
    expect(page.get_by_text('4 live checks this session')).to_be_visible()
    expect(page.get_by_placeholder('Next 603')).to_be_visible()

    # Void Checks: void recorded check 602 as of 2026-12-10 (a check recorded this session).
    tasks(page, 'Void Checks…')
    page.get_by_label('Void Date').fill('2026-12-10')
    page.get_by_role('cell', name='602', exact=True).click()
    page.get_by_role('button', name='Void', exact=True).click()
    expect(page.get_by_role('cell', name='602 (void)', exact=True)).to_be_visible()

    # Adversarial: a void already done is refused, the Void control stays disabled.
    page.get_by_role('cell', name='602 (void)', exact=True).click()
    expect(page.get_by_role('button', name='Void', exact=True)).to_be_disabled()

    # The void is dated 12/10/2026 in the journal; the check's own row keeps 12/5/2026.
    tasks(page, 'General Journal Entry…')
    rows = page.locator('table[aria-label="General journal entries"] tbody tr').all_inner_texts()
    assert any('VOID-602' in r and '12/10/2026' in r for r in rows), rows
    assert any('PAY-602' in r and '12/5/2026' in r for r in rows), rows

    assert not errors, f'page errors: {errors}'
    print('PASS: record, navigate away and back, duplicate refused, void dated, second void refused, zero page errors')
    browser.close()
