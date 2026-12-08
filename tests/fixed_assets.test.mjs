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
// The stable row key of the row at position i: what the editor passes when it saves that row.
const keyAt = (m, assets, i) => m.withAssetKeys(assets)[i].assetKey;
// Load a saved company's register and journal the way the app does. The fixed build returns { assets, entries };
// an array return is read as entries only, so the same test shows the before and after values.
const loadHist = (m, assets, entries) => {
  const keyed = m.withAssetKeys(assets);
  const out = m.reattributeDepKeys(keyed, entries);
  // The app's load path: the shared-ID history is held on its rows. Absent on builds before the hold existed.
  const held = typeof m.holdSharedHistory === 'function' ? m.holdSharedHistory(keyed, out) : keyed;
  return { assets: held, entries: out };
};
// A saved company round trip: what a reopen reads back.
const reopen = (m, assets, entries) => { const doc = JSON.parse(JSON.stringify({ assets, entries })); return loadHist(m, doc.assets, doc.entries); };
// Post what a run would post: one journal row per planned post, accumulated updated by row key.
function runOnce(m, assets, entries, month) {
  const { posts, skipped } = m.planRun(assets, entries, month);
  const nextEntries = [...entries, ...posts.map(p => ({ key: p.key, amount: p.amount }))];
  const nextAssets = assets.map(a => { const p = posts.find(x => x.asset.assetKey === a.assetKey); return p ? { ...a, accumulated: a.accumulated + p.amount } : a; });
  return { posts, skipped, entries: nextEntries, assets: nextAssets };
}

test('a spaced ID posts once per month, including after its ID is trimmed on edit', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  let assets = [van({ id: ' FA001 ' })];
  let entries = [];
  let r = runOnce(m, assets, entries, '2026-12');
  assert.equal(r.posts.length, 1);
  assets = r.assets; entries = r.entries;
  r = runOnce(m, assets, entries, '2026-12');
  assert.equal(r.posts.length, 0);
  const saved = m.saveAsset(assets, entries, keyAt(m, assets, 0), { ...assets[0], id: ' FA001 ' });
  assert.equal(saved.ok, true);
  assets = saved.assets;
  assert.equal(assets[0].id, 'FA001');
  r = runOnce(m, assets, entries, '2026-12');
  assert.equal(r.posts.length, 0, 'edit of a spaced ID must not re-post a posted month');
  assert.equal(r.entries.filter(e => /FA001/.test(e.key)).length, 1);
});

// Defect 1: a legacy padded key is rewritten to the canonical key on load, and the month it
// covers is never posted again, whatever key form the journal was written with.
test('a legacy padded journal key is rewritten to the canonical key on load and that month is not posted again', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const legacy = [{ key: 'dep- FA001 -2026-12', amount: 100 }];
  const { assets, entries } = loadHist(m, [van({ id: ' FA001 ', accumulated: 100 })], legacy);
  assert.deepEqual(entries.map(e => [e.key, e.amount]), [['dep-FA001-2026-12', 100]], 'the old entry keeps its amount and takes the canonical key');
  const r = runOnce(m, assets, entries, '2026-12');
  assert.equal(r.posts.length, 0, 'the same month must never post twice');
  assert.equal(r.assets[0].accumulated, 100);
});

// Defect 1, the real double post: a legacy key with whitespace outside the "dep-" text (e.g. a trailing
// space) was not recognised, so the same month posted again. Every legacy key form must count as posted.
test('a legacy key with stray whitespace outside the dep- text still counts as posted (no second post)', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  for (const key of ['dep-F1-2026-12 ', ' dep-F1-2026-12', 'dep- F1-2026-12', 'dep- F1 -2026-12']) {
    const assets = m.withAssetKeys([van({ id: ' F1 ', accumulated: 100 })]);
    const r = m.planRun(assets, [{ key }], '2026-12');
    assert.equal(r.posts.length, 0, `key ${JSON.stringify(key)} must not let 2026-12 post again`);
  }
});

test('a padded legacy key on a row edited to a trimmed ID is not posted again', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const { assets, entries } = loadHist(m, [van({ id: ' F1 ', accumulated: 100 })], [{ key: 'dep- F1 -2026-12', amount: 100 }]);
  const saved = m.saveAsset(assets, entries, keyAt(m, assets, 0), { ...assets[0], id: ' F1 ', description: 'Padded, edited' });
  assert.equal(saved.ok, true);
  const r = runOnce(m, saved.assets, entries, '2026-12');
  assert.equal(r.posts.length, 0);
  assert.equal(r.assets[0].accumulated, 100);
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
  const r = m.saveAsset(assets, [], keyAt(m, assets, 1), { ...assets[1], id: '  fa001 ' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /already used by another asset/);
  assert.equal(assets[1].id, 'FA002');
});

// Defect 3: an edit changes only the row it names, addressed by stable row key.
test('two identical IDs: editing row 2 changes only row 2, and survives a save and reopen', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const first = van({ id: 'FA001', description: 'First van', cost: 100, salvage: 0, lifeMonths: 10 });
  const second = van({ id: 'FA001', description: 'Second van', cost: 200, salvage: 0, lifeMonths: 10 });
  const assets = [first, second];
  const r = m.saveAsset(assets, [], keyAt(m, assets, 1), { ...second, description: 'Second van, renamed' });
  assert.equal(r.ok, true);
  const bare = ({ assetKey, ...a }) => a;
  assert.deepEqual(bare(r.assets[0]), first, 'the other duplicate must not change');
  assert.equal(r.assets[1].description, 'Second van, renamed');
  assert.equal(r.assets.length, 2, 'no row is dropped');
  assert.deepEqual(reopen(m, r.assets, []).assets.map(a => a.description), ['First van', 'Second van, renamed']);
});

test('an edit is addressed by row key: a register reordered while the editor is open is still edited correctly', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const keyed = m.withAssetKeys([van({ id: 'FA001', description: 'First' }), van({ id: 'FA001', description: 'Second' })]);
  const reordered = [keyed[1], keyed[0]];
  const r = m.saveAsset(reordered, [], keyed[1].assetKey, { ...keyed[1], description: 'Second edited' });
  assert.equal(r.ok, true, !r.ok && r.reason);
  assert.deepEqual(r.assets.map(a => [a.assetKey, a.description]), [['FA001#2', 'Second edited'], ['FA001', 'First']]);
});

test('editing the first of two duplicates works too', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const first = van({ id: 'FA001', description: 'First' });
  const second = van({ id: 'FA001', description: 'Second' });
  const assets = [first, second];
  const r = m.saveAsset(assets, [], keyAt(m, assets, 0), { ...first, description: 'First renamed' });
  assert.equal(r.ok, true);
  assert.equal(r.assets[0].description, 'First renamed');
  assert.equal(r.assets[1].description, 'Second');
});

test('a duplicate pair can be resolved by renaming one row to a free ID', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van({ id: 'FA001' }), van({ id: 'FA001', description: 'Second' })];
  const r = m.saveAsset(assets, [], keyAt(m, assets, 1), { ...assets[1], id: 'FA002' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.assets.map(a => a.id), ['FA001', 'FA002']);
  assert.equal(m.planRun(r.assets, [], '2026-12').posts.length, 2);
});

test('duplicate IDs are never depreciated, and nothing is deleted', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const r = m.planRun([van({ id: 'FA001' }), van({ id: ' fa001' })], [], '2026-12');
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
  const saved = m.saveAsset(assets, entries, keyAt(m, assets, 0), { ...assets[0], cost: 99999 });
  assert.equal(saved.ok, true);
  const again = runOnce(m, saved.assets, entries, '2026-12');
  assert.equal(again.posts.length, 0);
  assert.equal(again.entries.length, 1, 'the posted row is not re-amounted or duplicated');
});

test('an ID can change after depreciation is posted: that month stays posted', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const r = runOnce(m, [van()], [], '2026-12');
  const saved = m.saveAsset(r.assets, r.entries, keyAt(m, r.assets, 0), { ...r.assets[0], id: 'FA009' });
  assert.equal(saved.ok, true);
  assert.equal(saved.assets[0].id, 'FA009');
  assert.equal(saved.assets[0].assetKey, 'FA001', 'the key does not move with the ID');
  const again = runOnce(m, saved.assets, r.entries, '2026-12');
  assert.equal(again.posts.length, 0, 'a rename must not re-post the month');
  assert.equal(again.entries.length, 1, 'the posted row is not duplicated');
});

// Defect 2. A legacy entry names only the shared ID, so it cannot say which row posted it.
// The month is held for every row that shares the ID; no row is handed the entry by order.
const pair = (accumulated = [0, 100]) => [van({ id: 'LEG1', salvage: 0, cost: 1200, lifeMonths: 12, accumulated: accumulated[0] }), van({ id: 'LEG1', description: 'second', salvage: 0, cost: 1200, lifeMonths: 12, accumulated: accumulated[1] })];
const renameSecond = (assets, id) => assets.map((a, i) => (i === 1 ? { ...a, id } : a));

test('defect 2: one shared legacy entry is never posted again for either duplicate, whichever row is listed first', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  for (const order of [[0, 1], [1, 0]]) {
    const rows = pair();
    const { assets, entries } = loadHist(m, order.map(i => rows[i]), [{ key: 'dep-LEG1-2026-12', amount: 100 }]);
    assert.deepEqual(entries.map(e => [e.key, e.amount]), [['dep-LEG1-2026-12', 100]], `order ${order}: the old entry is kept as it was`);
    // Rename the row that was edited (the one with description 'second'), wherever it sits in the register.
    const renamed = assets.map(a => (a.description === 'second' ? { ...a, id: 'LEG2' } : a));
    const r = runOnce(m, renamed, entries, '2026-12');
    assert.deepEqual(r.posts, [], `order ${order}: the held month is not posted for any row`);
    assert.equal(r.assets.find(a => a.id === 'LEG2').accumulated, 100, `order ${order}: the second row stays at 100`);
  }
});

test('defect 2: two shared legacy entries keep every amount, and both rows are held for that month', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const legacy = [{ key: 'dep-LEG1-2026-11', amount: 200 }, { key: 'dep-LEG1-2026-11', amount: 100 }];
  const { assets, entries } = loadHist(m, [van({ id: 'LEG1', cost: 1200, salvage: 0, lifeMonths: 12 }), van({ id: ' leg1 ', cost: 600, salvage: 0, lifeMonths: 12 })], legacy);
  assert.deepEqual(entries.map(e => [e.key, e.amount]), [['dep-LEG1-2026-11', 200], ['dep-LEG1-2026-11', 100]], 'both old entries and amounts kept, in order');
  assert.deepEqual(m.planRun(assets, entries, '2026-11').posts, [], 'neither row posts the shared month');
  const again = loadHist(m, assets, entries);
  assert.deepEqual(again.entries, entries, 'a second load changes nothing');
});

test('defect 2: the hold survives rename and reopen, and other months still post once per row', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const loaded = loadHist(m, pair(), [{ key: 'dep-LEG1-2026-11', amount: 100 }]);
  const renamed = renameSecond(loaded.assets, 'LEG2');
  const back = reopen(m, renamed, loaded.entries);
  assert.deepEqual(m.planRun(back.assets, back.entries, '2026-11').posts, [], 'the shared month is not posted after reopen');
  assert.equal(back.assets[1].accumulated, 100, 'the accumulated figure is kept');
  const next = m.planRun(back.assets, back.entries, '2026-12');
  assert.deepEqual(next.posts.map(p => p.key), ['dep-LEG1-2026-12', 'dep-LEG1#2-2026-12'], 'a month with no shared history posts once per row');
});

test('defect 2: a single row with a legacy entry is not held', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const { assets, entries } = loadHist(m, [van({ id: 'LEG1', accumulated: 100, cost: 1200, salvage: 0, lifeMonths: 12 })], [{ key: 'dep-LEG1-2026-11', amount: 100 }]);
  const r = m.planRun(assets, entries, '2026-12');
  assert.deepEqual(r.posts.map(p => p.key), ['dep-LEG1-2026-12'], 'the next month posts normally');
  assert.equal(m.planRun(assets, entries, '2026-11').posts.length, 0, 'the posted month is not posted again');
});

test('asset keys survive a saved-company round trip, including after a rename', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const doc = m.withAssetKeys([van({ id: 'FA001' }), van({ id: 'FA001', description: 'second' })]);
  const renamed = m.saveAsset(doc, [], keyAt(m, doc, 1), { ...doc[1], id: 'FA002' });
  assert.equal(renamed.ok, true);
  const reloaded = m.withAssetKeys(JSON.parse(JSON.stringify(renamed.assets)));
  assert.deepEqual(reloaded.map(a => a.assetKey), ['FA001', 'FA001#2']);
  assert.deepEqual(m.planRun(reloaded, [], '2026-12').posts.map(p => p.key), ['dep-FA001-2026-12', 'dep-FA001#2-2026-12']);
});

test('a new asset takes a free key even when another row already owns its ID as a key', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = m.withAssetKeys([van({ id: 'FA009', assetKey: 'FA001' })]);
  const r = m.saveAsset(assets, [], 'new', van({ id: 'FA001', description: 'new' }));
  assert.equal(r.ok, true);
  assert.equal(r.assets[1].assetKey, 'FA001#2');
  assert.deepEqual(m.planRun(r.assets, [], '2026-12').posts.map(p => p.key), ['dep-FA001-2026-12', 'dep-FA001#2-2026-12']);
});

test('saving keeps the register accumulated figure, not a stale draft copy', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van({ accumulated: 500 })];
  const r = m.saveAsset(assets, [], keyAt(m, assets, 0), { ...assets[0], accumulated: 0 });
  assert.equal(r.assets[0].accumulated, 500);
});

test('a missing row key is refused rather than writing to another row', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van()];
  const r = m.saveAsset(assets, [], 'FA999', { ...assets[0] });
  assert.equal(r.ok, false);
});

test('an asset with no acquisition date is not depreciated (date is unknown)', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  assert.equal(m.planRun([van({ dateAcquired: '' })], [], '2026-12').posts.length, 0);
});

test('a posted month keeps its one row with the same key across a second run', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const r1 = runOnce(m, [van()], [], '2026-12');
  const r2 = runOnce(m, r1.assets, r1.entries, '2026-12');
  assert.equal(r2.entries.length, 1);
  assert.equal(r2.assets[0].accumulated, r1.assets[0].accumulated);
});

// Restored from the original file. Rows are addressed by key, so the position argument became keyAt(...).
test('a row posted before keys were canonical (raw spaced ID in the key) is not posted again', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const legacyEntries = [{ key: 'dep- FA001 -2026-12' }];
  const assets = [van({ id: 'FA001', accumulated: 2000 })];
  const r = m.planRun(assets, legacyEntries, '2026-12');
  assert.equal(r.posts.length, 0);
  assert.match(r.skipped.join(';'), /already posted/);
});

test('two legacy duplicate IDs: editing one row leaves the other untouched', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const first = van({ id: 'FA001', description: 'First van', cost: 100, salvage: 0, lifeMonths: 10 });
  const second = van({ id: 'FA001', description: 'Second van', cost: 200, salvage: 0, lifeMonths: 10 });
  const assets = [first, second];
  const r = m.saveAsset(assets, [], keyAt(m, assets, 1), { ...second, description: 'Second van, renamed' });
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
  const assets = [first, second];
  const r = m.saveAsset(assets, [], keyAt(m, assets, 0), { ...first, description: 'First renamed' });
  assert.equal(r.ok, true);
  assert.equal(r.assets[0].description, 'First renamed');
  assert.equal(r.assets[1].description, 'Second');
});

test('a missing row position is refused rather than writing to another row', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const assets = [van()];
  const r = m.saveAsset(assets, [], 5, { ...assets[0] });
  assert.equal(r.ok, false, 'a numeric position is not a row key and must be refused');
});

// SUPERSEDED by defect 2: this asserted the old register-order split (the renamed row posted the shared
// 2026-11 month under LEG1#2). That is exactly the behaviour the ambiguous history must no longer produce.
// Kept in place; the same scenario now asserts the month is held for both rows (see defect 2 tests).
test('SUPERSEDED: a depreciated legacy duplicate pair renamed: the shared month is held, not split by order', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const { assets, entries } = loadHist(m, [van({ id: 'LEG1', description: 'first', accumulated: 100 }), van({ id: 'LEG1', description: 'second', accumulated: 50, cost: 600, salvage: 0 })], [{ key: 'dep-LEG1-2026-11' }]);
  const r = m.saveAsset(assets, entries, keyAt(m, assets, 1), { ...assets[1], id: 'LEG2' });
  assert.equal(r.ok, true);
  assert.deepEqual(m.planRun(r.assets, entries, '2026-11').posts, [], 'the shared month is not handed to either row');
});

// SUPERSEDED by defect 2: this asserted that two shared entries were split by register order, which
// the brief forbids. The replacement test "two shared legacy entries keep every amount" covers it.
test('SUPERSEDED: legacy entries sharing one key are not split by register order', async () => {
  const m = await load('src/modules/fixed-assets.tsx');
  const { entries } = loadHist(m, [van({ id: 'LEG1', cost: 1200, lifeMonths: 12 }), van({ id: ' leg1 ', cost: 600, lifeMonths: 12 })], [{ key: 'dep-LEG1-2026-11' }, { key: 'dep-LEG1-2026-11' }]);
  assert.equal(entries.some(e => e.key === 'dep-LEG1#2-2026-11'), false, 'no entry is handed to the second row by order');
});
