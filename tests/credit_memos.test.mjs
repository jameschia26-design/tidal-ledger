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

const memo = (patch = {}) => ({
  id: 'CM900', customer: 'C001', date: '2026-12-05', creditNo: 'CM900',
  lines: [{ item: 'I001', qty: 4, price: 25 }], tax: 6, taxCode: 'TAX001', ...patch,
});

const vendorMemo = (patch = {}) => ({
  id: 'VCM900', vendor: 'V001', date: '2026-12-05', creditNo: 'VCM900',
  lines: [{ item: 'I001', qty: 2, price: 30 }], ...patch,
});

test('a customer credit memo reverses an invoice: credit A/R, debit income and tax by agency', async () => {
  const demo = await load('src/demo.ts');
  const out = demo.documentEntry('creditMemo', memo());
  assert.ok(out.entry, out.reason);
  const by = account => out.entry.lines.find(l => l.account === account);
  assert.equal(by('1100').credit, 106);
  assert.equal(by('1100').debit, 0);
  assert.equal(by('4000').debit, 100);
  assert.equal(by('2200').debit, 4);
  assert.equal(by('2210').debit, 2);
  const debit = out.entry.lines.reduce((n, l) => n + l.debit, 0);
  const credit = out.entry.lines.reduce((n, l) => n + l.credit, 0);
  assert.equal(Math.round(debit * 100) / 100, 106);
  assert.equal(Math.round(credit * 100) / 100, 106);
});

test('a credit memo without a tax code debits the chart tax account', async () => {
  const demo = await load('src/demo.ts');
  // The synthetic chart carries agency payable accounts but no plain tax account;
  // add one to prove the fallback, then restore the fixture.
  demo.ACCOUNTS.push({ id: '2300', desc: 'Synthetic Sales Tax Payable', type: 'Sales Tax', typeCode: '' });
  try {
    const out = demo.documentEntry('creditMemo', memo({ taxCode: undefined, tax: 6 }));
    assert.ok(out.entry, out.reason);
    const taxLine = out.entry.lines.find(l => l.account === '2300');
    assert.equal(taxLine.debit, 6);
    assert.equal(taxLine.credit, 0);
  } finally {
    demo.restoreSyntheticCompany();
  }
});

test('a taxed credit memo with no tax code and no tax account posts nothing', async () => {
  const demo = await load('src/demo.ts');
  const out = demo.documentEntry('creditMemo', memo({ taxCode: undefined, tax: 6 }));
  assert.equal(out.entry, undefined);
  assert.match(out.reason, /sales tax account/i);
});

test('a vendor credit memo debits A/P and credits the expense account', async () => {
  const demo = await load('src/demo.ts');
  demo.ACCOUNTS.push({ id: '5000', desc: 'Synthetic Expense', type: 'Expense', typeCode: '' });
  try {
    const out = demo.documentEntry('vendorCredit', vendorMemo());
    assert.ok(out.entry, out.reason);
    assert.deepEqual(out.entry.lines.map(l => [l.account, l.debit, l.credit]),
      [['2100', 60, 0], ['5000', 0, 60]]);
  } finally {
    demo.restoreSyntheticCompany();
  }
});

test('applied credits lower the invoice and bill balances, never below zero', async () => {
  const demo = await load('src/demo.ts');
  const inv = { ...demo.INVOICES[0], credits: [{ id: 'CM1', amount: 40 }] };
  assert.equal(demo.invoiceBalance(inv, demo.RECEIPTS), 16); // 106 total - 50 receipt - 40 credit
  const bill = { ...demo.VENDOR_BILLS[0], credits: [{ id: 'VCM1', amount: 90 }] };
  assert.equal(demo.billBalance(bill, demo.VENDOR_PAYMENTS), 50); // 240 - 100 payment - 90 credit
  const over = { ...demo.INVOICES[0], credits: [{ id: 'CM2', amount: 500 }] };
  assert.equal(demo.invoiceBalance(over, demo.RECEIPTS), 0);
});

test('a credit caps at the open balance and never applies below zero', async () => {
  const demo = await load('src/demo.ts');
  assert.equal(demo.creditApplyAmount(106, 56), 56);
  assert.equal(demo.creditApplyAmount(20, 56), 20);
  assert.equal(demo.creditApplyAmount(106, 0), 0);
  assert.equal(demo.creditApplyAmount(106, -5), 0);
});

test('zero and non-positive credit memos post nothing and say why', async () => {
  const demo = await load('src/demo.ts');
  const zero = demo.documentEntry('creditMemo', memo({ lines: [{ item: 'I001', qty: 0, price: 25 }], tax: 0 }));
  assert.equal(zero.entry, undefined);
  assert.match(zero.reason, /zero/);
  const zeroVendor = demo.documentEntry('vendorCredit', vendorMemo({ lines: [{ item: 'I001', qty: 0, price: 30 }] }));
  assert.equal(zeroVendor.entry, undefined);
  assert.match(zeroVendor.reason, /zero/);
});

test('a chart without the needed accounts posts nothing and says why', async () => {
  const demo = await load('src/demo.ts');
  demo.createBlankCompany({ name: 'Synthetic Blank', address: '', phone: '', fiscalYear: 'Jan-Dec 2026', method: 'Accrual', posting: 'Real-time (demo)' });
  try {
    const cm = demo.documentEntry('creditMemo', memo({ tax: 0, taxCode: undefined }));
    assert.equal(cm.entry, undefined);
    assert.match(cm.reason, /receivable/i);
    const vcm = demo.documentEntry('vendorCredit', vendorMemo());
    assert.equal(vcm.entry, undefined);
    assert.match(vcm.reason, /payable/i);
  } finally {
    demo.restoreSyntheticCompany();
  }
});

test('the customer and vendor ledgers show a credit memo on the payment side', async () => {
  const demo = await load('src/demo.ts');
  const docs = {
    quotes: [], orders: [], invoices: demo.INVOICES, receipts: demo.RECEIPTS,
    pos: [], grs: [], bills: demo.VENDOR_BILLS, payments: demo.VENDOR_PAYMENTS,
    credits: [memo()], vendorCredits: [vendorMemo()],
  };
  const customer = demo.customerLedgerRows(docs).filter(r => r.type === 'Credit memo');
  assert.equal(customer.length, 1);
  assert.equal(customer[0].payment, 106);
  assert.equal(customer[0].charge, 0);
  const vendor = demo.vendorLedgerRows(docs).filter(r => r.type === 'Credit memo');
  assert.equal(vendor.length, 1);
  assert.equal(vendor[0].payment, 60);
});

test('an odd-cent credit memo posts a balanced entry: each line rounds once, total matches', async () => {
  const demo = await load('src/demo.ts');
  const odd = memo({ tax: 0, taxCode: undefined, lines: [{ item: 'I001', qty: 1.5, price: 0.01 }, { item: 'I001', qty: 1.5, price: 0.01 }] });
  assert.equal(demo.creditMemoTotal(odd), 0.04);
  const out = demo.documentEntry('creditMemo', odd);
  assert.ok(out.entry, out.reason);
  const debit = out.entry.lines.reduce((n, l) => n + l.debit, 0);
  const credit = out.entry.lines.reduce((n, l) => n + l.credit, 0);
  assert.equal(Math.round(debit * 100), Math.round(credit * 100));
  const vendor = demo.documentEntry('vendorCredit', vendorMemo({ lines: [{ item: 'I001', qty: 1.5, price: 0.01 }, { item: 'I001', qty: 1.5, price: 0.01 }] }));
  assert.ok(vendor.entry, vendor.reason);
  assert.equal(demo.vendorCreditMemoTotal({ lines: [{ item: 'I001', qty: 1.5, price: 0.01 }, { item: 'I001', qty: 1.5, price: 0.01 }] }), 0.04);
});

test('the synthetic chart now carries an expense account so vendor credits post', async () => {
  const demo = await load('src/demo.ts');
  const out = demo.documentEntry('vendorCredit', vendorMemo());
  assert.ok(out.entry, out.reason);
  assert.equal(out.entry.lines.find(l => l.account === '5000').credit, 60);
});

test('a sales rep used on documents is counted, an inactive rep is not offered', async () => {
  const demo = await load('src/demo.ts');
  const reps = demo.EMPLOYEES.filter(demo.isActiveSalesRep).map(e => e.id);
  assert.deepEqual(reps, ['E001', 'E004']);
  demo.setEmployeeRecords(demo.EMPLOYEES.map(e => e.id === 'E004' ? { ...e, inactive: true } : e));
  try {
    assert.deepEqual(demo.EMPLOYEES.filter(demo.isActiveSalesRep).map(e => e.id), ['E001']);
    assert.equal(demo.EMPLOYEES.find(e => e.id === 'E004').kind, 'Sales Rep');
  } finally {
    demo.restoreSyntheticCompany();
  }
});
