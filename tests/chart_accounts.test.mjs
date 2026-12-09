import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 272: chart edits must reach the company save. Bundle the demo and the
// session store together so a test can seed the memorized templates the
// account-use check reads.
async function load() {
  const result = await build({
    stdin: {
      contents: "export * from '../src/demo.ts';\nexport { setSessionValue } from '../src/session.ts';\n",
      resolveDir: 'tests', sourcefile: 'chart_accounts_test.ts', loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false,
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const line = (account, debit = 1) => ({ account, desc: '', debit, credit: 0 });
const entry = (id, ...lines) => ({ id, date: '2026-12-01', ref: `J${id}`, memo: '', posted: true, lines });

test('chartAccountUses counts every journal line on the account and nothing for an unused one', async () => {
  const d = await load();
  const entries = [entry(1, line('1000'), line('1000', 2)), entry(2, line('5000'))];
  assert.deepEqual(d.chartAccountUses('1000', entries), [{ where: 'journal lines', count: 2 }]);
  assert.deepEqual(d.chartAccountUses('9999', entries), []);
});

test('chartAccountUses counts memorized journal templates that name the account', async () => {
  const d = await load();
  d.setSessionValue('memorized', [
    { id: 'M1', name: 'Synthetic journal', kind: 'journal', frequency: 'monthly', nextDate: '2027-01-01', body: { lines: [line('1010')] } },
    { id: 'M2', name: 'Synthetic invoice', kind: 'invoice', frequency: 'monthly', nextDate: '2027-01-01', body: { lines: [{ account: '1010' }] } },
  ]);
  assert.deepEqual(d.chartAccountUses('1010', []), [{ where: 'memorized journal templates', count: 1 }]);
});

test('a session save is visible in the live chart and replaces the stored row', async () => {
  const d = await load();
  const before = d.liveChart().find(a => a.id === '1000');
  d.saveChartAccount({ id: '1000', desc: 'Synthetic cash renamed', type: 'Cash', typeCode: '' });
  const after = d.liveChart().find(a => a.id === '1000');
  assert.equal(before.desc, 'Synthetic Cash');
  assert.equal(after.desc, 'Synthetic cash renamed');
  assert.equal(d.liveChart().filter(a => a.id === '1000').length, 1);
});

test('deleting a stored account hides it, and saving the id again brings it back', async () => {
  const d = await load();
  assert.ok(d.liveChart().some(a => a.id === '1000'));
  d.deleteChartAccount('1000');
  assert.ok(!d.liveChart().some(a => a.id === '1000'), 'a stored account delete must not leave the base row');
  d.saveChartAccount({ id: '1000', desc: 'Cash again', type: 'Cash', typeCode: '' });
  const back = d.liveChart().filter(a => a.id === '1000');
  assert.equal(back.length, 1);
  assert.equal(back[0].desc, 'Cash again');
});

test('an ID change saves the new id and removes the old one', async () => {
  const d = await load();
  d.saveChartAccount({ id: '1011', desc: 'Synthetic renamed cash', type: 'Cash', typeCode: '' });
  d.deleteChartAccount('1000');
  const chart = d.liveChart();
  assert.ok(!chart.some(a => a.id === '1000'), 'the old id must not linger');
  assert.equal(chart.filter(a => a.id === '1011').length, 1);
});

test('resetting session edits restores the stored chart', async () => {
  const d = await load();
  d.deleteChartAccount('1000');
  d.saveChartAccount({ id: '1012', desc: 'Synthetic extra', type: 'Cash', typeCode: '' });
  d.resetChartEdits();
  assert.ok(d.liveChart().some(a => a.id === '1000'));
  assert.ok(!d.liveChart().some(a => a.id === '1012'));
});
