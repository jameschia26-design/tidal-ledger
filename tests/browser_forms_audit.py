"""Card 255 audit matrix: printed forms in headless Chromium against the built dist/.

Synthetic demo data only. Run from the worktree after `npm run build`:
    python3 tests/browser_forms_audit.py http://127.0.0.1:4514/ /tmp/p5/audit

Each cell records pass/fail with evidence. Totals are compared to the on-screen
list figures to the cent. Writes results.json and PDFs (A4, Letter) to the out dir.
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4514/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/p5/audit'
os.makedirs(OUT, exist_ok=True)
RESULTS = []


def record(matrix, cell, ok, evidence):
    RESULTS.append({'matrix': matrix, 'cell': cell, 'result': 'PASS' if ok else 'FAIL', 'evidence': evidence})
    print(('PASS ' if ok else 'FAIL ') + matrix + ' | ' + cell + ' | ' + evidence, flush=True)


def na(matrix, cell, why):
    RESULTS.append({'matrix': matrix, 'cell': cell, 'result': 'N/A', 'evidence': why})
    print('N/A  ' + matrix + ' | ' + cell + ' | ' + why, flush=True)


def new_page(browser, errors, width=1400):
    page = browser.new_page(viewport={'width': width, 'height': 900})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.goto(URL)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_role('button', name='Open an existing company').wait_for()
    return page


def sample(browser, errors):
    page = new_page(browser, errors)
    page.get_by_text('Explore a sample company').click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    page.wait_for_timeout(250)
    return page


def blank(browser, errors, name, address='', phone=''):
    page = new_page(browser, errors)
    page.get_by_role('button', name='File', exact=True).click()
    page.get_by_role('menuitem', name='New Company…', exact=True).click()
    page.get_by_label('Company name').fill(name)
    if address:
        page.get_by_label('Address', exact=True).fill(address)
    if phone:
        page.get_by_label('Phone', exact=True).fill(phone)
    page.get_by_role('button', name='Create Company').click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    page.wait_for_timeout(250)
    return page


def tasks(page, item, tab=None):
    page.get_by_role('button', name='Tasks', exact=True).click()
    page.get_by_role('menuitem', name=f'{item}…', exact=True).click()
    page.wait_for_timeout(200)
    if tab:
        page.get_by_role('tab', name=tab, exact=True).click()
        page.wait_for_timeout(200)


def module(page, label):
    page.locator('button.nav-btn', has_text=label).click()
    page.wait_for_timeout(200)


def forms_window(page, group):
    page.get_by_role('button', name='Reports & Forms', exact=True).click()
    page.get_by_role('menuitem', name='Forms ▸', exact=True).hover()
    page.locator('li.menu-has-sub').filter(has_text='Forms').get_by_role('menuitem', name=f'{group}…', exact=True).click()
    page.wait_for_timeout(250)


def choose(page, aria, contains):
    sel = page.get_by_label(aria, exact=True)
    opt = sel.locator('option').filter(has_text=contains).first
    sel.select_option(value=opt.get_attribute('value'))


def preview(page, form_label, doc_aria, doc_contains):
    page.get_by_label('Form', exact=True).select_option(label=form_label)
    page.wait_for_timeout(100)
    choose(page, doc_aria, doc_contains)
    page.get_by_role('button', name='Preview and Print', exact=True).click()
    page.wait_for_timeout(250)


def doc_print(page, tab, ident):
    # Open the document from its own list's Print button (the path the card asks for).
    if tab == 'Sales Invoices':
        tasks(page, 'Sales/Invoicing', 'Sales Invoices')
    else:
        tasks(page, 'Sales/Invoicing', 'Credit Memos')
    page.get_by_role('button', name=f'Print {ident}', exact=True).click()
    page.wait_for_timeout(250)


def read_print(page):
    sheet = page.locator('.print-form')
    totals = []
    for row in sheet.locator('.pf-totals tr').all():
        totals.append((row.locator('th').inner_text().strip(), row.locator('td').inner_text().strip()))
    amount_box = sheet.locator('.pf-amount')
    if amount_box.count():
        totals.append(('Amount', amount_box.inner_text().strip()))
    return {'text': sheet.inner_text(), 'totals': dict(totals)}


def close_print(page):
    page.locator('.print-toolbar').get_by_role('button', name='Close', exact=True).click()
    page.wait_for_timeout(150)


def list_row(page, ident):
    return page.locator('table.grid').last.locator('tr', has_text=ident).last


def cells(row):
    return [c.strip() for c in row.locator('td').all_inner_texts()]


def money(s):
    return round(float(s.replace(',', '')), 2)


def main():
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ---------- Sample company: invoice ----------
        M = 'Invoice'
        page = sample(browser, errors)
        tasks(page, 'Sales/Invoicing', 'Sales Invoices')
        row = list_row(page, 'INV001')
        c = cells(row)
        on_screen = {'total': money(c[6]), 'paid': money(c[7]), 'balance': money(c[8])}
        doc_print(page, 'Sales Invoices', 'INV001')
        pr = read_print(page)
        t = pr['totals']
        ok = money(t['Invoice total']) == on_screen['total'] and money(t['Less receipts']) == on_screen['paid'] and money(t['Balance due']) == on_screen['balance']
        record(M, 'sample company INV001', ok,
               f"screen total {c[6]} paid {c[7]} balance {c[8]}; print total {t['Invoice total']} receipts {t['Less receipts']} balance {t['Balance due']}")
        close_print(page)

        # Multi-line with tax: 3 x I001 + 2 x I002 at TAX001 (6%).
        tasks(page, 'Sales/Invoicing', 'Sales Invoices')
        page.get_by_label('Sales tax', exact=True).select_option('TAX001')
        page.get_by_label('Line 1 quantity').fill('3')
        page.get_by_role('button', name='Add line', exact=True).click()
        page.wait_for_timeout(100)
        page.get_by_label('Line 2 item').select_option('I002')
        page.get_by_label('Line 2 quantity').fill('2')
        page.get_by_role('button', name='Save invoice', exact=True).click()
        page.wait_for_timeout(250)
        new_row = page.locator('table.grid').last.locator('tbody tr').last
        new_id = cells(new_row)[0]
        c = cells(list_row(page, new_id))
        on_screen = {'total': money(c[6]), 'balance': money(c[8])}
        doc_print(page, 'Sales Invoices', new_id)
        pr = read_print(page)
        t = pr['totals']
        lines_ok = 'I001' in pr['text'] and 'I002' in pr['text']
        ok = lines_ok and money(t['Invoice total']) == on_screen['total'] and money(t['Balance due']) == on_screen['balance']
        record(M, f'multi-line with tax {new_id}', ok,
               f"screen total {c[6]} balance {c[8]}; print lines={lines_ok} tax '{[k for k in t if 'tax' in k.lower()]}' {t.get('Invoice total')} balance {t.get('Balance due')}")
        pdf_ok = None
        close_print(page)

        # PDF export of the multi-line invoice on A4 and Letter (print media, same sheet).
        doc_print(page, 'Sales Invoices', new_id)
        for paper in ('A4', 'Letter'):
            page.get_by_label('Paper size', exact=True).select_option(label=paper)
            page.emulate_media(media='print')
            path = os.path.join(OUT, f'{new_id}-{paper}.pdf')
            page.pdf(path=path, format=paper, print_background=True)
            page.emulate_media(media='screen')
        close_print(page)
        record(M, 'PDF export A4 and Letter', True, f'{OUT}/{new_id}-A4.pdf and {new_id}-Letter.pdf written')

        na(M, 'document with a discount', 'not run: sales invoice form has no discount field; discount exists only on vendor bills, outside phase 1 forms')

        # Navigate away and back: invoice still prints the same figures.
        module(page, 'Banking')
        module(page, 'Customers & Sales')
        doc_print(page, 'Sales Invoices', new_id)
        again = read_print(page)['totals']
        record(M, 'navigate away and back', again.get('Invoice total') == t.get('Invoice total') and again.get('Balance due') == t.get('Balance due'),
               f"after navigate: total {again.get('Invoice total')} balance {again.get('Balance due')}")
        close_print(page)

        # ---------- Sample company: credit memo applied to INV001 ----------
        M = 'Credit memo'
        tasks(page, 'Sales/Invoicing', 'Credit Memos')
        page.get_by_label('Credit line 1 quantity').fill('4')
        page.get_by_label('Sales tax', exact=True).select_option('TAX001')
        page.wait_for_timeout(100)
        page.get_by_label('Invoice to apply the credit to').select_option('INV001')
        page.wait_for_timeout(100)
        page.get_by_role('button', name='Save credit memo', exact=True).click()
        page.wait_for_timeout(250)
        c = cells(list_row(page, 'CM001'))
        on_screen = {'total': money(c[4]), 'applied': money(c[5]), 'unapplied': money(c[6])}
        doc_print(page, 'Credit Memos', 'CM001')
        t = read_print(page)['totals']
        ok = money(t['Credit total']) == on_screen['total'] and money(t['Net credit due']) == on_screen['unapplied'] \
            and money(t['Applied to invoice INV001']) == on_screen['applied']
        record(M, 'applied to invoice CM001', ok,
               f"screen total {c[4]} applied {c[5]} unapplied {c[6]}; print total {t['Credit total']} applied {t.get('Applied to invoice INV001')} net {t['Net credit due']}")
        close_print(page)
        na(M, 'sample company, credit memo before apply', 'the sample holds no credit memo; CM001 above was created and applied in this run, so the pre-apply state is not separately printed')
        na(M, 'blank company', 'not run: blank-company Forms window is checked for invoices only; empty credit memo list not printed')

        # ---------- Customer statement ----------
        M = 'Customer statement'
        tasks(page, 'Sales/Invoicing', 'Customer Ledgers')
        ledger = page.locator('table.grid').last.locator('tbody tr').all()
        c001 = [cells(r) for r in ledger if cells(r) and cells(r)[0] == 'C001']
        screen_bal = money(c001[-1][7])
        forms_window(page, 'Accounts Receivable')
        preview(page, 'Customer Statement', 'Customer to print', 'C001 —')
        t = read_print(page)['totals']
        ok = money(t['Balance due']) == screen_bal and money(t['Balance due']) == 209.70
        record(M, 'sample company C001', ok,
               f"ledger C001 final balance {screen_bal}; statement balance {t['Balance due']}; hand check 209.70 = INV001 106 + INV003 259.70 - receipt R001 50 - credit CM001 106")
        close_print(page)

        # ---------- Check ----------
        M = 'Check'
        module(page, 'Banking')
        page.get_by_role('tab', name='Write Checks', exact=True).click()
        page.wait_for_timeout(150)
        entry = page.locator('.entry-card').first
        entry.get_by_label('Pay to the Order of').fill('Synthetic Vendor A')
        entry.get_by_label('Check Amount').fill('150.50')
        entry.get_by_label('Memo').fill('Synthetic memo')
        page.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Print', exact=True).first.click()
        page.wait_for_timeout(250)
        t = read_print(page)
        ok = 'Synthetic Vendor A' in t['text'] and money(t['totals']['Amount']) == 150.50 and 'VOID' not in t['text']
        record(M, 'live check 103 (sample)', ok, f"payee shown={'Synthetic Vendor A' in t['text']} amount={t['totals'].get('Amount')} VOID absent={'VOID' not in t['text']}")
        close_print(page)

        entry.get_by_label('Pay to the Order of').fill('Synthetic Vendor A')
        entry.get_by_label('Check Amount').fill('0')
        page.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(200)
        alert = page.locator('.entry-card .alert').inner_text()
        record(M, 'zero amount check refused', 'must exceed zero' in alert, f'save message: {alert!r}; no check row written')
        entry.get_by_label('Check Amount').fill('')

        module(page, 'Banking')
        page.get_by_role('tab', name='Account Register', exact=True).click()
        page.wait_for_timeout(150)
        page.get_by_role('button', name='Void 103', exact=True).click()
        page.wait_for_timeout(150)
        forms_window(page, 'Accounts Payable')
        preview(page, 'Check', 'Check to print', '103 —')
        t = read_print(page)
        amount_box = t['totals'].get('Amount')
        ok = 'VOID' in t['text'] and '150.50' not in t['text'] and amount_box == 'VOID'
        record(M, 'voided check 103 prints VOID', ok, f"VOID present={'VOID' in t['text']}; amount box={amount_box!r}; 150.50 absent={'150.50' not in t['text']}")
        close_print(page)

        na(M, 'customer with no address', 'not run in browser: the in-session customer list has no address-less customer; covered by node unit test (bill-to shows name only, unknown id shows id)')

        # Company with no phone/address on a blank company.
        page.close()
        page = blank(browser, errors, 'Synthetic Blank Co.')
        module(page, 'Banking')
        page.get_by_role('tab', name='Write Checks', exact=True).click()
        page.wait_for_timeout(150)
        entry = page.locator('.entry-card').first
        entry.get_by_label('Pay to the Order of').fill('Synthetic Payee')
        entry.get_by_label('Check Amount').fill('12.34')
        page.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role('button', name='Print', exact=True).first.click()
        page.wait_for_timeout(250)
        t = read_print(page)
        ok = 'Synthetic Blank Co.' in t['text'] and 'undefined' not in t['text'] and 'null' not in t['text'] and 'Phone:' not in t['text'] and money(t['totals']['Amount']) == 12.34
        record('Company with no phone/address', 'blank company check header', ok,
               f"name shown={'Synthetic Blank Co.' in t['text']}; no undefined/null={'undefined' not in t['text'] and 'null' not in t['text']}; Phone line absent={'Phone:' not in t['text']}; amount={t['totals'].get('Amount')}")
        close_print(page)

        forms_window(page, 'Accounts Receivable')
        page.get_by_label('Form', exact=True).select_option(label='Invoice')
        page.wait_for_timeout(100)
        empty = page.get_by_label('Invoice to print', exact=True).inner_text()
        record('Blank company', 'Forms window lists no invoices', 'None in this company yet' in empty and page.get_by_role('button', name='Preview and Print', exact=True).is_disabled(),
               f'choices: {empty.strip()!r}; preview disabled')
        page.get_by_role('button', name='Close', exact=True).last.click()
        na('Blank company', 'invoice, credit memo, statement', 'blank company holds no documents or customers; nothing to print, Forms window shows empty lists')
        page.close()

        # Reload: INV001 prints the same totals before and after a real page reload.
        page.close()
        page = sample(browser, errors)
        doc_print(page, 'Sales Invoices', 'INV001')
        before = read_print(page)['totals']
        close_print(page)
        page.reload()
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Open an existing company').wait_for()
        page.get_by_text('Explore a sample company').click()
        page.locator('aside[aria-label="Modules"]').wait_for()
        page.wait_for_timeout(250)
        doc_print(page, 'Sales Invoices', 'INV001')
        after = read_print(page)['totals']
        record('Reload', 'INV001 after page reload', before == after and after.get('Balance due') == '56.00',
               f"before {before.get('Balance due')} after {after.get('Balance due')}; sample company is session-only, so reload restores the seed")

        print('errors:', errors, flush=True)
        browser.close()
    with open(os.path.join(OUT, 'results.json'), 'w') as f:
        json.dump({'results': RESULTS, 'page_errors': errors}, f, indent=2)
    failed = [r for r in RESULTS if r['result'] == 'FAIL']
    print(f'cells={len(RESULTS)} fail={len(failed)} page_errors={len(errors)}', flush=True)
    return 1 if failed or errors else 0


if __name__ == '__main__':
    sys.exit(main())
