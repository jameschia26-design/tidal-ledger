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
  assert.equal(d.vendorDefault1099(vendor({ expenseAccount: '9999', type1099: { '5000': 'MISC Box 7' } })), 'MISC');
  assert.equal(d.vendorDefault1099(vendor({ type1099: {} })), 'None');
});

test('a blank vendor shows the saved default terms and credit numbers', async () => {
  const d = await load('src/defaults.ts');
  const v = vendor();
  assert.deepEqual(d.vendorTermsFor(v, v.terms), { netDays: '45', discDays: '8', discPct: '1.50', creditLimit: '7,500.00' });
  assert.deepEqual(d.vendorTermsFor(v, 'Use default terms'), { netDays: '45', discDays: '8', discPct: '1.50', creditLimit: '7,500.00' });
  assert.deepEqual(d.vendorTermsFor(v, 'Net 15'), { netDays: '15', discDays: '0', discPct: '0.00', creditLimit: '7,500.00' });
  assert.equal(d.vendorTermsFor(vendor({ netDays: '' }), 'Use default terms').netDays, '0', 'a blank company invents nothing');
});
