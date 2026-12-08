import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

// Raw pages carry fill and index bytes; v,O#4 sat before the first real vendor.
const cases = JSON.parse(readFileSync('tests/fixtures/party_names_cases.json', 'utf8'));
const result = await build({
  stdin: { contents: `import { plausiblePartyName, cleanPartyName, partyNames } from './src/ptb'; export { plausiblePartyName, cleanPartyName, partyNames };`, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, platform: 'node', format: 'cjs', write: false,
});
const module = { exports: {} };
new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, (await import('node:module')).createRequire(import.meta.url));
const { plausiblePartyName, cleanPartyName, partyNames } = module.exports;

for (const name of cases.junk) assert.equal(plausiblePartyName(name), false, `junk kept: ${name}`);
for (const name of cases.real) assert.equal(plausiblePartyName(name), true, `real name dropped: ${name}`);
for (const [raw, clean] of cases.trim) {
  assert.equal(cleanPartyName(raw), clean);
  assert.equal(plausiblePartyName(raw), true, `glued name dropped: ${raw}`);
}
assert.deepEqual(partyNames(cases.order.input).map(k => k.name), cases.order.keep);

// Generality: random printable byte runs must almost never pass as names. If a
// future Peachtree version shifts a field, this is the tripwire, not one file.
let accepted = 0, n = 0, seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 !"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
for (let i = 0; i < 20000; i++) {
  const len = 3 + Math.floor(rnd() * 18);
  let s = '';
  for (let j = 0; j < len; j++) s += chars[Math.floor(rnd() * chars.length)];
  n++;
  if (plausiblePartyName(s)) accepted++;
}
const rate = accepted / n;
assert.ok(rate < 0.10, `random byte runs passing as names: ${(rate * 100).toFixed(2)}%`);
console.log(`Party name filter: fixtures pass; ${(100 - rate * 100).toFixed(1)}% of random byte runs rejected.`);
