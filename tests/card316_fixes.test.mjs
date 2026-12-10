import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

// Card 316 follow-up. Customers > Contacts reused the customer form's field keys,
// so both forms produced id "party-name" and announced the internal key ("name",
// "jobTitle") instead of the caption on screen. Inventory's conditional tabs were
// disabled for every item class because their disabled test was "!!allows".
//
// Both files are executed below, not regex-scanned: ar.tsx exports the id and
// label helpers its fields use, inventory.tsx exports the tab rule its buttons use.
async function load(entry) {
  const result = await build({
    stdin: { contents: `export * from './${entry}';`, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{
      name: 'stub-page-deps',
      setup(b) {
        // ar.tsx / inventory.tsx import the page data and React; neither helper under
        // test reads them, so stub those imports instead of depending on demo.ts.
        b.onResolve({ filter: /^react(\/|$)/ }, a => ({ path: a.path, external: true }));
        b.onResolve({ filter: /^\.\.\// }, a => ({ path: a.path, external: true }));
      },
    }],
  });
  const module = { exports: {} };
  // A forgiving stand-in for the stubbed imports: module-level constants spread them.
  const stub = new Proxy({}, { get: () => stub });
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, () => stub);
  return module.exports;
}

const ar = await load('src/modules/ar.tsx');
const inventory = await load('src/modules/inventory.tsx');

const CONTACT_CAPTIONS = {
  name: 'Company name',
  jobTitle: 'Job title',
  phone1: 'Telephone 1',
  phone2: 'Telephone 2',
  fax: 'Fax',
  email: 'E-mail',
  gender: 'Gender',
};
const CONTACT_EXTRA_CAPTIONS = { nameTitle: 'Title', addrKind: 'Address', useCompany: 'Use' };

// The fields the Contacts tab renders (test the shipped list, not a copy of it).
test('the contact form produces its own ids, never the customer form id', () => {
  assert.notEqual(ar.CONTACT_FIELD_PREFIX, ar.CUSTOMER_FIELD_PREFIX, 'the two forms use different id prefixes');
  const keys = ar.CONTACT_FIELDS.map(f => f.k);
  assert.deepEqual(keys, Object.keys(CONTACT_CAPTIONS), 'the contact field list covers every contact field');

  const allKeys = [...keys, ...Object.keys(CONTACT_EXTRA_CAPTIONS)];
  const ids = allKeys.map(k => ar.partyFieldId(ar.CONTACT_FIELD_PREFIX, k));
  assert.equal(new Set(ids).size, ids.length, `contact ids repeat: ${ids.join(', ')}`);
  for (const k of allKeys) {
    assert.notEqual(ar.partyFieldId(ar.CONTACT_FIELD_PREFIX, k), ar.partyFieldId(ar.CUSTOMER_FIELD_PREFIX, k),
      `"${k}" has the same id in the customer and contact forms`);
  }
  // The exact defect: the customer Name field and the contact Company name field.
  assert.notEqual(ar.partyFieldId(ar.CUSTOMER_FIELD_PREFIX, 'name'), ar.partyFieldId(ar.CONTACT_FIELD_PREFIX, 'name'));
  assert.equal(ar.partyFieldId(ar.CONTACT_FIELD_PREFIX, 'name'), 'contact-name');
});

test('contact fields are announced with the caption on screen, not the key', () => {
  for (const [k, caption] of Object.entries(CONTACT_CAPTIONS)) {
    const field = ar.CONTACT_FIELDS.find(f => f.k === k);
    assert.ok(field, `${k} is on the contact form`);
    assert.equal(ar.partyFieldLabel(field.label, k), caption, `${k} must be announced as "${caption}"`);
  }
  for (const [k, caption] of Object.entries(CONTACT_EXTRA_CAPTIONS)) {
    assert.equal(ar.partyFieldLabel(ar.CONTACT_EXTRA_LABELS[k], k), caption, `${k} must be announced as "${caption}"`);
  }
  assert.equal(ar.partyFieldLabel('Company name:', 'name'), 'Company name');
  assert.equal(ar.partyFieldLabel('Job title:', 'jobTitle'), 'Job title');
  assert.equal(ar.partyFieldLabel(undefined, 'jobTitle'), 'jobTitle', 'a missing caption falls back to the key');
});

const CONDITIONAL = ['Bill of Materials', 'Item Attributes', 'Serial Numbers'];

// Card 316 follow-up: the conditional panes were never built. Card 323 built the
// bill of materials for Assembly items; the other two keep their honest reason.
test('a conditional item tab is enabled only where it has a real pane', () => {
  for (const cls of ['Stock', 'Non-stock', 'Service', 'Labor', 'Assembly', 'Activity', 'Charge', 'Description Only']) {
    assert.equal(inventory.itemTabDisabled(cls, 'Bill of Materials'), cls !== 'Assembly', `Bill of Materials class rule for ${cls}`);
    assert.equal(inventory.itemTabHasPane('Bill of Materials'), true, 'the bill of materials has a panel');
    for (const tab of ['Item Attributes', 'Serial Numbers']) {
      assert.equal(inventory.itemTabDisabled(cls, tab), true, `${tab} must be disabled for ${cls}`);
      assert.equal(inventory.itemTabUnavailable(tab), `${tab} is not available yet.`, `${tab} needs a visible reason`);
      assert.equal(inventory.itemTabHasPane(tab), false, `${tab} must not open an empty pane`);
    }
    assert.equal(inventory.itemTabDisabled(cls, 'General'), false, 'General is always enabled');
  }
  assert.equal(inventory.itemTabUnavailable('Bill of Materials'), 'Bill of Materials is available for Assembly items only.', 'a non-Assembly item sees why the tab is shut');
});

test('no class leaves every tab disabled', () => {
  assert.ok(inventory.ITEM_TABS.includes('Serial Numbers'), 'the conditional tabs are still rendered');
  for (const cls of ['Stock', 'Non-stock', 'Service', 'Labor', 'Assembly', 'Activity', 'Charge', 'Description Only']) {
    const enabled = inventory.ITEM_TABS.filter(t => !inventory.itemTabDisabled(cls, t));
    assert.ok(enabled.length > 0, `every tab is disabled for ${cls} items`);
  }
});
