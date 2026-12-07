import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Same loader as frontend-safety.mjs: bundle the TS module for Node.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

test('postText reports a success message and a real failure reason separately', async () => {
  const { postText } = await load('src/modules/sales.tsx');
  assert.equal(postText({ ok: true, message: 'Posted A002-INV001 to the general journal.' }), 'Posted A002-INV001 to the general journal.');
  assert.equal(postText({ ok: false, reason: 'No accounts receivable account in this company\'s chart, so nothing posted.' }),
    'No accounts receivable account in this company\'s chart, so nothing posted.');
  assert.equal(postText(undefined), 'Nothing posted.');
});

test('the shared period list carries 24 months and one Current period', async () => {
  const demo = await load('src/demo.ts');
  assert.equal(demo.PERIODS.length, 24);
  assert.deepEqual(demo.PERIODS.map(p => p.n), Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(demo.PERIODS.filter(p => p.status === 'Current').length, 1);
  demo.setCurrentPeriod(15);
  const byNo = n => demo.PERIODS.find(p => p.n === n);
  assert.equal(byNo(15).status, 'Current');
  assert.equal(byNo(12).status, 'Open');
  assert.equal(byNo(5).status, 'Closed');
  assert.equal(demo.PERIODS.filter(p => p.status === 'Current').length, 1);
});
