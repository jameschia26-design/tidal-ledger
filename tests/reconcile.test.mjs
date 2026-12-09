import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const { mergeCompanyEdit, docToEdit, RECORD_KEYS } = await load('src/reconcile.ts');

const line = (account = '1000', debit = 10) => ({ account, desc: '', debit, credit: 0 });
const entry = (memo, key) => ({ key, date: '2026-12-01', ref: 'J1', memo, posted: true, lines: [line()] });
const account = (id, desc, type = 'Asset', typeCode = '1') => ({ id, desc, type, typeCode });

test('remote addition and local addition are both kept, remote order first', () => {
  const result = mergeCompanyEdit(
    { accounts: [] },
    { accounts: [account('L', 'Local')] },
    { accounts: [account('R', 'Remote')] },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.edit.accounts.map(a => a.id), ['R', 'L']);
});

test('different fields on the same keyed row merge', () => {
  const result = mergeCompanyEdit(
    { accounts: [account('A', 'Old', 'Asset')] },
    { accounts: [account('A', 'New', 'Asset')] },
    { accounts: [account('A', 'Old', 'Liability')] },
  );
  assert.equal(result.ok, true);
  assert.equal(result.edit.accounts[0].desc, 'New');
  assert.equal(result.edit.accounts[0].type, 'Liability');
});

test('the same field diverging is an edited-both conflict', () => {
  const result = mergeCompanyEdit(
    { accounts: [account('A', 'Old')] },
    { accounts: [account('A', 'Local')] },
    { accounts: [account('A', 'Remote')] },
  );
  assert.equal(result.ok, false);
  assert.deepEqual(result.conflicts, [{ section: 'accounts', id: 'A', field: 'desc', reason: 'edited-both' }]);
});

test('a remote delete against unchanged local rows stays deleted', () => {
  const result = mergeCompanyEdit(
    { accounts: [account('A', 'Old')] },
    { accounts: [account('A', 'Old')] },
    { accounts: [] },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.edit.accounts, []);
});

test('a local delete against a remote edit is a conflict', () => {
  const result = mergeCompanyEdit(
    { accounts: [account('A', 'Old')] },
    { accounts: [] },
    { accounts: [account('A', 'Edited')] },
  );
  assert.equal(result.ok, false);
  assert.equal(result.conflicts[0].section, 'accounts');
  assert.equal(result.conflicts[0].id, 'A');
  assert.equal(result.conflicts[0].reason, 'edited-both');
});

test('duplicate ids on the remote side are refused', () => {
  const result = mergeCompanyEdit(
    { accounts: [] },
    { accounts: [] },
    { accounts: [account('A', 'One'), account('A', 'Two')] },
  );
  assert.equal(result.ok, false);
  assert.equal(result.conflicts[0].reason, 'duplicate-id');
  assert.equal(result.conflicts[0].id, 'A');
});

test('an unkeyed entry edited on both sides is ambiguous', () => {
  const result = mergeCompanyEdit(
    { entries: [entry('base')] },
    { entries: [entry('local')] },
    { entries: [entry('remote')] },
  );
  assert.equal(result.ok, false);
  assert.equal(result.conflicts[0].section, 'entries');
  assert.equal(result.conflicts[0].reason, 'unkeyed-ambiguous');
});

test('unkeyed additions auto-merge in remote then local order', () => {
  const result = mergeCompanyEdit(
    { entries: [] },
    { entries: [entry('local addition')] },
    { entries: [entry('remote addition')] },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.edit.entries.map(e => e.memo), ['remote addition', 'local addition']);
});

test('defaults merge different nested keys and conflict on the same key', () => {
  const base = { defaults: { vendors: { terms: 'Net 30', netDays: '30' } } };
  const merged = mergeCompanyEdit(
    base,
    { defaults: { vendors: { terms: 'Net 15', netDays: '30' } } },
    { defaults: { vendors: { terms: 'Net 30', netDays: '45' } } },
  );
  assert.equal(merged.ok, true);
  assert.equal(merged.edit.defaults.vendors.terms, 'Net 15');
  assert.equal(merged.edit.defaults.vendors.netDays, '45');

  const conflict = mergeCompanyEdit(
    base,
    { defaults: { vendors: { terms: 'Net 15', netDays: '30' } } },
    { defaults: { vendors: { terms: 'Net 60', netDays: '30' } } },
  );
  assert.equal(conflict.ok, false);
  assert.deepEqual(conflict.conflicts, [{
    section: 'defaults', id: 'defaults', field: 'vendors.terms', reason: 'edited-both',
  }]);
});

test('pay checks use the server identity, ignoring leading zeros in the number', () => {
  const check = { checkNo: '0007', date: '2026-12-01', id: 'P1', name: 'Synthetic', gross: 100, net: 80, cash: '1000' };
  const result = mergeCompanyEdit(
    { payChecks: [] },
    { payChecks: [check] },
    { payChecks: [{ ...check, checkNo: '7' }] },
  );
  assert.equal(result.ok, true);
  assert.equal(result.edit.payChecks.length, 1);
  assert.equal(result.edit.payChecks[0].checkNo, '0007');

  const sameNumberNewCheck = { ...check, date: '2026-12-02' };
  const separate = mergeCompanyEdit(
    { payChecks: [] },
    { payChecks: [check] },
    { payChecks: [sameNumberNewCheck] },
  );
  assert.equal(separate.ok, true);
  assert.equal(separate.edit.payChecks.length, 2);
});

test('a records key missing from both sides is kept, not treated as a deletion', () => {
  const invoice = { id: 'I1', customer: 'C1', total: 10 };
  const result = mergeCompanyEdit(
    { records: { 'sales.invoices': [invoice] } },
    { records: {} },
    { records: { 'sales.orders': [] } },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.edit.records['sales.invoices'], [invoice]);
  assert.deepEqual(result.edit.records['sales.orders'], []);
});

test('equality ignores object key order', () => {
  const result = mergeCompanyEdit(
    { accounts: [{ id: 'A', desc: 'Old', type: 'Asset' }] },
    { accounts: [{ type: 'Asset', desc: 'New', id: 'A' }] },
    { accounts: [{ desc: 'New', type: 'Asset', id: 'A' }] },
  );
  assert.equal(result.ok, true);
  assert.equal(result.edit.accounts[0].desc, 'New');
});

test('docToEdit mirrors buildEdit and fills optional lists', () => {
  const edit = docToEdit({
    company: 'Synthetic', accounts: [account('A', 'Cash')], customers: [], vendors: [],
    employees: [], items: [], entries: [entry('one', 'k1')],
  });
  assert.deepEqual(edit.accounts, [{ id: 'A', desc: 'Cash', type: 'Asset', typeCode: '1' }]);
  assert.deepEqual(edit.salesTaxes, []);
  assert.deepEqual(edit.fixedAssets, []);
  assert.deepEqual(edit.records, {});
  assert.deepEqual(edit.entries, [{ ...entry('one', 'k1'), void: undefined }]);
  assert.deepEqual(RECORD_KEYS, [
    'sales.quotes', 'sales.orders', 'sales.invoices', 'sales.receipts',
    'purchase.orders', 'purchase.receipts', 'purchase.bills', 'purchase.payments',
  ]);
});
