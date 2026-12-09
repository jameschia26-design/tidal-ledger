import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// One bundle, so the AuthError class the helper checks is the same class the test builds.
async function loadWithAuth(entry) {
  const result = await build({
    stdin: { contents: `export * from './${entry}'; export { AuthError } from './src/auth';`, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false,
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

// A save or import above the 32 MiB document limit comes back as 413 from the proxy
// or the server. The screens must show the plain "too large" sentence, not the shared
// sign-in wording. Card 274.
test('a 413 save refusal maps to the plain too-large message', async () => {
  const company = await loadWithAuth('src/company.ts');
  assert.equal(company.tooLargeMessage(new company.AuthError('Authentication service unavailable', 413)), company.TOO_LARGE_MESSAGE);
  assert.match(company.TOO_LARGE_MESSAGE, /^This company is too large to save\./);
});

test('other refusals keep their existing wording', async () => {
  const company = await loadWithAuth('src/company.ts');
  assert.equal(company.tooLargeMessage(new company.AuthError('stale', 409)), '');
  assert.equal(company.tooLargeMessage(new Error('network')), '');
});

test('both save and import screens use the mapping', () => {
  assert.match(readFileSync('src/main.tsx', 'utf8'), /const tooLarge = tooLargeMessage\(err\)/);
  assert.match(readFileSync('src/ImportCompany.tsx', 'utf8'), /setError\(tooLargeMessage\(err\)/);
});
