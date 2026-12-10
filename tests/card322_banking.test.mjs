import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 322: written checks post once, keep their number, void with a reversal, and
// the register and reconciliation read the stored journal instead of the fixture.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const demo = await load('src/demo.ts');
const session = await load('src/session.ts');
const reconcile = await load('src/reconcile.ts');

function company(accounts = [
  { id: '1000', desc: 'Synthetic Cash', type: 'Cash', typeCode: '' },
  { id: '6500', desc: 'Synthetic Expense', type: 'Expense', typeCode: '' },
  { id: '4000', desc: 'Synthetic Income', type: 'Income', typeCode: '' },
]) {
  demo.applySeed({ company: 'Check Co', accounts, customers: [], vendors: [], entries: [] });
}

const CHECK = {
  id: 'check:1000:103', account: '1000', number: '103', date: '2026-12-05',
  payee: 'Synthetic Vendor A', amount: 150.5, expense: '6500',
  description: 'Synthetic expense', memo: 'Synthetic memo',
};

const JOURNAL = [{
  id: 1, key: 'funding', date: '2026-12-05', ref: 'JE-1', memo: 'Synthetic funding', posted: true,
  lines: [
    { account: '1000', desc: 'Synthetic funding', debit: 1250, credit: 0 },
    { account: '4000', desc: 'Synthetic funding', debit: 0, credit: 1250 },
  ],
}];

test('a written check posts one balanced entry under a stable check key', () => {
  company();
  const out = demo.documentEntry('check', CHECK);
  assert.ok(out.entry, out.reason);
  assert.equal(out.entry.key, 'check:1000:103', 'the posting key is the account and number');
  assert.deepEqual(out.entry.lines, [
    { account: '6500', desc: 'Synthetic expense', debit: 150.5, credit: 0 },
    { account: '1000', desc: 'Check 103', debit: 0, credit: 150.5 },
  ]);
  const again = demo.documentEntry('check', CHECK);
  assert.equal(again.entry.key, out.entry.key, 're-running the same check keeps one key');
});

test('a check with a missing account or a closed period is refused with a reason', () => {
  company();
  const missing = demo.documentEntry('check', { ...CHECK, account: '9999' });
  assert.match(missing.reason, /9999|cash/i);
  const before = demo.documentEntry('check', CHECK);
  assert.ok(before.entry, before.reason);
  const closed = demo.PERIODS.find(p => p.start <= CHECK.date && CHECK.date <= p.end);
  const saved = closed.status;
  closed.status = 'Closed';
  const refused = demo.documentEntry('check', CHECK);
  closed.status = saved;
  assert.match(refused.reason, /Closed period/);
});

test('the next check number comes from stored checks and register rows, never reused', () => {
  company();
  const checks = [
    { ...CHECK, id: 'check:1000:101', number: '101' },
    { ...CHECK, id: 'check:1000:105', number: '105' },
  ];
  const rows = [
    { date: '2026-12-05', ref: '110', desc: '', payment: 1, deposit: 0, cleared: false, account: '1000' },
    { date: '2026-12-05', ref: '9', desc: '', payment: 1, deposit: 0, cleared: false, account: '2000' },
  ];
  assert.equal(demo.nextCheckNumber(checks, rows, '1000'), '111');
  assert.equal(demo.checkNumberInUse(checks, rows, '1000', '105'), true);
  assert.equal(demo.checkNumberInUse(checks, rows, '1000', '111'), false);
  assert.equal(demo.checkNumberInUse(checks, rows, '2000', '105'), false, 'another account may use the number');
});

test('voiding a check stores a reversal and marks the check, never deleting it', () => {
  company();
  const posted = demo.documentEntry('check', CHECK);
  assert.ok(posted.entry, posted.reason);
  const out = demo.checkVoidEntry(CHECK, { id: 1, ...posted.entry }, '2026-12-06');
  assert.ok(out.entry, out.reason);
  assert.equal(out.entry.key, 'void-check:1000:103');
  assert.equal(out.entry.date, '2026-12-06');
  assert.deepEqual(out.entry.lines, [
    { account: '6500', desc: 'Void Synthetic expense', debit: 0, credit: 150.5 },
    { account: '1000', desc: 'Void Check 103', debit: 150.5, credit: 0 },
  ]);
  assert.match(demo.checkVoidEntry({ ...CHECK, void: true }, { id: 1, ...posted.entry }, '2026-12-06').reason, /already void/);
  assert.match(demo.checkVoidEntry(CHECK, { id: 1, ...posted.entry }, '2026-12-04').reason, /before the check date/);
  assert.match(demo.checkVoidEntry(CHECK, undefined, '2026-12-06').reason, /no posted journal entry/i);
});

test('the register lists posted cash lines, saved checks and deposits with stored clear marks', () => {
  company();
  const checks = [{ ...CHECK, void: false }];
  const deposits = [{ id: 'DEP-1', date: '2026-12-07', account: '1000', receipts: [], total: 50, memo: 'Synthetic deposit' }];
  const recs = [{
    account: '1000', date: '2026-12-31', endingCents: 12345,
    cleared: ['je:funding', 'check:1000:103'],
  }];
  const rows = demo.bankRegisterRows({ account: '1000', entries: JOURNAL, checks, deposits, session: [], recs });
  const journal = rows.find(r => r.rowKey === 'je:funding');
  assert.ok(journal, 'the posted cash line is in the register');
  assert.equal(journal.deposit, 1250);
  assert.equal(journal.cleared, true, 'the stored reconciliation clears it');
  const check = rows.find(r => r.rowKey === 'check:1000:103');
  assert.ok(check, 'the saved check is in the register');
  assert.equal(check.payment, 150.5);
  assert.equal(check.source, 'check');
  const deposit = rows.find(r => r.rowKey === 'dep:DEP-1');
  assert.ok(deposit, 'the saved deposit is in the register');
  assert.equal(deposit.deposit, 0, 'a non-posting deposit ticket cannot add cash twice');
  assert.equal(rows.some(r => r.account === '6500'), false, 'only the chosen cash account lists');

  // A server round trip: records are plain JSON and come back unchanged.
  const saved = JSON.parse(JSON.stringify({ checks, recs, deposits }));
  const after = demo.bankRegisterRows({ account: '1000', entries: JOURNAL, ...saved, session: [] });
  assert.equal(after.find(r => r.rowKey === 'check:1000:103').cleared, true, 'the cleared mark survives reload');
  assert.equal(after.find(r => r.rowKey === 'check:1000:103').payment, 150.5);
});

test('voided checks stay listed, marked void, and keep their stored number', () => {
  company();
  const rows = demo.bankRegisterRows({
    account: '1000', entries: [], session: [], deposits: [], recs: [],
    checks: [{ ...CHECK, void: true, voidDate: '2026-12-06' }],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].void, true);
  assert.equal(rows[0].ref, '103');
  assert.equal(demo.nextCheckNumber([{ ...CHECK, void: true }], [], '1000'), '104');
});

test('bank checks and reconciliations travel in the saved records document', () => {
  assert.ok(session.PERSISTED_KEYS.includes('bank.checks'));
  assert.ok(session.PERSISTED_KEYS.includes('bank.reconciliations'));
  assert.ok(reconcile.RECORD_KEYS.includes('bank.checks'));
  assert.ok(reconcile.RECORD_KEYS.includes('bank.reconciliations'));
});
