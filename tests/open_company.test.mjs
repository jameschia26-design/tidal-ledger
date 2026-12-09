import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' } });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function sink() {
  const seen = { saved: [], deleted: [], savedError: '', deletedError: '' };
  return {
    seen,
    saved: rows => { seen.saved = rows; },
    deleted: rows => { seen.deleted = rows; },
    savedError: message => { seen.savedError = message; },
    deletedError: message => { seen.deletedError = message; },
  };
}

// Card 279: opening the company list must not couple the active companies to the
// Recently Deleted endpoint. A deleted-list failure leaves the active list usable
// and shows its own message instead of blanking the dialog.
test('deleted endpoint failure still lists active companies', async () => {
  const ui = await load('src/ui/common.tsx');
  globalThis.fetch = async url => (url === '/api/v1/companies/deleted'
    ? response({ error: 'unavailable' }, 500)
    : response({ companies: [{ id: '0123456789abcdef0123456789abcdef', name: 'Active Co', updatedAt: '2026-12-09T00:00:00Z', accounts: 3, entries: 4 }] }));
  const out = sink();
  await new Promise(resolve => { ui.loadOpenLists('bind-1', out, resolve); });
  assert.equal(out.seen.saved.length, 1);
  assert.equal(out.seen.saved[0].name, 'Active Co');
  assert.equal(out.seen.savedError, '');
  assert.deepEqual(out.seen.deleted, []);
  assert.match(out.seen.deletedError, /unavailable|failed/i);
});

test('active endpoint failure still lists restorable companies with its own message', async () => {
  const ui = await load('src/ui/common.tsx');
  globalThis.fetch = async url => (url === '/api/v1/companies/deleted'
    ? response({ companies: [{ id: 'fedcba9876543210fedcba9876543210', name: 'Gone Co', updatedAt: '2026-12-01T00:00:00Z', deletedAt: '2026-12-08T00:00:00Z', accounts: 1, entries: 0 }] })
    : response({ error: 'unavailable' }, 500));
  const out = sink();
  await new Promise(resolve => { ui.loadOpenLists('bind-1', out, resolve); });
  assert.deepEqual(out.seen.saved, []);
  assert.match(out.seen.savedError, /unavailable|failed/i);
  assert.equal(out.seen.deleted.length, 1);
  assert.equal(out.seen.deletedError, '');
});

// The refresh after Restore uses the same independent loads, so a deleted-list
// failure must not hide the company that was just restored.
test('refresh after restore shows the restored company when deleted endpoint fails', async () => {
  const ui = await load('src/ui/common.tsx');
  let active = [{ id: '0123456789abcdef0123456789abcdef', name: 'Before Restore', updatedAt: '2026-12-09T00:00:00Z', accounts: 1, entries: 0 }];
  globalThis.fetch = async url => (url === '/api/v1/companies/deleted'
    ? response({ error: 'unavailable' }, 500)
    : response({ companies: active }));
  const out = sink();
  await new Promise(resolve => { ui.loadOpenLists('bind-1', out, resolve); });
  assert.equal(out.seen.saved[0].name, 'Before Restore');

  active = [{ id: '0123456789abcdef0123456789abcdef', name: 'After Restore', updatedAt: '2026-12-09T00:00:01Z', accounts: 1, entries: 0 }];
  await new Promise(resolve => { ui.loadOpenLists('bind-1', out, resolve); });
  assert.equal(out.seen.saved[0].name, 'After Restore');
  assert.equal(out.seen.savedError, '');
  assert.match(out.seen.deletedError, /unavailable|failed/i);
});
