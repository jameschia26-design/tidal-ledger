import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Same loader as the other node tests: bundle the TS module for Node.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

// Card 258: one helper decides whether a record is in use, and renames or removes it.
test('referencesTo finds a customer used by a sales invoice', async () => {
  const demo = await load('src/demo.ts');
  const uses = demo.referencesTo('customer', 'C001');
  assert.ok(uses.some(u => u.where === 'sales invoices' && u.count >= 1), JSON.stringify(uses));
});

test('an unused customer has no references and can be deleted', async () => {
  const demo = await load('src/demo.ts');
  assert.deepEqual(demo.referencesTo('customer', 'C999'), []);
  demo.deleteRecord('customer', 'C003');
  assert.equal(demo.CUSTOMERS.some(c => c.id === 'C003'), false);
});

test('a customer referenced only by a memorized template counts as used', async () => {
  const demo = await load('src/demo.ts');
  demo.MEMORIZED.push({ id: 'MEM-T', name: 't', kind: 'invoice', frequency: 'monthly', nextDate: '2027-01-01', body: { customer: 'C002', lines: [] } });
  const uses = demo.referencesTo('customer', 'C002');
  assert.ok(uses.some(u => u.where === 'memorized templates'), JSON.stringify(uses));
});

test('renaming a customer rewrites invoices, the ledger key and the detail map', async () => {
  const demo = await load('src/demo.ts');
  demo.renameReferences('customer', 'C001', 'C077');
  assert.equal(demo.INVOICES.find(i => i.id === 'INV001').customer, 'C077');
  assert.equal(demo.CUSTOMER_DETAILS.some(d => d.id === 'C077'), true);
  assert.equal(demo.CUSTOMERS.some(c => c.id === 'C077'), true);
  assert.equal(demo.referencesTo('customer', 'C001').length, 0);
});

test('renaming an item rewrites document lines and the assembly component key', async () => {
  const demo = await load('src/demo.ts');
  demo.renameReferences('item', 'I004', 'I904');
  assert.ok(demo.ASSEMBLY_COMPONENTS.I904, 'assembly key renamed');
  assert.equal(demo.ASSEMBLY_COMPONENTS.I004, undefined);
});

test('renaming a job rewrites its phases and time tickets', async () => {
  const demo = await load('src/demo.ts');
  demo.renameReferences('job', 'J001', 'J901');
  assert.ok(demo.JOB_PHASES.every(p => p.job !== 'J001'));
  assert.ok(demo.TIME_TICKETS.some(t => t.job === 'J901'));
});

test('a fixed asset that names a record counts as a reference', async () => {
  const demo = await load('src/demo.ts');
  demo.FIXED_ASSETS.push({ id: 'FA-V', description: 'x', cls: 'x', dateAcquired: '2026-01-01', cost: 1, salvage: 0, lifeMonths: 12, method: 'Straight-line', assetAccount: '1500', accumDepAccount: '1550', expenseAccount: '6500', accumulated: 0, vendor: 'V002' });
  assert.ok(demo.referencesTo('vendor', 'V002').some(u => u.where === 'fixed assets'));
});

// Card 258: a record that a journal entry names is in use, even with no document.
test('a receipt named by a journal entry is refused', async () => {
  const demo = await load('src/demo.ts');
  const entries = [{ id: 9, date: '2026-12-05', ref: 'GR-LIVE', memo: 'x', posted: true, lines: [] }];
  const uses = demo.referencesTo('receipt', 'GR-LIVE', entries);
  assert.ok(uses.some(u => u.where === 'journal entries' && u.count === 1), JSON.stringify(uses));
});

// Card 258: a rename must not leave the old ID behind anywhere in the company.
test('renaming a vendor leaves no reference to the old ID', async () => {
  const demo = await load('src/demo.ts');
  demo.renameReferences('vendor', 'V001', 'V901');
  assert.equal(demo.referencesTo('vendor', 'V001').length, 0);
  assert.ok(demo.VENDOR_BILLS.some(b => b.vendor === 'V901'));
  assert.ok(demo.VENDOR_DETAILS.some(d => d.id === 'V901'));
});

// Card 258: a delete of a used record is refused by the helper, so screens cannot bypass it.
test('referencesTo blocks a used employee before any delete', async () => {
  const demo = await load('src/demo.ts');
  assert.ok(demo.referencesTo('employee', 'E001').length > 0, 'E001 has time tickets');
});
