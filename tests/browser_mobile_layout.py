"""Card 266: phone layout. Synthetic sample company only, no sign-in.

    python3 tests/browser_mobile_layout.py http://127.0.0.1:4517/

For each phone size (390x844, 360x640) and each screen it asserts:
  - the page and the work area do not scroll sideways (scrollWidth <= innerWidth + 1)
  - no interactive element sits outside the viewport unless a horizontal scroller
    that is itself inside the viewport holds it
  - every table.grid is fully visible, or scrolls sideways inside the viewport
  - no page errors
One PASS/FAIL line per cell, then SUMMARY. Exit 1 on any failure.
"""
import sys

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4517/'
SIZES = [(390, 844), (360, 640)]

# Runs in the page. Returns a list of problem strings.
PROBE = r"""
() => {
  const iw = window.innerWidth, out = [];
  const de = document.documentElement;
  if (de.scrollWidth > iw + 1) out.push('document scrollWidth ' + de.scrollWidth + ' > ' + iw);
  const wa = document.querySelector('.workarea');
  if (wa && wa.scrollWidth > wa.clientWidth + 1) out.push('workarea scrollWidth ' + wa.scrollWidth + ' > ' + wa.clientWidth);
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const inView = r => r.left >= -1 && r.right <= iw + 1;
  // nearest ancestor that really scrolls sideways and is itself on screen
  const scroller = el => {
    for (let p = el.parentElement; p && p !== document.body && p !== de; p = p.parentElement) {
      if (p.classList.contains('workarea')) continue;
      const ox = getComputedStyle(p).overflowX;
      if ((ox === 'auto' || ox === 'scroll') && inView(p.getBoundingClientRect())) return p;
    }
    return null;
  };
  const name = el => (el.getAttribute('aria-label') || el.textContent || el.id || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const seen = new Set();
  for (const el of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=tab],[role=menuitem]')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (inView(r) || scroller(el)) continue;
    const k = el.tagName + ':' + name(el);
    if (seen.has(k)) continue; seen.add(k);
    if (seen.size > 6) { out.push('... more controls outside viewport'); break; }
    out.push('control outside viewport: <' + el.tagName.toLowerCase() + '> "' + name(el) + '" ' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  for (const g of document.querySelectorAll('.grid')) {
    if (!visible(g)) continue;
    const r = g.getBoundingClientRect();
    const ox = getComputedStyle(g).overflowX;
    const selfScroll = (ox === 'auto' || ox === 'scroll') || g.scrollWidth <= g.clientWidth + 1;
    if ((inView(r) && selfScroll) || scroller(g)) continue;
    out.push('grid clipped: ' + Math.round(r.left) + '..' + Math.round(r.right) + ' scrollWidth ' + g.scrollWidth);
  }
  return out;
}
"""


def menu_item(page, menu, item):
    page.get_by_role('button', name=menu, exact=True).click()
    page.get_by_role('menuitem', name=item, exact=True).first.click()
    page.wait_for_timeout(250)


def nav(label):
    def go(page):
        page.locator('button.nav-btn', has_text=label).click()
        page.wait_for_timeout(250)
    return go


def open_dialog(page):
    menu_item(page, 'File', 'Open an Existing Company…')
    page.get_by_role('dialog').first.wait_for() if page.get_by_role('dialog').count() else page.locator('.overlay').wait_for()


def close_dialog(page):
    page.keyboard.press('Escape')
    page.wait_for_timeout(150)
    if page.locator('.overlay').count():
        page.locator('.overlay .dialog-title .x, .overlay .btn').first.click()
        page.wait_for_timeout(150)


def sales_invoices(page):
    menu_item(page, 'Tasks', 'Sales/Invoicing…')
    page.get_by_role('tab', name='Sales Invoices', exact=True).click()
    page.wait_for_timeout(250)


def menus(page):
    # Open every top menu in turn; the open list must fit the screen.
    bad = []
    for m in page.locator('.menu-wrap > .menu-btn').all():
        m.click()
        page.wait_for_timeout(100)
        bad += page.evaluate(PROBE)
        page.keyboard.press('Escape')
        if page.locator('.menu').count():
            m.click()
    return bad


SCREENS = [
    ('Business Status', nav('Business Status')),
    ('Customers & Sales home', nav('Customers & Sales')),
    ('Vendors & Purchases home', nav('Vendors & Purchases')),
    ('Inventory & Services home', nav('Inventory & Services')),
    ('Employees & Payroll home', nav('Employees & Payroll')),
    ('Banking home', nav('Banking')),
    ('Company home', nav('Company')),
    ('Customer List', lambda p: menu_item(p, 'Maintain', 'Customers/Prospects…')),
    ('Vendor List', lambda p: menu_item(p, 'Maintain', 'Vendors…')),
    ('Item List', lambda p: menu_item(p, 'Maintain', 'Inventory Items…')),
    ('Sales Invoice list', sales_invoices),
    ('General Journal', lambda p: menu_item(p, 'Tasks', 'General Journal Entry…')),
    ('Company Information', lambda p: menu_item(p, 'Maintain', 'Company Information…')),
]


def run_size(browser, w, h, results):
    errors = []
    page = browser.new_page(viewport={'width': w, 'height': h})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    tag = f'{w}x{h}'

    def cell(name, probe_fn):
        before = len(errors)
        try:
            problems = probe_fn()
        except Exception as e:  # navigation failed counts as a failure
            problems = ['could not reach screen: ' + str(e).splitlines()[0]]
        problems = problems + [f'page error: {x}' for x in errors[before:]]
        ok = not problems
        results.append(ok)
        print(('PASS ' if ok else 'FAIL ') + f'{tag} | {name}' + ('' if ok else ' | ' + '; '.join(problems)), flush=True)

    page.goto(URL)
    page.get_by_role('button', name='Enter demo only').click()
    page.get_by_role('button', name='Open an existing company').wait_for()
    page.wait_for_timeout(250)
    cell('startup', lambda: page.evaluate(PROBE))
    page.get_by_text('Explore a sample company').click()
    page.locator('aside[aria-label="Modules"]').wait_for()
    page.wait_for_timeout(300)

    for name, go in SCREENS:
        def probe(go=go):
            go(page)
            return page.evaluate(PROBE)
        cell(name, probe)

    def dlg():
        open_dialog(page)
        bad = page.evaluate(PROBE)
        # the dialog itself must fit inside the screen and its buttons be reachable
        box = page.locator('.overlay .dialog').first.bounding_box()
        if box and (box['x'] < -1 or box['x'] + box['width'] > w + 1 or box['y'] < -1 or box['y'] + box['height'] > h + 1):
            bad.append(f"dialog box {box}")
        close_dialog(page)
        return bad
    cell('Open Company dialog', dlg)
    cell('top menus', lambda: menus(page))
    page.close()


def main():
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for w, h in SIZES:
            run_size(browser, w, h, results)
        browser.close()
    bad = results.count(False)
    print(f'SUMMARY {len(results) - bad}/{len(results)} passed, {bad} failed')
    sys.exit(1 if bad else 0)


main()
