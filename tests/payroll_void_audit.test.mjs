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

// Card 246 audit attacks on the void rules: each one must hold on the shipped code.
const CHECK = { date: '2026-12-05', id: 'E001', name: 'Synthetic Employee A', gross: 900, net: 810, cash: '1000', deductions: 90, checkNo: '505', taxes: [] };

function postedRow(demo, check = CHECK) {
  const out = demo.documentEntry('payroll', check, '1000');
  assert.ok(out.entry, out.reason);
  return { id: 1, ...out.entry };
}

test('void dated on the check date posts the reversal on that day and nets the check out from it', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const out = demo.applyPayVoid([orig], CHECK, true, '2026-12-05', demo.PERIODS, demo.ACCOUNTS);
  assert.ok(out.entries, out.reason);
  assert.equal(out.entries.find(e => e.key === 'void-505').date, '2026-12-05');
  const onDay = demo.balances(out.entries, '2026-12-05', true);
  assert.equal(Math.round((onDay.get('1000') ?? 0) * 100), 0, 'cash nets to zero on the check date');
});

test('a void dated before the check is refused and the check row is never rewritten', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const out = demo.applyPayVoid([orig], CHECK, true, '2026-12-04', demo.PERIODS, demo.ACCOUNTS);
  assert.match(out.reason, /before the check date/);
  assert.equal(out.entries, undefined);
});

test('a second void of the same check is refused even when the number is spelled with a leading zero', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const first = demo.applyPayVoid([orig], CHECK, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  const dupe = { ...CHECK, checkNo: '0505', void: true };
  const again = demo.applyPayVoid(first.entries, dupe, true, '2026-12-11', demo.PERIODS, demo.ACCOUNTS);
  assert.match(again.reason, /already void/);
  assert.equal(first.entries.filter(e => e.key === 'void-505').length, 1);
});

test('a void in a closed period is refused and writes no reversal', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const closed = demo.PERIODS.map(p => (p.n === 12 ? { ...p, status: 'Closed' } : p));
  const out = demo.applyPayVoid([orig], CHECK, true, '2026-12-10', closed, demo.ACCOUNTS);
  assert.match(out.reason, /Closed period 12/);
  assert.equal(out.entries, undefined);
});

test('a void survives save then reopen: the reopened check is void and its reversal is dated the void date', async () => {
  const demo = await load('src/demo.ts');
  const orig = postedRow(demo);
  const voided = demo.applyPayVoid([orig], CHECK, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  const saved = JSON.parse(JSON.stringify({ entries: voided.entries, payChecks: [voided.check] }));
  const reopened = demo.migrateLegacyPayVoids(saved.entries.map((e, i) => ({ id: i + 1, ...e })), saved.payChecks);
  assert.equal(saved.payChecks[0].void, true, 'the check keeps its void flag');
  assert.equal(reopened.find(e => e.key === 'void-505').date, '2026-12-10');
  assert.ok(!reopened.find(e => e.key === 'pay-505').void, 'the check row stays posted');
});

// Card 277: Payroll owns a check's journal row and its void reversal. Un-posting one by hand
// would move a dated balance, so togglePosted refuses both and says why. Other rows toggle.
test('togglePosted refuses pay- and void- rows, still toggles ordinary and unvoided rows, and refuses void rows', async () => {
  const demo = await load('src/demo.ts');
  const pay = postedRow(demo);
  const voided = demo.applyPayVoid([pay], CHECK, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  const plain = { id: 50, date: '2026-12-01', ref: 'JE-50', memo: 'plain', posted: true, lines: [] };
  const rows = [...voided.entries, plain];
  const payRow = rows.find(e => e.key === 'pay-505');
  const voidRow = rows.find(e => e.key === 'void-505');
  for (const row of [payRow, voidRow]) {
    const out = demo.togglePosted(rows, row.id);
    assert.match(out.reason, /Pay cheques are posted and voided from Payroll/);
    assert.equal(out.reason, demo.PAYROLL_OWNED);
    assert.ok(demo.isPayrollRow(row));
    assert.deepEqual(out.entries, rows, `${row.key} unchanged`);
    assert.equal(out.entries.find(e => e.id === row.id).posted, true);
  }
  const ok = demo.togglePosted(rows, plain.id);
  assert.equal(ok.reason, undefined);
  assert.equal(ok.entries.find(e => e.id === 50).posted, false);
  assert.equal(demo.togglePosted(ok.entries, 50).entries.find(e => e.id === 50).posted, true);
  // A voided row never re-posts (existing rule kept).
  const dead = [{ ...plain, id: 51, void: true, posted: false }];
  assert.equal(demo.togglePosted(dead, 51).entries[0].posted, false);
  assert.equal(demo.togglePosted(dead, 999).entries, dead, 'unknown id changes nothing');
});

test('isPayrollRow matches only pay- and void- keys', async () => {
  const demo = await load('src/demo.ts');
  assert.equal(demo.isPayrollRow({ key: 'pay-505' }), true);
  assert.equal(demo.isPayrollRow({ key: 'void-505' }), true);
  assert.equal(demo.isPayrollRow({ key: 'dep-1' }), false);
  assert.equal(demo.isPayrollRow({}), false);
  assert.equal(demo.isPayrollRow(undefined), false);
});

// The shared rule must be what the screens call: togglePost and addEntry both go through it,
// so an edit of a pay-/void- row from the journal form is refused with the same reason.
test('main.tsx routes un-post and journal edits of Payroll rows through the shared rule', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('src/main.tsx', 'utf8');
  assert.match(src, /togglePosted\(entriesRef\.current, id\)/);
  assert.match(src, /isPayrollRow\(entriesRef\.current\.find\(e => e\.id === d\.id\)\)/);
  assert.doesNotMatch(src, /e\.key\?\.startsWith\('void-'\)/);
});
