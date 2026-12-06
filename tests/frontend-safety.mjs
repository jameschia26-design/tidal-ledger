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

test('inspector accepts only exact origin and never sends elsewhere', async () => {
  const client = await load('src/inspector-client.ts');
  for (const origin of ['http://localhost:8765', 'https://127.0.0.1:8765', 'http://127.0.0.1:8766', 'http://example.test']) {
    assert.equal(client.isInspectorOrigin(origin), false);
    globalThis.window = { location: { origin } };
    globalThis.fetch = () => { throw new Error('must not send'); };
    await assert.rejects(client.inspectBackup({ size: 1 }), /local inspector/);
  }
  globalThis.window = { location: { origin: 'http://127.0.0.1:8765' } };
  let called = false;
  globalThis.fetch = async (url, options) => { called = true; assert.equal(url, '/inspect'); assert.equal(options.method, 'POST'); return { ok: true, json: async () => ({ memberCount: 1 }) }; };
  assert.equal((await client.inspectBackup({ size: 1 })).memberCount, 1);
  assert.ok(called);
  delete globalThis.window;
});

test('explicit demo check survives focus and applies before queued automatic check', async () => {
  const { sessionChecks } = await load('src/session-check.ts');
  const pending = [];
  const applied = [];
  const gate = sessionChecks((explicit, _preserve, current) => new Promise(resolve => pending.push({ explicit, finish: value => { if (current()) applied.push([explicit, value]); resolve(); } })));
  gate.request(true);
  gate.request();
  assert.equal(pending.length, 1);
  pending[0].finish('signed-in');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, [[true, 'signed-in']]);
  assert.equal(pending.length, 2);
  pending[1].finish('signed-in');
  await new Promise(resolve => setImmediate(resolve));
  gate.dispose();
});

test('focus during sign-in is replayed after identity action, stale check ignored', async () => {
  const { sessionChecks } = await load('src/session-check.ts');
  const pending = [];
  const applied = [];
  const gate = sessionChecks((explicit, _preserve, current) => new Promise(resolve => pending.push({ finish: value => { if (current()) applied.push(value); resolve(); } })));
  gate.request();
  gate.begin();
  gate.request();
  gate.request();
  gate.invalidate(); // successful sign-in changes identity while operation is still active
  gate.end();
  assert.equal(pending.length, 2);
  pending[0].finish('stale');
  pending[1].finish('current');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, ['current']);
  gate.dispose();
});

test('focus immediately before sign-in is replayed after operation', async () => {
  const { sessionChecks } = await load('src/session-check.ts');
  const pending = [];
  const applied = [];
  const gate = sessionChecks((_explicit, _preserve, current) => new Promise(resolve => pending.push({ finish: value => { if (current()) applied.push(value); resolve(); } })));
  gate.request(); // focus starts a check
  gate.begin(); // sign-in invalidates it
  pending[0].finish('old session');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, []);
  gate.invalidate(); // successful identity change
  gate.end();
  assert.equal(pending.length, 2);
  pending[1].finish('new session');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, ['new session']);
  gate.dispose();
});

test('inspector renders disabled file input on remote origin', async () => {
  globalThis.window = { location: { origin: 'https://example.test' } };
  const result = await build({ stdin: { contents: `import React from 'react'; import {renderToStaticMarkup} from 'react-dom/server'; import Inspector from './src/Inspector'; export default renderToStaticMarkup(React.createElement(Inspector));`, resolveDir: process.cwd(), loader: 'jsx' }, bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  assert.match(module.exports.default, /<input[^>]*type="file"[^>]*disabled/);
  delete globalThis.window;
});
