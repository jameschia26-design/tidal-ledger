// Card 316 step 1: scan src/modules/*.tsx for bare form controls.
//
// A control is <input>, <select> or <textarea>. It is labelled when it has an
// accessible name (aria-label, aria-labelledby, a wrapping <label>, or a
// <label htmlFor> pointing at its id) AND a stable key: id or name. Checkboxes
// and radios specifically need a name. Hidden/file inputs only need an
// aria-label, because their value is never typed by the user.
//
// Spread attributes are treated as unknown: they never satisfy a requirement,
// so {...props} counts as bare unless aria-label/id/name are also explicit.
//
// The scanner lives in labels-scan.mjs so a Playwright pass can import
// scanSource/scanFile without registering these node:test cases.
//
// Default run (expected to fail until card 316 is finished):
//   node --test tests/labels.test.mjs
// Fix one file at a time:
//   LABEL_FILES=purchases.tsx node --test tests/labels.test.mjs
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { scanSource, scanFile } from './labels-scan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');

const requested = (process.env.LABEL_FILES ?? '').split(',').map(s => s.trim()).filter(Boolean);
const files = requested.length > 0
  ? requested
  : readdirSync(path.join(SRC, 'modules')).filter(f => f.endsWith('.tsx')).sort();
const results = files.map(scanFile);

// Markup the scanner must reject or accept, independent of the real screens.
test('scanner fixtures', () => {
  const keyHelper = scanSource('<Text k="salRep" v={{}} set={() => {}} />');
  assert.equal(keyHelper.bare.length, 1, 'a field helper without a caption label is flagged');

  const keyAria = scanSource('<><L>Sales rep:</L><input aria-label="salRep" /></>');
  assert.equal(keyAria.bare.length, 1, 'a raw-key aria-label beside a caption is a mismatch');

  const captionHelper = scanSource('<Text k="salRep" label="Sales rep" v={{}} set={() => {}} />');
  assert.equal(captionHelper.bare.length, 0, 'a field helper with a caption label passes');

  const captionAria = scanSource('<><L>Sales rep:</L><input id="x" name="x" aria-label="Sales rep" /></>');
  assert.equal(captionAria.bare.length, 0, 'a caption aria-label beside a caption passes');

  const noKeyRadio = scanSource('<label>A <input type="radio" name="g" /></label>');
  assert.equal(noKeyRadio.bare.length, 1, 'a radio without an id is flagged');

  const idRadio = scanSource('<label>B <input type="radio" id="g-b" name="g" /></label>');
  assert.equal(idRadio.bare.length, 0, 'a radio with an id passes');

  const bare = scanSource('<form><input value="x" /></form>');
  assert.equal(bare.total, 1);
  assert.equal(bare.bare.length, 1, 'a bare input is flagged');

  const forLabel = scanSource('<><label htmlFor="a">Account</label><input id="a" name="a" /></>');
  assert.equal(forLabel.bare.length, 0, 'label htmlFor + id/name is labelled');

  const aria = scanSource('<input id="b" name="b" aria-label="Account" />');
  assert.equal(aria.bare.length, 0, 'aria-label + id/name is labelled');

  const wrapped = scanSource('<label>Account <input name="a" /></label>');
  assert.equal(wrapped.bare.length, 0, 'wrapping label + name is labelled');

  const checkbox = scanSource('<label><input type="checkbox" aria-label="Inactive" id="c" /></label>');
  assert.equal(checkbox.bare.length, 1, 'checkbox without name is flagged');

  const spread = scanSource('<input {...props} />');
  assert.equal(spread.bare.length, 1, 'spread-only control is unknown, so bare');
});

test('labelled control counts (per file)', () => {
  const width = Math.max(...results.map(r => path.basename(r.file).length), 10);
  const lines = ['', `${'file'.padEnd(width)}  controls  bare`, `${'-'.repeat(width)}  --------  ----`];
  for (const r of results) {
    lines.push(`${path.basename(r.file).padEnd(width)}  ${String(r.total).padStart(8)}  ${String(r.bare.length).padStart(4)}`);
  }
  const total = results.reduce((n, r) => n + r.total, 0);
  const bare = results.reduce((n, r) => n + r.bare.length, 0);
  lines.push(`${'-'.repeat(width)}  --------  ----`, `${'TOTAL'.padEnd(width)}  ${String(total).padStart(8)}  ${String(bare).padStart(4)}`, '');
  console.log(lines.join('\n'));
});

for (const result of results) {
  const name = path.basename(result.file);
  test(`${name}: no bare controls`, () => {
    const detail = result.bare.map(b => `  ${result.file}:${b.line} <${b.tag}> ${b.reasons.join(', ')} — ${b.snippet}`).join('\n');
    assert.equal(result.bare.length, 0, `${result.bare.length} bare control(s) in ${name}:\n${detail}`);
  });
}
