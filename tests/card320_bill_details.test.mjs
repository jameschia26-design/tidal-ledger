import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 320 follow-up: a new vendor bill starts from the selected vendor's stored
// terms and shows that vendor's stored remit-to address, instead of a literal
// Net 30 and no address at all.
const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

async function load() {
  const result = await build({
    stdin: {
      contents: "export * as demo from './src/demo'; export * as purchases from './src/modules/purchases';",
      resolveDir: process.cwd(), loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

const field = (html, id) => new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(html)?.[0] ?? '';

test('a new vendor bill takes its terms and remit-to address from the stored vendor', async () => {
  const { demo, purchases } = await load();
  demo.setParties('vendor', [{
    id: 'V900', name: 'Stored Vendor', balance: 0,
    details: { addr1: '7 Vendor Road', city: 'Shelbyville', st: 'MO', zip: '63101', country: 'USA', terms: 'Net 15' },
  }]);
  const html = renderToStaticMarkup(React.createElement(purchases.PurchaseWorkspace, { initialTab: 'Vendor Bills' }));
  assert.match(field(html, 'bill-terms'), /value="Net 15"/, 'the bill must open with the stored vendor terms');
  const remit = field(html, 'bill-remit-to');
  assert.match(remit, /readonly/i, 'the remit-to address is read-only, like the PO form');
  assert.match(remit, /7 Vendor Road/, 'the stored vendor address must appear on the bill form');
});

test('a vendor that stores "Use default terms" leaves the bill terms blank', async () => {
  const { demo, purchases } = await load();
  demo.setParties('vendor', [{
    id: 'V901', name: 'Default Terms Vendor', balance: 0,
    details: { addr1: '8 Vendor Way', terms: 'Use default terms' },
  }]);
  const html = renderToStaticMarkup(React.createElement(purchases.PurchaseWorkspace, { initialTab: 'Vendor Bills' }));
  assert.match(field(html, 'bill-terms'), /value=""/, 'Use default terms means the document, not the literal vendor row');
  assert.match(field(html, 'bill-remit-to'), /8 Vendor Way/);
});
