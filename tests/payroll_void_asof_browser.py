"""Card 246 audit proof: the void-date claim and every refusal, on real screens.

    npm run build
    npm run preview -- --port 4296 --strictPort
    python3 tests/payroll_void_asof_browser.py http://127.0.0.1:4296

The sample company is drove through:
  1. Trial Balance as of 12/5, 12/9, 12/10 and 12/31 before and after one recorded check;
  2. the check is voided with a Void Date of 12/10: every earlier date is unchanged and
     every later date nets the check back out — read off the Trial Balance itself;
  3. the General Ledger report for December lists the check dated 12/5 and, while the
     check is void, the reversal dated 12/10;
  4. an unvoid puts the balance back and the reports drop the voided reversal;
  5. refused with nothing changed: a void before the check date, a void in a Closed
     period, a second void, a duplicate number including a leading-zero spelling, and a
     zero-gross check;
  6. a recorded check survives leaving the Payroll screen and coming back, and the
     Payroll Journal report shows a void applied in the Void Checks window.

Any uncaught page error fails the run.
"""
import sys

from playwright.sync_api import expect, sync_playwright

origin = sys.argv[1].rstrip('/')
errors = []


def tasks(page, item):
    page.get_by_role('button', name='Tasks', exact=True).click()
    page.get_by_role('menuitem', name=item, exact=True).hover()
    page.get_by_role('menuitem', name=item, exact=True).click()


def register(page):
    page.get_by_role('button', name='Employees & Payroll', exact=True).click()
    page.get_by_role('button', name='Print Payroll Checks', exact=True).click()


def open_report(page, group, name):
    page.get_by_role('button', name='Reports & Forms', exact=True).click()
    page.get_by_role('menuitem', name=f'{group}…', exact=True).hover()
    page.get_by_role('menuitem', name=f'{group}…', exact=True).click()
    page.wait_for_timeout(200)
    page.get_by_text(name, exact=True).click()
    page.get_by_role('button', name='OK', exact=True).click()
    page.wait_for_timeout(250)


def set_dates(page, *dates):
    page.get_by_role('button', name='Options', exact=True).last.click()
    page.wait_for_timeout(150)
    for i, d in enumerate(dates):
        page.locator('.dialog input[type=date]').nth(i).fill(d)
    page.wait_for_timeout(150)
    page.locator('.dialog').get_by_role('button', name='Close', exact=True).click()
    page.wait_for_timeout(200)


def trial_balance(page, as_of):
    set_dates(page, as_of)
    return page.locator('main table').first.inner_text()


def report(page, lo, hi):
    set_dates(page, lo, hi)
    return page.locator('main table').first.inner_text()


def amount(grid, account):
    """Debit minus credit for one account row of a trial balance grid."""
    for line in grid.splitlines():
        cells = line.split('\t')
        if cells and cells[0] == account:
            debit = float(cells[2].replace(',', '')) if len(cells) > 2 and cells[2].strip() else 0.0
            credit = float(cells[3].replace(',', '')) if len(cells) > 3 and cells[3].strip() else 0.0
            return round(debit - credit, 2)
    return 0.0


def record_check(page, number, date='2026-12-05', pay_end='2026-12-05'):
    page.get_by_label('Check date').fill(date)
    page.get_by_label('Pay-period end').fill(pay_end)
    page.get_by_label('Check number (blank = assign)').fill(number)
    page.get_by_role('button', name='Preview check (demo only)').click()
    expect(page.get_by_role('status')).to_contain_text(f'Check {number}')
    page.get_by_role('button', name='Record check').click()
    expect(page.get_by_role('status')).to_have_count(0)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(origin)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_role('button', name='Explore a sample company').first.click()

    def trial_balances(label):
        open_report(page, 'General Ledger', 'General Ledger Trial Balance')
        out = {d: trial_balance(page, d) for d in ('2026-12-05', '2026-12-09', '2026-12-10', '2026-12-31')}
        for d, g in out.items():
            print(f'  {label} {d}: cash {amount(g, "1000")} wages {amount(g, "7000")} cpf {amount(g, "2250")}')
        return out

    # --- 1. Balances before any payroll this session.
    before = trial_balances('before')

    tasks(page, 'Payroll Entry…')
    # Adversarial: a check with no gross is refused and nothing is recorded.
    page.get_by_label('Earning 1 hours').fill('0')
    page.get_by_role('button', name='Preview check (demo only)').click()
    expect(page.get_by_role('alert')).to_contain_text('Gross pay must be more than zero')
    expect(page.get_by_role('status')).to_have_count(0)
    page.get_by_label('Earning 1 hours').fill('40')

    record_check(page, '601')
    after = trial_balances('after check')
    assert amount(after['2026-12-05'], '7000') == 900.0, after['2026-12-05']
    assert amount(after['2026-12-31'], '1000') == round(amount(before['2026-12-31'], '1000') - 719.5, 2)

    # --- 2. Void as of 12/10 from the Void Checks window.
    tasks(page, 'Void Checks…')
    page.get_by_label('Void Date').fill('2026-12-10')
    page.get_by_role('cell', name='601', exact=True).click()
    page.get_by_role('button', name='Void', exact=True).click()
    expect(page.get_by_role('cell', name='601 (void)', exact=True)).to_be_visible()
    voided = trial_balances('voided')
    for d in ('2026-12-05', '2026-12-09'):
        assert voided[d] == after[d], f'as-of {d} changed by the void:\n{after[d]}\n{voided[d]}'
    for d in ('2026-12-10', '2026-12-31'):
        assert voided[d] == before[d], f'as-of {d} did not net the check out:\n{before[d]}\n{voided[d]}'

    # --- 3. The dated effect shows in a period report: 12/5 check, 12/10 reversal.
    open_report(page, 'General Ledger', 'General Ledger')
    dec = report(page, '2026-12-01', '2026-12-31')
    assert 'PAY-601' in dec and '12/5/26' in dec, dec
    assert 'VOID-601' in dec and '12/10/26' in dec, dec
    nov = report(page, '2026-11-01', '2026-11-30')
    assert 'PAY-601' not in nov and 'VOID-601' not in nov, nov

    # --- 4. Unvoid in the check register: balance back, reports drop the void row.
    register(page)
    page.get_by_role('button', name='Unvoid check 601', exact=True).click()
    expect(page.get_by_role('button', name='Void check 601', exact=True)).to_be_visible()
    restored = trial_balances('unvoided')
    assert restored['2026-12-31'] == after['2026-12-31'], 'unvoid did not restore the balance'
    open_report(page, 'General Ledger', 'General Ledger')
    dec = report(page, '2026-12-01', '2026-12-31')
    assert 'PAY-601' in dec, dec
    assert 'VOID-601' not in dec, f'the unvoided reversal is still listed:\n{dec}'
    open_report(page, 'General Ledger', 'General Journal')
    jv = report(page, '2026-12-01', '2026-12-31')
    assert 'PAY-601' in jv and 'VOID-601' not in jv, jv
    assert jv.strip().endswith('2305.25'), jv

    # --- 5a. A void dated before the check is refused and changes nothing.
    register(page)
    page.get_by_label('Void date').fill('2026-12-04')
    page.get_by_role('button', name='Void check 601', exact=True).click()
    page.get_by_role('button', name='Void', exact=True).click()
    expect(page.get_by_role('alert')).to_contain_text('before the check date')
    expect(page.get_by_role('button', name='Void check 601', exact=True)).to_be_visible()

    # --- 5b. A void of a June check dated in June is refused: period 6 is Closed.
    tasks(page, 'Payroll Entry…')
    record_check(page, '602', '2026-06-10', '2026-06-10')
    register(page)
    page.get_by_label('Void date').fill('2026-06-15')
    page.get_by_role('button', name='Void check 602', exact=True).click()
    page.get_by_role('button', name='Void', exact=True).click()
    expect(page.get_by_role('alert')).to_contain_text('Closed period 6')
    expect(page.get_by_role('button', name='Unvoid check 602', exact=True)).to_have_count(0)

    # --- 5c. A second void: the register offers Unvoid only, the window cannot select it.
    page.get_by_label('Void date').fill('2026-12-10')
    page.get_by_role('button', name='Void check 601', exact=True).click()
    page.get_by_role('button', name='Void', exact=True).click()
    expect(page.get_by_role('button', name='Unvoid check 601', exact=True)).to_be_visible()
    tasks(page, 'Void Checks…')
    page.get_by_role('cell', name='601 (void)', exact=True).click()
    expect(page.get_by_role('button', name='Void', exact=True)).to_be_disabled()

    # --- 5d. A repeat number is refused, including a leading-zero spelling.
    tasks(page, 'Payroll Entry…')
    for spelling in ('601', '0601'):
        page.get_by_label('Check number (blank = assign)').fill(spelling)
        page.get_by_role('button', name='Preview check (demo only)').click()
        expect(page.get_by_role('alert')).to_contain_text('already in the register')
        expect(page.get_by_role('status')).to_have_count(0)

    # --- 6. Leaving the Payroll screen and returning keeps the checks and the numbering.
    expect(page.get_by_placeholder('Next 603')).to_be_visible()
    tasks(page, 'General Journal Entry…')
    tasks(page, 'Payroll Entry…')
    expect(page.get_by_placeholder('Next 603')).to_be_visible()
    register(page)
    expect(page.get_by_role('button', name='Unvoid check 601', exact=True)).to_be_visible()
    expect(page.get_by_role('button', name='Void check 602', exact=True)).to_be_visible()

    # --- 7. The Payroll Journal report reflects a void applied on another screen.
    tasks(page, 'Void Checks…')
    page.get_by_label('Void Date').fill('2026-12-10')
    page.get_by_role('cell', name='502', exact=True).click()
    page.get_by_role('button', name='Void', exact=True).click()
    expect(page.get_by_role('cell', name='502 (void)', exact=True)).to_be_visible()
    open_report(page, 'Payroll', 'Payroll Journal')
    journal = report(page, '2026-12-01', '2026-12-31')
    print('  payroll journal:', journal.replace('\n', ' | ')[:300])
    rows = [r.split('\t') for r in journal.splitlines()]
    status = {r[1]: r[-1] for r in rows if len(r) >= 8 and r[1].isdigit()}
    assert status.get('501') == 'Outstanding', status
    assert status.get('502') == 'Void', status
    assert status.get('601') == 'Void', status
    total = [r for r in rows if r and r[0].startswith('TOTAL')][0]
    assert total[4] == '900.00' and total[6] == '810.00', total  # only check 501 counts

    assert not errors, f'page errors: {errors}'
    print('PASS: as-of balances, dated reversal in a period report, unvoid, five refusals, navigation, payroll report')
    browser.close()
