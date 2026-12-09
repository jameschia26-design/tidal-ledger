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

// Card 250: File > Delete Company sends one DELETE per company, with the session binding,
// the CSRF token, and the confirmation word in the query string. The confirmation names the
// company and its counts, and asks for one short word instead of the whole name.
test('deleteCompany sends DELETE with CSRF and session binding to the company path', async () => {
  const company = await load('src/company.ts');
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {} });
    if (url === '/api/v1/auth/csrf') return new Response(JSON.stringify({ csrf: 'tok' }), { status: 200 });
    return new Response(JSON.stringify({ deleted: true }), { status: 200 });
  };
  await company.deleteCompany('bind-1', '0123456789abcdef0123456789abcdef');
  const del = calls.find(c => c.method === 'DELETE');
  assert.ok(del, 'no DELETE request was sent');
  assert.equal(del.url, '/api/v1/companies/0123456789abcdef0123456789abcdef?confirm=DELETE');
  assert.equal(del.headers['X-Session-Binding'], 'bind-1');
  assert.equal(del.headers['X-CSRF-Token'], 'tok');
});

test('deleteCompany rejects a response that does not confirm the delete', async () => {
  const company = await load('src/company.ts');
  globalThis.fetch = async (url) => (url === '/api/v1/auth/csrf'
    ? new Response(JSON.stringify({ csrf: 'tok' }), { status: 200 })
    : new Response('{}', { status: 200 }));
  await assert.rejects(company.deleteCompany('bind-1', 'abc'), /could not be deleted/);
});

test('delete confirmation names the company and its counts exactly', async () => {
  const company = await load('src/company.ts');
  const text = company.deleteWarning({ id: 'x', name: 'Synthetic Co', updatedAt: '', accounts: 12, entries: 340 });
  assert.equal(text, 'This moves Synthetic Co and all its entries (12 accounts, 340 entries) to Recently Deleted. You can restore it for 30 days, after which it is permanently deleted. Type DELETE to confirm.');
});

test('a stale session on delete (401) says the session changed, not a generic failure', async () => {
  const company = await load('src/company.ts');
  globalThis.fetch = async (url) => (url === '/api/v1/auth/csrf'
    ? new Response(JSON.stringify({ csrf: 'tok' }), { status: 200 })
    : new Response('{"error":"unauthenticated"}', { status: 401 }));
  await assert.rejects(company.deleteCompany('stale', 'abc'), /session changed/);
});
