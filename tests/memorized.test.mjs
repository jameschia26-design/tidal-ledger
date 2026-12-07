import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' } });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

/** One bundle, so the template screen and the session share a single store. */
async function loadBoth() {
  const result = await build({ stdin: { contents: "export * as memorized from './src/modules/memorized.tsx';\nexport * as session from './src/session.ts';\n", resolveDir: process.cwd(), loader: 'js' },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

test('advanceDate clamps to the month end and keeps the day otherwise', async () => {
  const m = await load('src/modules/memorized.tsx');
  assert.equal(m.advanceDate('2027-01-31', 'monthly'), '2027-02-28');
  assert.equal(m.advanceDate('2028-01-31', 'monthly'), '2028-02-29');
  assert.equal(m.advanceDate('2027-01-31', 'quarterly'), '2027-04-30');
  assert.equal(m.advanceDate('2027-02-28', 'yearly'), '2028-02-28');
  assert.equal(m.advanceDate('2027-01-15', 'weekly'), '2027-01-22');
  assert.equal(m.advanceDate('2027-12-20', 'weekly'), '2027-12-27');
});

test('dueCount counts passed dates only and stops at the given day', async () => {
  const m = await load('src/modules/memorized.tsx');
  assert.equal(m.dueCount('2026-12-05', 'monthly', '2026-12-05'), 0);
  assert.equal(m.dueCount('2026-12-04', 'monthly', '2026-12-05'), 1);
  assert.equal(m.dueCount('2026-10-05', 'monthly', '2026-12-05'), 2);
  assert.equal(m.dueCount('2027-01-05', 'monthly', '2026-12-05'), 0);
  assert.equal(m.dueCount('2026-01-31', 'monthly', '2026-05-01'), 4);
});

test('today is the fixed demo date for the sample company and the local date for a saved one', async () => {
  const { memorized: m, session } = await loadBoth();
  // The sample company is not persisted, so the demo date keeps the preview stable.
  assert.equal(session.isPersisting(), false);
  assert.equal(m.today(), '2026-12-05');
  session.setPersisting(true);
  try {
    const d = new Date();
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    assert.equal(m.today(), local);
    // The Due column compares against today(); the sample company keeps its fixed day.
    assert.equal(m.dueCount('2099-01-01', 'monthly'), 0);
  } finally {
    session.setPersisting(false);
  }
  assert.equal(m.today(), '2026-12-05');
});
