import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// Card 315 audit: the local accounting calendar must agree with the server at a
// year end. A period whose last day is on or before closedThrough is Closed and
// must never be promoted to Current/open; when the whole fiscal year is closed
// there is no current period, so every date inside it is refused locally.

async function load() {
  const result = await build({
    stdin: { contents: `export * from './src/demo.ts';`, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const demo = await load();

function bodyOf(source, signature) {
  const at = source.indexOf(signature);
  assert.ok(at >= 0, `${signature} not found`);
  const open = source.indexOf('{', at + signature.length);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open, i + 1);
  }
  throw new Error(`unclosed body for ${signature}`);
}

test('a fiscal year closed through 12/31 has no current period and refuses every date in it', () => {
  const periods = demo.buildPeriods('2026-01-01', '2026-12-31', '', '2026-12-05');
  assert.equal(periods.length, 12);
  assert.equal(periods.filter(p => p.status === 'Current').length, 0, 'no period may be Current');
  assert.equal(periods.filter(p => p.status === 'Open').length, 0, 'no closed period may be promoted to Open');
  for (const date of ['2026-12-05', '2026-12-31', '2026-06-01']) {
    assert.match(demo.periodProblem(date, periods), /falls in Closed period/, `${date} must be refused`);
  }
});

test('closing through 11/30 leaves December open and allows 12/05', () => {
  const periods = demo.buildPeriods('2026-01-01', '2026-11-30', '', '2026-12-05');
  const dec = periods.find(p => p.n === 12);
  assert.equal(dec.status, 'Current');
  assert.equal(demo.periodProblem('2026-12-05', periods), '');
  assert.match(demo.periodProblem('2026-11-30', periods), /falls in Closed period 11/);
});

test('a mid-year company keeps exactly one Current period and allows today', () => {
  const periods = demo.buildPeriods('2026-01-01', '2026-10-31', '', '2026-12-05');
  assert.equal(periods.filter(p => p.status === 'Current').length, 1);
  assert.equal(demo.periodProblem('2026-12-05', periods), '');
});

test('a date before the fiscal year starts is refused', () => {
  const periods = demo.buildPeriods('2026-01-01', '', '', '2026-12-05');
  assert.match(demo.periodProblem('2025-12-31', periods), /outside the fiscal periods/);
});

test('sales post helpers check the period before any number or row advances', () => {
  const source = readFileSync('src/modules/sales.tsx', 'utf8');
  const saves = [...source.matchAll(/function save\(\)/g)].map(m => bodyOf(source, m[0]));
  assert.equal(saves.length, 6, 'sales.tsx has one save per documenting form');
  for (const body of saves) {
    if (!body.includes('onAdd(')) continue;
    const guard = body.indexOf('periodProblem(');
    assert.ok(guard >= 0, 'a save that adds a document must run the shared period guard');
    const number = body.indexOf('nextDocNo(');
    const add = body.indexOf('onAdd(');
    if (number >= 0) assert.ok(guard < number, 'the guard must run before the document number is taken');
    assert.ok(guard < add, 'the guard must run before the row is added');
  }
  // The workspace posts the document before it puts the row on the list, so a
  // refused post never leaves a phantom receipt or invoice.
  const workspace = source.slice(source.indexOf('function SalesWorkspace'));
  const postThenAdd = /onPost\?\.\('(?:invoice|receipt)',[\s\S]{0,200}?\);\s*if \([\s\S]{0,80}?\.ok\)[^{]*\{[^}]*return[^}]*\}\s*set(?:Invoices|Receipts)\(/g;
  assert.ok([...workspace.matchAll(postThenAdd)].length >= 2, 'invoice and receipt rows are added only after a post is accepted');
});
