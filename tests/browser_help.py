"""Card 261: every Help button opens the in-app Help dialog. Synthetic demo only, no auth.

    python3 tests/browser_help.py http://127.0.0.1:4561/

Runs the same window list against the sample company and a blank company. For each
window it clicks every Help button, expects a dialog with a non-empty title and body
(and the topic the window should open), and fails when any Help button is disabled or
titled "not wired". The Help menu is checked too: "Help Topics" lists topics, "About"
opens the about page, and no "About This Preview" entry is left in the Help or Options menu. Any page error fails the run.
"""
import re
import sys

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].startswith("http") else "http://127.0.0.1:4514/"
HELP_TEXT = re.compile(r'^\??\s*Help$')
FAIL = []
ERRS = []
TOTAL = 0


def check(name, ok, evidence=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + evidence if evidence else ''), flush=True)
    if not ok:
        FAIL.append(name)


def sample(browser):
    page = browser.new_page(viewport={'width': 1440, 'height': 1000})
    page.on('pageerror', lambda e: ERRS.append(str(e)))
    page.goto(URL, wait_until='networkidle')
    page.get_by_role('button', name=re.compile('Enter demo only', re.I)).first.click()
    page.get_by_text('Explore a sample company').first.click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    page.wait_for_timeout(300)
    return page


def blank(browser):
    page = browser.new_page(viewport={'width': 1440, 'height': 1000})
    page.on('pageerror', lambda e: ERRS.append(str(e)))
    page.goto(URL, wait_until='networkidle')
    page.get_by_role('button', name=re.compile('Enter demo only', re.I)).first.click()
    page.get_by_role('button', name='Create a new company').click()
    page.get_by_label('Company name').fill('Synthetic Blank Co')
    page.get_by_role('button', name='Create Company').click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    page.wait_for_timeout(300)
    return page


def menu(page, top, *path):
    page.keyboard.press('Escape')
    page.get_by_role('button', name=top, exact=True).click()
    *parents, leaf = path
    scope = page
    for p in parents:
        page.get_by_role('menuitem', name=p).first.hover()
        scope = page.locator('li.menu-has-sub').filter(has_text=p).first
    scope.get_by_role('menuitem', name=leaf, exact=True).first.click()
    page.wait_for_timeout(350)


def pick(page, label):
    page.get_by_role('button', name=label, exact=True).first.click()
    page.wait_for_timeout(300)


def dialog_ok(page, label, want):
    """Dialog is open with a non-empty title and body; returns after closing it."""
    dlg = page.locator('.overlay [role="dialog"]')
    try:
        dlg.wait_for(timeout=2000)
    except Exception:
        check(label, False, 'no dialog opened')
        return
    title = dlg.locator('.dialog-title').inner_text().replace('?', '', 1).replace('✕', '').strip()
    body = [t.strip() for t in dlg.locator('p').all_inner_texts()]
    ok = bool(title) and len(body) >= 2 and all(body)
    if want and want.lower() not in title.lower():
        ok = False
    check(label, ok, f'title={title!r} paragraphs={len(body)}' + (f' wanted~{want!r}' if want and not ok else ''))
    dlg.get_by_role('button', name='Close', exact=True).click()
    page.wait_for_timeout(120)


def help_buttons(page):
    out = page.locator('.workarea button').filter(has_text=HELP_TEXT)
    # A menu-bar "Help" that opens a drop-down is a menu, not a Help button; its entry is checked separately.
    return [out.nth(i) for i in range(out.count())
            if HELP_TEXT.match(out.nth(i).inner_text().strip()) and out.nth(i).get_attribute('aria-haspopup') != 'menu']


def sweep(page, where, want, minimum=1):
    """Click every Help button now on screen; no Help button may be dead."""
    global TOTAL
    buttons = help_buttons(page)
    check(f'{where}: Help button present', len(buttons) >= minimum, f'{len(buttons)} found')
    for i, b in enumerate(buttons):
        disabled = b.is_disabled()
        check(f'{where}: Help #{i + 1} enabled', not disabled)
        title = b.get_attribute('title') or ''
        check(f'{where}: Help #{i + 1} not titled "not wired"', 'not wired' not in title.lower(), repr(title))
        if disabled:
            continue
        b.click()
        TOTAL += 1
        dialog_ok(page, f'{where}: Help #{i + 1} opens dialog', want)


def case(page, where, want, nav, minimum=1, after=None):
    try:
        nav()
        if after:
            after()
    except Exception as e:  # a window that cannot be reached is a failure, not a skip
        check(f'{where}: reachable', False, str(e).splitlines()[0])
        return
    sweep(page, where, want, minimum)


def try_click(page, name):
    b = page.get_by_role('button', name=name, exact=True)
    if b.count():
        b.first.click()
        page.wait_for_timeout(300)


def cases(page, label):
    c = lambda where, want, nav, **kw: case(page, f'{label} {where}', want, nav, **kw)
    c('Finance Charge', 'Finance Charges', lambda: menu(page, 'Tasks', 'Finance Charge…'))
    c('Void Checks', 'Void Existing Checks', lambda: menu(page, 'Tasks', 'Void Checks…'))
    c('Select for Purchase Orders', 'Select for Purchase Orders', lambda: menu(page, 'Tasks', 'Select for Purchase Orders…'))
    c('Purchase Orders', 'Purchase Orders', lambda: menu(page, 'Tasks', 'Purchase Orders…'))
    c('Receive Inventory', 'Receive Inventory', lambda: menu(page, 'Tasks', 'Purchases/Receive Inventory…'))
    c('Account Register', 'Account Register', lambda: menu(page, 'Tasks', 'Account Register…'))
    c('Select for Deposit', 'Select for Deposit', lambda: menu(page, 'Tasks', 'Select for Deposit…'))
    c('Account Reconciliation', 'Reconciliation', lambda: menu(page, 'Tasks', 'Account Reconciliation…'))
    c('Journal Entry', 'General Journal Entry', lambda: (menu(page, 'Tasks', 'General Journal Entry…'), pick(page, 'New')))
    c('Inventory Adjustments', 'Inventory Adjustments', lambda: menu(page, 'Tasks', 'Inventory Adjustments…'))
    c('Assemblies', 'Assemblies', lambda: menu(page, 'Tasks', 'Assemblies…'))
    c('Time Tickets', 'Time Tickets', lambda: menu(page, 'Tasks', 'Time/Expense', 'Time Tickets…'))
    c('Weekly Timesheet', 'Weekly Timesheet', lambda: menu(page, 'Tasks', 'Time/Expense', 'Weekly Timesheet…'))
    c('Action Items', 'Action Items', lambda: menu(page, 'Tasks', 'Action Items…'))
    c('Change Accounting Period', 'Change Accounting Period', lambda: menu(page, 'Tasks', 'System', 'Change Accounting Period…'))
    c('Employees', 'Maintain Employees', lambda: (menu(page, 'Maintain', 'Employees/Sales Reps', 'Employees…'), try_click(page, 'New Employee')))
    c('Payroll Setup', 'Payroll Setup', lambda: menu(page, 'Maintain', 'Payroll', 'Payroll Setup…'))
    c('Budgets', 'Budgets', lambda: menu(page, 'Maintain', 'Budgets…'))
    c('Inventory Items', 'Maintain Inventory Items', lambda: (menu(page, 'Maintain', 'Inventory Items…'), try_click(page, 'New Item')))
    c('Jobs', 'Maintain Jobs', lambda: menu(page, 'Maintain', 'Job Costs', 'Jobs…'))
    c('Company Information', 'Company Information', lambda: menu(page, 'Maintain', 'Company Information…'))
    for entry, want in (('Customers…', 'Customer Defaults'), ('Vendors…', 'Vendor Defaults'), ('Employees…', 'Employee Defaults'),
                        ('Inventory Items…', 'Inventory Item Defaults'), ('Jobs…', 'Job Defaults'),
                        ('Statement/Invoices…', 'Statement/Invoices Defaults'), ('General Ledger…', 'General Ledger Defaults')):
        c(f'Defaults {entry}', want, lambda e=entry: menu(page, 'Maintain', 'Default Information', e))
    c('Sales Taxes', 'Sales Tax', lambda: menu(page, 'Maintain', 'Sales Taxes…'))
    c('Cash Flow Manager', 'Cash Flow Manager', lambda: (menu(page, 'Analysis', 'Cash Flow Manager…'), page.locator('[role="dialog"][aria-label="Managing Your Cash Flow"]').get_by_role('button', name='Close', exact=True).last.click()))
    # Year-End Wizard: welcome page and the second page both carry Help.
    def year_end():
        page.get_by_role('button', name='Company', exact=True).first.click()
        page.wait_for_timeout(300)
        page.get_by_text('Year-End Wizard', exact=True).first.click()
        page.wait_for_timeout(300)
    c('Year-End welcome', 'Year-End Wizard', year_end)
    c('Year-End page 2', 'Year-End Wizard', lambda: (year_end(), page.get_by_role('button', name='Next', exact=True).click(), page.wait_for_timeout(200)))
    # Reports: selector Forms tab Help, then a displayed report's Help button and Help menu.
    def selector():
        menu(page, 'Reports & Forms', 'Accounts Receivable…')
        page.get_by_role('tab', name='Forms').or_(page.get_by_role('button', name='Forms', exact=True)).first.click()
        page.wait_for_timeout(200)
    c('Forms selector', 'Forms list', selector)

    def report():
        menu(page, 'Reports & Forms', 'Accounts Receivable…')
        page.get_by_role('tab', name='Reports').or_(page.get_by_role('button', name='Reports', exact=True)).first.click()
        page.get_by_text('Customer Ledgers', exact=True).first.click()
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(350)
    c('Report window', 'Report window', report)
    try:
        page.locator('[role="menubar"][aria-label="Report window menus"]').get_by_role('menuitem', name='Help', exact=True).click()
        page.get_by_role('menuitem', name='Help topics', exact=True).click()
        dialog_ok(page, f'{label} Report window: Help menu > Help topics', 'Report window')
    except Exception as e:
        check(f'{label} Report window: Help menu > Help topics', False, str(e).splitlines()[0])
    try:
        menu(page, 'File', 'Close Company')
        page.wait_for_timeout(100)
    except Exception:
        pass


def app_help_menu(page, label):
    page.keyboard.press('Escape')
    page.get_by_role('button', name='Help', exact=True).first.click()
    items = page.locator('.menu [role="menuitem"]').all_inner_texts()
    check(f'{label} Help menu entries', items == ['Help Topics', 'About'], repr(items))
    page.get_by_role('menuitem', name='Help Topics', exact=True).click()
    dlg = page.locator('.overlay [role="dialog"]')
    dlg.wait_for(timeout=2000)
    topics = dlg.locator('.help-list button')
    n = topics.count()
    check(f'{label} Help Topics lists topics', n >= 30, f'{n} topics')
    dlg.locator('.help-list button', has_text='General Journal Entry').click()
    check(f'{label} General Journal Entry topic has the account-impact guidance', any('shows which accounts are affected and whether each is increased or decreased' in t for t in dlg.locator('p').all_inner_texts()))
    dlg.get_by_role('button', name='All topics').click()
    ok = True
    for i in range(n):
        dlg.locator('.help-list button').nth(i).click()
        title = dlg.locator('.dialog-title').inner_text().replace('?', '', 1).replace('✕', '').strip()
        body = [t.strip() for t in dlg.locator('p').all_inner_texts()]
        if not title or len(body) < 2 or not all(body):
            ok = False
            print(f'  topic {i} empty: title={title!r} body={body}')
        dlg.get_by_role('button', name='All topics').click()
    check(f'{label} every listed topic has title and body', ok, f'{n} topics')
    dlg.get_by_role('button', name='Close', exact=True).click()
    page.get_by_role('button', name='Help', exact=True).first.click()
    page.get_by_role('menuitem', name='About', exact=True).click()
    page.wait_for_timeout(200)
    check(f'{label} About opens', page.get_by_role('heading', name='About Fig Tree', exact=True).count() > 0)
    page.get_by_role('button', name='Options', exact=True).click()
    check(f'{label} no "About This Preview" entry left in Options', page.locator('.menu [role="menuitem"]', has_text='About This Preview').count() == 0)
    page.keyboard.press('Escape')


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for label, make in (('sample', sample), ('blank', blank)):
            page = make(browser)
            app_help_menu(page, label)
            cases(page, label)
            page.close()
        browser.close()
    check('no page errors', not ERRS, '; '.join(ERRS[:3]))
    passed = sum(1 for _ in ())  # placeholder so the summary line stays simple
    print(f'SUMMARY: {TOTAL} Help buttons clicked, {len(FAIL)} failed checks')
    if FAIL:
        print('FAILED: ' + '; '.join(FAIL))
        sys.exit(1)
    print('PASS')


if __name__ == '__main__':
    main()
