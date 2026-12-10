import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 322 register balance: deposit tickets are worksheets (Receive Money already
// posted the cash), so their rows are informational and add nothing to the balance.
// Journal posted cash lines are the sole money source; a saved check appears once,
// paired to its journal key instead of twice.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const demo = await load('src/demo.ts');

function company() {
  demo.applySeed({ company: 'Balance Co', accounts: [
    { id: '1000', desc: 'Synthetic Cash', type: 'Cash', typeCode: '' },
    { id: '6500', desc: 'Synthetic Expense', type: 'Expense', typeCode: '' },
    { id: '4000', desc: 'Synthetic Income', type: 'Income', typeCode: '' },
  ], customers: [], vendors: [], entries: [] });
}

const FUNDING = {
  id: 1, key: 'FUND4', date: '2026-12-05', ref: 'FUND4', memo: 'Synthetic funding', posted: true,
  lines: [
    { account: '1000', desc: 'Synthetic funding', debit: 1000, credit: 0 },
    { account: '4000', desc: 'Synthetic funding', debit: 0, credit: 1000 },
  ],
};

// The check's own journal row: paired to the saved check below, never listed twice.
const CHECK_JOURNAL = {
  id: 2, key: 'check:1000:103', date: '2026-12-06', ref: '103', memo: 'Synthetic expense', posted: true,
  lines: [
    { account: '6500', desc: 'Synthetic expense', debit: 25, credit: 0 },
    { account: '1000', desc: 'Check 103', debit: 0, credit: 25 },
  ],
};

const CHECK = {
  id: 'check:1000:103', account: '1000', number: '103', date: '2026-12-06',
  payee: 'Synthetic Vendor A', amount: 25, expense: '6500',
};

const WORKSHEET = { id: 'DEP-1', date: '2026-12-07', account: '1000', receipts: [], total: 150, memo: 'Synthetic deposit' };

const balance = rows => rows.filter(r => !r.void).reduce((a, r) => a + r.deposit - r.payment, 0);

test('worksheet deposit adds nothing: 1000 journal cash minus 25 check is 975, not 1125', () => {
  company();
  const rows = demo.bankRegisterRows({
    account: '1000', entries: [FUNDING, CHECK_JOURNAL],
    checks: [CHECK], deposits: [WORKSHEET], session: [], recs: [],
  });
  const fund = rows.find(r => r.rowKey === 'je:FUND4');
  assert.ok(fund, 'the FUND4 posted cash line is in the register');
  assert.equal(fund.deposit, 1000);
  assert.equal(fund.account, '1000');
  const dep = rows.find(r => r.rowKey === 'dep:DEP-1');
  assert.ok(dep, 'the deposit ticket is still listed for reference');
  assert.equal(dep.source, 'deposit');
  assert.equal(dep.deposit, 0, 'a worksheet ticket posts no cash');
  assert.equal(dep.payment, 0);
  assert.equal(dep.account, '1000');
  assert.equal(rows.some(r => r.rowKey.startsWith('je:check:1000:103')), false,
    'the check journal row is paired to the saved check, not listed twice');
  assert.equal(rows.filter(r => r.ref === '103' && r.payment > 0).length, 1, 'exactly one check row');
  assert.equal(balance(rows), 975);
});

test('empty journal plus a deposit worksheet balances zero, not the ticket total', () => {
  company();
  const rows = demo.bankRegisterRows({
    account: '1000', entries: [], checks: [], deposits: [WORKSHEET], session: [], recs: [],
  });
  assert.ok(rows.some(r => r.rowKey === 'dep:DEP-1'), 'the ticket is still listed');
  assert.equal(balance(rows), 0);
});

test('cleared and reconciliation math ignore the worksheet ticket', () => {
  company();
  const recs = [{ account: '1000', date: '2026-12-31', endingCents: 100000, cleared: ['je:FUND4', 'dep:DEP-1'] }];
  const rows = demo.bankRegisterRows({
    account: '1000', entries: [FUNDING, CHECK_JOURNAL],
    checks: [CHECK], deposits: [WORKSHEET], session: [], recs,
  });
  const live = rows.filter(r => !r.void);
  assert.equal(live.find(r => r.rowKey === 'je:FUND4').cleared, true);
  assert.equal(live.find(r => r.rowKey === 'dep:DEP-1').cleared, true, 'the stored clear mark survives');
  const outstandingChecks = live.filter(r => !r.cleared && r.payment > 0).reduce((a, r) => a + r.payment, 0);
  const depositsInTransit = live.filter(r => !r.cleared && r.deposit > 0).reduce((a, r) => a + r.deposit, 0);
  const bookBal = live.reduce((a, r) => a + r.deposit - r.payment, 0);
  assert.equal(outstandingChecks, 25);
  assert.equal(depositsInTransit, 0, 'an uncleared worksheet is not money in transit');
  assert.equal(bookBal, 975);
  assert.equal(1000 - outstandingChecks + depositsInTransit - bookBal, 0, 'the statement reconciles');
});

test('rows for another cash account never leak in', () => {
  company();
  const rows = demo.bankRegisterRows({
    account: '1000', entries: [FUNDING, CHECK_JOURNAL], checks: [CHECK],
    deposits: [{ ...WORKSHEET, id: 'DEP-2', account: '2000' }], session: [], recs: [],
  });
  assert.equal(rows.some(r => r.account !== '1000'), false);
  assert.equal(balance(rows), 975);
});
