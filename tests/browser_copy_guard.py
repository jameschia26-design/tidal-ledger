"""Check module homes for obsolete copy in the sample company."""
import sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1]
MODULES = ('Business Status', 'Customers & Sales', 'Vendors & Purchases',
           'Inventory & Services', 'Employees & Payroll', 'Banking', 'Company')
PHRASES = ('nothing posts', 'not wired', 'not modelled', 'preview:',
           'session only', 'session-only', 'not persisted')

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(URL, wait_until='networkidle')
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_text('Explore a sample company').click()
    failed = 0
    for module in MODULES:
        try:
            page.locator('button.nav-btn', has_text=module).click()
            text = page.locator('body').inner_text().lower()
            hits = [phrase for phrase in PHRASES if phrase in text]
            if hits:
                failed += 1
                print(f"FAIL {module}: {', '.join(hits)}")
            else:
                print(f'PASS {module}')
        except Exception as exc:
            failed += 1
            print(f'FAIL {module}: {exc}')
    browser.close()
print(f'SUMMARY {len(MODULES) - failed}/{len(MODULES)} passed')
sys.exit(bool(failed))
