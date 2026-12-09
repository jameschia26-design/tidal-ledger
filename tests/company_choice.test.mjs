import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry, extra = {}) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }, ...extra });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const rows = [
  { id: 'older', name: 'Older Co', updatedAt: '2026-12-01T09:00:00', entries: 2, accounts: 3 },
  { id: 'newer', name: 'Newer Co', updatedAt: '2026-12-07T09:30:00', entries: 0, accounts: 3 },
];

test('a company label carries the entry count and the last update', async () => {
  const { companyLabel } = await load('src/company-label.ts');
  assert.equal(companyLabel({ name: 'Acme', entries: 3, updatedAt: '2026-12-09T16:05:00' }),
    'Acme — 3 entries, updated 9 Dec 2026 16:05');
  assert.equal(companyLabel({ name: 'One', entries: 1, updatedAt: '2026-12-09T16:05:00' }),
    'One — 1 entry, updated 9 Dec 2026 16:05');
});

test('a duplicate name is called out and a free numbered name is suggested', async () => {
  const { duplicateCompanyNote } = await load('src/company-label.ts');
  const note = duplicateCompanyNote('  Acme ', ['Acme', 'Acme (2)']);
  assert.match(note, /You already have a company called Acme/);
  assert.match(note, /Acme \(3\)/);
  assert.match(duplicateCompanyNote('acme', ['Acme']), /already have a company called acme/);
  assert.equal(duplicateCompanyNote('Acme', ['Other']), null);
  assert.equal(duplicateCompanyNote('   ', ['Acme']), null);
});

test('open dialog selection: last opened, else newest, else sample', async () => {
  const { openCompanyChoice } = await load('src/company-label.ts');
  assert.equal(openCompanyChoice(rows, 'older'), 'saved:older', 'last opened wins while it is still saved');
  assert.equal(openCompanyChoice(rows, 'deleted-id'), 'saved:newer', 'a missing last opened falls back to the newest');
  assert.equal(openCompanyChoice(rows, null), 'saved:newer', 'no remembered company falls back to the newest');
  assert.equal(openCompanyChoice([], 'older'), 'sample', 'no saved companies leaves the sample selected');
});

test('OK stays disabled while the saved list is still loading', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { OpenDialog } = await load('src/ui/common.tsx', { external: ['react', 'react-dom'] });
  const html = renderToStaticMarkup(createElement(OpenDialog, {
    binding: 'bind-1', email: 'a@example.test', onClose() {}, onPick() {}, onPickSaved() {},
  }));
  assert.match(html, /<button class="btn primary"[^>]*disabled/);
});
