import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' } });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

// Card 278: a keyed backup row that matches an entry the browser made is added, not skipped.
// The import result has to show it, otherwise the money silently doubles.
const STATS = {
  addedAccounts: 2, addedCustomers: 0, addedVendors: 0, addedEmployees: 0, addedItems: 0,
  addedSalesTaxes: 0, addedTaxAgencies: 0, addedCreditMemos: 0, addedVendorCreditMemos: 0,
  addedEntries: 3, skippedEntries: 1,
  possibleDuplicates: [
    { date: '2026-01-31', ref: 'SJ-12', memo: 'Synthetic accrual', amount: 125.5 },
    { date: '2026-02-28', ref: '', memo: '', amount: 0 },
  ],
};

test('MergeStats type carries the server possibleDuplicates shape', async () => {
  const src = await readFile('src/company.ts', 'utf8');
  assert.match(src, /export type PossibleDuplicate = \{ date: string; ref: string; memo: string; amount: number \};/);
  assert.match(src, /possibleDuplicates\?: PossibleDuplicate\[\];/);
});

test('the merge result keeps the added and skipped counts', async () => {
  const { mergeResultMessage } = await load('src/ImportCompany.tsx');
  const text = mergeResultMessage({ ...STATS, possibleDuplicates: [] });
  assert.equal(text, 'Import merged: 3 new journal entries added, 1 matching entry skipped, 2 accounts added.');
});

test('the merge result lists every possible duplicate with date, ref, memo and amount', async () => {
  const { mergeResultMessage } = await load('src/ImportCompany.tsx');
  const text = mergeResultMessage(STATS);
  assert.match(text, /Possible duplicates added — please review:/);
  assert.match(text, /2026-01-31 SJ-12 Synthetic accrual 125\.50/);
  assert.match(text, /2026-02-28 no ref no memo 0\.00/);
});

test('the list stops at the 50 rows the server can return', async () => {
  const { mergeResultMessage } = await load('src/ImportCompany.tsx');
  const rows = Array.from({ length: 60 }, (_, i) => ({ date: `2026-03-${String((i % 28) + 1).padStart(2, '0')}`, ref: `R${i}`, memo: 'Synthetic', amount: i }));
  const text = mergeResultMessage({ ...STATS, possibleDuplicates: rows });
  assert.match(text, / R0 /);
  assert.match(text, / R49 /);
  assert.doesNotMatch(text, / R50 /);
});
