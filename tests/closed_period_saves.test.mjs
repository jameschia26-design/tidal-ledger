import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// The journal, invoices and bills already refuse a date in a Closed period. This
// guard covers every other date-taking save that writes a register row, document
// or journal entry, so a new form cannot quietly skip the shared period check.
function functionBodies(source, signature) {
  const bodies = [];
  let at = 0;
  while ((at = source.indexOf(signature, at)) >= 0) {
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}') {
        depth--;
        if (depth === 0) {
          bodies.push(source.slice(open, i + 1));
          at = i + 1;
          break;
        }
      }
    }
    assert.ok(bodies.length, `unclosed body for ${signature}`);
  }
  return bodies;
}

function assertEachSaveChecksPeriod(file, signature, count) {
  const source = readFileSync(file, 'utf8');
  const bodies = functionBodies(source, signature);
  assert.equal(bodies.length, count, `${file} should have ${count} ${signature} bodies`);
  bodies.forEach((body, i) => assert.match(body, /periodProblem\(/,
    `${file} ${signature} #${i + 1} must use the shared period check`));
}

test('banking saves use the shared closed-period check', () => {
  assertEachSaveChecksPeriod('src/modules/banking.tsx', 'function save()', 2);
  assertEachSaveChecksPeriod('src/modules/banking.tsx', 'function adjust()', 1);
  const source = readFileSync('src/modules/banking.tsx', 'utf8');
  assert.match(source, /className="alert" role="alert"/, 'banking refusals render as errors');
});

test('sales document saves use the shared closed-period check', () => {
  assertEachSaveChecksPeriod('src/modules/sales.tsx', 'function save()', 6);
});

test('purchase document saves use the shared closed-period check', () => {
  assertEachSaveChecksPeriod('src/modules/purchases.tsx', 'function save()', 6);
});

test('memorized invoice, bill and journal runs refuse a closed date', () => {
  const source = readFileSync('src/modules/memorized.tsx', 'utf8');
  const bodies = functionBodies(source, 'function run(m: Memorized)');
  assert.equal(bodies.length, 1);
  assert.match(bodies[0], /periodProblem\(/);
});
