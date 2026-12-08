import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

test('every HELP entry has a title and plain body, and every key a button uses exists', async () => {
  const { HELP } = await load('src/ui/help.ts');
  for (const [key, e] of Object.entries(HELP)) {
    assert.ok(e.title.trim(), `${key} title`);
    assert.ok(e.body.length >= 2 && e.body.length <= 4, `${key} has ${e.body.length} lines`);
    for (const line of e.body) assert.ok(line.trim().length > 20, `${key} has an empty or tiny line`);
  }
  const used = new Set();
  const walk = dir => { for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${d.name}`;
    if (d.isDirectory()) walk(p); else if (/\.tsx?$/.test(d.name)) {
      const text = readFileSync(p, 'utf8');
      for (const m of text.matchAll(/openHelp\('([^']+)'\)/g)) used.add(m[1]);
      for (const m of text.matchAll(/ help="([^"]+)"/g)) used.add(m[1]);
    } } };
  walk('src');
  for (const k of used) assert.ok(HELP[k], `Help key ${k} has no HELP entry`);
  for (const k of Object.keys(HELP)) if (k !== 'company-data') assert.ok(used.has(k), `HELP entry ${k} is never opened`);
});
