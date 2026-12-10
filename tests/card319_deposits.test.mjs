import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 319: Select for Deposit listed the module fixture's receipts, so a receipt
// saved with the company never appeared, and deposit tickets lived only in
// useState. These checks run the same helpers the screen uses.
// One bundle so demo, the session store and the merge keys share one store instance.
async function load() {
  const result = await build({
    stdin: {
      contents: `import * as demo from './src/demo.ts';\nimport * as session from './src/session.ts';\nimport * as reconcile from './src/reconcile.ts';\nexport { demo, session, reconcile };`,
      resolveDir: process.cwd(), loader: 'tsx',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const { demo, session, reconcile } = await load();
const { RECORD_KEYS } = reconcile;

const R1 = { id: 'R001', customer: 'C001', invoice: 'INV001', date: '2026-12-05', amount: 0.1 };
const R2 = { id: 'R002', customer: 'C001', invoice: 'INV002', date: '2026-12-05', amount: 0.2 };

function deposit(id, ids, total) {
  return { id, date: '2026-12-05', account: '1000', receipts: ids, total, memo: 'Synthetic deposit ticket' };
}

test('deposits travel in the saved records document like inventory adjustments', () => {
  assert.ok(session.PERSISTED_KEYS.includes('bank.deposits'), 'the company snapshot must carry deposit tickets');
  assert.ok(RECORD_KEYS.includes('bank.deposits'), 'a records save must merge deposit tickets');
  const saved = demo.setSavedDeposits([deposit('103', ['R001'], 0.1)]);
  assert.equal(saved, undefined);
  assert.deepEqual(session.sessionSnapshot()['bank.deposits'], [deposit('103', ['R001'], 0.1)],
    'a saved ticket is in the snapshot the autosave uploads');
  const roundTrip = JSON.parse(JSON.stringify(session.sessionSnapshot()));
  demo.setSavedDeposits([]);
  demo.setSavedDeposits(roundTrip['bank.deposits']);
  assert.deepEqual(demo.savedDeposits(), [deposit('103', ['R001'], 0.1)], 'the ticket survives reload');
});

test('a receipt saved with the company is offered, and its amounts stay whole cents', () => {
  demo.setSavedDeposits([]);
  // What Receive Money wrote for a saved company (sales.receipts in the session store).
  session.setSessionValue('sales.receipts', [R1, R2]);
  const receipts = demo.savedReceipts();
  assert.deepEqual(receipts.map(r => r.id), ['R001', 'R002'], 'Select for Deposit reads the saved receipts, not the sample fixture');
  assert.deepEqual(demo.openDepositReceipts(receipts, []).map(r => r.id), ['R001', 'R002']);

  const built = demo.depositLinesFor(receipts, ['R001', 'R002']);
  assert.deepEqual(built.lines, [{ receipt: 'R001', amount: 0.1 }, { receipt: 'R002', amount: 0.2 }]);
  assert.equal(built.total, 0.3, '0.1 + 0.2 is exactly 0.3, not binary residue');
  assert.equal(demo.depositProblem(deposit('103', ['R001', 'R002'], 0.3), receipts, []), '',
    'the exact-cent total equals the receipts it covers');
});

test('a covered receipt is not offered again, and a second ticket is refused', () => {
  const receipts = [R1, R2];
  const first = deposit('103', ['R001'], 0.1);
  assert.deepEqual(demo.openDepositReceipts(receipts, [first]).map(r => r.id), ['R002']);
  const why = demo.depositProblem(deposit('104', ['R001'], 0.1), receipts, [first]);
  assert.match(why, /R001 is already on deposit 103/, 'the second ticket says which one already covers it');
  assert.match(why, /nothing was saved/);
});

test('two tabs covering the same receipt: the second save is refused', () => {
  const receipts = [R1];
  // Tab A saved first; tab B still holds what it loaded, so it must be told at save time.
  const stored = [deposit('103', ['R001'], 0.1)];
  const why = demo.depositProblem(deposit('104', ['R001'], 0.1), receipts, stored);
  assert.match(why, /already on deposit 103/);
  assert.equal(demo.depositProblem(deposit('103', ['R001'], 0.1), receipts, stored), '',
    're-saving the same ticket is not a conflict with itself');
});

test('a total that is not the exact cents of its receipts is refused', () => {
  const receipts = [R1, R2];
  const why = demo.depositProblem(deposit('103', ['R001', 'R002'], 0.31), receipts, []);
  assert.match(why, /does not equal its receipts 0\.30/);
  assert.equal(demo.depositProblem(deposit('103', ['R001', 'R002'], 0.30000000000000004), receipts, []), '',
    'float residue that rounds to the same cent is not a false refusal');
});

test('a stored ticket naming a deleted receipt does not crash the screen', () => {
  const receipts = [R1];
  const stale = deposit('103', ['R001', 'R999'], 0.1);
  assert.deepEqual(demo.openDepositReceipts(receipts, [stale]), []);
  assert.match(demo.depositProblem(deposit('104', ['R998'], 0.1), receipts, []), /R998 is no longer in this company/);
  assert.equal(demo.depositSlipCsv([stale]).split('\n')[1].includes('R999'), true, 'the stored ticket still exports');
});

test('a chart account rename moves the deposit ticket, and the old account is not stuck', () => {
  demo.resetChartEdits();
  demo.setSavedDeposits([deposit('103', ['R001'], 0.1)]);
  assert.deepEqual(demo.chartAccountUses('1000', []).find(u => u.where === 'deposit tickets'), { where: 'deposit tickets', count: 1 });
  demo.saveChartAccount({ id: '1010', desc: 'Renamed Cash', type: 'Cash' }, '1000');
  assert.equal(demo.savedDeposits()[0].account, '1010', 'the ticket follows the account to its new number');
  assert.equal(demo.chartAccountUses('1000', []).find(u => u.where === 'deposit tickets'), undefined);
  demo.resetChartEdits();
  demo.setSavedDeposits([]);
});
