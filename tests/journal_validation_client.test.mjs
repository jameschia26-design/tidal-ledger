import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test, afterEach } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// Card 275: a journal validation refusal is a permanent 400. The screen must stop,
// keep the edits and show the server's sentence instead of retrying forever.
async function loadWithAuth(entry) {
  const result = await build({
    stdin: { contents: `export * from './${entry}'; export { AuthError } from './src/auth';`, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const company = await loadWithAuth('src/company.ts');
const PLAIN = 'Entry 1 (JE-1): debits 100.00 and credits 90.00 do not match.';

function mock(replies) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    const next = replies.shift();
    assert.ok(next, `Unexpected request: ${url}`);
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status ?? 200, headers: next.headers });
  };
  return calls;
}

test('a validation 400 refuses to retry and carries the server message', async () => {
  mock([{ body: { csrf: 'x' } }, { status: 400, body: { error: 'entry_unbalanced', message: PLAIN } }]);
  let caught;
  try {
    await company.saveRecords('binding', '0123456789abcdef0123456789abcdef', { rev: 1 });
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, 'the save should fail');
  assert.equal(caught.status, 400);
  assert.equal(caught.code, 'entry_unbalanced');
  assert.equal(caught.message, PLAIN);
  assert.deepEqual(company.saveRefusal(caught), { status: 'failed', message: PLAIN, retry: false });
});

test('network, 5xx, stale and too-large failures keep their own paths', async () => {
  assert.equal(company.saveRefusal(new company.AuthError('Network error', 0)), null);
  assert.equal(company.saveRefusal(new company.AuthError('unavailable', 503)), null);
  assert.equal(company.saveRefusal(new company.AuthError('stale', 409)), null);
  assert.equal(company.saveRefusal(new company.AuthError('too large', 413)), null);
  assert.equal(company.saveRefusal(new Error('entry_unbalanced')), null);
});

test('the save branch uses the refusal instead of scheduling a retry', () => {
  const source = readFileSync('src/main.tsx', 'utf8');
  assert.match(source, /const refusal = saveRefusal\(err\)/);
  assert.match(source, /setSaveStatus\(refusal\.status\)/);
  assert.match(source, /setImportMsg\(refusal\.message\)/);
  assert.match(source, /return 'stop'/);
});
