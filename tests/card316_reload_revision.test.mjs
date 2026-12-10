import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 316 follow-up, defects D4/D5.
// D4: a reload replaced every item's stored on-hand with the seed's 0, so the
// Item List and Adjust pane showed 0 after the server had stored 5.
// D5: opening a screen that only displays data bumped the company revision
// because the mount effect re-published the list it had just read. A no-op save
// reached the server and moved the revision without an edit.

const stub = new Proxy({}, { get: () => stub });

async function load(entry, stubImports = false) {
  const result = await build({
    stdin: { contents: `export * from './${entry}';`, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: stubImports ? [{
      name: 'stub-page-deps',
      setup(b) {
        b.onResolve({ filter: /^react(\/|$)/ }, a => ({ path: a.path, external: true }));
        b.onResolve({ filter: /^\.\.\// }, a => ({ path: a.path, external: true }));
      },
    }] : [],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(
    module, module.exports, stubImports ? () => stub : createRequire(import.meta.url),
  );
  return module.exports;
}

// demo and session must share one module instance so a listener registered here
// sees the setters the screens call.
async function loadLive() {
  const result = await build({
    stdin: {
      contents: `export * from './src/demo.ts';\nexport * from './src/session.ts';`,
      resolveDir: process.cwd(), loader: 'tsx',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    external: ['react', 'react-dom'],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, () => stub);
  return module.exports;
}

const live = await loadLive();
const inventory = await load('src/modules/inventory.tsx', true);
const company = await load('src/company.ts');
const { diffEdit } = await load('src/reconcile.ts');

const ACCOUNTS = [{ id: '1000', desc: 'Cash', type: 'Asset', typeCode: '1' }];
const widget = (onHand) => ({ id: 'I001', desc: 'Synthetic Stock Widget', cls: 'Stock', price: 25, cost: 12, onHand, reorder: 2, inactive: false });
const adjustment = (id, change) => ({ id, date: '2026-12-05', item: 'I001', change, reason: 'Count correction' });
const seed = (items) => ({ company: 'Reload Co', accounts: ACCOUNTS, customers: [], vendors: [], items });

test('D4: an item on-hand stored with the company survives a reload, and a second adjustment is not doubled', () => {
  live.applySeed(seed([widget(0)]));
  live.setInventoryRecords('inventory.adjustments', []);
  live.setItemRecords(live.ITEMS.map(i => ({ ...i })));
  assert.equal(live.ITEMS[0].onHand, 0, 'a saved company starts from its stored quantity');

  // +5 through the shipped adjustment path.
  const first = inventory.postStockAdjustment([], live.ITEMS, adjustment('ADJ-001', 5));
  live.setItemRecords(first.items);
  live.setInventoryRecords('inventory.adjustments', first.adjustments);
  assert.equal(live.ITEMS[0].onHand, 5, 'the screen shows the adjusted quantity');

  // Reload: the document carries the items and records the server stored.
  const saved = JSON.parse(JSON.stringify({ items: live.ITEMS, records: live.inventoryRecordRows() }));
  live.applySeed(seed(saved.items));
  live.loadInventoryRecords(saved.records);
  assert.equal(live.ITEMS[0].onHand, 5, 'the stored on-hand survives a reload instead of resetting to the seed 0');
  assert.equal(live.ITEMS[0].reorder, 2, 'other stored item fields survive the seed too');
  assert.equal(live.ITEMS[0].cls, 'Stock', 'the stored item class survives the seed too');

  // +2 more, then another reload: 7, not 9 and not 5.
  const second = inventory.postStockAdjustment(live.inventoryRecords('inventory.adjustments'), live.ITEMS, adjustment('ADJ-002', 2));
  live.setItemRecords(second.items);
  live.setInventoryRecords('inventory.adjustments', second.adjustments);
  assert.equal(live.ITEMS[0].onHand, 7, 'the second adjustment adds to the stored quantity');
  const reloaded = JSON.parse(JSON.stringify({ items: live.ITEMS, records: live.inventoryRecordRows() }));
  live.applySeed(seed(reloaded.items));
  live.loadInventoryRecords(reloaded.records);
  assert.equal(live.ITEMS[0].onHand, 7, 'the quantity is never doubled or reset by loading the recorded adjustments');
});

test('D5: a screen that only reads its list notifies nobody, so no autosave starts', () => {
  let changes = 0;
  live.setItemRecords(live.ITEMS.map(i => ({ ...i })));
  live.onRecordsChanged(() => { changes += 1; });
  try {
    // Opening the company and then the Item List: load the stored document, then
    // let the screen re-publish the list it just read.
    live.applySeed(seed([widget(7)]));
    live.loadInventoryRecords({ 'inventory.adjustments': [adjustment('ADJ-001', 5)] });
    live.setItemRecords(live.ITEMS.map(i => ({ ...i })));
    assert.equal(changes, 0, 'opening the Item List is not an edit');
    live.setParties('customer', live.CUSTOMERS.map(p => ({ ...p })));
    assert.equal(changes, 0, 'opening the Customer List is not an edit');
    live.setParties('vendor', live.VENDORS.map(p => ({ ...p })));
    assert.equal(changes, 0, 'opening the Vendor List is not an edit');
    live.setEmployeeRecords(live.EMPLOYEES.map(e => ({ ...e })));
    assert.equal(changes, 0, 'opening the Employee List is not an edit');
    live.setTaxRecords(live.SALES_TAXES.map(t => ({ ...t, agencies: [...t.agencies] })), live.TAX_AGENCIES.map(a => ({ ...a })));
    assert.equal(changes, 0, 'opening the Sales Tax screen is not an edit');
    live.setInventoryRecords('inventory.adjustments', live.inventoryRecords('inventory.adjustments').map(a => ({ ...a })));
    assert.equal(changes, 0, 're-reading the adjustment list is not an edit');

    live.setItemRecords(live.ITEMS.map(i => (i.id === 'I001' ? { ...i, onHand: i.onHand + 2 } : i)));
    assert.equal(changes, 1, 'one real edit notifies exactly once');
  } finally {
    live.onRecordsChanged(undefined);
  }
});

test('D5: a no-op load produces no save, a real edit produces exactly one section', () => {
  const editAt = (rev, onHand) => ({
    rev,
    items: [{ id: 'I001', desc: 'Synthetic Stock Widget', cls: 'Stock', price: 25, cost: 12, onHand, reorder: 2, inactive: false }],
    customers: [],
    records: { 'inventory.adjustments': [adjustment('ADJ-001', 5)] },
  });
  const noop = diffEdit(editAt(4, 5), editAt(4, 5));
  assert.deepEqual(Object.keys(noop), ['rev'], 'a no-op load carries nothing but the revision');
  assert.equal(company.recordsEditIsEmpty(noop), true, 'the save path must skip that revision-only request');

  const real = editAt(4, 5);
  real.items[0].onHand = 7;
  const sent = diffEdit(editAt(4, 5), real);
  assert.deepEqual(Object.keys(sent).sort(), ['items', 'rev'], 'one edit sends one changed section');
  assert.equal(company.recordsEditIsEmpty(sent), false, 'a real edit is still saved');

  const main = readFileSync('src/main.tsx', 'utf8');
  const guards = main.match(/recordsEditIsEmpty\(edit\)/g) ?? [];
  assert.ok(guards.length >= 2, 'both the autosave and the unload save skip a revision-only request');
  const itemSource = readFileSync('src/modules/inventory.tsx', 'utf8');
  assert.ok(itemSource.includes('<AdjustmentPane adjustments={adjustments} onAdd={addAdjustment} items={items} />'),
    'the Adjust pane reads the same live list the Item List shows');
});
