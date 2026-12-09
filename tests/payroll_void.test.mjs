import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

// Card 246: a void takes effect on the void date. The check row and every balance
// before that date stay as they were; the void is a reversal posted on the void date.
const CHECK = { date: '2026-12-05', id: 'E001', name: 'Synthetic Employee A', gross: 900, net: 810, cash: '1000', deductions: 90, checkNo: '505', taxes: [] };

function postedRow(demo, check = CHECK) {
  const out = demo.documentEntry('payroll', check, '1000');
  assert.ok(out.entry, out.reason);
  return { id: 1, ...out.entry };
}

function assertSameBalances(a, b, label) {
  const keys = new Set([...a.keys(), ...b.keys()]);
  for (const k of keys) assert.equal(Math.round((a.get(k) ?? 0) * 100), Math.round((b.get(k) ?? 0) * 100), `${label}: account ${k}`);
}

test('a void posts a reversal dated on the void date and leaves the check row and earlier balances unchanged', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const out = demo.applyPayVoid([orig], CHECK, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  assert.ok(out.entries, out.reason);
  assert.equal(out.check.void, true);
  const kept = out.entries.find(e => e.key === 'pay-505');
  assert.deepEqual(kept, orig, 'the check row is not edited');
  const rev = out.entries.find(e => e.key === 'void-505');
  assert.equal(rev.date, '2026-12-10');
  assertSameBalances(demo.balances(out.entries, '2026-12-09', true), demo.balances([orig], '2026-12-09', true), 'before void date');
  assertSameBalances(demo.balances(out.entries, '2026-12-05', true), demo.balances([orig], '2026-12-05', true), 'on check date');
  assertSameBalances(demo.balances(out.entries, '2026-12-31', true), demo.balances([], '2026-12-31', true), 'after void date nets to nothing');
});

test('a void is refused with a reason and changes nothing when the date is wrong, closed or already void', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const attempt = (patch, date, chart = demo.ACCOUNTS) => demo.applyPayVoid([orig], { ...CHECK, ...patch }, true, date, demo.PERIODS, chart);
  assert.match(attempt({}, '2026-12-04').reason, /before the check date/);
  assert.match(attempt({}, '12/10/2026').reason, /YYYY-MM-DD/);
  // A void of a June check dated in June is refused because period 6 is Closed.
  // Card 276: posting into a closed period is refused too, so June is opened to
  // build the row a legacy June check would have, then closed again.
  const june = { ...CHECK, date: '2026-06-10', checkNo: '480' };
  const junePeriod = demo.PERIODS.find(p => p.n === 6);
  junePeriod.status = 'Open';
  const juneRow = postedRow(demo, june);
  junePeriod.status = 'Closed';
  const closed = demo.applyPayVoid([juneRow], june, true, '2026-06-15', demo.PERIODS, demo.ACCOUNTS);
  assert.match(closed.reason, /Closed period 6/);
  assert.match(attempt({}, '2099-01-05').reason, /outside the fiscal periods/);
  assert.match(attempt({ void: true }, '2026-12-10').reason, /already void/);
  assert.match(attempt({}, '2026-12-10', demo.ACCOUNTS.filter(a => a.id !== '1000')).reason, /1000/);
});

test('a check that never posted is voided by its flag alone', async () => {
  const demo = await load('src/demo.ts');
  const out = demo.applyPayVoid([], { ...CHECK }, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  assert.deepEqual(out.entries, []);
  assert.equal(out.check.void, true);
});

test('unvoid keeps the reversal listed for audit, restores every balance, and a second void dates a fresh reversal', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const first = demo.applyPayVoid([orig], CHECK, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  const back = demo.applyPayVoid(first.entries, first.check, false, '', demo.PERIODS, demo.ACCOUNTS);
  assert.ok(back.entries, back.reason);
  assert.equal(back.check.void, false);
  assert.equal(back.entries.find(e => e.key === 'void-505').void, true);
  assertSameBalances(demo.balances(back.entries, '2026-12-31', true), demo.balances([orig], '2026-12-31', true), 'after unvoid');
  const again = demo.applyPayVoid(back.entries, back.check, true, '2026-12-15', demo.PERIODS, demo.ACCOUNTS);
  assert.ok(again.entries, again.reason);
  assert.equal(again.entries.find(e => e.key === 'void-505').date, '2026-12-15');
  assert.equal(again.entries.filter(e => e.key === 'void-505').length, 1, 'no duplicate reversal');
});

test('unvoid is refused when the reversal date now sits in a closed period', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const first = demo.applyPayVoid([orig], CHECK, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  const closed = demo.PERIODS.map(p => (p.n === 12 ? { ...p, status: 'Closed' } : p));
  const back = demo.applyPayVoid(first.entries, first.check, false, '', closed, demo.ACCOUNTS);
  assert.match(back.reason, /Closed period 12/);
});

test('a saved company that flagged the check row void is migrated so the check shows again, with the same balances', async () => {
  const demo = await load('src/demo.ts');
  const legacy = { ...postedRow(demo), void: true, posted: false };
  const migrated = demo.migrateLegacyPayVoids([legacy], [{ ...CHECK, void: true }]);
  const row = migrated.find(e => e.key === 'pay-505');
  assert.equal(row.void, false);
  assert.equal(row.posted, true);
  const rev = migrated.find(e => e.key === 'void-505');
  assert.ok(rev, 'reversal added');
  assert.equal(rev.date, '2026-12-05');
  for (const asOf of ['2026-11-30', '2026-12-05', '2026-12-31']) {
    assertSameBalances(demo.balances(migrated, asOf, false), demo.balances([legacy], asOf, false), `legacy as of ${asOf}`);
  }
  const live = [postedRow(demo)];
  assert.deepEqual(demo.migrateLegacyPayVoids(live, [{ ...CHECK }]), live);
});

test('a void and an unvoid both survive a saved-company round trip', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const save = (entries, checks) => JSON.parse(JSON.stringify({
    entries: entries.map(e => ({ key: e.key, date: e.date, ref: e.ref, memo: e.memo, posted: e.posted, void: e.void, lines: e.lines })),
    payChecks: checks,
  }));
  const reload = doc => demo.migrateLegacyPayVoids(doc.entries.map((e, i) => ({ id: i + 1, ...e })), doc.payChecks);

  const voided = demo.applyPayVoid([orig], CHECK, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  const loadedVoid = reload(save(voided.entries, [voided.check]));
  assert.ok(!loadedVoid.find(e => e.key === 'pay-505').void, 'the check row stays posted');
  assert.equal(loadedVoid.find(e => e.key === 'void-505').date, '2026-12-10', 'the reversal keeps its date');
  assertSameBalances(demo.balances(loadedVoid, '2026-12-09', true), demo.balances([orig], '2026-12-09', true), 'before the void date');
  assertSameBalances(demo.balances(loadedVoid, '2026-12-31', true), demo.balances([], '2026-12-31', true), 'after it');

  const back = demo.applyPayVoid(loadedVoid, { ...voided.check, void: true }, false, '', demo.PERIODS, demo.ACCOUNTS);
  const loadedBack = reload(save(back.entries, [back.check]));
  assert.equal(loadedBack.find(e => e.key === 'void-505').void, true, 'the voided reversal stays voided');
  assertSameBalances(demo.balances(loadedBack, '2026-12-31', true), demo.balances([orig], '2026-12-31', true), 'after the unvoid');
});
