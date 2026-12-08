import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry, extra = {}) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }, ...extra });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

function fakeStorage() {
  const data = new Map();
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k), data };
}

test('Open Previous picks the most recently updated company, whatever the order', async () => {
  const { mostRecent } = await load('src/last-company.ts');
  const rows = [
    { id: 'old', name: 'Old', updatedAt: '2026-11-01T10:00:00Z' },
    { id: 'new', name: 'New', updatedAt: '2026-12-07T09:30:00Z' },
    { id: 'mid', name: 'Mid', updatedAt: '2026-12-01T00:00:00Z' },
  ];
  assert.equal(mostRecent(rows).id, 'new');
  assert.equal(mostRecent([...rows].reverse()).id, 'new');
  assert.equal(mostRecent([]), null);
});

test('start-up company is the remembered id only while it is still saved', async () => {
  const { startupCompany } = await load('src/last-company.ts');
  const rows = [{ id: 'a', name: 'A', updatedAt: '' }, { id: 'b', name: 'B', updatedAt: '' }];
  assert.equal(startupCompany(rows, 'b').name, 'B');
  assert.equal(startupCompany(rows, 'deleted-id'), null, 'a deleted company must fall back to the start page');
  assert.equal(startupCompany(rows, null), null);
});

test('last company and toggle are device-local, keyed by account email, and survive storage errors', async () => {
  const mod = await load('src/last-company.ts');
  const store = fakeStorage();
  globalThis.localStorage = store;
  try {
    mod.writeLastCompany('a@example.test', 'co-1');
    assert.equal(mod.readLastCompany('a@example.test'), 'co-1');
    assert.equal(mod.readLastCompany('b@example.test'), null, 'another account must not inherit the company');
    assert.equal(mod.readStartWithLast('a@example.test'), false, 'toggle is off by default');
    mod.writeStartWithLast('a@example.test', true);
    assert.equal(mod.readStartWithLast('a@example.test'), true);
    assert.equal(mod.readStartWithLast('b@example.test'), false);
    mod.writeStartWithLast('a@example.test', false);
    assert.equal(mod.readStartWithLast('a@example.test'), false, 'toggle must survive a reload and switch off');
    mod.writeLastCompany('a@example.test', null);
    assert.equal(mod.readLastCompany('a@example.test'), null);
  } finally { delete globalThis.localStorage; }
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  try {
    assert.equal(mod.readLastCompany('a@example.test'), null);
    assert.equal(mod.readStartWithLast('a@example.test'), false);
    mod.writeLastCompany('a@example.test', 'x');
    mod.writeStartWithLast('a@example.test', true);
  } finally { delete globalThis.localStorage; }
});

test('Restore opens the import dialog under its own title, and Import keeps its title', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { ImportCompanyDialog } = await load('src/ImportCompany.tsx', { external: ['react', 'react-dom'] });
  const doc = { company: 'Synthetic Co', accounts: [], customers: [], vendors: [], employees: [], items: [], entries: [] };
  const restore = renderToStaticMarkup(createElement(ImportCompanyDialog, { doc, suggestedName: 'x', title: 'Restore from backup', onClose() {}, onDone() {} }));
  assert.match(restore, />Restore from backup</);
  assert.doesNotMatch(restore, /Import Company Backup/);
  const imported = renderToStaticMarkup(createElement(ImportCompanyDialog, { doc, suggestedName: 'x', onClose() {}, onDone() {} }));
  assert.match(imported, />Import Company Backup</);
});

test('the stale demo-JSON Restore tab, its restore wiring and the three "not in scope" hints are gone', () => {
  const company = readFileSync('src/modules/company.tsx', 'utf8');
  const main = readFileSync('src/main.tsx', 'utf8');
  assert.doesNotMatch(company, /Restore Company Data Files/, 'demo JSON restore section must be removed');
  assert.doesNotMatch(company, /Restore a backup/, 'Restore task tile pointed at the removed section');
  assert.doesNotMatch(company, /parseDemoBackup/, 'demo JSON restore must not parse snapshots');
  assert.doesNotMatch(main, /Backup restore wizard not in scope/);
  assert.doesNotMatch(main, /Only one synthetic company exists here/);
  assert.doesNotMatch(main, /Use Open an Existing Company to see saved companies/);
  assert.match(company, /Back Up Company Data/, 'Back Up must stay');
});
