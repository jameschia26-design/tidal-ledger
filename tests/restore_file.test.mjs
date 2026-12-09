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

const doc = { company: 'Synthetic Co', accounts: [{ id: '1000', desc: 'Cash' }], customers: [], vendors: [], employees: [], items: [], entries: [] };
const file = (over = {}) => ({ format: 'figtree-company', version: 1, exportedAt: '2026-12-09T00:00:00Z', company: doc, ...over });

test('a valid company file is accepted and keeps the document', async () => {
  const company = await load('src/company.ts');
  const parsed = company.parseCompanyFile(file());
  assert.equal(parsed.ok, true);
  assert.equal(parsed.doc.company, 'Synthetic Co');
  assert.equal(parsed.doc.accounts[0].id, '1000');
});

test('format, version and required lists are refused with a reason', async () => {
  const company = await load('src/company.ts');
  assert.match(company.parseCompanyFile(file({ format: 'figtree-demo-backup' })).error, /Not a Fig Tree company file/);
  assert.match(company.parseCompanyFile(file({ version: 2 })).error, /version/);
  assert.match(company.parseCompanyFile({ ...file(), company: { ...doc, entries: undefined } }).error, /entries/);
  assert.match(company.parseCompanyFile({ ...file(), company: { ...doc, company: '  ' } }).error, /name/);
  assert.match(company.parseCompanyFile(null).error, /not a Fig Tree company file/i);
});

test('nested malformed records are refused with a reason instead of crashing later', async () => {
  const company = await load('src/company.ts');
  const bad = [
    { accounts: [null] },
    { customers: ['not a record'] },
    { entries: [{ date: '2026-01-01', ref: '', memo: '', posted: true, lines: null }] },
    { entries: [null] },
    { entries: [{ date: '2026-01-01', ref: '', memo: '', posted: true, lines: [null] }] },
    { salesTaxes: [null] },
    { records: { 'sales.invoices': [null] } },
  ];
  for (const over of bad) {
    let result;
    assert.doesNotThrow(() => { result = company.parseCompanyFile({ ...file(), company: { ...doc, ...over } }); });
    assert.equal(result.ok, false, `malformed ${JSON.stringify(over)} was accepted`);
    assert.ok(result.error.length > 0, 'refusal has no reason');
  }
});

test('a company file over 32 MiB is refused before it is read', async () => {
  const company = await load('src/company.ts');
  assert.match(company.companyFileSizeError(32 * 1024 * 1024 + 1), /32 MiB/);
  assert.equal(company.companyFileSizeError(32 * 1024 * 1024), '');
});

test('restore names a new company and never overwrites the original', async () => {
  const company = await load('src/company.ts');
  const date = new Date('2026-12-09T00:00:00Z');
  assert.equal(company.restoredCompanyName('Synthetic Co', date), 'Synthetic Co (restored 2026-12-09)');
  assert.equal(company.companyFileName('Synthetic Co', date), 'figtree-Synthetic-Co-2026-12-09.json');
  assert.equal(company.companyFileName('Bad/Name: <x>', date), 'figtree-Bad-Name---x-2026-12-09.json');
});

test('both a PTB restore and a JSON restore force a new dated company', async () => {
  const company = await load('src/company.ts');
  const date = new Date('2026-12-09T00:00:00Z');
  assert.deepEqual(company.restoreTarget('Synthetic Co', 'restore', date), { name: 'Synthetic Co (restored 2026-12-09)', createOnly: true });
  assert.deepEqual(company.restoreTarget('Synthetic Co', 'import', date), { name: 'Synthetic Co', createOnly: false });
});

test('an import carries the saved revision so the first edit is not refused', async () => {
  const { savedImportDoc } = await load('src/ImportCompany.tsx');
  const saved = { id: '0123456789abcdef0123456789abcdef', rev: 7, name: 'Synthetic Co', updatedAt: '', accounts: 1, entries: 0 };
  const next = savedImportDoc(doc, 'Synthetic Co', saved);
  assert.equal(next.company, 'Synthetic Co');
  assert.equal(next.rev, 7);
  assert.equal(next.accounts[0].id, '1000');
});

test('a download is blocked while edits are pending, failed or in conflict', async () => {
  const company = await load('src/company.ts');
  const pending = company.backupReadiness(true, 'saved');
  assert.equal(pending.ready, false, 'pending debounce must block even if the last status was saved');
  assert.match(pending.reason, /saved|saving/i);
  assert.equal(company.backupReadiness(false, 'saved').ready, true);
  assert.equal(company.backupReadiness(false, 'idle').ready, true);
  assert.equal(company.backupReadiness(false, 'failed').ready, false);
  assert.equal(company.backupReadiness(false, 'conflict').ready, false);
  assert.equal(company.backupReadiness(false, 'saving').ready, false);
});

test('exportCompany reads the export endpoint with the session binding', async () => {
  const company = await load('src/company.ts');
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, headers: init.headers ?? {} });
    return new Response(JSON.stringify(file()), { status: 200 });
  };
  const got = await company.exportCompany('bind-1', '0123456789abcdef0123456789abcdef');
  assert.equal(got.format, 'figtree-company');
  assert.equal(calls[0].url, '/api/v1/companies/0123456789abcdef0123456789abcdef/export');
  assert.equal(calls[0].headers['X-Session-Binding'], 'bind-1');
});

test('a keepalive save uses the cached CSRF token without an unload-time preflight', async () => {
  const auth = await load('src/auth.ts');
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/auth/csrf')) return new Response(JSON.stringify({ csrf: 'cached' }), { status: 200 });
    return new Response(JSON.stringify({ id: 'id', rev: 2 }), { status: 200 });
  };
  try {
    await auth.primeCsrf();
    await auth.apiPut('/companies/id/records', { rev: 1 }, 'bind', true);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls.map(c => c.url), ['/api/v1/auth/csrf', '/api/v1/companies/id/records']);
  assert.equal(calls[1].init.headers['X-CSRF-Token'], 'cached');
  assert.equal(calls[1].init.keepalive, true);
});

test('a keepalive save with no cached token refuses instead of fetching CSRF on unload', async () => {
  const auth = await load('src/auth.ts');
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ csrf: 'late' }), { status: 200 }); };
  try {
    await assert.rejects(auth.apiPut('/companies/id/records', { rev: 1 }, 'bind', true), /cached CSRF/);
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(calls, 0);
});
