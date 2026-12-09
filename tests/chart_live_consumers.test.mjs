import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';

// Guard is run against the worktree, or a pre-change copy via CHART_GUARD_SRC to
// show that it fails before the fix.
const SRC = process.env.CHART_GUARD_SRC ?? '.';
const read = (p) => readFileSync(`${SRC}/${p}`, 'utf8');
// esbuild resolves the test's synthetic entry from tests/, so a relative copy is '../'.
const IMPORT_BASE = SRC.startsWith('/') ? SRC : '..';

async function load() {
  const result = await build({
    stdin: {
      contents: `export * from '${IMPORT_BASE}/src/demo.ts';\nexport { planRun } from '${IMPORT_BASE}/src/modules/fixed-assets.tsx';\nexport { sessionValue, setSessionValue } from '${IMPORT_BASE}/src/session.ts';\n`,
      resolveDir: 'tests', sourcefile: 'chart_live_consumers_test.tsx', loader: 'tsx',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const asset = (patch = {}) => ({
  id: 'FA900', description: 'Synthetic test asset', cls: '', dateAcquired: '2026-01-01',
  cost: 1200, salvage: 0, lifeMonths: 12, method: 'Straight-line',
  assetAccount: '1500', accumDepAccount: '1550', expenseAccount: '6500', accumulated: 0, ...patch,
});

test("depreciation posting reads the open company's chart, not the sample seed", async () => {
  const d = await load();
  assert.equal(d.planRun([asset()], [], '2026-12').posts.length, 1, 'the sample chart posts');

  // An account deleted on the Account List this session must stop the posting.
  d.deleteChartAccount('6500');
  const gone = d.planRun([asset()], [], '2026-12');
  assert.equal(gone.posts.length, 0, 'a deleted expense account must not post');
  assert.match(gone.skipped.join(' '), /account is missing/);

  // An account added on the Account List this session must be usable straight away.
  d.saveChartAccount({ id: '6610', desc: 'Synthetic new depreciation expense', type: 'Expense', typeCode: '' });
  const added = d.planRun([asset({ expenseAccount: '6610' })], [], '2026-12');
  assert.equal(added.posts.length, 1, 'an account added this session must post');
});

test('no module reads the sample chart constant for options or posting', () => {
  const dir = `${SRC}/src/modules`;
  const files = readdirSync(dir).filter(f => f.endsWith('.tsx'));
  const offenders = files
    .map(f => ({ f, src: readFileSync(`${dir}/${f}`, 'utf8') }))
    .filter(({ src }) => /\bACCOUNTS\b/.test(src))
    .map(({ f }) => f);
  assert.deepEqual(offenders, [], 'modules must read liveChart(), not ACCOUNTS');
});

test('no module computes its account list once at module load', () => {
  const dir = `${SRC}/src/modules`;
  const files = readdirSync(dir).filter(f => f.endsWith('.tsx'));
  const offenders = files
    .map(f => ({ f, src: readFileSync(`${dir}/${f}`, 'utf8') }))
    .filter(({ src }) => /^const\s+\w+\s*=\s*(?:liveChart\(|liveAccounts\()/m.test(src))
    .map(({ f }) => f);
  assert.deepEqual(offenders, [], 'account lists must be built at render/use time');
});

test('banking offset pickers invent no accounts outside the open chart', () => {
  const src = read('src/modules/banking.tsx');
  assert.doesNotMatch(src, /Synthetic (?:Office Expense|Bank Charges|Interest Income)/,
    'Write Checks and Reconcile Adjust must read the live chart, not fixture labels');
  assert.match(src, /liveAccounts\(/, 'offset pickers read liveAccounts()');
});

test('defaults and shared UI read the open chart', () => {
  assert.doesNotMatch(read('src/defaults.ts'), /\bACCOUNTS\b/,
    'demoDefaults must build from liveChart() when it is called');
  assert.doesNotMatch(read('src/ui/common.tsx'), /\bACCOUNTS\b/,
    'shared UI must not import the sample chart constant');
});


// Card 272 audit B: Write Checks and every other module must draw account IDs
// from the open company's chart. A sample-chart number in a posting or display
// path reaches a company that has no such account.
test('modules never hardcode a sample-chart account id for posting or display', () => {
  const dir = `${SRC}/src/modules`;
  const files = readdirSync(dir).filter(f => f.endsWith('.tsx') || f.endsWith('.ts'));
  const patterns = [
    [/\baccount:\s*['"][0-9]{4}['"]/, 'posting a fixed account id'],
    [/value="[0-9]{4}[\s—·]/, 'showing a fixed account label'],
    [/useState\(['"][0-9]{4}['"]\)/, 'seeding a form field with a fixed account id'],
    [/\?\?\s*['"][0-9]{4}['"]/, 'falling back to a fixed account id'],
    [/\.id === ['"][0-9]{4}['"]/, 'looking an account up by a sample id'],
  ];
  const offenders = [];
  for (const f of files) {
    const src = readFileSync(`${dir}/${f}`, 'utf8');
    for (const [re, why] of patterns) if (re.test(src)) offenders.push(`${f}: ${why}`);
  }
  assert.deepEqual(offenders, [], 'account ids must come from liveChart()');
});

test('Write Checks refuses to post without a cash account from the chart', () => {
  const src = read('src/modules/banking.tsx');
  assert.doesNotMatch(src, /account:\s*'1000'/, 'the check must post on the picked cash account');
  assert.doesNotMatch(src, /value="1000/, 'the cash account label is not the sample seed');
  assert.match(src, /type === 'Cash'/, 'the picker reads cash accounts from the live chart');
  assert.match(src, /no cash account/i, 'a company with no cash account gets a reason, not a silent post');
});

// Card 272 audit A: changing an account ID must move its opening balance and
// every stored reference in the same save, exactly as chartAccountUses counts them.
test('an account ID change moves the opening balance and every stored reference', async () => {
  const d = await load();
  d.applySeed({
    company: 'Rename Co',
    accounts: [
      { id: '1000', desc: 'Synthetic Cash', type: 'Cash', typeCode: '0', balance: 500 },
      { id: '1100', desc: 'Synthetic Receivable', type: 'Accounts Receivable', typeCode: '' },
      { id: '4000', desc: 'Synthetic Sales', type: 'Income', typeCode: '' },
    ],
    customers: [], vendors: [], entries: [],
  });
  assert.equal(d.OPENING_BALANCES.get('1000'), 500, 'the balance starts on the old id');

  d.setSessionValue('journal.entries', [{
    id: 1, date: '2026-12-02', ref: 'J1', memo: '', posted: true,
    lines: [{ account: '1000', desc: '', debit: 10, credit: 0 }],
  }]);
  d.setSessionValue('memorized', [{
    id: 'M1', name: 'Synthetic template', kind: 'journal', frequency: 'monthly', nextDate: '2027-01-01',
    body: { lines: [{ account: '1000', desc: '', debit: 1, credit: 0 }] },
  }]);
  d.setSessionValue('company.defaults', {
    vendors: { terms: '', netDays: '', discDays: '', discPct: '', creditLimit: '', expenseAccount: '1000 · Synthetic Cash', discountAccount: '', purchaseDiscExpense: false, ageBy: '', aging: ['', '', ''], custom: { labels: [], enabled: [] }, type1099: { 1000: 'MISC' } },
    employees: { payMethod: '', payFrequency: '' },
    items: { allowDuplicateSku: false, allowDuplicatePart: false, defaultClass: '', includeOpenPOs: false, invoiceWarning: '', orderWarning: '', autoDropShip: false, autoNonDropShip: false, gl: {}, freightAccount: '1000 · Synthetic Cash', taxTypes: [], shipMethods: [], custom: { labels: [], enabled: [] }, priceLevels: [] },
    jobs: { custom: { labels: [], enabled: [] } },
    statements: { printActivity: false, balanceAtLeast: '', invoiceDaysPastDue: '', negativeBalances: '', zeroBalances: '', statementType: '', printCompany: false, dunning: [], dunningDays: [] },
    gl: { roundingAccount: '1000 · Synthetic Cash', segments: [] },
    customers: { glSales: '1000 · Synthetic Cash', glDiscount: '', fcAccount: '1000 · Synthetic Cash' },
  });
  d.setSessionValue('fixedAssets', [{
    id: 'FA900', description: 'Synthetic asset', cls: '', dateAcquired: '2026-01-01',
    cost: 1, salvage: 0, lifeMonths: 1, method: 'Straight-line',
    assetAccount: '1000', accumDepAccount: '1100', expenseAccount: '4000', accumulated: 0,
  }]);
  d.setTaxRecords([], [{ id: 'TA900', name: 'Synthetic Tax', rate: 1, account: '1000' }]);
  d.setSessionValue('payrollTaxes', [{ id: 'CPF', name: 'CPF', kind: 'cpf', rate: 0, wageLimit: 0, minAmount: 0, maxAmount: 0, paidBy: 'Both', liabilityAccount: '1000', expenseAccount: '4000' }]);
  d.setSessionValue('payChecks', [{ date: '2026-12-05', id: 'E001', name: 'Synthetic Employee', gross: 1, net: 1, cash: '1000', taxes: [{ id: 'CPF', name: 'CPF', employee: 0, employer: 0, liability: '1000', expense: '4000' }] }]);
  d.setSessionValue('bank.rows', [{ date: '2026-12-05', ref: '1', desc: 'Synthetic row', payment: 1, deposit: 0, cleared: true, account: '1000' }]);

  // The dialog saves the new ID and says which account it replaced.
  d.saveChartAccount({ id: '1010', desc: 'Renamed Cash', type: 'Cash', typeCode: '0' }, '1000');

  assert.ok(!d.liveChart().some(a => a.id === '1000'), 'the old id must not linger');
  assert.equal(d.liveChart().find(a => a.id === '1010')?.desc, 'Renamed Cash');
  assert.equal(d.OPENING_BALANCES.get('1010'), 500, 'the opening balance must move immediately');
  assert.ok(!d.OPENING_BALANCES.has('1000'), 'no balance may stay on the old id');
  assert.equal(d.chartAccountsForSave().find(a => a.id === '1010')?.balance, 500, 'the save must carry the balance');

  const uses = d.chartAccountUses('1010', []).map(u => u.where);
  for (const where of ['opening balances', 'memorized journal templates', 'customer defaults', 'vendor defaults',
    'item defaults', 'GL defaults', 'fixed assets', 'sales tax agencies', 'payroll taxes', 'pay checks', 'bank register']) {
    assert.ok(uses.includes(where), `the rename must move ${where}, got ${uses.join(', ')}`);
  }
  // Journal lines read from the session mirror: pass the same list chartAccountUses sees.
  const journal = d.sessionValue('journal.entries', []);
  assert.ok(d.chartAccountUses('1010', journal).some(u => u.where === 'journal lines'), 'the journal line must point at the new id');
  assert.deepEqual(d.chartAccountUses('1000', journal), [], 'nothing may still reference the old id');

  const defaults = d.sessionValue('company.defaults', {});
  assert.equal(defaults.vendors.expenseAccount, '1010 · Synthetic Cash', 'a display value keeps its description');
  assert.equal(defaults.gl.roundingAccount, '1010 · Synthetic Cash');
  assert.equal(defaults.customers.glSales, '1010 · Synthetic Cash');
  assert.equal(defaults.customers.fcAccount, '1010 · Synthetic Cash');
  assert.equal(defaults.items.freightAccount, '1010 · Synthetic Cash');
  assert.equal(defaults.vendors.type1099[1010], 'MISC', 'a 1099 setting keyed by account id moves too');
  assert.equal(d.sessionValue('payChecks', [])[0].cash, '1010');
  assert.equal(d.sessionValue('bank.rows', [])[0].account, '1010');
});
