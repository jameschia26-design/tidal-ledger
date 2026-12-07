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

// Card 246 audit: a void leaves a reversal row that the journal screen keeps for audit.
// A report must not list or total that row, or its debit/credit totals disagree with the
// trial balance that already excludes it.
const CHECK = {
  date: '2026-12-05', id: 'E001', name: 'Synthetic Employee A', gross: 900, net: 719.5, cash: '1000', deductions: 180.5, checkNo: '505',
  taxes: [
    { id: 'CPF', name: 'CPF', employee: 180, employer: 153, liability: '2250', expense: '7010' },
    { id: 'SDL', name: 'Skills Development Levy', employee: 0, employer: 2.25, liability: '2260', expense: '7010' },
    { id: 'SHG', name: 'Self-Help Group (CDAC)', employee: 0.5, employer: 0, liability: '2270' },
  ],
};

function posted(demo) {
  const out = demo.documentEntry('payroll', CHECK, '1000');
  assert.ok(out.entry, out.reason);
  return { id: 1, ...out.entry };
}

function totals(list) {
  let debit = 0, credit = 0;
  for (const e of list) for (const l of e.lines) { debit += l.debit; credit += l.credit; }
  return { debit: Math.round(debit * 100), credit: Math.round(credit * 100) };
}

test('a report lists the dated reversal while it is live and drops it once the check is unvoided', async () => {
  const demo = await load('src/demo.ts');
  const orig = posted(demo);
  const voided = demo.applyPayVoid([orig], CHECK, true, '2026-12-10', demo.PERIODS, demo.ACCOUNTS);
  assert.ok(voided.entries, voided.reason);
  const unvoided = demo.applyPayVoid(voided.entries, voided.check, false, '', demo.PERIODS, demo.ACCOUNTS);
  assert.ok(unvoided.entries, unvoided.reason);

  // While the check is void the reversal is a real posting: the report shows both rows.
  const live = demo.reportEntries(voided.entries);
  assert.ok(live.some(e => e.key === 'pay-505'), 'the check row stays listed');
  assert.ok(live.some(e => e.key === 'void-505' && e.date === '2026-12-10'), 'the dated reversal is listed');

  // After the unvoid the reversal stays in the journal for audit but no report counts it.
  const after = demo.reportEntries(unvoided.entries);
  assert.ok(after.some(e => e.key === 'pay-505'), 'the check row is still listed');
  assert.equal(after.filter(e => e.key === 'void-505').length, 0, 'the voided reversal is not listed');

  // Report totals equal the balances for the same rows: both are in balance.
  assert.deepEqual(totals(after), totals([orig]));
  const t = totals(after);
  assert.equal(t.debit, t.credit);
  const bals = demo.balances(after, '2026-12-31', true);
  const sum = [...bals.values()].reduce((n, v) => n + v, 0);
  assert.equal(Math.round(sum * 100), 0, 'the listed rows net to zero, as a balanced journal does');
});
