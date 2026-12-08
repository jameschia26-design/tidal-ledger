import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 255: printed forms. One bundle holds demo.ts and forms.tsx together, so the test
// and the form read the same company state. A fresh bundle gives a fresh company.
const require = createRequire(import.meta.url);
async function loadShared() {
  const result = await build({
    stdin: { contents: "export * as demo from './src/demo'; export * as forms from './src/modules/forms';", resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

const { demo, forms } = await loadShared();
const { renderToStaticMarkup } = require('react-dom/server');
const React = require('react');

// The document context the print builders read: live values, passed in explicitly.
const docsOf = (patch = {}) => ({
  quotes: [], orders: [], invoices: demo.INVOICES, receipts: demo.RECEIPTS, pos: [], grs: [],
  bills: [], payments: [], credits: demo.CREDIT_MEMOS, vendorCredits: [], ...patch,
});
const ctx = (patch = {}) => ({
  company: demo.COMPANY_INFO, customers: demo.CUSTOMERS, details: demo.CUSTOMER_DETAILS,
  items: demo.ITEMS, taxes: demo.SALES_TAXES, docs: docsOf(), checks: demo.BANK_TXNS, ...patch,
});
const html = (page) => renderToStaticMarkup(React.createElement(forms.PrintedForm, { page }));
const totals = (page) => Object.fromEntries(page.totals.map(x => [x.label, x.amount.toFixed(2)]));

test('sample invoice INV001 prints the same totals the Sales Invoices list shows', () => {
  const inv = demo.INVOICES.find(i => i.id === 'INV001');
  const page = forms.invoicePage(inv, ctx());
  const t = totals(page);
  assert.equal(t['Subtotal'], '100.00');
  assert.equal(t['Invoice total'], demo.invoiceTotal(inv).toFixed(2));
  assert.equal(t['Invoice total'], '106.00');
  assert.equal(t['Less receipts'], '50.00');
  assert.equal(t['Balance due'], demo.invoiceBalance(inv, demo.RECEIPTS).toFixed(2));
  assert.equal(t['Balance due'], '56.00');
  assert.match(html(page), /106\.00/);
});

test('a voided check prints VOID and no live amount', () => {
  const page = forms.checkPage({ date: '2026-12-10', ref: '102', desc: 'Synthetic expense check', payment: 150.5, deposit: 0, cleared: false, void: true }, ctx());
  assert.equal(page.voided, true);
  const out = html(page);
  assert.match(out, /VOID/);
  assert.doesNotMatch(out, /150\.50/);
});

test('a live check prints its amount and payee, not VOID', () => {
  const page = forms.checkPage({ date: '2026-12-10', ref: '103', desc: 'Synthetic Vendor A — memo', payment: 0.5, deposit: 0, cleared: false }, ctx());
  const out = html(page);
  assert.match(out, /Synthetic Vendor A/);
  assert.match(out, /0\.50/);
  assert.doesNotMatch(out, /VOID/);
});

test('a check for a zero amount is refused, not printed as a live check', () => {
  const result = forms.checkPage({ date: '2026-12-10', ref: '104', desc: 'x', payment: 0, deposit: 0, cleared: false }, ctx());
  assert.ok(result.error, 'zero check returns an error');
  assert.equal(result.voided, undefined);
});

test('a blank company prints no undefined and no empty labels, from the real session state', async () => {
  const fresh = await loadShared();
  fresh.demo.createBlankCompany({ name: 'Synthetic Blank Co.', address: '', phone: '', fiscalYear: '1/1/2027', method: 'Accrual', posting: 'Real Time' });
  const ctx = fresh.forms.formContext();
  assert.equal(ctx.company.name, 'Synthetic Blank Co.');
  assert.equal(ctx.customers.length, 0);
  const head = fresh.forms.companyBlock(ctx.company);
  assert.deepEqual(head.address, []);
  assert.equal(head.phone, '');
  const page = fresh.forms.checkPage({ date: '2026-12-10', ref: '105', desc: 'P', payment: 1, deposit: 0, cleared: false, payee: 'Synthetic Payee' }, ctx);
  const out = renderToStaticMarkup(React.createElement(fresh.forms.PrintedForm, { page }));
  assert.match(out, /Synthetic Blank Co\./);
  assert.doesNotMatch(out, /undefined|null|Phone:|NaN/);
});

test('a company with city and phone prints each line once, labelled', () => {
  const co = { name: 'Synthetic Demo Co.', address: '1 Synthetic Way', phone: '(555) 000-0000',
    details: { name: 'x', address: '1 Synthetic Way', city: 'Springfield', st: 'IL', zip: '62701', country: '', phone: '(555) 000-0000', fax: '', website: '', email: '', fedId: '', stateId: '', stateUnempId: '', formOfBusiness: '' } };
  assert.deepEqual(forms.companyBlock(co).address, ['1 Synthetic Way', 'Springfield, IL 62701']);
  assert.equal(forms.companyBlock(co).phone, '(555) 000-0000');
});

test('a customer with no address prints the name without a blank line; unknown customer prints its id', () => {
  const inv = { id: 'INV900', customer: 'C999', date: '2026-12-05', quote: '', tax: 0, lines: [{ item: 'I001', qty: 1, price: 25 }] };
  assert.deepEqual(forms.invoicePage(inv, ctx()).billTo, ['C999']);
  const noAddr = ctx({ customers: [...demo.CUSTOMERS, { id: 'C004', name: 'Synthetic Customer D', phone: '', balance: 0 }] });
  const inv2 = { id: 'INV901', customer: 'C004', date: '2026-12-05', quote: '', tax: 0, lines: [{ item: 'I001', qty: 1, price: 25 }] };
  assert.deepEqual(forms.invoicePage(inv2, noAddr).billTo, ['Synthetic Customer D']);
});

test('a credit memo applied to an invoice shows the applied part and the net credit due', () => {
  const memo = { id: 'CM001', customer: 'C001', date: '2026-12-05', creditNo: 'CM001', lines: [{ item: 'I001', qty: 4, price: 25 }], tax: 6, appliedTo: 'INV001' };
  const inv = { ...demo.INVOICES.find(i => i.id === 'INV001'), credits: [{ id: 'CM001', amount: 56 }] };
  const page = forms.creditPage(memo, ctx({ docs: docsOf({ invoices: [inv], credits: [memo] }) }));
  const t = totals(page);
  assert.equal(t['Credit total'], '106.00');
  assert.equal(t['Net credit due'], '50.00');
});

test('a customer statement closes on the same balance the Customer Ledgers total shows', () => {
  const docs = docsOf();
  const page = forms.statementPage('C001', ctx({ docs }));
  const ledger = demo.customerLedgerRows(docs).filter(r => r.party === 'C001');
  const expected = ledger.reduce((a, r) => a + r.charge - r.payment, 0).toFixed(2);
  assert.equal(totals(page)['Balance due'], expected);
  assert.equal(totals(page)['Balance due'], '56.00');
});

test('forms menu groups list only forms that have a layout', () => {
  assert.deepEqual(forms.FORM_GROUPS.map(g => g.name), ['Accounts Receivable', 'Accounts Payable']);
  assert.deepEqual(forms.FORM_GROUPS.find(g => g.name === 'Accounts Receivable').forms.map(f => f.form), ['invoice', 'credit', 'statement']);
  assert.deepEqual(forms.FORM_GROUPS.find(g => g.name === 'Accounts Payable').forms.map(f => f.form), ['check']);
});
