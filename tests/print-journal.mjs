import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const demo = await load('src/demo.ts');

test('cash flow CSV carries the ticked rows and their total', () => {
  const csv = demo.cashFlowCsv('Starting Cash', [
    { account: '1000', desc: 'Operating Cash', amount: '40000' },
    { account: '1200', desc: 'Accounts Receivable', amount: '18000' },
  ], 58000);
  assert.equal(csv.split('\n')[0], 'Cash Flow Manager,Starting Cash');
  assert.match(csv, /Account ID,Description,Starting Balance/);
  assert.match(csv, /1200,Accounts Receivable,18000/);
  assert.match(csv, /Total,58000\.00/);
});

test('budget CSV keeps the month headers and each account row', () => {
  const months = ['1/31/26', '2/28/26'];
  const csv = demo.budgetCsv(months, [{ id: '4000', name: 'Sales', total: 250, cells: ['100', '150'] }]);
  const [head, ...rows] = csv.trim().split('\n');
  assert.equal(head, 'Account ID,Account Name,Total,1/31/26,2/28/26');
  assert.equal(rows[0], '4000,Sales,250.00,100,150');
});

test('document lookup matches plain and split receipt references only', () => {
  const entry = (id, ref) => ({ id, date: '2026-12-05', ref, memo: '', posted: true, lines: [] });
  const entries = [entry(1, 'INV001'), entry(2, 'A001-INV001'), entry(3, 'BILL001')];
  assert.equal(demo.documentEntryFor(entries, 'INV001')?.id, 1);
  assert.equal(demo.documentEntryFor(entries, 'A001-INV001')?.id, 2, 'split receipt ref is <applyId>-<invoiceId>');
  assert.equal(demo.documentEntryFor(entries, 'BILL001')?.id, 3);
  assert.equal(demo.documentEntryFor(entries, 'A001'), undefined);
  assert.equal(demo.documentEntryFor(entries, ''), undefined);
});

test('print stylesheet hides app chrome and Undo is gone from the menu', () => {
  const css = readFileSync('src/style.css', 'utf8');
  const print = css.slice(css.indexOf('@media print'));
  for (const sel of ['.topmenu', '.navpane', '.statusbar', '.rtoolbar', '.coach-tip']) {
    assert.ok(print.includes(sel), `${sel} must be hidden when printing`);
  }
  assert.match(css, /@page\s*\{\s*margin/);
  assert.ok(print.includes('page-break-inside:avoid'), 'table rows must not split across pages');
  assert.ok(!readFileSync('src/main.tsx', 'utf8').includes("label: 'Undo'"), 'Edit > Undo must be removed');
});
