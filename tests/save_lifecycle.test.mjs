import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const { canSwitchCompany, saveAckKey, writeSaveAck, readSaveAck } = await load('src/save-lifecycle.ts');

const SAVING = 'Changes are still being saved. Wait until “All changes saved” before switching companies.';
const CONFLICT = 'This company has unsaved conflicting changes. Choose Retry before switching.';

const storage = () => {
  const rows = new Map();
  return { getItem: key => (rows.has(key) ? rows.get(key) : null), setItem: (key, value) => rows.set(key, String(value)) };
};

test('switching is allowed only when every save path is quiet', () => {
  assert.deepEqual(canSwitchCompany({}), { ok: true });
  assert.deepEqual(canSwitchCompany({ status: 'saved', editsPending: false }), { ok: true });
  for (const state of [
    { busy: true }, { pending: true }, { editsPending: true }, { debounceArmed: true },
    { retryArmed: true }, { status: 'saving' }, { status: 'failed' },
  ]) {
    assert.deepEqual(canSwitchCompany(state), { ok: false, reason: SAVING });
  }
});

test('a conflict blocks the switch until Retry, even when nothing is in flight', () => {
  assert.deepEqual(canSwitchCompany({ status: 'conflict' }), { ok: false, reason: CONFLICT });
  assert.deepEqual(canSwitchCompany({ resolving: true, status: 'saved' }), { ok: false, reason: CONFLICT });
});

test('a save acknowledgement round-trips per binding and company', () => {
  const store = storage();
  writeSaveAck(store, 'binding-a', 'company-1', 7, 42);
  assert.deepEqual(readSaveAck(store, 'binding-a', 'company-1'), { rev: 7, editSeq: 42 });
  assert.equal(readSaveAck(store, 'binding-b', 'company-1'), null);
  assert.equal(readSaveAck(store, 'binding-a', 'company-2'), null);

  writeSaveAck(store, 'binding-a', 'company-1', 8, 43);
  assert.deepEqual(readSaveAck(store, 'binding-a', 'company-1'), { rev: 8, editSeq: 43 });
});

test('the acknowledgement key carries both identities', () => {
  const key = saveAckKey('binding-a', 'company-1');
  assert.ok(key.includes(encodeURIComponent('binding-a')));
  assert.ok(key.includes(encodeURIComponent('company-1')));
  assert.notEqual(key, saveAckKey('binding-b', 'company-1'));
});

test('bad or unavailable storage never throws and reads as no acknowledgement', () => {
  const store = storage();
  store.setItem(saveAckKey('b', 'c'), '{not json');
  assert.equal(readSaveAck(store, 'b', 'c'), null);
  store.setItem(saveAckKey('b', 'c'), JSON.stringify({ rev: '7', editSeq: 1 }));
  assert.equal(readSaveAck(store, 'b', 'c'), null);

  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  assert.doesNotThrow(() => writeSaveAck(broken, 'b', 'c', 1, 1));
  assert.equal(readSaveAck(broken, 'b', 'c'), null);
  assert.doesNotThrow(() => writeSaveAck(null, 'b', 'c', 1, 1));
  assert.equal(readSaveAck(undefined, 'b', 'c'), null);
});
