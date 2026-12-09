import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';

// Cards 282 and 285. Each module is bundled with the session store it reads so
// setPersisting() reaches isPersisting() in the same copy of the module.
async function load(entry) {
  const result = await build({
    stdin: {
      contents: `export * from '../${entry}';\nexport { setPersisting } from '../src/session.ts';\n`,
      resolveDir: 'tests', sourcefile: 'card282_285_test.ts', loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

async function render(entry, element, props) {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const mod = await load(entry);
  return { html: renderToStaticMarkup(React.createElement(element, props)), mod };
}

test('companyKind separates the sample, a blank saved company and an imported one', async () => {
  const { companyKind } = await load('src/modules/company.tsx');
  assert.equal(companyKind({ saved: false, imported: false, entries: 0 }), 'sample');
  assert.equal(companyKind({ saved: false, imported: true, entries: 0 }), 'imported');
  assert.equal(companyKind({ saved: true, imported: false, entries: 0 }), 'blank');
  assert.equal(companyKind({ saved: true, imported: true, entries: 0 }), 'imported');
  assert.equal(companyKind({ saved: true, imported: false, entries: 3 }), 'imported');
});

test('a saved blank company shows its own values, not sample placeholders', async () => {
  const { html } = await render('src/modules/company.tsx', (await load('src/modules/company.tsx')).CompanyWorkspace, { savedId: 'company-1' });
  assert.match(html, /Not set/);
  assert.doesNotMatch(html, /synthetic/i);
  assert.doesNotMatch(html, /Fig Tree Payroll Service/);
  assert.doesNotMatch(html, /Direct Deposit/);
  assert.doesNotMatch(html, /imported company ledger/i);
});

test('the sample company keeps its sample placeholders', async () => {
  const { html } = await render('src/modules/company.tsx', (await load('src/modules/company.tsx')).CompanyWorkspace, {});
  assert.match(html, /00-0000000 \(synthetic\)/);
  assert.match(html, /Fig Tree Payroll Service/);
});

test('Refresh is enabled only for a saved company and names its source', async () => {
  const { CompanyWorkspace } = await load('src/modules/company.tsx');
  const saved = (await render('src/modules/company.tsx', CompanyWorkspace, { savedId: 'company-1', onRefresh: async () => ({ ok: true, message: 'Reloaded from the saved company.' }) })).html;
  const refresh = /<button[^>]*>← Refresh<\/button>/.exec(saved)?.[0] ?? '';
  assert.ok(refresh, 'saved company should render a Refresh button');
  assert.ok(!/disabled/.test(refresh), 'saved company Refresh must be enabled');
  assert.match(refresh, /reload this company from the server/);

  const sample = (await render('src/modules/company.tsx', CompanyWorkspace, {})).html;
  const sampleRefresh = /<button[^>]*>← Refresh<\/button>/.exec(sample)?.[0] ?? '';
  assert.match(sampleRefresh, /disabled/);
  assert.match(sampleRefresh, /sample company lives in this browser tab/);
});

test('Account List renders one Close only when it has a parent to close to', async () => {
  const { ChartList } = await load('src/modules/gl.tsx');
  const closed = (await render('src/modules/gl.tsx', ChartList, { entries: [], onClose() {} })).html;
  assert.equal((closed.match(/aria-label="Close Account List"/g) ?? []).length, 1);
  assert.doesNotMatch(closed, /no window here to close/);

  const menu = (await render('src/modules/gl.tsx', ChartList, { entries: [] })).html;
  assert.equal((menu.match(/aria-label="Close Account List"/g) ?? []).length, 0);
  assert.doesNotMatch(menu, /no window here to close/);
  assert.doesNotMatch(menu, />Close<\/span>/);
});

test('General Journal List renders one Close only when it has a parent to close to', async () => {
  const { JournalScreen } = await load('src/modules/gl.tsx');
  const props = { entries: [], onSave() {}, onTogglePost() {} };
  const closed = (await render('src/modules/gl.tsx', JournalScreen, { ...props, onClose() {} })).html;
  assert.equal((closed.match(/aria-label="Close General Journal List"/g) ?? []).length, 1);
  assert.doesNotMatch(closed, /no window here to close/);

  const menu = (await render('src/modules/gl.tsx', JournalScreen, props)).html;
  assert.equal((menu.match(/aria-label="Close General Journal List"/g) ?? []).length, 0);
  assert.doesNotMatch(menu, /no window here to close/);
});

test('the customer and vendor list opened from the menu renders no Close button', async () => {
  const { html } = await render('src/modules/ar.tsx', (await load('src/modules/ar.tsx')).CustomerWorkspace, {});
  assert.doesNotMatch(html, /aria-label="Close Customer List"/);
  assert.doesNotMatch(html, /no window here to close/);
});

test('General Journal search fields have an id and a name', async () => {
  const { JournalScreen } = await load('src/modules/gl.tsx');
  const { html } = await render('src/modules/gl.tsx', JournalScreen, { entries: [], onSave() {}, onTogglePost() {} });
  for (const [id, name] of [['journal-list-range', 'journal-date-range'], ['journal-list-find', 'journal-find'], ['journal-list-field', 'journal-find-field']]) {
    const tag = new RegExp(`<(?:input|select)[^>]*id="${id}"[^>]*name="${name}"`).exec(html)?.[0] ?? '';
    assert.ok(tag, `${id} should have a matching name`);
  }
});

test('not-yet-available Settings and Delete buttons are hidden', () => {
  for (const file of ['src/modules/gl.tsx', 'src/modules/ar.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /View settings are not available yet/);
    assert.doesNotMatch(source, /List view settings are not available yet/);
    assert.doesNotMatch(source, /Deleting an entry is not available yet/);
    assert.doesNotMatch(source, /no window here to close/);
  }
});

test('Refresh flushes the save queue before it reloads the saved company', () => {
  const source = readFileSync('src/main.tsx', 'utf8');
  const body = /const refreshSavedCompany = async[\s\S]*?\n  \};/.exec(source)?.[0] ?? '';
  assert.ok(body, 'refreshSavedCompany should be found');
  assert.match(body, /flushRef\.current\(\)/);
  assert.match(body, /getCompany\(target\.binding, target\.id\)/);
  assert.match(body, /conflict/);
});

test('home copy chooses blank, imported or sample instead of SEEDED alone', () => {
  const source = readFileSync('src/main.tsx', 'utf8');
  assert.match(source, /kind === 'blank' \? 'Start by setting up your chart of accounts\.'/);
  assert.doesNotMatch(source, /SEEDED \? 'Showing your imported company ledger\.'/);
});

test('saved-company screens avoid sample and import wording', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const bad = /for this session|session only|imported company ledger|\bsynthetic\b/i;

  const companyMod = await load('src/modules/company.tsx');
  companyMod.setPersisting(true);
  const company = renderToStaticMarkup(React.createElement(companyMod.CompanyWorkspace, { savedId: 'company-1' }));
  assert.doesNotMatch(company, bad);

  const glMod = await load('src/modules/gl.tsx');
  glMod.setPersisting(true);
  const chart = renderToStaticMarkup(React.createElement(glMod.ChartList, { entries: [] }));
  // The sample chart rows are fixture data; this test is about the saved-company copy.
  const chartBar = chart.slice(0, chart.indexOf('class="ph-stack"'));
  assert.doesNotMatch(chartBar, bad);
  const journal = renderToStaticMarkup(React.createElement(glMod.JournalScreen, { entries: [], onSave() {}, onTogglePost() {} }));
  assert.doesNotMatch(journal, bad);
  companyMod.setPersisting(false);
  glMod.setPersisting(false);
});

/* ---------- card 285 residual: accessible form controls ---------- */

// Every form control needs an accessible name and an id or a name attribute, so
// browser autofill, tests and assistive tech can address it. hidden and button
// inputs are chrome, not fields.
function bareControls(source) {
  const found = [];
  const open = /<(input|select|textarea)\b/g;
  for (let m; (m = open.exec(source)); ) {
    let j = m.index, depth = 0;
    for (; j < source.length; j++) {
      if (source[j] === '{') depth++;
      else if (source[j] === '}') depth--;
      else if (source[j] === '>' && depth === 0) break;
    }
    const tag = source.slice(m.index, j + 1);
    if (/type="hidden"/.test(tag)) continue;
    if (/\bid=/.test(tag) || /\bname=/.test(tag)) continue;
    found.push(tag.replace(/\s+/g, ' ').slice(0, 140));
  }
  return found;
}

const tagged = (id, name) => new RegExp(`<(?:input|select|textarea|button)\\b(?=[^>]*\\bid="${id}")(?=[^>]*\\bname="${name}")[^>]*>`);

test('customer, sales and journal modules have no form control without an id or a name', () => {
  for (const file of ['src/modules/ar.tsx', 'src/modules/sales.tsx', 'src/modules/gl.tsx']) {
    assert.deepEqual(bareControls(readFileSync(file, 'utf8')), [], `${file} still has unkeyed controls`);
  }
});

test('customer maintain fields carry an id and a name', async () => {
  const { CustomerWorkspace } = await load('src/modules/ar.tsx');
  const { html } = await render('src/modules/ar.tsx', CustomerWorkspace, {});
  for (const [id, name] of [['party-billContact', 'billContact'], ['party-custType', 'custType'],
    ['party-phone1', 'phone1'], ['party-salesTax', 'salesTax'], ['party-city', 'city']]) {
    assert.ok(tagged(id, name).test(html), `${id} should render with name ${name}`);
  }
});

test('rendered customer, sales and journal windows never repeat a control id', async () => {
  const { CustomerWorkspace, VendorWorkspace } = await load('src/modules/ar.tsx');
  const { JournalScreen } = await load('src/modules/gl.tsx');
  const { LineEditor } = await load('src/modules/sales.tsx');
  const entries = [{ id: 1, key: 'k1', date: '2026-12-05', ref: 'GJ-1', memo: 'x', posted: false, lines: [{ account: '10100', desc: '', debit: 10, credit: 0 }] }];
  const screens = [
    await render('src/modules/ar.tsx', CustomerWorkspace, {}),
    await render('src/modules/ar.tsx', VendorWorkspace, {}),
    await render('src/modules/gl.tsx', JournalScreen, { entries, onSave() {}, onTogglePost() {} }),
    await render('src/modules/sales.tsx', LineEditor, { lines: [{ item: 'ITM-100', qty: '1', price: '2.00' }], onChange() {} }),
  ];
  for (const { html } of screens) {
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'a form control id is used twice on one screen');
  }
});

test('sales invoice lines carry an id and a name', async () => {
  const { LineEditor } = await load('src/modules/sales.tsx');
  const { html } = await render('src/modules/sales.tsx', LineEditor,
    { lines: [{ item: 'ITM-100', qty: '1', price: '2.00' }], onChange() {} });
  for (const field of ['item', 'qty', 'price']) {
    assert.ok(tagged(`line-1-${field}`, `line-1-${field}`).test(html), `line-1-${field} should render keyed`);
  }
});

test('the journal form and its reverse checkboxes carry an id and a name', async () => {
  const source = readFileSync('src/modules/gl.tsx', 'utf8');
  for (const [id, name] of [['journal-entry-date', 'date'], ['journal-entry-ref', 'ref'], ['journal-reverse-new', 'reverse']]) {
    assert.ok(tagged(id, name).test(source), `${id} should be keyed in the journal form`);
  }
  const { JournalScreen } = await load('src/modules/gl.tsx');
  const entries = [{ id: 1, key: 'k1', date: '2026-12-05', ref: 'GJ-1', memo: 'x', posted: false, lines: [{ account: '10100', desc: '', debit: 10, credit: 0 }] }];
  const { html } = await render('src/modules/gl.tsx', JournalScreen, { entries, onSave() {}, onTogglePost() {} });
  assert.ok(tagged('journal-reverse-1', 'journal-reverse-1').test(html), 'the Reverse checkbox should carry the entry id');
});

test('every Minimize and Maximize title-bar button is wired to the window handler', () => {
  const dir = 'src/modules';
  for (const file of readdirSync(dir).filter(f => f.endsWith('.tsx'))) {
    const source = readFileSync(`${dir}/${file}`, 'utf8');
    for (const m of source.matchAll(/<button\b[^>]*aria-label="(Minimize|Maximize)"[^>]*>/g)) {
      const tag = m[0].replace(/\s+/g, ' ');
      const action = m[1] === 'Minimize' ? 'min' : 'max';
      assert.match(tag, new RegExp(`data-window="${action}"|onClick=`), `${file}: ${tag} does nothing when activated`);
    }
  }
});
