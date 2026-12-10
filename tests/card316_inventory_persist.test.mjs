import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 316 follow-up: an inventory adjustment changed the screen but never the
// saved company, and the conditional item tabs opened empty panels.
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
  const stub = new Proxy({}, { get: () => stub });
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(
    module, module.exports, stubImports ? () => stub : createRequire(import.meta.url),
  );
  return module.exports;
}

const demo = await load('src/demo.ts');
const inventory = await load('src/modules/inventory.tsx', true);

const ADJUSTMENT = { id: 'ADJ-001', date: '2026-12-05', item: 'I001', change: 5, reason: 'Count correction' };

test('an adjustment posted through the client path is in the saved records document', () => {
  const before = demo.ITEMS.find(i => i.id === ADJUSTMENT.item).onHand;
  const posted = inventory.postStockAdjustment([], demo.ITEMS, ADJUSTMENT);
  assert.equal(posted.items.find(i => i.id === ADJUSTMENT.item).onHand, before + ADJUSTMENT.change,
    'the item quantity changes with the adjustment');

  demo.setInventoryRecords('inventory.adjustments', posted.adjustments);
  demo.setItemRecords(posted.items);
  const saved = demo.inventoryRecordRows();
  assert.deepEqual(saved['inventory.adjustments'], [ADJUSTMENT], 'the adjustment travels in the records document');

  // A server round trip carries the same records and the already-adjusted items.
  const roundTrip = JSON.parse(JSON.stringify({ records: saved, items: demo.ITEMS }));
  demo.loadInventoryRecords(roundTrip.records);
  demo.setItemRecords(roundTrip.items);
  assert.deepEqual(demo.inventoryRecords('inventory.adjustments'), [ADJUSTMENT], 'the row survives reload');
  assert.equal(demo.ITEMS.find(i => i.id === ADJUSTMENT.item).onHand, before + ADJUSTMENT.change,
    'the on-hand quantity reflects the adjustment after reload, and is not applied twice');
});

test('conditional item tabs are enabled only where they have a pane, and say why otherwise', () => {
  for (const cls of ['Stock', 'Non-stock', 'Service', 'Labor', 'Assembly', 'Activity', 'Charge', 'Description Only']) {
    assert.equal(inventory.itemTabDisabled(cls, 'Bill of Materials'), cls !== 'Assembly', `Bill of Materials class rule for ${cls}`);
    assert.equal(inventory.itemTabHasPane('Bill of Materials'), true, 'the bill of materials has a panel');
    for (const tab of ['Item Attributes', 'Serial Numbers']) {
      assert.equal(inventory.itemTabDisabled(cls, tab), true, `${tab} must stay disabled for ${cls}`);
      assert.equal(inventory.itemTabHasPane(tab), false, `${tab} must never open an empty panel`);
      assert.equal(inventory.itemTabUnavailable(tab), `${tab} is not available yet.`, `${tab} needs a visible reason`);
    }
    assert.equal(inventory.itemTabDisabled(cls, 'General'), false, 'General is always available');
    assert.equal(inventory.itemTabHasPane('General'), true, 'General has a panel');
  }
  assert.ok(inventory.ITEM_TABS.includes('Serial Numbers'), 'the conditional tab labels stay as they are');

  const source = readFileSync('src/modules/inventory.tsx', 'utf8');
  assert.ok(source.includes('role="note"'), 'the unavailable reason is rendered as text');
  assert.ok(source.includes('ITEM_TAB_REASONS[t]'), 'the rendered reason comes from the shipped reason list');
  assert.ok(!source.includes('title={limit ?'), 'a mouse must not need a title tooltip to see why a tab is disabled');
});
