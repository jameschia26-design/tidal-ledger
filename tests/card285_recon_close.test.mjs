import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// Card 285/316: one exit per window. The recon toolbar "Discard changes" was a
// renamed Cancel doing the same Close, so it was deleted; the title-bar Close
// stays the single exit. Maintain forms keep their Discard because reset()
// restores the record's saved values without navigating away — a distinct action.
async function load(entry) {
  const result = await build({
    stdin: {
      contents: `export * from '../${entry}';\nexport { setPersisting } from '../src/session.ts';\n`,
      resolveDir: 'tests', sourcefile: 'card285_recon_close_test.ts', loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

async function render(entry, element, props) {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const mod = await load(entry);
  return { html: renderToStaticMarkup(React.createElement(element, props)), mod };
}

const NONE = () => {};
const noopClear = () => {};

test('banking source keeps no Discard button', () => {
  assert.doesNotMatch(readFileSync('src/modules/banking.tsx', 'utf8'), /Discard changes/);
});

test('each banking window pane renders exactly one Close and no Discard', async () => {
  const mod = await load('src/modules/banking.tsx');
  const panes = [
    ['BankRegister', mod.BankRegister, {
      entries: [], checks: [], deposits: [], sessionRows: [], recs: [],
      onToggleClear: noopClear, onToggleVoid: () => '',
    }],
    ['DepositList', mod.DepositList, { deposits: [], onAdd: NONE }],
    ['ReconcilePane', mod.ReconcilePane, {
      entries: [], checks: [], deposits: [], sessionRows: [], recs: [],
      onToggleClear: noopClear, onClearRange: noopClear, onAdjust: NONE, onSaveRec: NONE,
    }],
  ];
  for (const [name, el, props] of panes) {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(React.createElement(el, props));
    assert.equal((html.match(/aria-label="Close"/g) ?? []).length, 1, `${name} has one exit`);
    assert.doesNotMatch(html, /Discard changes/, `${name} has no false Discard`);
  }
});

test('recon title Close is wired through the window handler', async () => {
  const { html } = await render('src/modules/banking.tsx',
    (await load('src/modules/banking.tsx')).ReconcilePane, {
      entries: [], checks: [], deposits: [], sessionRows: [], recs: [],
      onToggleClear: noopClear, onClearRange: noopClear, onAdjust: NONE, onSaveRec: NONE,
    });
  assert.match(html, /data-window="close"[^>]*aria-label="Close"/, 'title Close carries the window action');
  const main = readFileSync('src/main.tsx', 'utf8');
  assert.match(main, /data-window/, 'main handles window chrome buttons');
  assert.match(main, /banking/, 'Banking close returns to the Banking workspace');
});

test('Maintain Discards stay: they restore the saved record, not close the window', () => {
  const ar = readFileSync('src/modules/ar.tsx', 'utf8');
  const pay = readFileSync('src/modules/payroll.tsx', 'utf8');
  for (const [file, src] of [['ar.tsx', ar], ['payroll.tsx', pay]]) {
    assert.match(src, /Discard changes/, `${file} keeps its genuine draft discard`);
  }
  assert.match(ar, /function reset\(\) \{ setV\(seedV\(\)\); setB\(seedB\(\)\)/, 'party Discard restores the record seed');
  assert.match(pay, /setId\(emp\.id\)/, 'employee Discard restores the saved employee');
  assert.doesNotMatch(ar, /Maintain Customers\/Prospects[\s\S]{0,400}aria-label="Close/, 'Maintain record has no second Close beside Discard');
});
