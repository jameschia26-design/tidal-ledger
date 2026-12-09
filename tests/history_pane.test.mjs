import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({
    entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

// Card 275: Company > History lists what changed, who changed it and when, with the
// entry reference and its before/after values expandable in place.
test('history pane renders time, user, action, ref and before/after', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const React = await import('react');
  const company = await load('src/modules/company.tsx');
  assert.equal(typeof company.HistoryList, 'function', 'HistoryList is not exported');
  const html = renderToStaticMarkup(React.createElement(company.HistoryList, {
    rows: [
      {
        id: 7, at: '2026-12-01T09:30:00Z', userId: 'dev-verify@figtree-staging.localhost',
        action: 'update', section: 'entries', ref: 'guid-1',
        before: { ref: 'JE-1', posted: true, lines: [{ account: '1000', debit: 10 }] },
        after: { ref: 'JE-1', posted: true, lines: [{ account: '1000', debit: 99 }] },
      },
      {
        id: 6, at: '2026-12-01T09:00:00Z', userId: 'someone@example.test',
        action: 'delete', section: 'entries', ref: 'guid-0',
        before: { ref: 'JE-0', posted: true },
      },
    ],
  }));
  assert.match(html, /dev-verify@figtree-staging\.localhost/);
  assert.match(html, /someone@example\.test/);
  assert.match(html, /guid-1/);
  assert.match(html, /Changed/);
  assert.match(html, /Removed/);
  assert.match(html, /Before/);
  assert.match(html, /After/);
  assert.match(html, /&quot;debit&quot;: 10/);
  assert.match(html, /&quot;debit&quot;: 99/);
  assert.match(html, /2026/);
});

test('history pane shows a plain empty state', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const React = await import('react');
  const company = await load('src/modules/company.tsx');
  const html = renderToStaticMarkup(React.createElement(company.HistoryList, { rows: [] }));
  assert.match(html, /No changes recorded/i);
  assert.doesNotMatch(html, /<table/);
});
