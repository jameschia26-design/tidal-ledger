import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 321: sales and purchase reports read the saved company's own Records.
// Before this fix every one of these bodies read the module sample arrays, which a
// saved company clears, so an invoice and bill that showed in their lists produced
// empty registers and 0.00 aging while the trial balance carried the balances.

const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

async function loadShared() {
  const result = await build({
    stdin: {
      contents: "export * as demo from './src/demo'; export * as session from './src/session'; export * as forms from './src/modules/forms'; export * as gl from './src/modules/gl';",
      resolveDir: process.cwd(), loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    external: ['react', 'react-dom'],
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

const ACCOUNTS = [
  { id: '1000', desc: 'Cash', type: 'Cash', typeCode: '' },
  { id: '1100', desc: 'Receivables', type: 'Accounts Receivable', typeCode: '' },
  { id: '2100', desc: 'Payables', type: 'Accounts Payable', typeCode: '' },
  { id: '4000', desc: 'Sales', type: 'Income', typeCode: '' },
  { id: '5000', desc: 'Expenses', type: 'Expense', typeCode: '' },
];
const ITEMS = [
  { id: 'I001', desc: 'Saved Widget', cls: 'Stock', price: 10, cost: 4, onHand: 7, reorder: 5, inactive: false },
  { id: 'I002', desc: 'Saved Service', cls: 'Service', price: 100, cost: 0, onHand: 0, reorder: 0, inactive: false },
];

// One saved company: two invoices, one receipt, an applied and an unapplied credit
// memo; one bill, one payment and the same pair of vendor credits.
const invoice1 = { id: 'INV001', customer: 'C001', date: '2026-12-04', quote: '', tax: 0, lines: [{ item: 'I001', qty: 2, price: 10 }], credits: [{ id: 'CM001', amount: 4 }] };
const invoice2 = { id: 'INV002', customer: 'C002', date: '2026-12-05', quote: '', tax: 0, lines: [{ item: 'I002', qty: 1, price: 100 }] };
const receipt = { id: 'R001', customer: 'C001', invoice: 'INV001', date: '2026-12-06', amount: 5 };
const credit1 = { id: 'CM001', customer: 'C001', date: '2026-12-07', creditNo: 'CM001', lines: [{ item: 'I002', qty: 1, price: 4 }], tax: 0, appliedTo: 'INV001' };
const credit2 = { id: 'CM002', customer: 'C002', date: '2026-12-08', creditNo: 'CM002', lines: [{ item: 'I002', qty: 1, price: 10 }], tax: 0 };
const bill = { id: 'BILL001', vendor: 'V001', invoiceNo: 'VINV-1', date: '2026-12-04', amount: 60, credits: [{ id: 'VCM001', amount: 3 }] };
const payment = { id: 'PAY001', vendor: 'V001', bill: 'BILL001', date: '2026-12-05', amount: 10 };
const vcredit1 = { id: 'VCM001', vendor: 'V001', date: '2026-12-06', creditNo: 'VCM001', lines: [{ item: 'I001', qty: 1, price: 3 }], appliedTo: 'BILL001' };
const vcredit2 = { id: 'VCM002', vendor: 'V001', date: '2026-12-07', creditNo: 'VCM002', lines: [{ item: 'I001', qty: 1, price: 2 }] };

async function savedCo() {
  const shared = await loadShared();
  const { demo, session } = shared;
  demo.applySeed({
    company: 'Saved Report Co', accounts: ACCOUNTS,
    customers: [{ id: 'C001', name: 'Saved Customer A' }, { id: 'C002', name: 'Saved Customer B' }],
    vendors: [{ id: 'V001', name: 'Saved Vendor A' }], items: ITEMS,
  });
  session.setSessionValue('sales.invoices', [invoice1, invoice2]);
  session.setSessionValue('sales.receipts', [receipt]);
  session.setSessionValue('sales.credits', [credit1, credit2]);
  session.setSessionValue('sales.quotes', []);
  session.setSessionValue('sales.orders', []);
  session.setSessionValue('purchase.bills', [bill]);
  session.setSessionValue('purchase.payments', [payment]);
  session.setSessionValue('purchase.vendorCredits', [vcredit1, vcredit2]);
  session.setSessionValue('purchase.orders', []);
  session.setSessionValue('purchase.receipts', []);
  let seq = 0;
  const post = (kind, doc, cashId) => {
    const out = demo.documentEntry(kind, doc, cashId);
    assert.ok(out.entry, out.reason);
    return { id: ++seq, ...out.entry };
  };
  const entries = [
    post('invoice', invoice1), post('invoice', invoice2), post('receipt', receipt, '1000'),
    post('creditMemo', credit1), post('creditMemo', credit2),
    post('bill', bill), post('payment', payment, '1000'),
    post('vendorCredit', vcredit1), post('vendorCredit', vcredit2),
  ];
  return { ...shared, entries };
}

function html(shared, name, entries, preset) {
  const report = shared.demo.findReport(name);
  assert.ok(report, `${name} is in the report catalog`);
  return renderToStaticMarkup(React.createElement(shared.gl.ReportView, {
    group: 'Test', report, entries, onClose: () => {}, preset,
  }));
}

test('one accessor feeds every report, statement and form from the saved company', async () => {
  const shared = await savedCo();
  const docs = shared.demo.salesPurchDocs();
  assert.deepEqual(docs.invoices.map(i => i.id), ['INV001', 'INV002']);
  assert.deepEqual(docs.bills.map(b => b.id), ['BILL001']);
  assert.equal(shared.forms.formContext().docs.invoices[0].id, 'INV001', 'a printed form reads the saved invoice');
});

test('a saved invoice and bill appear in the sales and purchase registers', async () => {
  const shared = await savedCo();
  const { entries } = shared;
  const sales = html(shared, 'Sales Journal', entries);
  assert.match(sales, /INV001/);
  assert.match(sales, /20\.00/);
  const receipts = html(shared, 'Cash Receipts Journal', entries);
  assert.match(receipts, /R001/);
  assert.match(receipts, /5\.00/);
  const register = html(shared, 'Invoice Register', entries);
  assert.match(register, /INV001/);
  assert.match(register, /11\.00/, 'the register balance is the invoice less its receipt and applied credit');
  const purchases = html(shared, 'Purchase Journal', entries);
  assert.match(purchases, /BILL001/);
  assert.match(purchases, /60\.00/);
  const disb = html(shared, 'Cash Disbursements Journal', entries);
  assert.match(disb, /PAY001/);
  assert.match(disb, /10\.00/);
});

test('customer and vendor ledgers list the saved documents and credits', async () => {
  const shared = await savedCo();
  const customers = html(shared, 'Customer Ledgers', shared.entries);
  assert.match(customers, /INV001/);
  assert.match(customers, /CM001/);
  assert.match(customers, /CM002/);
  const vendors = html(shared, 'Vendor Ledgers', shared.entries);
  assert.match(vendors, /BILL001/);
  assert.match(vendors, /VCM001/);
});

test('aging totals equal the A/R and A/P control balances on the trial balance', async () => {
  const shared = await savedCo();
  const { demo, entries } = shared;
  const bals = demo.balances(entries, '2026-12-31', true);
  const ar = demo.agedReceivables(demo.salesPurchDocs(), '2026-12-31');
  const ap = demo.agedPayables(demo.salesPurchDocs(), '2026-12-31');
  const cents = (rows, f) => rows.reduce((n, r) => n + Math.round(f(r) * 100), 0);
  assert.equal(cents(ar, r => r.balance), Math.round((bals.get('1100') ?? 0) * 100), 'A/R aging total equals the A/R control balance');
  assert.equal(cents(ap, r => r.balance), Math.round(-(bals.get('2100') ?? 0) * 100), 'A/P aging total equals the A/P control balance');

  const arHtml = html(shared, 'Aged Receivables', entries);
  assert.match(arHtml, /C001/);
  assert.match(arHtml, /C002/);
  const apHtml = html(shared, 'Aged Payables', entries);
  assert.match(apHtml, /V001/);
});

test('stock status and inventory valuation read the saved items, not a vendor list', async () => {
  const shared = await savedCo();
  const stock = html(shared, 'Inventory Stock Status Report', shared.entries);
  assert.match(stock, /Saved Widget/);
  assert.match(stock, /Reorder/, 'the stock status column is the item status');
  assert.doesNotMatch(stock, /Vendor ID/);
  const valuation = html(shared, 'Inventory Valuation Report', shared.entries);
  assert.match(valuation, /Saved Widget/);
  assert.match(valuation, /28\.00/, '7 on hand at 4.00 costs 28.00');
  assert.doesNotMatch(valuation, /Vendor ID/);
});

test('job cost and time and expense say why they have no company data', async () => {
  const shared = await savedCo();
  const job = html(shared, 'Job Cost Report', shared.entries);
  assert.match(job, /Job Cost Report/, 'the report keeps its own title');
  assert.match(job, /not available yet/);
  assert.doesNotMatch(job, /Vendor ID/);
  const time = html(shared, 'Time and Expense Report', shared.entries);
  assert.match(time, /Time and Expense Report/);
  assert.match(time, /not available yet/);
  assert.doesNotMatch(time, /Vendor ID/);
});

test('every report kind renders its own title and an empty company shows an honest empty state', async () => {
  const fresh = await loadShared();
  fresh.demo.createBlankCompany({ name: 'Blank Report Co', address: '', phone: '', fiscalYear: '1/1/2027', method: 'Accrual', posting: 'Real Time' });
  for (const name of ['Sales Journal', 'Cash Receipts Journal', 'Purchase Journal', 'Cash Disbursements Journal', 'Invoice Register', 'Quote Register', 'Aged Receivables', 'Aged Payables', 'Customer Ledgers', 'Vendor Ledgers']) {
    const out = html(fresh, name, []);
    assert.match(out, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `${name} keeps its title`);
    assert.doesNotMatch(out, /Synthetic Customer|Synthetic Vendor|INV001|BILL001/, `${name} shows no sample rows`);
  }
});

test('report ranges open on the saved company period, not the sample December', async () => {
  const shared = await loadShared();
  const { demo, session } = shared;
  demo.applySeed({ company: 'Next Year Co', accounts: ACCOUNTS, customers: [{ id: 'C001', name: 'Saved Customer A' }], vendors: [], items: [] });
  demo.applyCompanyPeriods({ fiscalYearStart: '2027-01-01' }, [], '2026-12-10');
  const invoice = { id: 'INV900', customer: 'C001', date: '2027-01-15', quote: '', tax: 0, lines: [{ item: 'I001', qty: 1, price: 10 }] };
  session.setSessionValue('sales.invoices', [invoice]);
  session.setSessionValue('sales.receipts', []);
  session.setSessionValue('sales.credits', []);
  session.setSessionValue('sales.quotes', []);
  session.setSessionValue('sales.orders', []);
  const out = html(shared, 'Sales Journal', []);
  assert.match(out, /INV900/, 'the default range is the company current period (January 2027)');
  assert.match(out, /1\/15\/27/);
});

test('an imported company with no document section keeps its balance-forward aging', async () => {
  const shared = await loadShared();
  const { demo } = shared;
  demo.applySeed({ company: 'Imported Co', accounts: ACCOUNTS, customers: [{ id: 'C1', name: 'Imported Customer', balance: 40 }], vendors: [], items: [] });
  const rows = demo.agedReceivables(demo.salesPurchDocs(), '2026-12-31');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ref, 'Balance forward');
  assert.equal(rows[0].balance, 40);
  const out = html(shared, 'Aged Receivables', []);
  assert.match(out, /Imported customer balances shown as one balance-forward line each/);
});

// The as-of date is a cut-off: a document dated after it does not exist yet, and a
// receipt, payment or credit dated after it has not yet lowered a balance.
// maxDate floors the default as-of at 2026-12-05, so the fixture sits one day later.
async function asOfCo() {
  const shared = await loadShared();
  const { demo, session } = shared;
  demo.applySeed({
    company: 'As Of Co', accounts: ACCOUNTS,
    customers: [{ id: 'C001', name: 'Cutoff Customer' }],
    vendors: [{ id: 'V001', name: 'Cutoff Vendor' }], items: ITEMS,
  });
  const invoice = { id: 'INV001', customer: 'C001', date: '2026-12-06', quote: '', tax: 0, lines: [{ item: 'I001', qty: 5, price: 10 }] };
  const bill = { id: 'BILL001', vendor: 'V001', invoiceNo: 'VINV-9', date: '2026-12-06', amount: 50, credits: [] };
  session.setSessionValue('sales.invoices', [invoice]);
  session.setSessionValue('sales.receipts', []);
  session.setSessionValue('sales.credits', []);
  session.setSessionValue('sales.quotes', []);
  session.setSessionValue('sales.orders', []);
  session.setSessionValue('purchase.bills', [bill]);
  session.setSessionValue('purchase.payments', []);
  session.setSessionValue('purchase.vendorCredits', []);
  session.setSessionValue('purchase.orders', []);
  session.setSessionValue('purchase.receipts', []);
  const invoiceEntry = { id: 1, ...demo.documentEntry('invoice', invoice).entry };
  const billEntry = { id: 2, ...demo.documentEntry('bill', bill).entry };
  return { ...shared, entries: [invoiceEntry, billEntry] };
}

test('an invoice dated after the as-of date is not open on the aging report', async () => {
  const shared = await asOfCo();
  // No journal later than 12/5, so the report opens as of 12/5 while the session
  // still holds the 12/6 invoice: the live audit's repro.
  const before = html(shared, 'Aged Receivables', []);
  assert.doesNotMatch(before, /INV001/, 'the 12/6 invoice is not a receivable on 12/5');
  assert.doesNotMatch(before, /50\.00/, 'the as-of 12/5 aging total is 0.00');
  assert.match(before, /TOTAL/);

  const onDay = html(shared, 'Aged Receivables', shared.entries);
  assert.match(onDay, /INV001/, 'the 12/6 invoice is a receivable on 12/6');
  assert.match(onDay, /50\.00/);
});

test('a bill dated after the as-of date is not open on the payables aging report', async () => {
  const shared = await asOfCo();
  const before = html(shared, 'Aged Payables', []);
  assert.doesNotMatch(before, /BILL001/, 'the 12/6 bill is not a payable on 12/5');
  assert.doesNotMatch(before, /50\.00/, 'the as-of 12/5 aging total is 0.00');

  const onDay = html(shared, 'Aged Payables', shared.entries);
  assert.match(onDay, /BILL001/, 'the 12/6 bill is a payable on 12/6');
  assert.match(onDay, /50\.00/);
});

test('aging buckets are measured from the as-of date', async () => {
  const shared = await asOfCo();
  const docs = shared.demo.salesPurchDocs();
  const atDue = shared.demo.agedReceivables(shared.gl.agingDocsAsOf(docs, '2026-12-06'), '2026-12-06');
  assert.equal(atDue.length, 1);
  assert.equal(atDue[0].cur, 50, 'net-30 due 1/5/27 is current on 12/6');
  const past = shared.demo.agedReceivables(shared.gl.agingDocsAsOf(docs, '2027-01-11'), '2027-01-11');
  assert.equal(past[0].cur, 0);
  assert.equal(past[0].d30, 50, 'six days past due lands in the 1-30 bucket');
});

test('an as-of aging total ties to the same-date A/R and A/P control balances', async () => {
  const shared = await asOfCo();
  const { demo, entries } = shared;
  const docs = demo.salesPurchDocs();
  const cents = (rows, f) => rows.reduce((n, r) => n + Math.round(f(r) * 100), 0);
  for (const asOf of ['2026-12-05', '2026-12-06']) {
    const bals = demo.balances(entries, asOf, false);
    const ar = demo.agedReceivables(shared.gl.agingDocsAsOf(docs, asOf), asOf);
    const ap = demo.agedPayables(shared.gl.agingDocsAsOf(docs, asOf), asOf);
    assert.equal(cents(ar, r => r.balance), Math.round((bals.get('1100') ?? 0) * 100), `A/R aging total ties on ${asOf}`);
    assert.equal(cents(ap, r => r.balance), Math.round(-(bals.get('2100') ?? 0) * 100) || 0, `A/P aging total ties on ${asOf}`);
  }
});
