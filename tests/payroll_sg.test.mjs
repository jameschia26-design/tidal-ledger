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

test('CPF uses the effective-dated ceiling and age band', async () => {
  const sg = await load('src/payroll-sg.ts');
  assert.deepEqual(sg.calculateCPF(900, '1985-03-12', 'Citizen', '2026-12'), { employee: 180, employer: 153, total: 333, subject: 900 });
  assert.deepEqual(sg.calculateCPF(10000, '1985-03-12', 'Citizen', '2026-12'), { employee: 1600, employer: 1360, total: 2960, subject: 8000 });
  assert.deepEqual(sg.calculateCPF(900, '1985-03-12', 'EP', '2026-12'), { employee: 0, employer: 0, total: 0, subject: 0 });
});

test('SHG picks the fund from override, religion or race, and SDL clamps to its limits', async () => {
  const sg = await load('src/payroll-sg.ts');
  assert.deepEqual(sg.calculateSHG(900, 'Chinese', 'Buddhist', 'Citizen'), { type: 'CDAC', deduction: 0.5 });
  assert.deepEqual(sg.calculateSHG(900, 'Chinese', 'Muslim', 'Citizen'), { type: 'MBMF', deduction: 3 });
  assert.deepEqual(sg.calculateSHG(900, 'Chinese', 'Buddhist', 'Citizen', 'None'), { type: 'None', deduction: 0 });
  assert.equal(sg.calculateSDL(900, 0.25, 4500, 2, 11.25), 2.25);
  assert.equal(sg.calculateSDL(200, 0.25, 4500, 2, 11.25), 2);
  assert.equal(sg.calculateSDL(10000, 0.25, 4500, 2, 11.25), 11.25);
});

test('a payroll check posts gross, employee and employer taxes, and net in balance', async () => {
  const demo = await load('src/demo.ts');
  const out = demo.documentEntry('payroll', {
    date: '2026-12-05', id: 'E001', name: 'Synthetic Employee A', gross: 900, net: 719.5, cash: '1000', deductions: 180.5, checkNo: '503',
    taxes: [
      { id: 'CPF', name: 'CPF', employee: 180, employer: 153, liability: '2250', expense: '7010' },
      { id: 'SDL', name: 'Skills Development Levy', employee: 0, employer: 2.25, liability: '2260', expense: '7010' },
      { id: 'SHG', name: 'Self-Help Group (CDAC)', employee: 0.5, employer: 0, liability: '2270' },
    ],
  }, '1000');
  assert.ok(out.entry, out.reason);
  const debit = out.entry.lines.reduce((n, l) => n + l.debit, 0);
  const credit = out.entry.lines.reduce((n, l) => n + l.credit, 0);
  assert.equal(Math.round(debit * 100), Math.round(credit * 100));
  assert.equal(out.entry.ref, 'PAY-503');
  assert.ok(out.entry.lines.some(l => l.account === '2250' && l.credit === 333));
});

test('a payroll check carries a pay- key so the journal cannot post it twice', async () => {
  const demo = await load('src/demo.ts');
  const check = {
    date: '2026-12-05', id: 'E001', name: 'Synthetic Employee A', gross: 900, net: 719.5, cash: '1000', deductions: 180.5, checkNo: '503',
    taxes: [{ id: 'CPF', name: 'CPF', employee: 180, employer: 153, liability: '2250', expense: '7010' }],
  };
  const first = demo.documentEntry('payroll', check, '1000');
  assert.ok(first.entry, first.reason);
  assert.equal(first.entry.key, 'pay-503');
  const again = demo.documentEntry('payroll', check, '1000');
  assert.equal(again.entry.key, first.entry.key);
});

test('a voided journal row no longer counts in balances', async () => {
  const demo = await load('src/demo.ts');
  const line = (account, debit, credit) => ({ account, desc: '', debit, credit });
  const live = { id: 1, date: '2026-12-05', ref: 'PAY-504', memo: '', posted: true, lines: [line('7000', 900, 0), line('1000', 0, 900)] };
  const voided = { id: 2, key: 'pay-503', date: '2026-12-05', ref: 'PAY-503', memo: '', posted: false, void: true, lines: [line('7000', 900, 0), line('1000', 0, 900)] };
  const b = demo.balances([live, voided], '2026-12-31', false);
  assert.equal(b.get('7000'), 900);
  assert.equal(b.get('1000'), -900);
});
