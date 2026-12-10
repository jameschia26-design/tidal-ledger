import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// Card 315 follow-up: a save the server refuses permanently must not look like a
// save. The journal form keeps every typed value and says why, and the Accounting
// Periods screen goes back to the periods the server still has. A member's 403
// admin_required is a permanent refusal, not something to retry forever.

async function load(entry = 'src/company.ts') {
  const result = await build({
    stdin: { contents: `export * from './${entry}'; export { AuthError } from './src/auth';`, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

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

const company = await load();
const glSource = readFileSync('src/modules/gl.tsx', 'utf8');
const mainSource = readFileSync('src/main.tsx', 'utf8');

test('a refused journal save keeps the typed entry on screen', () => {
  const body = bodyOf(glSource, 'function save()');
  assert.match(body, /onSave\(\{/, 'the journal form saves through onSave');
  const guard = body.search(/=== false|!onSave\(/);
  assert.ok(guard >= 0, 'the journal form must read onSave\'s false return (a refused save is not a save)');
  const reset = body.indexOf('blank();');
  assert.ok(reset > guard, 'a refused save must not clear the typed entry');
  assert.ok(body.indexOf('setMemoMsg') > guard || !body.includes('setMemoMsg'), 'a refused save must not clear the memo note');
});

test('both journal screens type onSave as a decision, not a void call', () => {
  const typed = [...glSource.matchAll(/onSave: \(e: \{ id\?: number;[\s\S]{0,400}?lines: JLine\[\] \}\) => (boolean|void);/g)].map(m => m[1]);
  assert.equal(typed.length, 2, 'JournalEntryForm and JournalScreen both declare onSave');
  assert.deepEqual(typed, ['boolean', 'boolean'], 'onSave reports whether the save was accepted');
});

test('a membership refusal is permanent, not retried', () => {
  const admin = 'Only a workspace admin can do that.';
  const tenant = 'That workspace is not available to this account.';
  assert.deepEqual(company.saveRefusal(new company.AuthError(admin, 403, 'admin_required')), { status: 'failed', message: admin, retry: false });
  assert.deepEqual(company.saveRefusal(new company.AuthError(tenant, 400, 'bad_tenant')), { status: 'failed', message: tenant, retry: false });
  const forbidden = 'Sign-in request rejected. Please try again.';
  assert.deepEqual(company.saveRefusal(new company.AuthError(forbidden, 403, 'forbidden')), { status: 'failed', message: forbidden, retry: false });
});

test('a closed-period refusal and a validation refusal stay permanent', () => {
  const plain = 'Entry 1 (JE-1): 6/10/26 falls in Closed period 6, so nothing changed.';
  assert.deepEqual(company.saveRefusal(new company.AuthError(plain, 422, 'period_closed')), { status: 'failed', message: plain, retry: false });
  assert.deepEqual(company.saveRefusal(new company.AuthError(plain, 400, 'entry_unbalanced')), { status: 'failed', message: plain, retry: false });
});

test('a refusal the screen could still retry keeps its retry path', () => {
  assert.equal(company.saveRefusal(new company.AuthError('Network error', 0)), null);
  assert.equal(company.saveRefusal(new company.AuthError('unavailable', 503)), null);
  assert.equal(company.saveRefusal(new company.AuthError('stale', 409)), null);
  assert.equal(company.saveRefusal(new company.AuthError('other 403', 403, 'something_else')), null);
  assert.equal(company.saveRefusal(new Error('admin_required')), null);
});

test('a refused period change puts the periods back to the saved company', () => {
  assert.match(mainSource, /(function|const) revertPeriods/, 'the shell has one path back to the stored calendar');
  const revert = bodyOf(mainSource, 'const revertPeriods = async (target: { id: string; binding: string }) =>');
  assert.match(revert, /getCompany\(/, 'the stored company is what the periods are taken from');
  assert.match(revert, /applyCompanyPeriods\(/, 'the shared period list is rebuilt from the server');
  assert.match(revert, /setSeedVersion\(/, 'mounted screens are remounted so they show the rebuilt list');
  const refusal = mainSource.indexOf('const refusal = saveRefusal(err)');
  assert.ok(refusal >= 0);
  assert.match(mainSource.slice(refusal, refusal + 700), /revertPeriods\(target\)/, 'a permanent refusal reverts the optimistic period display');
});
