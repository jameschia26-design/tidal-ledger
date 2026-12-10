import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 314: money is exact cents. These checks fail before the shared helper
// existed (the module does not build) and stay red if any path drifts back to
// float sums or a different rounding rule.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

// The helper card 314 replaced, kept here only to show the drift it allowed.
const oldMoney = (n) => Math.round(n * 100) / 100;

test('the shared helper sums 10,000 odd-cent amounts to exact cents', async () => {
  const money = await load('src/money.ts');
  const values = [0.07, 0.01, 0.1, 19.99];
  const all = Array.from({ length: 2500 }, () => values).flat();
  assert.equal(all.length, 10000);
  assert.equal(money.sumCents(all), 5042500);
  assert.equal(money.fromCents(money.sumCents(all)), 50425);
  // The old float total is not the decimal total: that residue is what drifted into saves.
  const oldTotal = all.reduce((total, n) => total + n, 0);
  assert.notEqual(oldTotal, 50425);
});

test('a 10,000-row journal balances to 0.00 through the trial totals path', async () => {
  const money = await load('src/money.ts');
  const demo = await load('src/demo.ts');
  const values = [0.07, 0.01, 0.1, 19.99];
  const entries = [];
  for (let i = 0; i < 2500; i++) {
    for (const amount of values) {
      const id = entries.length + 1;
      entries.push({ id, date: '2026-12-05', ref: `JE-${id}`, memo: 'cents check', posted: true, lines: [
        { account: '1000', desc: 'Cash', debit: amount, credit: 0 },
        { account: '2000', desc: 'Sales', debit: 0, credit: amount },
      ] });
    }
  }
  assert.equal(entries.length, 10000);
  const bals = demo.balances(entries, '2026-12-31', true);
  const rows = ['1000', '2000'].map(id => {
    const v = bals.get(id) ?? 0;
    return { id, desc: id, debit: v > 0 ? v : 0, credit: v < 0 ? -v : 0 };
  });
  const totals = demo.trialTotals(rows);
  assert.equal(totals.debitCents, 5042500);
  assert.equal(totals.creditCents, 5042500);
  assert.equal(totals.debitCents - totals.creditCents, 0);
  assert.equal(money.fromCents(totals.debitCents), 50425);
});

test('7.5% tax rounds half up and does not drift over 1,000 invoices', async () => {
  const money = await load('src/money.ts');
  const demo = await load('src/demo.ts');
  // 3.80 × 7.5% is exactly 28.5 cents: half up is 29 cents, the old float helper said 28.
  assert.equal(demo.taxAmount(3.8, 7.5), 0.29);
  assert.equal(oldMoney(3.8 * 7.5 / 100), 0.28);
  // 19.90 × 7.5% is 1.4925 → 1.49; a thousand of them is exactly 1,490.00.
  const tax = demo.taxAmount(19.9, 7.5);
  assert.equal(tax, 1.49);
  assert.equal(money.sumCents(Array.from({ length: 1000 }, () => tax)), 149000);
  assert.equal(money.fromCents(money.sumCents(Array.from({ length: 1000 }, () => tax))), 1490);
  const oldTotal = Array.from({ length: 1000 }, () => tax).reduce((total, n) => total + n, 0);
  assert.notEqual(oldTotal, 1490);
});

test('a value written back from cents never carries a third decimal', async () => {
  const money = await load('src/money.ts');
  assert.equal(money.roundMoney(2.675), 2.68);
  assert.equal(money.roundMoney(0.30000000000000004), 0.3);
  assert.equal(JSON.stringify(money.roundMoney(10.005)), '10.01');
  assert.equal(JSON.stringify(money.roundMoney(0.1 + 0.2)), '0.3');
  assert.equal(JSON.stringify(money.roundMoney(-1.005)), '-1.01');
});
