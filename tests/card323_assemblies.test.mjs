import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 323: an assembly's bill of materials lives on its item record, and a
// build/unbuild moves every on-hand quantity exactly once through one path.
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
const reconcile = await load('src/reconcile.ts');

const ACCOUNTS = [{ id: '1000', desc: 'Cash', type: 'Asset', typeCode: '1' }];
const item = (id, cls, onHand, components) => ({
  id, desc: `Synthetic ${id}`, cls, price: 10, cost: 5, onHand, reorder: 0, inactive: false,
  ...(components ? { components } : {}),
});
const seed = items => ({ company: 'Assembly Co', accounts: ACCOUNTS, customers: [], vendors: [], items });
const reload = () => {
  const saved = JSON.parse(JSON.stringify({ items: demo.ITEMS, records: demo.inventoryRecordRows() }));
  demo.applySeed(seed(saved.items));
  demo.loadInventoryRecords(saved.records);
  return saved;
};
const onHand = id => demo.ITEMS.find(i => i.id === id).onHand;

test('a bill of materials round trips with the item record', () => {
  const bom = [{ item: 'C1', qty: 2 }, { item: 'C2', qty: 0.5 }];
  demo.applySeed(seed([item('A1', 'Assembly', 0, bom), item('C1', 'Stock', 20), item('C2', 'Stock', 4)]));
  assert.deepEqual(demo.ITEMS.find(i => i.id === 'A1').components, bom, 'the seed carries the bill of materials');
  reload();
  assert.deepEqual(demo.ITEMS.find(i => i.id === 'A1').components, bom, 'the bill of materials survives a reload');
  assert.equal(demo.ITEMS.find(i => i.id === 'C1').components, undefined, 'a component needs no bill of its own');
});

test('the bill of materials refuses an unknown, self, duplicate or cyclic component', () => {
  const items = [
    item('A1', 'Assembly', 0, [{ item: 'A2', qty: 1 }]),
    item('A2', 'Assembly', 0, [{ item: 'A1', qty: 1 }]),
    item('C1', 'Stock', 5),
  ];
  assert.match(demo.bomProblem(items, 'A1', [{ item: 'NOPE', qty: 1 }]), /NOPE/);
  assert.match(demo.bomProblem(items, 'A1', [{ item: 'A1', qty: 1 }]), /itself/);
  assert.match(demo.bomProblem(items, 'A1', [{ item: 'C1', qty: 0 }]), /above zero/);
  assert.match(demo.bomProblem(items, 'A1', [{ item: 'C1', qty: 1 }, { item: 'C1', qty: 2 }]), /twice/);
  assert.match(demo.bomProblem(items, 'A1', [{ item: 'A2', qty: 1 }]), /cycle/);
  assert.equal(demo.bomProblem(items, 'A1', [{ item: 'C1', qty: 1 }]), '', 'a valid bill is accepted');
});

test('a build moves each quantity exactly once and survives two reloads', () => {
  demo.applySeed(seed([
    item('A1', 'Assembly', 0, [{ item: 'C1', qty: 2 }, { item: 'C2', qty: 1 }]),
    item('C1', 'Stock', 10), item('C2', 'Stock', 3),
  ]));
  const entry = { id: 'BLD-001', date: '2026-12-05', assembly: 'A1', qty: 3, action: 'build' };
  const posted = inventory.postAssemblyBuild([], demo.ITEMS, entry);
  assert.equal(posted.reason, undefined, posted.reason);
  assert.equal(posted.builds.length, 1, 'the build is recorded');
  demo.setItemRecords(posted.items);
  demo.setInventoryRecords('inventory.builds', posted.builds);

  assert.equal(onHand('A1'), 3, 'the assembly gains the built quantity');
  assert.equal(onHand('C1'), 4, 'the first component is relieved');
  assert.equal(onHand('C2'), 0, 'the second component is relieved');

  reload();
  assert.equal(onHand('A1'), 3, 'the build is not applied twice on reload');
  assert.equal(onHand('C1'), 4, 'component on-hand survives the reload');
  assert.deepEqual(demo.inventoryRecords('inventory.builds'), [entry], 'the build row survives the reload');

  reload();
  assert.equal(onHand('A1'), 3, 'a second reload is still exactly one build');
  assert.equal(onHand('C1'), 4, 'a second reload does not double-relieve');
});

test('a short component refuses the whole build and posts nothing', () => {
  demo.applySeed(seed([
    item('A1', 'Assembly', 0, [{ item: 'C1', qty: 2 }]),
    item('C1', 'Stock', 3),
  ]));
  const posted = inventory.postAssemblyBuild([], demo.ITEMS, { id: 'BLD-001', date: '2026-12-05', assembly: 'A1', qty: 2, action: 'build' });
  assert.ok(posted.reason, 'the build is refused');
  assert.match(posted.reason, /C1/, 'the reason names the short component');
  assert.match(posted.reason, /3 on hand/, 'the reason says how many are on hand');
  assert.equal(posted.items, demo.ITEMS, 'nothing is changed when the build is refused');
  assert.deepEqual(posted.builds, [], 'no build row is recorded');
});

test('an unbuild reverses the build and refuses more than is on hand', () => {
  demo.applySeed(seed([
    item('A1', 'Assembly', 2, [{ item: 'C1', qty: 3 }]),
    item('C1', 'Stock', 5),
  ]));
  const posted = inventory.postAssemblyBuild([], demo.ITEMS, { id: 'BLD-001', date: '2026-12-05', assembly: 'A1', qty: 2, action: 'unbuild' });
  assert.equal(posted.reason, undefined, posted.reason);
  assert.equal(posted.items.find(i => i.id === 'A1').onHand, 0, 'the assembly is consumed');
  assert.equal(posted.items.find(i => i.id === 'C1').onHand, 11, 'each component returns');

  const tooMany = inventory.postAssemblyBuild([], demo.ITEMS, { id: 'BLD-002', date: '2026-12-05', assembly: 'A1', qty: 3, action: 'unbuild' });
  assert.ok(tooMany.reason, 'an unbuild beyond on hand is refused');
  assert.match(tooMany.reason, /on hand/, 'the reason says why');
});

test('the same build id is never recorded twice', () => {
  demo.applySeed(seed([
    item('A1', 'Assembly', 0, [{ item: 'C1', qty: 1 }]),
    item('C1', 'Stock', 5),
  ]));
  const entry = { id: 'BLD-001', date: '2026-12-05', assembly: 'A1', qty: 1, action: 'build' };
  const first = inventory.postAssemblyBuild([], demo.ITEMS, entry);
  const again = inventory.postAssemblyBuild(first.builds, first.items, entry);
  assert.ok(again.reason, 'a second row with the same build id is refused');
  assert.equal(again.builds.length, 1, 'no duplicate build row');
  assert.equal(inventory.nextBuildId(first.builds), 'BLD-002', 'the next build gets the next number');
});

test('an item used as a component cannot be deleted', () => {
  demo.applySeed(seed([
    item('A1', 'Assembly', 0, [{ item: 'C1', qty: 1 }]),
    item('C1', 'Stock', 5),
  ]));
  const why = demo.itemDeleteProblem('C1');
  assert.match(why, /cannot be deleted/, 'deleting a component is refused');
  assert.match(why, /bill of materials/, 'the reason names the use');
  assert.match(demo.itemDeleteProblem('A1'), /bill of materials/, 'an assembly with a bill is refused too');
});

test('the delete refusal names the assembly that uses the component', () => {
  demo.applySeed(seed([
    item('A1', 'Assembly', 0, [{ item: 'C1', qty: 1 }]),
    item('C1', 'Stock', 5),
  ]));
  demo.setInventoryRecords('inventory.builds', []);
  const why = demo.itemDeleteProblem('C1');
  assert.match(why, /assembly A1/, 'the reason names the assembly that uses the component');
  assert.match(why, /bill of materials/, 'the reason still says what kind of use it is');
});

test('renaming an item rewrites the bill of materials that names it', () => {
  demo.applySeed(seed([
    item('A1', 'Assembly', 0, [{ item: 'C1', qty: 2 }]),
    item('C1', 'Stock', 5),
  ]));
  demo.renameReferences('item', 'C1', 'C9');
  assert.deepEqual(demo.ITEMS.find(i => i.id === 'A1').components, [{ item: 'C9', qty: 2 }], 'a component line follows the new ID');
  assert.equal(demo.itemDeleteProblem('C1'), '', 'the old component ID is no longer used');
  assert.match(demo.itemDeleteProblem('C9'), /bill of materials/, 'the new ID is the one in use');
});

test('a recorded build follows an assembly Change ID and keeps the item in use', () => {
  demo.applySeed(seed([item('A1', 'Assembly', 3, [{ item: 'C1', qty: 1 }]), item('C1', 'Stock', 5)]));
  demo.setInventoryRecords('inventory.builds', [{ id: 'BLD-001', date: '2026-12-05', assembly: 'A1', qty: 3, action: 'build' }]);
  demo.renameReferences('item', 'A1', 'A9');
  assert.deepEqual(demo.inventoryRecords('inventory.builds'), [{ id: 'BLD-001', date: '2026-12-05', assembly: 'A9', qty: 3, action: 'build' }],
    'the build record names the renamed assembly');
  assert.match(demo.itemDeleteProblem('A9'), /build BLD-001/, 'an assembly with history names the build that uses it');
});

test('the server document keeps an item bill of materials when it is read back', () => {
  const bom = [{ item: 'C1', qty: 2 }];
  const edit = reconcile.docToEdit({
    company: 'Assembly Co', rev: 3, accounts: [], employees: [], customers: [], vendors: [], entries: [],
    items: [{ id: 'A1', desc: 'Synthetic A1', cls: 'Assembly', price: 10, cost: 5, onHand: 0, reorder: 0, inactive: false, components: bom }],
  });
  assert.deepEqual(edit.items[0].components, bom, 'the bill of materials survives reading the saved company back');
});

test('a stale save retry keeps the BOM and folds an identical build once', () => {
  const bom = [{ item: 'C1', qty: 2 }];
  const assembly = onHand => ({ id: 'A1', desc: 'Synthetic A1', cls: 'Assembly', price: 10, cost: 5, onHand, reorder: 0, inactive: false, components: bom });
  const part = onHand => ({ id: 'C1', desc: 'Synthetic C1', cls: 'Stock', price: 10, cost: 5, onHand, reorder: 0, inactive: false });
  const build = { id: 'BLD-003', date: '2026-12-05', assembly: 'A1', qty: 2, action: 'build' };
  const base = { rev: 1, items: [assembly(0), part(10)], records: { 'inventory.builds': [] } };
  const local = { rev: 1, items: [assembly(2), part(6)], records: { 'inventory.builds': [build] } };
  const remoteDoc = {
    company: 'Assembly Co', rev: 2, accounts: [], employees: [], customers: [], vendors: [], entries: [],
    items: [assembly(2), part(6)], records: { 'inventory.builds': [build] },
  };
  const remote = reconcile.docToEdit(remoteDoc);
  const merged = reconcile.mergeCompanyEdit(base, local, remote);
  assert.equal(merged.ok, true);
  assert.deepEqual(merged.edit.items.find(i => i.id === 'A1').components, bom,
    'the merged screen keeps the bill of materials');
  assert.equal(merged.edit.records['inventory.builds'].length, 1, 'the identical build is not applied twice');
  assert.deepEqual(merged.notices, ['BLD-003'], 'the user is told the build was already recorded');
});
