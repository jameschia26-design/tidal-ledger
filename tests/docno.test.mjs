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

const ids = (...list) => list.map(id => ({ id }));

test('a new invoice number skips a gap and never repeats an existing one', async () => {
  const { nextDocNo } = await load('src/demo.ts');
  // INV002 is absent: the old length+1 rule would hand out INV003 a second time.
  assert.equal(nextDocNo('INV', ids('INV001', 'INV003')), 'INV004');
  assert.equal(nextDocNo('INV', ids('INV001', 'INV002')), 'INV003');
  assert.equal(nextDocNo('INV', []), 'INV001');
});

test('a number held by another sales document type is never handed out again', async () => {
  const { nextDocNo } = await load('src/demo.ts');
  // Only a receipt-style record carries INV005; the next invoice must still move past it.
  assert.equal(nextDocNo('INV', [...ids('INV001'), { id: 'INV005' }, ...ids('Q001', 'SO009', 'CM002', 'A001-INV001')]), 'INV006');
  assert.equal(nextDocNo('Q', ids('Q001', 'INV009')), 'Q002');
});

test('consecutive runs of a template with a past date each take a fresh number', async () => {
  const { nextDocNo } = await load('src/demo.ts');
  const docs = ids('INV001', 'INV003');
  for (let run = 0; run < 3; run++) docs.push({ id: nextDocNo('INV', docs) });
  const made = docs.slice(2).map(d => d.id);
  assert.deepEqual(made, ['INV004', 'INV005', 'INV006']);
  assert.equal(new Set(docs.map(d => d.id)).size, docs.length);
});

test('numbers past 999 keep growing and ids of other shapes are ignored', async () => {
  const { nextDocNo } = await load('src/demo.ts');
  assert.equal(nextDocNo('INV', ids('INV999')), 'INV1000');
  assert.equal(nextDocNo('INV', ids('INVX', 'XINV050', 'INV-7', 'MEM009')), 'INV001');
});

test('a deleted template does not hand its id to the next one (MEM002 reused)', async () => {
  const { nextDocNo } = await load('src/demo.ts');
  // Old rule: length+1 = MEM002 again while MEM002 still exists.
  assert.equal(nextDocNo('MEM', ids('MEM002')), 'MEM003');
  assert.equal(nextDocNo('MEM', ids('MEM002', 'MEM003')), 'MEM004');
});

test('split receipt apply ids (A003-INV001) count toward the next receipt number', async () => {
  const { nextDocNo } = await load('src/demo.ts');
  assert.equal(nextDocNo('A', ids('A003-INV001', 'A003-INV002')), 'A004');
  assert.equal(nextDocNo('R', ids('R001', 'A009-INV001')), 'R002');
});

// Every document-creating screen must number through nextDocNo, never a
// length-based counter that can repeat a number after a gap.
test('no sales, memorized, bill, PO or receipt screen numbers by list length', async () => {
  const { readFileSync } = await import('node:fs');
  const files = ['src/modules/sales.tsx', 'src/modules/memorized.tsx', 'src/modules/purchases.tsx', 'src/modules/gl.tsx'];
  const offenders = [];
  for (const f of files) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/length \+ 1\)/.test(line) && /padStart\(3/.test(line)) offenders.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});
