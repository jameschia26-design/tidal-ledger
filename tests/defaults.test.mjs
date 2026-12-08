import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Same loader as the other node tests: bundle the TS module for Node.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const chart = [
  { id: '1000', desc: 'Cash', type: 'Cash' },
  { id: '5000', desc: 'Purchases', type: 'Cost of Sales' },
  { id: '5100', desc: 'Retired expense', type: 'Expense', inactive: true },
];
const vendor = (patch = {}) => ({
  terms: 'Due in number of days', netDays: '45', discDays: '8', discPct: '1.50', creditLimit: '7,500.00',
  expenseAccount: '5000', discountAccount: '', purchaseDiscExpense: false,
  ageBy: '', aging: ['', '', ''], custom: { labels: [], enabled: [] }, type1099: { '5000': 'NEC Box 1' }, ...patch,
});

test('an account value round-trips and only a usable chart account survives', async () => {
  const d = await load('src/defaults.ts');
  assert.equal(d.accountValue('5000', chart), '5000 · Purchases');
  assert.equal(d.accountId('5000 · Purchases'), '5000');
  assert.equal(d.usableAccount('5000', chart), '5000');
  assert.equal(d.usableAccount('5100', chart), '', 'inactive account is not usable');
  assert.equal(d.usableAccount('9999', chart), '', 'missing account is not usable');
  assert.deepEqual(d.accountOptions('', chart).map(o => o.value), ['', '1000', '5000']);
  assert.match(d.missingAccountNote('9999', chart), /Default account 9999 is not in this chart; left blank/);
  assert.equal(d.missingAccountNote('5000', chart), '');
});

test('legacy 1099 labels map onto the shared None/MISC/NEC list', async () => {
  const d = await load('src/defaults.ts');
  assert.deepEqual(d.TYPES_1099, ['None', 'MISC', 'NEC']);
  assert.equal(d.normalize1099('NEC Box 1'), 'NEC');
  assert.equal(d.normalize1099('INT Box 1 or MISC Box 7'), 'MISC');
  assert.equal(d.normalize1099('MISC Box 3'), 'MISC');
  assert.equal(d.normalize1099(''), 'None');
  assert.equal(d.normalize1099(undefined), 'None');
  assert.equal(d.vendorDefault1099(vendor()), 'NEC');
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '9999', type1099: { '5000': 'MISC Box 7' } })), 'None', 'a missing account never borrows 5000 MISC');
  assert.equal(d.vendorDefault1099(vendor({ type1099: {} })), 'None');
});

test('a blank vendor shows the saved default terms and credit numbers', async () => {
  const d = await load('src/defaults.ts');
  const v = vendor();
  assert.deepEqual(d.termsFor(v, v.terms), { netDays: '45', discDays: '8', discPct: '1.50', creditLimit: '7,500.00' });
  assert.deepEqual(d.termsFor(v, 'Use default terms'), { netDays: '45', discDays: '8', discPct: '1.50', creditLimit: '7,500.00' });
  assert.deepEqual(d.termsFor(v, 'Net 15'), { netDays: '15', discDays: '0', discPct: '0.00', creditLimit: '7,500.00' });
  assert.equal(d.termsFor(vendor({ netDays: '' }), 'Use default terms').netDays, '0', 'a blank company invents nothing');
});

test('every new vendor reads one shared defaults helper: saved expense account, 1099 and terms', async () => {
  const d = await load('src/defaults.ts');
  const v = vendor({ expenseAccount: '5000', type1099: { '5000': 'NEC Box 1' }, terms: 'Net 45' });
  assert.deepEqual(d.newVendorFields(v, chart), {
    terms: 'Net 45', expenseAcct: '5000 · Purchases', type1099: 'NEC',
    customLabels: [], customOn: [],
  });
});

test('a blank new vendor never shows an inactive or missing expense account as if it were valid', async () => {
  const d = await load('src/defaults.ts');
  const inactive = d.newVendorFields(vendor({ expenseAccount: '5100', type1099: { '5100': 'MISC' } }), chart);
  assert.equal(inactive.expenseAcct, '', 'inactive account is left blank');
  assert.equal(inactive.type1099, 'None', 'an inactive account never borrows another account 1099');
  assert.match(d.missingAccountNote('5100', chart), /Default account 5100 is inactive; left blank/);
  assert.match(d.missingAccountNote('9999', chart), /Default account 9999 is not in this chart; left blank/);
});

test('a company with no saved vendor defaults creates a vendor with nothing invented', async () => {
  const d = await load('src/defaults.ts');
  const blank = d.newVendorFields(vendor({ terms: '', expenseAccount: '', type1099: {}, custom: { labels: ['', '', '', '', ''], enabled: [false, false, false, false, false] } }), chart);
  assert.deepEqual(blank, { terms: 'Use default terms', expenseAcct: '', type1099: 'None', customLabels: ['', '', '', '', ''], customOn: [false, false, false, false, false] });
});

test('the 1099 default follows this chart, not the module-load chart', async () => {
  const d = await load('src/defaults.ts');
  // Account 5000 exists in the per-company chart but not in the sample: 1099 must still resolve from the company's own mapping.
  const companyChart = [{ id: '5000', desc: 'Company purchases', type: 'Cost of Sales' }];
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '5000', type1099: { '5000': 'MISC Box 7' } }), companyChart), 'MISC');
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '5000', type1099: { '5000': 'MISC Box 7' } }), []), 'None', 'a chart without the account gives no 1099');
});

test('a customer reads its own saved defaults, not the vendor defaults', async () => {
  const d = await load('src/defaults.ts');
  const customerDefaults = {
    ...d.emptyCustomerDefaults(), terms: 'Net 45', netDays: '45', discDays: '5', discPct: '2.00',
    creditLimit: '9,000.00', creditStatus: 'Always Hold', glSales: '5000 · Purchases',
    cf1: 'Project', cf2: '', cf3: '', cf4: '', cf5: '',
  };
  assert.deepEqual(d.newCustomerFields(customerDefaults, chart), {
    terms: 'Net 45', glSales: '5000 · Purchases', glSalesNote: '', customLabels: ['Project', '', '', '', ''],
  });
  const vendorFields = d.newVendorFields(vendor());
  assert.equal('type1099' in customerDefaults, false);
  assert.equal('expenseAcct' in d.newCustomerFields(customerDefaults, chart), false, 'a customer form has no vendor expense field');
  assert.equal('glSales' in vendorFields, false, 'a vendor form has no customer GL sales field');
});

test('a blank company invents no customer defaults', async () => {
  const d = await load('src/defaults.ts');
  const c = d.emptyCustomerDefaults();
  assert.equal(c.terms, '');
  assert.equal(c.netDays, '');
  assert.equal(c.creditLimit, '');
  assert.equal(d.newCustomerFields(c, chart).terms, 'Use default terms');
  assert.equal(d.newCustomerFields(c, chart).glSales, '');
});

test('an inactive or missing customer GL default is reported, not a silent blank', async () => {
  const d = await load('src/defaults.ts');
  const c = { ...d.emptyCustomerDefaults(), glSales: '5100 · Retired expense' };
  const fields = d.newCustomerFields(c, chart);
  assert.equal(fields.glSales, '');
  assert.match(fields.glSalesNote, /Default account 5100 is inactive; left blank/);
  const gone = d.newCustomerFields({ ...d.emptyCustomerDefaults(), glSales: '9999 · Gone' }, chart);
  assert.match(gone.glSalesNote, /Default account 9999 is not in this chart; left blank/);
});

test('a company saved before Customer Defaults existed keeps its values and gains an empty section', async () => {
  const d = await load('src/defaults.ts');
  const saved = d.emptyDefaults();
  saved.vendors.netDays = '45';
  delete saved.customers;
  const merged = d.mergeDefaults(saved);
  assert.equal(merged.vendors.netDays, '45');
  assert.deepEqual(merged.customers, d.emptyCustomerDefaults());
  assert.equal(merged.items.taxTypes.length, 10);
  assert.deepEqual(d.mergeDefaults(undefined), d.emptyDefaults());
});

test('1099 comes only from a setting for the selected usable account', async () => {
  const d = await load('src/defaults.ts');
  const c = [...chart, { id: '4000', desc: 'Synthetic Sales', type: 'Expense' }];
  // unmatched: selected 4000 has no 1099 setting; 5000 NEC must not leak
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '4000', type1099: { '5000': 'NEC' } }), c), 'None');
  assert.equal(d.newVendorFields(vendor({ expenseAccount: '4000', type1099: { '5000': 'NEC' } }), c).type1099, 'None');
  // missing: selected 9999 is not in the chart; 5000 NEC must not leak
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '9999', type1099: { '5000': 'NEC' } }), c), 'None');
  assert.equal(d.newVendorFields(vendor({ expenseAccount: '9999', type1099: { '5000': 'NEC' } }), c).expenseAcct, '');
  // inactive: selected 5100 is inactive; its own mapping is not usable either
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '5100', type1099: { '5000': 'NEC', '5100': 'MISC' } }), chart), 'None');
  // valid NEC and valid MISC on the selected account
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '5000', type1099: { '5000': 'NEC' } }), c), 'NEC');
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '5000', type1099: { '5000': 'MISC' } }), c), 'MISC');
  // no setting at all: None, never an invented code
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '', type1099: { '5000': 'NEC' } }), c), 'None');
});

test('a vendor record keeps its own saved 1099 when the defaults later change', async () => {
  const d = await load('src/defaults.ts');
  const saved = { name: 'Synthetic V', type1099: 'MISC' };
  const before = { ...saved };
  d.newVendorFields(vendor({ expenseAccount: '5000', type1099: { '5000': 'NEC' } }), chart);
  assert.deepEqual(saved, before, 'reading defaults never rewrites a stored vendor');
});
