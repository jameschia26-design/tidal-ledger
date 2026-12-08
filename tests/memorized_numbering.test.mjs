import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Card 248: a memorized run numbers its document from the live records (nextDocNo), never
// from a local list length, which repeats the only existing number once a gap or a
// lagging list exists. Every document-creating screen follows the same rule.
const FILES = ['src/modules/memorized.tsx', 'src/modules/sales.tsx', 'src/modules/purchases.tsx', 'src/modules/gl.tsx'];

test('no document screen numbers by list length (length + 1)', () => {
  const offenders = [];
  for (const f of FILES) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/(length|\.length)\s*\+\s*1/.test(line) && /padStart\(3/.test(line)) offenders.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test('memorized invoice and bill runs number through nextDocNo over the live lists', () => {
  const src = readFileSync('src/modules/memorized.tsx', 'utf8');
  assert.match(src, /id: nextDocNo\('INV', invoices, \.\.\.salesDocLists\(\)\)/);
  assert.match(src, /id: nextDocNo\('BILL', bills\)/);
  assert.doesNotMatch(src, /const nextNo = /);
});
