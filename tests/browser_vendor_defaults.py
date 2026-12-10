"""Card 249 browser check: saved vendor defaults reach every vendor creation path.

Standalone (not collected by pytest). Needs a running preview build:
    npm run preview -- --port 4279 --strictPort
    python3 tests/browser_vendor_defaults.py            # FIG_URL defaults to http://127.0.0.1:4279
Synthetic sample company only. Exits 1 when any check fails or a page error fires.
"""
import os
import sys

from playwright.sync_api import sync_playwright

URL = os.environ.get('FIG_URL', 'http://127.0.0.1:4279')
results = []


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''))


def open_default_vendors(page):
    page.get_by_role('button', name='Maintain', exact=True).click()
    page.get_by_role('menuitem', name='Default Information').hover()
    page.locator('li.menu-has-sub').filter(has_text='Default Information').get_by_role('menuitem', name='Vendors…', exact=True).click()
    page.wait_for_timeout(120)


def open_vendor_list(page):
    page.get_by_role('button', name='Vendors & Purchases').first.click()
    page.wait_for_timeout(200)
    page.locator('.tile', has_text='Vendors').first.click()
    page.wait_for_timeout(200)


def check_record(page, label):
    """Read the vendor record window: Net due on Purchase Info, expense account and 1099 on General."""
    win = page.locator('section[aria-label="Maintain Vendors"]')
    win.get_by_label('Expense Account', exact=True).wait_for()
    expense = win.get_by_label('Expense Account', exact=True).input_value()
    t1099 = win.get_by_label('1099 Type', exact=True).input_value()
    check(f'{label}: expense account is saved 5000', expense == '5000 · Synthetic Purchases', repr(expense))
    check(f'{label}: 1099 type is saved NEC', t1099 == 'NEC', repr(t1099))
    win.get_by_role('tab', name='Purchase Info', exact=True).click()
    text = win.inner_text()
    check(f'{label}: Net due in 45 days', 'Net due in 45 days' in text, 'Net due not 45')
    win.get_by_role('tab', name='General', exact=True).click()


def main():
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={'width': 1280, 'height': 800})
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(URL)
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_text('Explore a sample company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()

        open_default_vendors(page)
        page.get_by_label('Net due in days').fill('45')
        page.get_by_label('Expense account').select_option('5000')
        page.get_by_role('tab', name='1099 Settings', exact=True).click()
        page.get_by_label('1099 setting for 5000').select_option('NEC')
        page.get_by_role('button', name='OK', exact=True).click()
        page.wait_for_timeout(200)

        # Path 1: toolbar New on the Vendor List creates a blank record.
        open_vendor_list(page)
        page.locator('section[aria-label="Vendor List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        check_record(page, 'toolbar New (Vendor List)')

        # Path 2: the Maintain Vendors window's own New, pressed on a record that already has a name.
        open_vendor_list(page)
        page.locator('section[aria-label="Maintain Vendors"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(200)
        check_record(page, 'window New (Maintain Vendors)')

        # Path 3: Save & New on a named record, then the next blank record must also carry the defaults.
        win = page.locator('section[aria-label="Maintain Vendors"]')
        win.get_by_label('Name', exact=True).fill('Synthetic Save New Vendor')
        win.get_by_role('button', name='Save & New', exact=True).click()
        page.wait_for_timeout(200)
        check_record(page, 'window Save & New')

        # Adversarial: an unsaved name typed on a record survives leaving the module and coming back.
        win = page.locator('section[aria-label="Maintain Vendors"]')
        win.get_by_label('Name', exact=True).fill('Synthetic Draft Vendor')
        page.get_by_role('button', name='Vendors & Purchases').first.click()
        page.wait_for_timeout(200)
        open_vendor_list(page)
        kept = page.locator('section[aria-label="Maintain Vendors"]').get_by_label('Name', exact=True).input_value()
        check('navigate away and back: unsaved name kept', kept == 'Synthetic Draft Vendor', repr(kept))

        browser.close()

    check('no page errors', not errors, '; '.join(errors))
    failed = [r for r in results if not r[1]]
    print(f'{len(results) - len(failed)}/{len(results)} checks passed')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
