"""Card 249 browser matrix: Default Information on every creation path.

Standalone (not collected by pytest). Needs a running preview build:
    npm run preview -- --port 4299 --strictPort
    python3 tests/browser_defaults_matrix.py      # FIG_URL defaults to 127.0.0.1:4299
Synthetic sample company only. Exits 1 on any failed check or page error.
"""
import os
import sys

from playwright.sync_api import sync_playwright

URL = os.environ.get('FIG_URL', 'http://127.0.0.1:4299')
results = []


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))


def open_defaults(page, entry):
    page.get_by_role('button', name='Maintain', exact=True).click()
    page.get_by_role('menuitem', name='Default Information').hover()
    page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role(
        'menuitem', name=entry, exact=True).click()
    page.wait_for_timeout(150)


def open_module(page, nav, tile):
    page.get_by_role('button', name=nav, exact=True).first.click()
    page.wait_for_timeout(200)
    page.locator('.tile', has_text=tile).first.click()
    page.wait_for_timeout(250)


def workarea(page):
    return page.locator('.workarea').inner_text()


def set_vendor_defaults(page):
    open_defaults(page, 'Vendors…')
    page.get_by_label('Net due in days').fill('45')
    page.get_by_label('Discount in days').fill('8')
    page.get_by_label('Discount percent').fill('1.50')
    page.get_by_label('Credit limit').fill('7,500.00')
    page.get_by_label('Expense account').select_option('5000')
    page.get_by_role('tab', name='1099 Settings', exact=True).click()
    page.get_by_label('1099 setting for 5000').select_option('NEC')
    page.get_by_role('button', name='OK', exact=True).click()
    page.wait_for_timeout(150)


def set_1099(page, account, value):
    open_defaults(page, 'Vendors…')
    page.get_by_role('tab', name='1099 Settings', exact=True).click()
    page.get_by_label(f'1099 setting for {account}').select_option(value)
    page.get_by_role('button', name='OK', exact=True).click()
    page.wait_for_timeout(150)


def set_customer_defaults(page):
    open_defaults(page, 'Customers…')
    page.get_by_label('Net due in').fill('20')
    page.get_by_label('Discount in').fill('2')
    page.get_by_label('Discount Percent').fill('2.00')
    page.get_by_label('Credit Limit').fill('8,000.00')
    page.get_by_label('Credit Status').select_option('Hold Over Limit')
    page.get_by_label('GL Sales Account').select_option('4000 · Synthetic Sales Income')
    page.get_by_role('tab', name='Custom Fields', exact=True).click()
    page.get_by_label('1. Field label').fill('Project')
    page.get_by_role('button', name='OK', exact=True).click()
    page.wait_for_timeout(150)


def set_item_defaults(page):
    open_defaults(page, 'Inventory Items…')
    page.get_by_label('Default item class').select_option('Non-stock')
    page.get_by_role('tab', name='GL Accts/Costing', exact=True).click()
    page.get_by_label('Non-stock sales account').select_option('4000')
    page.get_by_role('button', name='OK', exact=True).click()
    page.wait_for_timeout(150)


def set_employee_defaults(page):
    open_defaults(page, 'Employees…')
    page.get_by_label('Default pay method').select_option('Salary')
    page.get_by_label('Default pay frequency').select_option('Monthly')
    page.get_by_role('button', name='OK', exact=True).click()
    page.wait_for_timeout(150)


def set_job_defaults(page):
    open_defaults(page, 'Jobs…')
    page.get_by_label('Custom field 1 label').fill('Synthetic Site')
    page.get_by_role('button', name='OK', exact=True).click()
    page.wait_for_timeout(150)


def check_vendor_record(page, label):
    win = page.locator('section[aria-label="Maintain Vendors"]')
    win.get_by_label('Expense Account', exact=True).wait_for()
    check(f'{label}: expense account 5000', win.get_by_label('Expense Account', exact=True).input_value() == '5000 · Synthetic Purchases')
    check(f'{label}: 1099 NEC', win.get_by_label('1099 Type', exact=True).input_value() == 'NEC')
    win.get_by_role('tab', name='Purchase Info', exact=True).click()
    text = win.inner_text()
    check(f'{label}: saved terms numbers', 'Net due in 45 days' in text and 'Discount Percent: 1.50 %' in text
          and win.get_by_label('Credit Limit', exact=True).input_value() == '7,500.00')
    win.get_by_role('tab', name='General', exact=True).click()


def main():
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={'width': 1280, 'height': 900})
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(URL)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_text('Explore a sample company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()

        set_vendor_defaults(page)
        set_customer_defaults(page)
        set_item_defaults(page)
        set_employee_defaults(page)
        set_job_defaults(page)

        # --- every vendor creation path ---
        open_module(page, 'Vendors & Purchases', 'Vendors')
        page.locator('section[aria-label="Vendor List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        check_vendor_record(page, 'vendor: toolbar New (Vendor List)')

        page.locator('section[aria-label="Maintain Vendors"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        check_vendor_record(page, 'vendor: window New (Maintain Vendors)')

        win = page.locator('section[aria-label="Maintain Vendors"]')
        win.get_by_label('Name', exact=True).fill('Synthetic Save New Vendor')
        win.get_by_role('button', name='Save & New', exact=True).click()
        page.wait_for_timeout(200)
        check_vendor_record(page, 'vendor: window Save & New')

        # unsaved edits survive leaving the module and coming back
        win = page.locator('section[aria-label="Maintain Vendors"]')
        win.get_by_label('Name', exact=True).fill('Synthetic Draft Vendor')
        page.get_by_role('button', name='Vendors & Purchases', exact=True).first.click()
        page.wait_for_timeout(200)
        open_module(page, 'Vendors & Purchases', 'Vendors')
        kept = page.locator('section[aria-label="Maintain Vendors"]').get_by_label('Name', exact=True).input_value()
        check('vendor: unsaved name survives leaving the module', kept == 'Synthetic Draft Vendor', repr(kept))

        # a vendor record that existed before the 1099 default was set keeps its own None
        page.locator('section[aria-label="Vendor List"]').get_by_role('button', name='V001').click()
        page.wait_for_timeout(150)
        check('vendor: an existing vendor keeps its own 1099 value',
              page.locator('section[aria-label="Maintain Vendors"]').get_by_label('1099 Type', exact=True).input_value() == 'None')

        # valid MISC on the selected account, through both New paths
        set_1099(page, '5000', 'MISC')
        open_module(page, 'Vendors & Purchases', 'Vendors')
        page.locator('section[aria-label="Vendor List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        check('vendor: valid MISC on toolbar New',
              page.locator('section[aria-label="Maintain Vendors"]').get_by_label('1099 Type', exact=True).input_value() == 'MISC')
        page.locator('section[aria-label="Maintain Vendors"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        check('vendor: valid MISC on window New',
              page.locator('section[aria-label="Maintain Vendors"]').get_by_label('1099 Type', exact=True).input_value() == 'MISC')
        set_1099(page, '5000', 'NEC')

        # an existing vendor keeps the value it was saved with when the default changes
        set_1099(page, '5000', 'MISC')
        open_module(page, 'Vendors & Purchases', 'Vendors')
        page.locator('section[aria-label="Vendor List"]').get_by_role('button', name='V001').click()
        page.wait_for_timeout(150)
        check('vendor: existing V001 keeps None after 1099 default changes',
              page.locator('section[aria-label="Maintain Vendors"]').get_by_label('1099 Type', exact=True).input_value() == 'None')
        set_1099(page, '5000', 'NEC')

        # --- customer path: own defaults, no vendor contamination ---
        open_module(page, 'Customers & Sales', 'Customers')
        page.locator('section[aria-label="Customer List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        cwin = page.locator('section[aria-label="Maintain Customers"]')
        cwin.get_by_label('Name', exact=True).wait_for()
        check('customer: no vendor expense account field', cwin.get_by_label('Expense Account', exact=True).count() == 0)
        check('customer: no vendor 1099 field', cwin.get_by_label('1099 Type', exact=True).count() == 0)
        check('customer: no vendor custom labels', 'Office Manager' not in cwin.inner_text())
        check('customer: saved custom label', 'Project' in cwin.inner_text())
        cwin.get_by_role('tab', name='Sales Info', exact=True).click()
        check('customer: saved GL sales account', cwin.get_by_label('GL sales account', exact=True).input_value() == '4000 · Synthetic Sales Income')
        cwin.get_by_role('tab', name='Payment & Credit', exact=True).click()
        check('customer: terms select uses customer default',
              cwin.get_by_label('Terms', exact=True).input_value() == 'Due in number of days')
        ctext = cwin.inner_text()
        check('customer: saved terms numbers',
              'Net due in 20 days' in ctext and 'Discount in 2 days' in ctext
              and 'Discount Percent: 2.00 %' in ctext and 'Credit status: Hold Over Limit' in ctext
              and cwin.get_by_label('Credit Limit', exact=True).input_value() == '8,000.00', ctext[:400])

        # --- item path ---
        open_module(page, 'Inventory & Services', 'Inventory Items')
        page.get_by_role('button', name='New Item', exact=True).click()
        page.wait_for_timeout(250)
        iwin = page.locator('section[aria-label="Maintain Inventory Items"]')
        iwin.get_by_label('Item class').wait_for()
        check('item: saved default class', iwin.get_by_label('Item class').input_value() == 'Non-stock')
        check('item: saved class GL sales account', iwin.get_by_label('GL Sales Acct:').input_value() == '4000')

        # --- employee path ---
        open_module(page, 'Employees & Payroll', 'Employees')
        page.get_by_role('button', name='New Employee', exact=True).click()
        page.wait_for_timeout(250)
        ew = page.locator('.workarea')
        ew.get_by_role('tab', name='Pay Info', exact=True).click()
        page.wait_for_timeout(100)
        method = ew.locator('label', has_text='Pay method').locator('select')
        freq = ew.locator('label', has_text='Pay frequency').locator('select')
        check('employee: saved pay method', method.input_value() == 'Salary', method.input_value())
        check('employee: saved pay frequency', freq.input_value() == 'Monthly', freq.input_value())

        # --- job path ---
        open_module(page, 'Customers & Sales', 'Jobs')
        jwin = page.locator('section[aria-label="Maintain Jobs"]')
        jwin.wait_for()
        check('job: saved custom field label on the open job', 'Synthetic Site' in jwin.inner_text())
        jwin.get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        check('job: saved custom field label on a new job', 'Synthetic Site' in jwin.inner_text())

        # --- live chart: an account added this session appears in the lists ---
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Chart of Accounts', exact=True).click()
        page.wait_for_timeout(250)
        page.locator('section[aria-label="Account List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        dlg = page.locator('section[aria-label="Maintain Chart of Accounts"]')
        dlg.get_by_label('Account ID').fill('9500')
        dlg.get_by_label('Description').fill('Synthetic Session Account')
        dlg.get_by_label('Account type').select_option('Expense')
        dlg.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(200)
        open_defaults(page, 'Vendors…')
        options = page.get_by_label('Expense account').locator('option').all_inner_texts()
        check('chart: a session account appears in the vendor expense list',
              '9500 · Synthetic Session Account' in options, str(options[-3:]))
        page.get_by_role('button', name='Cancel', exact=True).click()

        # --- live chart: deactivating the saved default account is reported, not silent ---
        page.get_by_role('button', name='Lists', exact=True).click()
        page.get_by_role('menuitem', name='Chart of Accounts', exact=True).click()
        page.wait_for_timeout(250)
        page.locator('table[aria-label="Chart of accounts"] tr', has_text='5000').first.dblclick()
        page.wait_for_timeout(200)
        dlg = page.locator('section[aria-label="Maintain Chart of Accounts"]')
        dlg.get_by_label('Inactive').check()
        dlg.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(200)
        open_module(page, 'Vendors & Purchases', 'Vendors')
        page.locator('section[aria-label="Vendor List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        vwin = page.locator('section[aria-label="Maintain Vendors"]')
        check('chart: a deactivated default account is left blank', vwin.get_by_label('Expense Account', exact=True).input_value() == '')
        check('chart: a deactivated default account is explained',
              'Default account 5000 is inactive; left blank' in vwin.inner_text(), vwin.inner_text()[:400])
        check('chart: a deactivated default account gives no 1099 borrowed from another account',
              vwin.get_by_label('1099 Type', exact=True).input_value() == 'None', vwin.get_by_label('1099 Type', exact=True).input_value())

        browser.close()

    check('no page errors', not errors, '; '.join(errors))
    failed = [r for r in results if not r[1]]
    print(f'{len(results) - len(failed)}/{len(results)} checks passed')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
