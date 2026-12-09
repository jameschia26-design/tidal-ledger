import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';

// Guard is run against the worktree, or a pre-change copy via CHART_GUARD_SRC to
// show that it fails before the fix.
const SRC = process.env.CHART_GUARD_SRC ?? '.';
const read = (p) => readFileSync(`${SRC}/${p}`, 'utf8');

async function load() {
  const result = await build({
    stdin: {
      contents: "export * from '../src/demo.ts';\nexport { planRun } from '../src/modules/fixed-assets.tsx';\n",
      resolveDir: 'tests', sourcefile: 'chart_live_consumers_test.tsx', loader: 'tsx',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const asset = (patch = {}) => ({
  id: 'FA900', description: 'Synthetic test asset', cls: '', dateAcquired: '2026-01-01',
  cost: 1200, salvage: 0, lifeMonths: 12, method: 'Straight-line',
  assetAccount: '1500', accumDepAccount: '1550', expenseAccount: '6500', accumulated: 0, ...patch,
});

test("depreciation posting reads the open company's chart, not the sample seed", async () => {
  const d = await load();
  assert.equal(d.planRun([asset()], [], '2026-12').posts.length, 1, 'the sample chart posts');

  // An account deleted on the Account List this session must stop the posting.
  d.deleteChartAccount('6500');
  const gone = d.planRun([asset()], [], '2026-12');
  assert.equal(gone.posts.length, 0, 'a deleted expense account must not post');
  assert.match(gone.skipped.join(' '), /account is missing/);

  // An account added on the Account List this session must be usable straight away.
  d.saveChartAccount({ id: '6610', desc: 'Synthetic new depreciation expense', type: 'Expense', typeCode: '' });
  const added = d.planRun([asset({ expenseAccount: '6610' })], [], '2026-12');
  assert.equal(added.posts.length, 1, 'an account added this session must post');
});

test('no module reads the sample chart constant for options or posting', () => {
  const dir = `${SRC}/src/modules`;
  const files = readdirSync(dir).filter(f => f.endsWith('.tsx'));
  const offenders = files
    .map(f => ({ f, src: readFileSync(`${dir}/${f}`, 'utf8') }))
    .filter(({ src }) => /\bACCOUNTS\b/.test(src))
    .map(({ f }) => f);
  assert.deepEqual(offenders, [], 'modules must read liveChart(), not ACCOUNTS');
});

test('no module computes its account list once at module load', () => {
  const dir = `${SRC}/src/modules`;
  const files = readdirSync(dir).filter(f => f.endsWith('.tsx'));
  const offenders = files
    .map(f => ({ f, src: readFileSync(`${dir}/${f}`, 'utf8') }))
    .filter(({ src }) => /^const\s+\w+\s*=\s*(?:liveChart\(|liveAccounts\()/m.test(src))
    .map(({ f }) => f);
  assert.deepEqual(offenders, [], 'account lists must be built at render/use time');
});

test('banking offset pickers invent no accounts outside the open chart', () => {
  const src = read('src/modules/banking.tsx');
  assert.doesNotMatch(src, /Synthetic (?:Office Expense|Bank Charges|Interest Income)/,
    'Write Checks and Reconcile Adjust must read the live chart, not fixture labels');
  assert.match(src, /liveAccounts\(/, 'offset pickers read liveAccounts()');
});

test('defaults and shared UI read the open chart', () => {
  assert.doesNotMatch(read('src/defaults.ts'), /\bACCOUNTS\b/,
    'demoDefaults must build from liveChart() when it is called');
  assert.doesNotMatch(read('src/ui/common.tsx'), /\bACCOUNTS\b/,
    'shared UI must not import the sample chart constant');
});
