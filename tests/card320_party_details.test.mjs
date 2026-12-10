import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 320: a customer or vendor record stores every maintain-window field it
// shows, the details follow a company switch instead of being captured at import,
// and a duplicate party ID is refused with a reason.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputText ?? result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const blankSeed = (customers = [], vendors = []) => ({
  company: 'Returning Co', accounts: [], customers, vendors, entries: [],
});

test('saving every maintain field keeps it, reload restores it, and the form reads it back', async () => {
  const demo = await load('src/demo.ts');
  const details = {
    billContact: 'Ada Lovelace', addr1: '9 Main Street', addr2: 'Suite 4', city: 'Springfield', st: 'IL',
    zip: '62704', country: 'USA', phone1: '(555) 111-2222', phone2: '(555) 333-4444', fax: '(555) 555-6666',
    email: 'ada@example.invalid', web: 'https://example.invalid', accountNo: 'ACCT-7', salesTax: 'Tax code 1',
    terms: 'Net 15', shipVia: 'UPS', priceLevel: 'Price Level 2', resale: 'R-9', custom1: 'Route 1',
    contact_name: 'Contact Co', contact_jobTitle: 'Buyer', payMethod: 'Cash',
    contact_first: 'Grace', contact_last: 'Hopper', contact_notes: 'Prefers e-mail',
    cardName: 'Ada Lovelace', cardAddr: '9 Main Street', cardNo: '•••• 1111',
    expMonth: '12', expYear: '29', type1099: 'MISC', lastStmt: 'Nov 30, 2026',
  };
  demo.setParties('customer', [{
    id: 'C025', name: 'Saved Co', phone: '(555) 111-2222', balance: 12.34,
    details, flags: { inactive: true, prospect: true }, creditLimitCents: 123456,
  }]);

  // What the company save carries, then what a reopen reads back.
  const saved = demo.partyRowsForSave('customer');
  const row = saved.find(p => p.id === 'C025');
  assert.equal(row.details.billContact, 'Ada Lovelace');
  assert.equal(row.details.contact_jobTitle, 'Buyer');
  assert.equal(row.creditLimitCents, 123456);
  assert.deepEqual(row.flags, { inactive: true, prospect: true });

  const roundTripped = JSON.parse(JSON.stringify(saved));
  demo.applySeed({ ...blankSeed(roundTripped), vendors: [{ id: 'V001', name: 'Vendor One', balance: 0, details: { addr1: '7 Vendor Road', terms: 'Net 30' } }] });
  const reopened = demo.CUSTOMERS.find(p => p.id === 'C025');
  assert.equal(reopened.details.terms, 'Net 15');
  assert.equal(reopened.details.city, 'Springfield');
  assert.equal(reopened.creditLimitCents, 123456);
  assert.equal(reopened.flags.inactive, true);

  const detail = demo.partyDetailOf('Customer', 'C025');
  assert.equal(detail.contact, 'Ada Lovelace');
  assert.equal(detail.address, '9 Main Street');
  assert.equal(detail.terms, 'Net 15');
  assert.equal(detail.credit, 1234.56);
  // Every field the tabs show is stored, including the contact name parts and the
  // card panel, so a reopen form shows what the operator typed.
  assert.equal(reopened.details.contact_last, 'Hopper');
  assert.equal(reopened.details.contact_notes, 'Prefers e-mail');
  assert.equal(reopened.details.cardNo, '•••• 1111');
  assert.equal(reopened.details.expYear, '29');
  assert.equal(reopened.details.lastStmt, 'Nov 30, 2026');
  // New invoices, bills and POs read the same stored detail row for terms and address.
  assert.equal(demo.CUSTOMER_DETAILS.find(d => d.id === 'C025').terms, 'Net 15');
  assert.equal(demo.partyDetailOf('Vendor', 'V001').terms, 'Net 30');
  assert.equal(demo.partyDetailOf('Vendor', 'V001').address, '7 Vendor Road');
});

test('Save says nothing changed when the stored record is the same', async () => {
  const demo = await load('src/demo.ts');
  const base = { id: 'C025', name: 'Saved Co', phone: '1', balance: 0, details: { addr1: '9 Main', city: '' }, flags: { inactive: true }, creditLimitCents: 5000 };
  assert.equal(demo.partySaveChanged(base, { ...base, details: { city: '', addr1: '9 Main' } }), false, 'key order and empty values are not changes');
  assert.equal(demo.partySaveChanged(base, { ...base, creditLimitCents: undefined }), true, 'clearing a limit is a change');
  assert.equal(demo.partySaveChanged(base, { ...base, details: { addr1: '10 Main' } }), true);
  assert.equal(demo.partySaveChanged(base, { ...base, flags: {} }), true, 'clearing a flag is a change');
  assert.equal(demo.partySaveChanged({ ...base, creditLimitCents: undefined }, { ...base, creditLimitCents: 0 }), false, 'no limit and zero are the same');
});

test('switching companies never shows another company or the sample details', async () => {
  const demo = await load('src/demo.ts');
  // The sample company carries synthetic details for C001.
  assert.equal(demo.partyDetailOf('Customer', 'C001').contact, 'Synthetic Contact A');
  // Open a different saved company that also has C001 but saved nothing.
  demo.applySeed(blankSeed([{ id: 'C001', name: 'Imported One', balance: 0 }], []));
  const detail = demo.partyDetailOf('Customer', 'C001');
  assert.equal(detail.contact, '');
  assert.equal(detail.address, '');
  assert.equal(detail.terms, '');
  assert.equal(detail.credit, 0);
  assert.equal(demo.CUSTOMER_DETAILS.length, 1);
  // A blank company has no parties at all, so no detail rows survive either.
  demo.createBlankCompany({ name: 'Blank Co', address: '', phone: '', fiscalYear: 'Jan-Dec 2026', method: 'Accrual', posting: 'Real-time (demo)' });
  assert.deepEqual(demo.CUSTOMER_DETAILS, []);
  assert.deepEqual(demo.VENDOR_DETAILS, []);
});

test('a document that names a deleted party does not crash the detail reader', async () => {
  const demo = await load('src/demo.ts');
  assert.ok(demo.INVOICES.some(i => i.customer === 'C001'), 'fixture has an invoice for C001');
  // An inactive party a stored document still names keeps its stored fields and
  // its invoice stays in the ledger: no lookup can throw on the inactive flag.
  demo.setParties('customer', demo.CUSTOMERS.map(p => (p.id === 'C001' ? { ...p, flags: { ...p.flags, inactive: true } } : p)));
  assert.equal(demo.partyDetailOf('Customer', 'C001').contact, 'Synthetic Contact A');
  assert.equal(demo.CUSTOMERS.find(p => p.id === 'C001').flags.inactive, true);
  assert.ok(demo.agedReceivables(demo.salesPurchDocs(), '2026-12-31').some(r => r.party === 'C001'), 'the invoice of an inactive customer still ages');

  demo.deleteRecord('customer', 'C001');
  assert.equal(demo.partyDetailOf('Customer', 'C001'), undefined);
  assert.equal(demo.partyCreditLimitCents('Customer', 'C001'), 0);
  assert.ok(Array.isArray(demo.referencesTo('customer', 'C001')));
  assert.equal(demo.CUSTOMER_DETAILS.some(d => d.id === 'C001'), false);
});

test('a duplicate party ID is refused with a reason, case-insensitively', async () => {
  const demo = await load('src/demo.ts');
  const rows = demo.CUSTOMERS;
  assert.match(demo.partyIdProblem(rows, 'C001', 'C002'), /already exists/i);
  assert.match(demo.partyIdProblem(rows, 'C001', 'c002'), /already exists/i);
  assert.match(demo.partyIdProblem(rows, 'C001', '   '), /blank/i);
  assert.equal(demo.partyIdProblem(rows, 'C001', 'C001'), '');
  assert.equal(demo.partyIdProblem(rows, 'C001', 'C900'), '');
});

test('credit limit and terms are validated before anything is stored', async () => {
  const demo = await load('src/demo.ts');
  assert.deepEqual(demo.parseCreditLimit('5,000.00'), { cents: 500000 });
  assert.deepEqual(demo.parseCreditLimit(''), { cents: 0 });
  assert.match(demo.parseCreditLimit('-5').error, /non-negative/i);
  assert.match(demo.parseCreditLimit('1.234').error, /two decimal places/i);
  assert.match(demo.partyTermsProblem('Net 45'), /not one of the credit terms/i);
  assert.equal(demo.partyTermsProblem('Net 15'), '');
  assert.equal(demo.partyTermsProblem(''), '');
});

test('a full card number is never kept: only the last four digits are stored', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/modules/ar.tsx', import.meta.url), 'utf8');
  assert.match(src, /cardDigits\.slice\(-4\)/, 'ar.tsx must mask the card number before it is stored');
});

test('a Luhn-valid number anywhere in party details is refused with the sentence', async () => {
  const demo = await load('src/demo.ts');
  assert.equal(demo.hasCardNumber('4111 1111 1111 1111'), true);
  assert.equal(demo.hasCardNumber('4111-1111-1111-1111'), true);
  assert.equal(demo.hasCardNumber('4111111111111111'), true);
  assert.equal(demo.hasCardNumber('1234567890123456'), false, 'ordinary long reference stays allowed');
  assert.equal(demo.hasCardNumber('Route 1'), false);
});
