import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Same loader as post_result.test.mjs: bundle the TS module for Node.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const invoice = (tax, taxCode) => ({
  id: 'INV900', customer: 'C001', date: '2026-12-05', quote: '', tax, taxCode,
  lines: [{ item: 'I001', qty: 4, price: 25 }],
});

test('invoice tax is the net amount times the sales tax rate, rounded to cents', async () => {
  const demo = await load('src/demo.ts');
  assert.equal(demo.taxAmount(100, 6), 6);
  assert.equal(demo.taxAmount(99.99, 5), 5);
  assert.equal(demo.taxAmount(33.33, 7.5), 2.5);
  assert.equal(demo.taxAmount(10, 0), 0);
});

test('an invoice tax splits across agency accounts by each agency rate', async () => {
  const demo = await load('src/demo.ts');
  const out = demo.documentEntry('invoice', invoice(6, 'TAX001'));
  assert.ok(out.entry, out.reason);
  const taxLines = out.entry.lines.filter(l => l.account === '2200' || l.account === '2210');
  assert.deepEqual(taxLines.map(l => [l.account, l.credit]), [['2200', 4], ['2210', 2]]);
  const debit = out.entry.lines.reduce((n, l) => n + l.debit, 0);
  const credit = out.entry.lines.reduce((n, l) => n + l.credit, 0);
  assert.equal(Math.round(debit * 100) / 100, 106);
  assert.equal(Math.round(credit * 100) / 100, 106);
});

test('a zero-rate tax posts no tax line', async () => {
  const demo = await load('src/demo.ts');
  const out = demo.documentEntry('invoice', invoice(0, 'TAX002'));
  assert.ok(out.entry, out.reason);
  assert.equal(out.entry.lines.length, 2); // receivable debit and income credit only
});

test('an agency without a payable account posts nothing and says why', async () => {
  const demo = await load('src/demo.ts');
  const taxes = demo.SALES_TAXES.map(t => ({ ...t, agencies: [...t.agencies] }));
  const agencies = demo.TAX_AGENCIES.map(a => a.id === 'TA001' ? { ...a, account: '9999' } : { ...a });
  demo.setTaxRecords(taxes, agencies);
  try {
    const out = demo.documentEntry('invoice', invoice(6, 'TAX001'));
    assert.equal(out.entry, undefined);
    assert.match(out.reason, /no payable account/);
  } finally {
    demo.restoreSyntheticCompany();
  }
});

test('an invoice without a tax code keeps the old tax-account fallback', async () => {
  const demo = await load('src/demo.ts');
  const out = demo.documentEntry('invoice', invoice(6, undefined));
  assert.ok(out.entry, out.reason);
  const tax = out.entry.lines.find(l => l.desc.startsWith('Sales tax'));
  assert.equal(tax.account, '4000'); // no sales-tax account in the synthetic chart; fallback is income
  assert.equal(tax.credit, 6);
});

test('a two-cent tax splits into whole cents that add back to the tax', async () => {
  const demo = await load('src/demo.ts');
  demo.setTaxRecords(
    [{ id: 'TAXC', name: 'Cent split', rate: 100, freight: false, agencies: ['AGA', 'AGB'] }],
    [{ id: 'AGA', name: 'Agency A', rate: 75, account: '2200' }, { id: 'AGB', name: 'Agency B', rate: 25, account: '2210' }],
  );
  try {
    const out = demo.documentEntry('invoice', invoice(0.02, 'TAXC'));
    assert.ok(out.entry, out.reason);
    const taxLines = out.entry.lines.filter(l => l.account === '2200' || l.account === '2210');
    assert.equal(taxLines.reduce((n, l) => n + l.credit, 0), 0.02);
    assert.ok(taxLines.every(l => l.credit >= 0));
  } finally {
    demo.restoreSyntheticCompany();
  }
});
