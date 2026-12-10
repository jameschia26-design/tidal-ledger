import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 315: the server refuses a new or changed journal row inside a closed
// period with 422 period_closed. That is a permanent refusal like entry_*: the
// save stops, keeps the edits and shows the plain sentence the server sent.
async function load() {
  const result = await build({
    stdin: { contents: `export * from './src/company.ts'; export { AuthError } from './src/auth.ts';`, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const company = await load();
const PLAIN = 'Entry 1 (JE-1): 6/10/26 falls in Closed period 6, so nothing changed. Periods are closed through 6/30/26.';

test('a closed-period 422 stops the save and keeps the server sentence', () => {
  const err = new company.AuthError(PLAIN, 422, 'period_closed');
  assert.deepEqual(company.saveRefusal(err), { status: 'failed', message: PLAIN, retry: false });
});

test('other 422 codes are not treated as a closed-period refusal', () => {
  assert.equal(company.saveRefusal(new company.AuthError('nope', 422, 'something_else')), null);
  assert.equal(company.saveRefusal(new company.AuthError(PLAIN, 400, 'period_closed')), null);
});
