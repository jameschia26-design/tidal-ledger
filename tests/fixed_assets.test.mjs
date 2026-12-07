import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' } });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const van = (over = {}) => ({ id: 'FA001', description: 'Synthetic van', cls: 'Vehicle', dateAcquired: '2026-01-01', cost: 24000, salvage: 2400,
  lifeMonths: 60, method: 'Straight-line', assetAccount: '1500', accumDepAccount: '1550', expenseAccount: '6500', accumulated: 0, ...over });

// Post what a run would post: one journal row per planned post, accumulated updated by list index.
function runOnce(m, assets, entries, month) {
  const { posts, skipped } = m.planRun(assets, entries, month);
  const nextEntries = [...entries, ...posts.map(p => ({ key: p.key, amount: p.amount }))];
  const nextAssets = assets.map((a, i) => { const p = posts.find(x => x.index === i); return p ? { ...a, accumulated: a.accumulated + p.amount } : a; });
  return { posts, skipped, entries: nextEntries, assets: nextAssets };
}

test('a spaced ID posts once per month, including after its ID is trimmed on edit', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  let assets = [van({ id: ' FA001 ' })];
  let entries = [];
  let r = runOnce(m, assets, entries, '2026-12');
  assert.equal(r.posts.length, 1);
  assets = r.assets; entries = r.entries;
  // Re-run, then edit (save trims the ID), then re-run: still one row for 2026-12.
  r = runOnce(m, assets, entries, '2026-12');
  assert.equal(r.posts.length, 0);
  const saved = m.saveAsset(assets, entries, 0, { ...assets[0], id: ' FA001 ' });
  assert.equal(saved.ok, true);
  assets = saved.assets;
  assert.equal(assets[0].id, 'FA001');
  r = runOnce(m, assets, entries, '2026-12');
  assert.equal(r.posts.length, 0, 'edit of a spaced ID must not re-post a posted month');
  assert.equal(r.entries.filter(e => /FA001/.test(e.key)).length, 1);
});

test('a row posted before keys were canonical (raw spaced ID in the key) is not posted again', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  // Key written by the old code from a raw ID " FA001 ".
  const legacyEntries = [{ key: 'dep- FA001 -2026-12' }];
  const assets = [van({ id: 'FA001', accumulated: 2000 })];
  const r = m.planRun(assets, legacyEntries, '2026-12');
  assert.equal(r.posts.length, 0);
  assert.match(r.skipped.join(';'), /already posted/);
});

test('a new key is built from the trimmed, upper-case ID', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const r = m.planRun([van({ id: '  fa001 ' })], [], '2026-12');
  assert.equal(r.posts[0].key, 'dep-FA001-2026-12');
});

test('a new asset cannot reuse an ID already in the register, even with different case or spacing', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van({ id: 'FA001' })];
  const r = m.saveAsset(assets, [], 'new', { ...van({ id: '  fa001 ', description: 'Second' }) });
  assert.equal(r.ok, false);
  assert.match(r.reason, /already used by another asset/);
  assert.equal(assets.length, 1);
});

test('saving refuses an ID that another row uses, case- and space-insensitively', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van({ id: 'FA001' }), van({ id: 'FA002', description: 'Press' })];
  const r = m.saveAsset(assets, [], 1, { ...assets[1], id: '  fa001 ' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /already used by another asset/);
  assert.equal(assets[1].id, 'FA002');
});

test('two legacy duplicate IDs: editing one row leaves the other untouched', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const first = van({ id: 'FA001', description: 'First van', cost: 100, salvage: 0, lifeMonths: 10 });
  const second = van({ id: 'FA001', description: 'Second van', cost: 200, salvage: 0, lifeMonths: 10 });
  const assets = [first, second];
  const r = m.saveAsset(assets, [], 1, { ...second, description: 'Second van, renamed' });
  assert.equal(r.ok, true);
  const bare = ({ assetKey, ...a }) => a;
  assert.deepEqual(bare(r.assets[0]), first, 'the other duplicate must not change');
  assert.equal(r.assets[1].description, 'Second van, renamed');
  assert.equal(r.assets.length, 2, 'no row is dropped');
});

test('editing the first of two duplicates works too (row 0 is addressable)', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const first = van({ id: 'FA001', description: 'First' });
  const second = van({ id: 'FA001', description: 'Second' });
  const r = m.saveAsset([first, second], [], 0, { ...first, description: 'First renamed' });
  assert.equal(r.ok, true);
  assert.equal(r.assets[0].description, 'First renamed');
  assert.equal(r.assets[1].description, 'Second');
});

test('a duplicate pair can be resolved by renaming one row to a free ID', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van({ id: 'FA001' }), van({ id: 'FA001', description: 'Second' })];
  const r = m.saveAsset(assets, [], 1, { ...assets[1], id: 'FA002' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.assets.map(a => a.id), ['FA001', 'FA002']);
  assert.equal(m.planRun(r.assets, [], '2026-12').posts.length, 2);
});

test('duplicate IDs are never depreciated, and nothing is deleted', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van({ id: 'FA001' }), van({ id: ' fa001' })];
  const r = m.planRun(assets, [], '2026-12');
  assert.equal(r.posts.length, 0);
  assert.equal(r.skipped.length, 2);
});

test('an asset acquired after the run month is not depreciated', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const r = m.planRun([van({ dateAcquired: '2027-01-15' })], [], '2026-12');
  assert.equal(r.posts.length, 0);
  assert.match(r.skipped[0], /not depreciated for 2026-12/);
});

test('editing cost after a month is posted does not post that month again or change its row', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  let assets = [van()];
  let entries = [];
  let r = runOnce(m, assets, entries, '2026-12');
  assets = r.assets; entries = r.entries;
  const saved = m.saveAsset(assets, entries, 0, { ...assets[0], cost: 99999 });
  assert.equal(saved.ok, true);
  const again = runOnce(m, saved.assets, entries, '2026-12');
  assert.equal(again.posts.length, 0);
  assert.equal(again.entries.length, 1, 'the posted row is not re-amounted or duplicated');
});

test('an ID can change after depreciation is posted: that month stays posted', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  let r = runOnce(m, [van()], [], '2026-12');
  const saved = m.saveAsset(r.assets, r.entries, 0, { ...r.assets[0], id: 'FA009' });
  assert.equal(saved.ok, true);
  assert.equal(saved.assets[0].id, 'FA009');
  assert.equal(saved.assets[0].assetKey, 'FA001', 'the key does not move with the ID');
  const again = runOnce(m, saved.assets, r.entries, '2026-12');
  assert.equal(again.posts.length, 0, 'a rename must not re-post the month');
  assert.equal(again.entries.length, 1, 'the posted row is not duplicated');
});

// The gap the earlier repairs left open: a legacy duplicate pair that has already been
// depreciated could not be renamed, because the key only names the shared ID.
test('a depreciated legacy duplicate pair can be renamed, and each row keeps its own key', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = m.withAssetKeys([
    van({ id: 'LEG1', description: 'first', accumulated: 100 }),
    van({ id: 'LEG1', description: 'second', accumulated: 50, cost: 600, salvage: 0 }),
  ]);
  const entries = m.reattributeDepKeys(assets, [{ key: 'dep-LEG1-2026-11' }]);
  const r = m.saveAsset(assets, entries, 1, { ...assets[1], id: 'LEG2' });
  assert.equal(r.ok, true, !r.ok && r.reason);
  assert.deepEqual(r.assets.map(a => [a.id, a.assetKey]), [['LEG1', 'LEG1'], ['LEG2', 'LEG1#2']]);
  // The month the first row already posted is not posted again for the first row, and
  // the renamed row posts it once under its own key.
  const again = m.planRun(r.assets, entries, '2026-11');
  assert.deepEqual(again.posts.map(p => [p.asset.id, p.key]), [['LEG2', 'dep-LEG1#2-2026-11']]);
  const next = m.planRun(r.assets, entries, '2026-12');
  assert.deepEqual(next.posts.map(p => p.key), ['dep-LEG1-2026-12', 'dep-LEG1#2-2026-12']);
});

// A journal written before keys existed can hold one entry per row under the same key.
// Reattribution hands them out in register order and is safe to run twice.
test('legacy entries sharing one key are split across the duplicate pair, once', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = m.withAssetKeys([van({ id: 'LEG1', cost: 1200, lifeMonths: 12 }), van({ id: ' leg1 ', cost: 600, lifeMonths: 12 })]);
  const once = m.reattributeDepKeys(assets, [{ key: 'dep-LEG1-2026-11' }, { key: 'dep-LEG1-2026-11' }]);
  assert.deepEqual(once.map(e => e.key), ['dep-LEG1-2026-11', 'dep-LEG1#2-2026-11']);
  const twice = m.reattributeDepKeys(assets, once);
  assert.deepEqual(twice.map(e => e.key), ['dep-LEG1-2026-11', 'dep-LEG1#2-2026-11'], 'a second load must not move them again');
  const r = m.planRun(assets, twice, '2026-11');
  assert.deepEqual(r.posts, [], 'both rows are covered for the month');
});

test('asset keys survive a saved-company round trip, including after a rename', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const doc = m.withAssetKeys([van({ id: 'FA001' }), van({ id: 'FA001', description: 'second' })]);
  const renamed = m.saveAsset(doc, [], 1, { ...doc[1], id: 'FA002' });
  assert.equal(renamed.ok, true);
  const reloaded = m.withAssetKeys(JSON.parse(JSON.stringify(renamed.assets)));
  assert.deepEqual(reloaded.map(a => a.assetKey), ['FA001', 'FA001#2']);
  assert.deepEqual(m.planRun(reloaded, [], '2026-12').posts.map(p => p.key), ['dep-FA001-2026-12', 'dep-FA001#2-2026-12']);
});

test('a new asset takes a free key even when another row already owns its ID as a key', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  // A row renamed away keeps FA001 as its key; the ID is free again.
  const assets = m.withAssetKeys([van({ id: 'FA009', assetKey: 'FA001' })]);
  const r = m.saveAsset(assets, [], 'new', van({ id: 'FA001', description: 'new' }));
  assert.equal(r.ok, true);
  assert.equal(r.assets[1].assetKey, 'FA001#2');
  assert.deepEqual(m.planRun(r.assets, [], '2026-12').posts.map(p => p.key), ['dep-FA001-2026-12', 'dep-FA001#2-2026-12']);
});

test('saving keeps the register accumulated figure, not a stale draft copy', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van({ accumulated: 500 })];
  const draft = { ...assets[0], accumulated: 0 };
  const r = m.saveAsset(assets, [], 0, draft);
  assert.equal(r.assets[0].accumulated, 500);
});

test('a missing row position is refused rather than writing to another row', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van()];
  const r = m.saveAsset(assets, [], 5, { ...assets[0] });
  assert.equal(r.ok, false);
});

test('an asset with no acquisition date is not depreciated (date is unknown)', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const r = m.planRun([van({ dateAcquired: '' })], [], '2026-12');
  assert.equal(r.posts.length, 0);
});

test('a posted month keeps its one row with the same key across a second run', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const r1 = runOnce(m, [van()], [], '2026-12');
  const r2 = runOnce(m, r1.assets, r1.entries, '2026-12');
  assert.equal(r2.entries.length, 1);
  assert.equal(r2.assets[0].accumulated, r1.assets[0].accumulated);
});
