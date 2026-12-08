"""Card 258 audit matrix in the browser: Delete and Change ID per record kind.

Run against the preview: npm run preview -- --port 4512 --strictPort
Sample company only (synthetic). Never signs in, never writes to a server.
Each cell is printed PASS or FAIL with the evidence it saw.
"""
import sys

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, 'tests')
import browser_record_refs as base  # noqa: E402

results = []


def cell(name, fn):
    try:
        evidence = fn()
        results.append((name, True, evidence))
    except AssertionError as e:
        results.append((name, False, (str(e) or 'assertion failed').splitlines()[0] if str(e) else 'assertion failed'))
    except Exception as e:  # noqa: BLE001 - a broken step is a failed cell, not a crash
        msg = (str(e) or type(e).__name__).splitlines()
        results.append((name, False, f'{type(e).__name__}: {msg[0] if msg else ""}'))


def alert_text(page):
    return ' '.join(page.locator('[role=alert]').all_inner_texts())


def customer_matrix(page):
    base.customers(page)
    # delete used
    def used():
        page.get_by_role('button', name='C002', exact=True).click()
        page.get_by_role('button', name='Delete', exact=True).click()
        page.get_by_role('button', name='Delete', exact=True).last.click()
        page.wait_for_timeout(150)
        assert 'cannot be deleted' in alert_text(page), alert_text(page)
        return alert_text(page)[:90]
    cell('customer delete used', used)
    # change ID trims and reflects, then blank/duplicate refused
    def rename():
        page.get_by_role('button', name='C001', exact=True).click()
        page.get_by_role('button', name='Change ID').click()
        d = page.get_by_role('dialog', name='Change Customer ID')
        d.get_by_label('New Customer ID').fill('  C077  ')
        d.get_by_role('button', name='OK').click()
        page.wait_for_timeout(150)
        assert 'Renamed C001 to C077' in page.locator('[role=status]').first.inner_text()
        return 'trimmed to C077'
    cell('customer change ID used + trim', rename)
    def blank():
        page.get_by_role('button', name='C077', exact=True).click()
        page.get_by_role('button', name='Change ID').click()
        d = page.get_by_role('dialog', name='Change Customer ID')
        d.get_by_label('New Customer ID').fill('   ')
        d.get_by_role('button', name='OK').click()
        assert 'cannot be blank' in d.get_by_role('alert').inner_text()
        d.get_by_label('New Customer ID').fill('C002')
        d.get_by_role('button', name='OK').click()
        assert 'already exists' in d.get_by_role('alert').inner_text()
        d.get_by_role('button', name='Cancel').click()
        return 'blank and duplicate refused'
    cell('customer change ID blank/duplicate refused', blank)
    # reload is a demo reset: the sample session cannot persist, so only check the list still reads
    def reread():
        page.locator('aside[aria-label="Modules"]').get_by_role('button', name='Customers & Sales').click()
        base.customers(page)
        assert page.get_by_role('button', name='C077', exact=True).count() == 1
        return 'C077 listed after navigate away and back'
    cell('customer navigate away and back', reread)


def item_matrix(page):
    page.locator('aside[aria-label="Modules"]').get_by_role('button', name='Inventory & Services').click()
    page.locator('button:visible', has_text='Inventory Items').filter(has_text='▾').first.click()
    page.wait_for_timeout(200)
    def delete_unused():
        page.locator('table tbody tr').filter(has_text='I006').get_by_role('button', name='Open').click()
        page.get_by_role('button', name='Delete', exact=True).click()
        page.get_by_role('dialog', name='Delete Item').get_by_role('button', name='Delete').click()
        page.wait_for_timeout(150)
        assert page.locator('table tbody tr').filter(has_text='I006').count() == 0
        return 'I006 removed'
    cell('item delete unused', delete_unused)
    def delete_used():
        page.locator('table tbody tr').filter(has_text='I001').get_by_role('button', name='Open').click()
        page.get_by_role('button', name='Delete', exact=True).click()
        page.get_by_role('dialog', name='Delete Item').get_by_role('button', name='Delete').click()
        page.wait_for_timeout(150)
        assert 'cannot be deleted' in alert_text(page), alert_text(page)
        return alert_text(page)[:90]
    cell('item delete used', delete_used)
    def assembly_component():
        page.locator('table tbody tr').filter(has_text='I005').get_by_role('button', name='Open').click()
        page.get_by_role('button', name='Delete', exact=True).click()
        page.get_by_role('dialog', name='Delete Item').get_by_role('button', name='Delete').click()
        page.wait_for_timeout(150)
        assert 'cannot be deleted' in alert_text(page), alert_text(page)
        return alert_text(page)[:90]
    cell('item used only as assembly component blocks delete', assembly_component)
    def rename_used():
        page.locator('table tbody tr').filter(has_text='I001').get_by_role('button', name='Open').click()
        page.get_by_role('button', name='Change ID').click()
        page.get_by_label('New Item ID').fill('  I901  ')
        page.get_by_role('dialog', name='Change Item ID').get_by_role('button', name='OK').click()
        page.wait_for_timeout(150)
        assert page.locator('table tbody tr').filter(has_text='I901').count() == 1
        return 'I001 renamed to I901, trimmed'
    cell('item change ID used + trim', rename_used)
    def rename_blank():
        page.get_by_role('button', name='Change ID').click()
        page.get_by_label('New Item ID').fill('   ')
        page.get_by_role('dialog', name='Change Item ID').get_by_role('button', name='OK').click()
        assert 'required' in page.get_by_role('dialog', name='Change Item ID').get_by_role('alert').inner_text()
        page.get_by_role('dialog', name='Change Item ID').get_by_role('button', name='Cancel').click()
        return 'blank refused'
    cell('item change ID blank refused', rename_blank)
    def rename_dup():
        page.get_by_role('button', name='Change ID').click()
        page.get_by_label('New Item ID').fill('I002')
        page.get_by_role('dialog', name='Change Item ID').get_by_role('button', name='OK').click()
        assert 'already exists' in page.get_by_role('dialog', name='Change Item ID').get_by_role('alert').inner_text()
        page.get_by_role('dialog', name='Change Item ID').get_by_role('button', name='Cancel').click()
        return 'duplicate refused'
    cell('item change ID to existing refused', rename_dup)


def employee_matrix(page):
    page.locator('aside[aria-label="Modules"]').get_by_role('button', name='Employees & Payroll').click()
    page.locator('button:visible', has_text='Employees').filter(has_text='▾').first.click()
    page.wait_for_timeout(300)
    def delete_used():
        page.locator('table tbody tr').filter(has_text='E001').get_by_role('button', name='Open').click()
        page.get_by_role('button', name='Delete', exact=True).click()
        page.wait_for_timeout(150)
        assert 'cannot be deleted' in alert_text(page), alert_text(page)
        return alert_text(page)[:90]
    cell('employee delete used (time ticket)', delete_used)
    def rename_used():
        page.locator('table tbody tr').filter(has_text='E003').get_by_role('button', name='Open').click()
        page.get_by_role('button', name='Change ID').click()
        page.get_by_label('New Employee ID').fill('  E903  ')
        page.get_by_role('dialog', name='Change Employee ID').get_by_role('button', name='OK').click()
        page.wait_for_timeout(150)
        assert page.locator('table tbody tr').filter(has_text='E903').count() == 1
        return 'E003 renamed to E903, trimmed'
    cell('employee change ID used + trim', rename_used)
    def rename_dup():
        page.get_by_role('button', name='Change ID').click()
        page.get_by_label('New Employee ID').fill('E001')
        page.get_by_role('dialog', name='Change Employee ID').get_by_role('button', name='OK').click()
        assert 'already exists' in page.get_by_role('dialog', name='Change Employee ID').get_by_role('alert').inner_text()
        page.get_by_role('dialog', name='Change Employee ID').get_by_role('button', name='Cancel').click()
        return 'duplicate refused'
    cell('employee change ID to existing refused', rename_dup)


def job_matrix(page):
    page.locator('aside[aria-label="Modules"]').get_by_role('button', name='Inventory & Services').click()
    page.locator('button:visible', has_text='Jobs').filter(has_text='▾').first.click()
    page.wait_for_timeout(300)
    def delete_used():
        page.get_by_role('button', name='Delete', exact=True).click()
        page.wait_for_timeout(150)
        assert 'cannot be deleted' in alert_text(page), alert_text(page)
        return alert_text(page)[:90]
    cell('job delete used (phases, tickets)', delete_used)
    def rename_used():
        page.get_by_role('button', name='Change ID').click()
        page.get_by_label('New Job ID').fill('  J901  ')
        page.get_by_role('dialog', name='Change Job ID').get_by_role('button', name='OK').click()
        page.wait_for_timeout(150)
        assert page.locator('table tbody tr').filter(has_text='J901').count() == 1
        return 'J001 renamed to J901, trimmed'
    cell('job change ID used + trim', rename_used)


def po_matrix(page):
    page.locator('aside[aria-label="Modules"]').get_by_role('button', name='Vendors & Purchases').click()
    page.wait_for_timeout(200)
    page.locator('button:visible', has_text='Purchase Orders').filter(has_text='▾').first.wait_for()
    page.locator('button:visible', has_text='Purchase Orders').filter(has_text='▾').first.click()
    page.get_by_role('button', name='Delete PO002', exact=True).wait_for()
    def delete_used():
        # PO002 is referenced by goods receipt GR001, so the delete must refuse and keep the order.
        page.get_by_role('button', name='Delete PO002', exact=True).click()
        page.wait_for_timeout(150)
        assert page.get_by_role('button', name='Delete PO002', exact=True).count() == 1, 'PO002 was deleted'
        assert 'cannot be deleted' in page.locator('body').inner_text(), 'no refusal shown'
        return 'PO002 kept, refusal shown'
    cell('PO delete used (goods receipt)', delete_used)
    def delete_unused():
        # PO001 has no bill, receipt or journal reference in the sample: delete succeeds.
        page.get_by_role('button', name='Delete PO001', exact=True).click()
        page.wait_for_timeout(150)
        assert page.get_by_role('button', name='Delete PO001', exact=True).count() == 0, 'PO001 not removed'
        return 'PO001 removed'
    cell('PO delete unused', delete_unused)


def receipt_matrix(page):
    page.locator('aside[aria-label="Modules"]').get_by_role('button', name='Vendors & Purchases').click()
    page.wait_for_timeout(200)
    page.locator('button:visible', has_text='Receive Inventory').filter(has_text='▾').first.click()
    page.get_by_role('button', name='Delete GR001', exact=True).wait_for()
    def delete_unused():
        # GR001 has no journal entry in the sample, so the receipt is removed.
        page.get_by_role('button', name='Delete GR001', exact=True).click()
        page.wait_for_timeout(150)
        assert page.get_by_role('button', name='Delete GR001', exact=True).count() == 0, 'GR001 not removed'
        return 'GR001 removed'
    cell('receipt delete unused', delete_unused)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page, errors = base.open_sample(browser)
        for fn in (customer_matrix, item_matrix, employee_matrix, job_matrix, po_matrix, receipt_matrix):
            try:
                fn(page)
            except Exception as e:  # noqa: BLE001
                results.append((fn.__name__, False, f'{type(e).__name__}: {str(e).splitlines()[0]}'))
            # a fresh sample company per kind keeps one cell from hiding another
            page.goto(base.URL)
            page.get_by_role('button', name='Enter demo only').click()
            page.get_by_text('Explore a sample company').click()
            page.locator('aside[aria-label="Modules"]').wait_for()
        browser.close()
    failed = [r for r in results if not r[1]]
    for name, ok, ev in results:
        print(f"{'PASS' if ok else 'FAIL'}  {name}  :: {ev}")
    print(f'TOTAL {len(results)}  PASS {len(results) - len(failed)}  FAIL {len(failed)}')
    if errors:
        print('PAGE ERRORS', errors)
    sys.exit(1 if failed or errors else 0)


if __name__ == '__main__':
    main()
