import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

/** One bundle, so demo.ts and the session store are the same module instance the
 *  screens use. A rename that only edits a module fixture then shows up as a miss. */
async function load() {
  const result = await build({ stdin: { contents: "export * as demo from './src/demo.ts';\nexport * as session from './src/session.ts';\n", resolveDir: process.cwd(), loader: 'js' },
    bundle: true, platform: 'node', format: 'cjs', write: false, define: { 'process.env.NODE_ENV': '"production"' } });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const journalRow = (ref) => ({ id: 7, date: '2026-12-05', ref, memo: 'manual row', posted: true, lines: [{ account: '1000', desc: 'x', debit: 1, credit: 0 }] });

// D3: a manual journal row that names a party, item, employee or job is a reference,
// so Delete must refuse even though no document carries the ID.
test('a manual journal row blocks deleting the customer, vendor, item, employee or job it names', async () => {
  const { demo, session } = await load();
  for (const [kind, id] of [['customer', 'C001'], ['vendor', 'V001'], ['item', 'I001'], ['employee', 'E001'], ['job', 'J001']]) {
    session.setSessionValue('journal.entries', [journalRow(id)]);
    const uses = demo.referencesTo(kind, id);
    assert.ok(uses.some(u => u.where === 'journal entries' && u.count === 1), `${kind} ${id}: ${JSON.stringify(uses)}`);
  }
});

// D2: the payroll tax report reads its rows by employee ID, so a rename must move them.
test('renaming an employee moves its payroll tax rows', async () => {
  const { demo } = await load();
  demo.renameReferences('employee', 'E001', 'E901');
  const rows = demo.PAYROLL_TAX_ROWS;
  assert.ok(rows.some(r => r.id === 'E901'), JSON.stringify(rows));
  assert.equal(rows.some(r => r.id === 'E001'), false, JSON.stringify(rows));
});

// D1: the save snapshot writes the session copies, so a PO rename must reach them.
test('renaming a purchase order rewrites the session copies the save snapshot writes', async () => {
  const { demo, session } = await load();
  session.setSessionValue('purchase.orders', structuredClone(demo.PURCHASE_ORDERS));
  session.setSessionValue('purchase.bills', [...structuredClone(demo.VENDOR_BILLS), { id: 'BILL-X', vendor: 'V001', invoiceNo: 'x', date: '2026-12-05', amount: 1, po: 'PO002', lines: [] }]);
  session.setSessionValue('purchase.receipts', structuredClone(demo.GOODS_RECEIPTS));
  demo.renameReferences('po', 'PO002', 'PO902');
  const pos = session.sessionValue('purchase.orders', []);
  const bills = session.sessionValue('purchase.bills', []);
  const grs = session.sessionValue('purchase.receipts', []);
  assert.deepEqual(pos.map(p => p.id), ['PO001', 'PO902']);
  assert.equal(bills.find(b => b.id === 'BILL-X').po, 'PO902', JSON.stringify(bills));
  assert.equal(grs.find(g => g.id === 'GR001').po, 'PO902', JSON.stringify(grs));
});

test('renaming a goods receipt rewrites the session copy the save snapshot writes', async () => {
  const { demo, session } = await load();
  session.setSessionValue('purchase.receipts', structuredClone(demo.GOODS_RECEIPTS));
  demo.renameReferences('receipt', 'GR001', 'GR901');
  const grs = session.sessionValue('purchase.receipts', []);
  assert.deepEqual(grs.map(g => g.id), ['GR901']);
});

// D1: journal rows live in app state; a PO or receipt number in a ref must follow.
test('renaming a PO hands the old number to the journal so its refs follow', async () => {
  const { demo } = await load();
  let moved = null;
  demo.onJournalRefRename((from, to) => { moved = [from, to]; });
  demo.renameReferences('po', 'PO002', 'PO902');
  assert.deepEqual(moved, ['PO002', 'PO902']);
});
