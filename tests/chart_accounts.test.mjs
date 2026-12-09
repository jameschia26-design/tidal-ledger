import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// Card 272: chart edits must reach the company save. Bundle the demo and the
// session store together so a test can seed the memorized templates the
// account-use check reads.
async function load() {
  const result = await build({
    stdin: {
      contents: "export * from '../src/demo.ts';\nexport { setSessionValue } from '../src/session.ts';\n",
      resolveDir: 'tests', sourcefile: 'chart_accounts_test.ts', loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false,
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const line = (account, debit = 1) => ({ account, desc: '', debit, credit: 0 });
const entry = (id, ...lines) => ({ id, date: '2026-12-01', ref: `J${id}`, memo: '', posted: true, lines });

test('chartAccountUses counts every journal line on the account and nothing for an unused one', async () => {
  const d = await load();
  const entries = [entry(1, line('1000'), line('1000', 2)), entry(2, line('5000'))];
  // 1000 is also the sample company's pay-check cash account, so that use is real.
  assert.deepEqual(d.chartAccountUses('1000', entries).find(u => u.where === 'journal lines'), { where: 'journal lines', count: 2 });
  assert.equal(d.chartAccountUses('1000', entries).find(u => u.where === 'pay checks').count, 2);
  assert.deepEqual(d.chartAccountUses('9999', entries), []);
});

test('chartAccountUses counts memorized journal templates that name the account', async () => {
  const d = await load();
  d.setSessionValue('memorized', [
    { id: 'M1', name: 'Synthetic journal', kind: 'journal', frequency: 'monthly', nextDate: '2027-01-01', body: { lines: [line('1010')] } },
    { id: 'M2', name: 'Synthetic invoice', kind: 'invoice', frequency: 'monthly', nextDate: '2027-01-01', body: { lines: [{ account: '1010' }] } },
  ]);
  assert.deepEqual(d.chartAccountUses('1010', []), [{ where: 'memorized journal templates', count: 1 }]);
});

test('a session save is visible in the live chart and replaces the stored row', async () => {
  const d = await load();
  const before = d.liveChart().find(a => a.id === '1000');
  d.saveChartAccount({ id: '1000', desc: 'Synthetic cash renamed', type: 'Cash', typeCode: '' });
  const after = d.liveChart().find(a => a.id === '1000');
  assert.equal(before.desc, 'Synthetic Cash');
  assert.equal(after.desc, 'Synthetic cash renamed');
  assert.equal(d.liveChart().filter(a => a.id === '1000').length, 1);
});

test('deleting a stored account hides it, and saving the id again brings it back', async () => {
  const d = await load();
  assert.ok(d.liveChart().some(a => a.id === '1000'));
  d.deleteChartAccount('1000');
  assert.ok(!d.liveChart().some(a => a.id === '1000'), 'a stored account delete must not leave the base row');
  d.saveChartAccount({ id: '1000', desc: 'Cash again', type: 'Cash', typeCode: '' });
  const back = d.liveChart().filter(a => a.id === '1000');
  assert.equal(back.length, 1);
  assert.equal(back[0].desc, 'Cash again');
});

test('an ID change saves the new id and removes the old one', async () => {
  const d = await load();
  d.saveChartAccount({ id: '1011', desc: 'Synthetic renamed cash', type: 'Cash', typeCode: '' });
  d.deleteChartAccount('1000');
  const chart = d.liveChart();
  assert.ok(!chart.some(a => a.id === '1000'), 'the old id must not linger');
  assert.equal(chart.filter(a => a.id === '1011').length, 1);
});

test('resetting session edits restores the stored chart', async () => {
  const d = await load();
  d.deleteChartAccount('1000');
  d.saveChartAccount({ id: '1012', desc: 'Synthetic extra', type: 'Cash', typeCode: '' });
  d.resetChartEdits();
  assert.ok(d.liveChart().some(a => a.id === '1000'));
  assert.ok(!d.liveChart().some(a => a.id === '1012'));
});

// Card 272 audit: the save mapping must carry every field the Maintain Chart
// dialog edits, and a reopen must restore them. The dialog edits id, description,
// type, typeCode and inactive; opening balance comes from the company's list.
test('every account field survives save, reopen and a later edit', async () => {
  const d = await load();
  // A journal row moves the list balance to a balance forward; saving that adjusted
  // figure instead of the list balance would subtract the same row again on reopen.
  const entries = [{ key: 'e1', date: '2026-12-01', ref: 'J1', memo: '', posted: true, lines: [{ account: '1000', desc: '', debit: 3.45, credit: 0 }] }];
  d.applySeed({
    company: 'Fields Co',
    accounts: [{ id: '1000', desc: 'Synthetic Cash', type: 'Cash', typeCode: '0', inactive: true, balance: 123.45 }],
    customers: [], vendors: [], entries,
  });
  const loaded = d.liveChart().find(a => a.id === '1000');
  assert.equal(loaded.inactive, true, 'an inactive flag must load with the account');
  assert.equal(loaded.balance, 123.45, 'an opening balance must load with the account');
  assert.equal(d.OPENING_BALANCES.get('1000'), 120, 'the balance forward is the list balance less the journal');

  // The dialog does not carry the opening balance, so saving must preserve it.
  d.saveChartAccount({ id: '1000', desc: 'Cash renamed', type: 'Cash', typeCode: '0', inactive: true });
  const saved = d.chartAccountsForSave().find(a => a.id === '1000');
  assert.equal(saved.desc, 'Cash renamed');
  assert.equal(saved.inactive, true, 'the save mapping must send the inactive flag');
  assert.equal(saved.balance, 123.45, 'the save mapping must send the opening balance');

  d.applySeed({ company: 'Fields Co', accounts: [saved], customers: [], vendors: [], entries });
  const back = d.liveChart().find(a => a.id === '1000');
  assert.equal(back.desc, 'Cash renamed');
  assert.equal(back.inactive, true, 'the flag must survive the reopen');
  assert.equal(back.balance, 123.45, 'the opening balance must survive the reopen');
  assert.equal(d.OPENING_BALANCES.get('1000'), 120, 'reopening must not subtract the journal row twice');
});

test('delete guard refuses every stored reference, not only journal lines', async () => {
  const d = await load();
  d.setSessionValue('company.defaults', {
    customers: { glSales: '1100 · Synthetic Receivable', glDiscount: '1101 · Synthetic Discount', fcAccount: '1102 · Synthetic Finance' },
    vendors: { expenseAccount: '5000', discountAccount: '5001' },
    items: { gl: { Stock: { sales: '4000', inventory: '1200', cogs: '5000' } }, freightAccount: '5100' },
    gl: { roundingAccount: '3100' },
  });
  d.setSessionValue('fixedAssets', [{
    id: 'FA001', description: 'Synthetic Van', cls: 'Vehicle', dateAcquired: '2026-01-01',
    cost: 1, salvage: 0, lifeMonths: 1, method: 'Straight-line',
    assetAccount: '1500', accumDepAccount: '1550', expenseAccount: '6500', accumulated: 0,
  }]);
  d.setSessionValue('payrollTaxes', [{ id: 'CPF', name: 'CPF', kind: 'cpf', rate: 0, wageLimit: 0, minAmount: 0, maxAmount: 0, paidBy: 'Both', liabilityAccount: '2250', expenseAccount: '7010' }]);
  d.setSessionValue('payChecks', [{ date: '2026-12-05', id: 'E001', name: 'Synthetic Employee', gross: 1, net: 1, cash: '1000', taxes: [{ id: 'CPF', name: 'CPF', employee: 0, employer: 0, liability: '2250', expense: '7010' }] }]);
  d.setSessionValue('bank.rows', [{ date: '2026-12-05', ref: '1', desc: 'Synthetic row', payment: 1, deposit: 0, cleared: true, account: '1000' }]);
  d.setTaxRecords([], [{ id: 'TA001', name: 'Synthetic Tax', rate: 1, account: '2200' }]);

  const where = id => d.chartAccountUses(id, []).map(u => u.where);
  for (const [id, place] of [
    ['1100', 'customer defaults'], ['1101', 'customer defaults'], ['1102', 'customer defaults'],
    ['5000', 'vendor defaults'], ['5001', 'vendor defaults'],
    ['4000', 'item defaults'], ['1200', 'item defaults'], ['5100', 'item defaults'],
    ['3100', 'GL defaults'],
    ['1500', 'fixed assets'], ['1550', 'fixed assets'], ['6500', 'fixed assets'],
    ['2200', 'sales tax agencies'],
    ['2250', 'payroll taxes'], ['7010', 'payroll taxes'],
    ['1000', 'pay checks'], ['1000', 'bank register'],
  ]) assert.ok(where(id).includes(place), `account ${id} must be refused because of ${place}, got ${where(id).join(', ')}`);
});

test('posting reads the live chart, not the module chart loaded at startup', async () => {
  const d = await load();
  d.applySeed({
    company: 'Posting Co',
    accounts: [
      { id: '1000', desc: 'Synthetic Cash', type: 'Cash', typeCode: '' },
      { id: '1100', desc: 'Synthetic Receivable', type: 'Accounts Receivable', typeCode: '' },
    ],
    customers: [], vendors: [], entries: [],
  });
  const receipt = { id: 'R001', customer: 'C001', invoice: 'INV001', date: '2026-12-05', amount: 10 };
  assert.ok('entry' in d.documentEntry('receipt', receipt, '1000'));

  d.deleteChartAccount('1000');
  const deleted = d.documentEntry('receipt', receipt, '1000');
  assert.ok('reason' in deleted, 'a cash account deleted from the live chart must not post');

  d.saveChartAccount({ id: '1100', desc: 'Synthetic Receivable', type: 'Accounts Receivable', typeCode: '', inactive: true });
  const inactive = d.documentEntry('receipt', { ...receipt, id: 'R002' }, '');
  assert.ok('reason' in inactive, 'an inactive A/R account must not post');
});

// The Account List Refresh button has no unit seam; guard the exact regression:
// reopening the list must keep the chart overlay this company already saved, not
// clear it back to the accounts the company was first opened with.
test('Account List Refresh does not discard the saved chart overlay', () => {
  const source = readFileSync(new URL('../src/modules/gl.tsx', import.meta.url), 'utf8');
  const body = /function refresh\(\) \{([^}]*)\}/.exec(source)?.[1] ?? '';
  assert.ok(body, 'ChartList refresh should be found');
  assert.ok(!body.includes('resetChartEdits'), 'Refresh must not clear the saved chart overlay');
});
