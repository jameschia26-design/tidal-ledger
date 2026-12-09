import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 274: every journal row the browser creates needs a stable key before its
// first save, so the save can upsert that one row instead of uploading the journal.
async function load(entry) {
  const result = await build({
    entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const { newEntryKey, withEntryKeys } = await load('src/asset-keys.ts');

test('a keyless row created on screen gets a key that is not already used', () => {
  const rows = [{ key: 'je-existing', memo: 'saved row' }, { memo: 'manual row' }];
  const keyed = withEntryKeys(rows);
  assert.equal(keyed[0].key, 'je-existing');
  assert.match(keyed[1].key, /^je-/);
  assert.notEqual(keyed[1].key, keyed[0].key);
  // Saving or retrying the same list must not rename the row.
  assert.deepEqual(withEntryKeys(keyed), keyed);
});

test('a generated key steps over collisions with keys already in the company', () => {
  let n = 0;
  const make = () => `je-${n++}`;
  assert.equal(newEntryKey(['je-0', 'je-1'], make), 'je-2');
});

test('only rows without a key are changed', () => {
  const rows = [{ key: 'dep-FA1-2026-01', memo: 'fixed asset' }, { key: '', memo: 'blank key' }, { memo: 'missing key' }];
  const keyed = withEntryKeys(rows);
  assert.equal(keyed[0].key, 'dep-FA1-2026-01');
  assert.match(keyed[1].key, /^je-/);
  assert.match(keyed[2].key, /^je-/);
  assert.notEqual(keyed[1].key, keyed[2].key);
});
