import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 274: an autosave sends only the sections that differ from what the server
// already holds. The shipped diff/advance helpers are tested here, not a copy.
async function load(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const { diffEdit, advanceBaseline } = await load('src/reconcile.ts');

const line = (account = '1000', debit = 10) => ({ account, desc: '', debit, credit: 0 });
const entry = (key, memo) => ({ key, date: '2026-12-01', ref: 'J1', memo, posted: true, void: false, lines: [line()] });
const unkeyedEntry = memo => ({ key: '', date: '2026-12-01', ref: '', memo, posted: true, lines: [line()] });
const account = (id, desc) => ({ id, desc, type: 'Asset', typeCode: '1' });
const employee = (id, name) => ({ id, name, payMethod: 'Hourly', frequency: '', rate: 0 });

function full(rev = 5) {
  return {
    rev,
    accounts: [account('1000', 'Cash'), account('2000', 'Revenue')],
    employees: [employee('E1', 'One')],
    customers: [{ id: 'C1', name: 'Customer', phone: '', balance: 0 }],
    entries: [entry('k1', 'first'), entry('k2', 'second')],
    records: { 'sales.invoices': [{ id: 'INV1', total: 10 }], 'purchase.bills': [{ id: 'B1', total: 5 }] },
  };
}

const keys = edit => Object.keys(edit).sort();

test('only the section that changed is sent', () => {
  const base = full();
  const local = full();
  local.accounts[0].desc = 'Cash (edited)';
  const sent = diffEdit(base, local);
  assert.deepEqual(keys(sent), ['accounts', 'rev']);
  assert.equal(sent.accounts[0].desc, 'Cash (edited)');
  assert.equal(sent.entries, undefined);
  assert.equal(sent.customers, undefined);
});

test('an unchanged save sends only the revision', () => {
  const sent = diffEdit(full(4), full(5));
  assert.deepEqual(keys(sent), ['rev']);
  assert.equal(sent.rev, 5);
});

test('records lists travel per key, unchanged lists are omitted', () => {
  const base = full();
  const local = full();
  local.records['sales.invoices'][0].total = 11;
  local.records['purchase.bills'] = [{ id: 'B1', total: 5 }, { id: 'B2', total: 6 }];
  const sent = diffEdit(base, local);
  assert.deepEqual(keys(sent), ['records', 'rev']);
  assert.deepEqual(Object.keys(sent.records).sort(), ['purchase.bills', 'sales.invoices']);
});

test('a records list the baseline never had is sent whole', () => {
  const base = full();
  const local = full();
  local.records['sales.quotes'] = [{ id: 'Q1' }];
  const sent = diffEdit(base, local);
  assert.deepEqual(Object.keys(sent.records), ['sales.quotes']);
});

test('no baseline falls back to the whole edit', () => {
  const local = full();
  assert.deepEqual(diffEdit(null, local), local);
  assert.deepEqual(diffEdit(undefined, local), local);
});

test('a failed save advances nothing, so the next request sends the same section', () => {
  const base = full();
  const local = full();
  local.accounts[1].desc = 'Revenue (edited)';
  const first = diffEdit(base, local);
  // Failure path: the caller never advances, so the same diff is produced again.
  const retry = diffEdit(base, local);
  assert.deepEqual(retry, first);
  assert.deepEqual(keys(retry), ['accounts', 'rev']);
});

test('an edit made while a save was in flight is sent next time', () => {
  const base = full();
  const inFlight = full();
  inFlight.accounts[0].desc = 'Cash (edited)';
  const sent = diffEdit(base, inFlight);
  const advanced = advanceBaseline(base, sent);
  // The user keeps typing while the request is out: accounts is now the sent
  // value, employees is new.
  const later = full();
  later.accounts[0].desc = 'Cash (edited)';
  later.employees[0].name = 'One (edited)';
  const next = diffEdit(advanced, later);
  assert.deepEqual(keys(next), ['employees', 'rev']);
  assert.equal(next.employees[0].name, 'One (edited)');
});

test('advancing with a patch leaves the baseline equal to what the screen holds', () => {
  const base = full();
  const local = full();
  local.entries[1].memo = 'second (edited)';
  local.entries.push(entry('k3', 'third'));
  const sent = diffEdit(base, local);
  assert.deepEqual(sent.entryPatch, { upsert: [local.entries[1], local.entries[2]], delete: [] });
  assert.equal(sent.entries, undefined);
  const advanced = advanceBaseline(base, sent);
  assert.deepEqual(diffEdit(advanced, local), { rev: local.rev });
});

test('only keyed entries changed: the patch names them, full list is not sent', () => {
  const base = full();
  const local = full();
  local.entries[0].memo = 'first (edited)';
  const sent = diffEdit(base, local);
  assert.deepEqual(Object.keys(sent.entryPatch).sort(), ['delete', 'upsert']);
  assert.deepEqual(sent.entryPatch.upsert.map(e => e.key), ['k1']);
  assert.deepEqual(sent.entryPatch.delete, []);
  assert.equal(sent.entries, undefined);
});

test('a removed keyed entry becomes a patch delete', () => {
  const base = full();
  const local = full();
  local.entries = [local.entries[1]];
  const sent = diffEdit(base, local);
  assert.deepEqual(sent.entryPatch, { upsert: [], delete: ['k1'] });
  assert.equal(sent.entries, undefined);
});

test('an upsert and a delete travel in one patch', () => {
  const base = full();
  const local = full();
  local.entries = [local.entries[0], local.entries[1], entry('k4', 'fourth')];
  local.entries[0].memo = 'first (edited)';
  const sent = diffEdit(base, local);
  assert.deepEqual(sent.entryPatch.upsert.map(e => e.key), ['k1', 'k4']);
  // Deletes only name entries the baseline had and the screen no longer holds.
  const gone = full();
  gone.entries = [gone.entries[0]];
  gone.entries[0].memo = 'first (edited)';
  assert.deepEqual(diffEdit(base, gone).entryPatch, { upsert: [gone.entries[0]], delete: ['k2'] });
});

test('an unkeyed browser-made row falls back to the full entries list', () => {
  const base = full();
  const local = full();
  local.entries[1].memo = 'second (edited)';
  local.entries.push(unkeyedEntry('manual row'));
  const sent = diffEdit(base, local);
  assert.equal(sent.entryPatch, undefined);
  assert.deepEqual(sent.entries, local.entries);
});

test('a keyed row added on screen travels as an upsert-only patch', () => {
  const base = full();
  const local = full();
  const added = entry('ui-added', 'added on screen');
  local.entries.push(added);
  const sent = diffEdit(base, local);
  assert.equal(sent.entries, undefined);
  assert.deepEqual(sent.entryPatch, { upsert: [added], delete: [] });
  // The saved baseline keeps the same key, so a retry or merge matches the row.
  assert.equal(advanceBaseline(base, sent).entries.at(-1).key, 'ui-added');
});

test('a reordered journal falls back to the full entries list', () => {
  const base = full();
  const local = full();
  local.entries = [local.entries[1], local.entries[0]];
  const sent = diffEdit(base, local);
  assert.equal(sent.entryPatch, undefined);
  assert.deepEqual(sent.entries, local.entries);
});

test('a one-entry edit on 20k entries stays far below 50 KB', () => {
  const entries = Array.from({ length: 20000 }, (_, i) => entry(`k${i + 1}`, `entry ${i + 1}`));
  const base = { ...full(), entries };
  const local = { ...full(), entries: entries.map(e => ({ ...e })) };
  local.entries[9999].memo = 'edited';
  const sent = diffEdit(base, local);
  assert.equal(sent.entries, undefined);
  assert.deepEqual(sent.entryPatch.upsert.map(e => e.key), ['k10000']);
  assert.deepEqual(sent.entryPatch.delete, []);
  assert.ok(JSON.stringify(sent).length < 50 * 1024, `payload is ${JSON.stringify(sent).length} bytes`);
});
