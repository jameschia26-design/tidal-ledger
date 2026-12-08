"""Card 258 blank-company checks: a new company starts empty, and the record actions behave.

Run against the preview: npm run preview -- --port 4512 --strictPort
Blank company only. Never signs in, never writes to a server.
"""
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, 'tests')
import browser_record_refs as base  # noqa: E402


def blank(browser):
    page = browser.new_page(viewport={'width': 1280, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base.URL)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_role('button', name='Create a new company').click()
    page.get_by_label('Company name').fill('Synthetic Blank Co')
    page.get_by_role('button', name='Create Company').click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    return page, errors


def main():
    failures = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page, errors = blank(browser)
        # Blank company has no customers: Customer list shows the empty state, not sample data.
        page.locator('aside[aria-label="Modules"]').get_by_role('button', name='Customers & Sales').click()
        page.locator('button:visible', has_text='Customers').filter(has_text='▾').first.click()
        page.wait_for_timeout(300)
        body = page.locator('body').inner_text()
        if 'Synthetic Customer A' in body:
            failures.append('blank company shows sample customers')
        # New customer, rename it, then delete it: all three must work on an unused party.
        page.get_by_role('button', name='New', exact=True).first.click()
        page.get_by_role('button', name='C001', exact=True).click()
        page.get_by_role('button', name='Change ID').click()
        d = page.get_by_role('dialog', name='Change Customer ID')
        d.get_by_label('New Customer ID').fill('  C500  ')
        d.get_by_role('button', name='OK').click()
        page.wait_for_timeout(150)
        if page.get_by_role('button', name='C500', exact=True).count() != 1:
            failures.append('blank company: renamed new customer not listed as C500')
        page.get_by_role('button', name='Delete', exact=True).click()
        page.get_by_role('button', name='Delete', exact=True).last.click()
        page.wait_for_timeout(150)
        if page.get_by_role('button', name='C500', exact=True).count() != 0:
            failures.append('blank company: unused new customer not deleted')
        if errors:
            failures.append(f'page errors: {errors}')
        browser.close()
    if failures:
        print('FAIL')
        for f in failures:
            print(' -', f)
        sys.exit(1)
    print('PASS: blank company starts with no sample customers; a new customer renames to C500 and deletes; zero page errors')


if __name__ == '__main__':
    main()
