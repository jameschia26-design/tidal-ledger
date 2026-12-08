"""Card 258 browser checks: Delete and Change ID on the sample company.

Run against the preview: npm run preview -- --port 4512 --strictPort
Synthetic sample company only. Never signs in, never writes to a server.
"""
import os
import re
import sys

from playwright.sync_api import expect, sync_playwright

URL = os.environ.get('FIGTREE_URL', 'http://127.0.0.1:4512')


def open_sample(browser):
    page = browser.new_page(viewport={'width': 1280, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_text('Explore a sample company').click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    return page, errors


def customers(page):
    page.get_by_role('button', name='Customers & Sales').click()
    page.locator('button:visible', has_text='Customers').filter(has_text='▾').first.click()
    page.get_by_role('table', name='Customer list').wait_for()


def main():
    failures = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page, errors = open_sample(browser)
        customers(page)

        # Used customer: C001 has an invoice, so Delete must refuse and name the reason.
        page.get_by_role('button', name='C001', exact=True).click()
        page.get_by_role('button', name='Delete', exact=True).click()
        page.get_by_role('button', name='Delete', exact=True).last.click()
        msg = page.get_by_role('alert')
        try:
            expect(msg).to_contain_text('cannot be deleted')
            expect(msg).to_contain_text('sales invoices')
        except AssertionError as e:
            failures.append(f'used customer delete: {e}')

        # Unused customer: every sample customer is used, so add a fresh one (as New does) and delete it.
        page.get_by_role('button', name='New', exact=True).first.click()
        page.get_by_role('button', name='C004', exact=True).click()
        page.get_by_role('button', name='Delete', exact=True).click()
        page.get_by_role('button', name='Delete', exact=True).last.click()
        try:
            expect(page.get_by_role('status').first).to_contain_text('Deleted C004')
            expect(page.get_by_role('table', name='Customer list')).not_to_contain_text('C004')
        except AssertionError as e:
            failures.append(f'unused customer delete: {e}')

        # Rename a used customer: C001 becomes C077. Invoices must follow.
        page.get_by_role('button', name='C001', exact=True).click()
        page.get_by_role('button', name='Change ID').click()
        dialog = page.get_by_role('dialog', name='Change Customer ID')
        dialog.get_by_label('New Customer ID').fill('  C077  ')
        dialog.get_by_role('button', name='OK').click()
        try:
            expect(page.get_by_role('status').first).to_contain_text('Renamed C001 to C077')
        except AssertionError as e:
            failures.append(f'rename used customer: {e}')

        # The Customer Ledgers report reads the same records, so it must follow the new ID.
        page.get_by_role('button', name='Reports & Forms', exact=True).click()
        page.get_by_role('menuitem', name='Accounts Receivable…').click()
        page.get_by_text('Customer Ledgers', exact=True).first.click()
        page.get_by_role('button', name='OK', exact=True).click()
        try:
            expect(page.locator('table').first).to_contain_text('C077')
            expect(page.locator('table').first).not_to_contain_text('C001')
        except AssertionError as e:
            failures.append(f'ledger follows rename: {e}')
        customers(page)

        # Blank and duplicate IDs must be refused and leave the list alone.
        page.get_by_role('button', name='C077', exact=True).click()
        page.get_by_role('button', name='Change ID').click()
        dialog = page.get_by_role('dialog', name='Change Customer ID')
        dialog.get_by_label('New Customer ID').fill('   ')
        dialog.get_by_role('button', name='OK').click()
        try:
            expect(dialog.get_by_role('alert')).to_contain_text('cannot be blank')
        except AssertionError as e:
            failures.append(f'blank id refused: {e}')
        dialog.get_by_label('New Customer ID').fill('C002')
        dialog.get_by_role('button', name='OK').click()
        try:
            expect(dialog.get_by_role('alert')).to_contain_text('already exists')
        except AssertionError as e:
            failures.append(f'duplicate id refused: {e}')
        dialog.get_by_role('button', name='Cancel').click()

        if errors:
            failures.append(f'page errors: {errors}')
        browser.close()

    if failures:
        print('FAIL')
        for f in failures:
            print(' -', f)
        sys.exit(1)
    print('PASS: customer delete (used blocked, unused removed), rename trimmed and reflected, blank and duplicate refused, zero page errors')


if __name__ == '__main__':
    main()
