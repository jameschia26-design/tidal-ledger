import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 276: the fiscal year and accounting periods belong to the open company,
// not to one fixed 2026 calendar. These checks load the shipped TypeScript so
// they prove the same helpers the screens use.
async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const TODAY = '2026-12-09';
const current = (demo) => demo.PERIODS.filter(p => p.status === 'Current');

test('a fiscal year that does not start in January builds 12 monthly periods and rolls over', async () => {
  const demo = await load('src/demo.ts');
  const ps = demo.buildPeriods('2027-04-01', '', '', TODAY);
  assert.equal(ps.length, 12);
  assert.deepEqual(ps.map(p => p.n), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.equal(ps[0].start, '2027-04-01');
  assert.equal(ps[0].end, '2027-04-30');
  assert.equal(ps[11].start, '2028-03-01');
  assert.equal(ps[11].end, '2028-03-31');
  assert.equal(ps.filter(p => p.status === 'Current').length, 1);
});

test('the period window reaches the fiscal year of the last entry', async () => {
  const demo = await load('src/demo.ts');
  const ps = demo.buildPeriods('2026-01-01', '', '2027-02-10', TODAY);
  assert.equal(ps.length, 24, 'window must cover the fiscal year holding the last entry');
  assert.equal(ps[23].start, '2027-12-01');
  assert.equal(ps[23].end, '2027-12-31');
});

test('the current period contains today, otherwise it is the first period before the window and the last after it', async () => {
  const demo = await load('src/demo.ts');
  const inside = demo.buildPeriods('2026-01-01', '', '', TODAY);
  assert.equal(inside.find(p => p.status === 'Current').start, '2026-12-01');
  const future = demo.buildPeriods('2027-01-01', '', '', TODAY);
  assert.equal(future.find(p => p.status === 'Current').n, 1);
  assert.equal(future[0].start, '2027-01-01');
  const past = demo.buildPeriods('2023-01-01', '', '2023-06-01', TODAY);
  assert.equal(past.find(p => p.status === 'Current').n, past.length);
});

test('closedThrough closes whole periods only, and an empty one locks nothing', async () => {
  const demo = await load('src/demo.ts');
  const open = demo.buildPeriods('2026-01-01', '', '', TODAY);
  assert.equal(open.filter(p => p.status === 'Closed').length, 0);
  const locked = demo.buildPeriods('2026-01-01', '2026-10-31', '', TODAY);
  assert.equal(locked[9].status, 'Closed');
  assert.equal(locked[10].status, 'Open');
  assert.equal(locked[11].status, 'Current');
});

test('a company with no fiscal setup derives it from its earliest entry and locks nothing', async () => {
  const demo = await load('src/demo.ts');
  const setup = demo.defaultFiscalSetup(undefined, ['2025-05-04', '2024-12-01'], TODAY);
  assert.equal(setup.fiscalYearStart, '2024-01-01');
  assert.equal(setup.closedThrough, '');
  assert.equal(setup.confirmed, false);
  const empty = demo.defaultFiscalSetup(undefined, [], TODAY);
  assert.equal(empty.fiscalYearStart, '2026-01-01');
  const stored = demo.defaultFiscalSetup({ fiscalYearStart: '2027-04-01', closedThrough: '2027-06-30' }, [], TODAY);
  assert.deepEqual(stored, { fiscalYearStart: '2027-04-01', closedThrough: '2027-06-30', confirmed: true });
});

test('a new company carries its fiscal year and opens in period 1 of that year', async () => {
  const demo = await load('src/demo.ts');
  demo.createBlankCompany({
    name: 'Synthetic Future Co', address: '', phone: '', fiscalYear: '1/1/2027',
    method: 'Accrual', posting: 'Real-time', fiscalYearStart: '2027-01-01',
  });
  assert.equal(demo.PERIODS[0].start, '2027-01-01');
  assert.equal(demo.PERIODS[0].n, 1);
  assert.equal(current(demo)[0].n, 1);
  assert.equal(demo.fiscalSetup().fiscalYearStart, '2027-01-01');
  assert.equal(demo.fiscalSetup().confirmed, true);
});

test('closing a period survives a save and reload', async () => {
  const demo = await load('src/demo.ts');
  demo.applyCompanyPeriods({ fiscalYearStart: '2026-01-01', closedThrough: '' }, ['2026-12-01'], TODAY);
  demo.setPeriodClosed(6, true);
  assert.equal(demo.PERIODS.find(p => p.n === 6).status, 'Closed');
  const saved = demo.fiscalSetup();
  assert.equal(saved.closedThrough, '2026-06-30');
  // Reload from the saved company document: the same lock comes back.
  demo.applyCompanyPeriods({ fiscalYearStart: saved.fiscalYearStart, closedThrough: saved.closedThrough }, ['2026-12-01'], TODAY);
  assert.equal(demo.PERIODS.find(p => p.n === 6).status, 'Closed');
  assert.equal(demo.PERIODS.find(p => p.n === 7).status, 'Open');
  assert.equal(current(demo)[0].n, 12);
});

test('posting in a closed period is refused for a journal row and an invoice, and nothing changes', async () => {
  const demo = await load('src/demo.ts');
  demo.applyCompanyPeriods({ fiscalYearStart: '2026-01-01', closedThrough: '2026-10-31' }, ['2026-12-01'], TODAY);
  const row = { id: 1, date: '2026-06-10', ref: 'JE-1', memo: 'June', posted: true, lines: [] };
  const toggled = demo.togglePosted([row], 1);
  assert.match(toggled.reason, /Closed period 6/);
  assert.equal(toggled.entries[0].posted, true, 'the row is not unposted');
  assert.match(demo.periodProblem('2026-06-10'), /Closed period 6/);
  assert.equal(demo.periodProblem('2026-12-02'), '');

  const invoice = { id: 'INV-T1', customer: 'C001', date: '2026-06-10', lines: [{ item: 'A001', qty: 1, price: 100 }], tax: 0, terms: '', shipTo: '', rep: '', po: '' };
  const refused = demo.documentEntry('invoice', invoice);
  assert.match(refused.reason, /Closed period 6/);
  assert.equal(refused.entry, undefined, 'nothing posts');
  const open = demo.documentEntry('invoice', { ...invoice, id: 'INV-T2', date: '2026-12-02' });
  assert.ok(open.entry, open.reason);
  assert.equal(open.entry.ref, 'INV-T2');
});

test('two companies keep separate calendars', async () => {
  const demo = await load('src/demo.ts');
  demo.applyCompanyPeriods({ fiscalYearStart: '2027-01-01', closedThrough: '' }, [], TODAY);
  assert.equal(demo.PERIODS[0].start, '2027-01-01');
  demo.applyCompanyPeriods({ fiscalYearStart: '2026-04-01', closedThrough: '2026-05-31' }, ['2026-05-02', '2027-02-01'], TODAY);
  assert.equal(demo.PERIODS[0].start, '2026-04-01');
  assert.equal(demo.PERIODS[0].end, '2026-04-30');
  assert.equal(demo.PERIODS.find(p => p.n === 2).status, 'Closed', 'April and May close under the stored cutoff');
  assert.equal(demo.PERIODS.find(p => p.n === 3).status, 'Open');
  demo.applyCompanyPeriods({ fiscalYearStart: '2027-01-01', closedThrough: '' }, [], TODAY);
  assert.equal(demo.PERIODS[0].start, '2027-01-01');
  assert.equal(demo.PERIODS.filter(p => p.status === 'Closed').length, 0, 'the first company never inherits the second one\'s locks');
});

test('the year-end close locks the fiscal year and moves the current period into the next one', async () => {
  const demo = await load('src/demo.ts');
  demo.applyCompanyPeriods({ fiscalYearStart: '2026-01-01', closedThrough: '' }, ['2026-12-01'], TODAY);
  demo.closeFiscalYear(TODAY);
  assert.equal(demo.fiscalSetup().closedThrough, '2026-12-31');
  assert.equal(demo.PERIODS.find(p => p.start === '2026-12-01').status, 'Closed');
  const open = current(demo)[0];
  assert.equal(open.start, '2027-01-01');
  assert.match(demo.periodProblem('2026-12-10'), /Closed period 12/);
});

test('the system date is today, not a fixed date', async () => {
  const demo = await load('src/demo.ts');
  assert.equal(demo.systemDate('2026-12-09'), '12/09/26');
  const { readFileSync } = await import('node:fs');
  const common = readFileSync('src/ui/common.tsx', 'utf8');
  const company = readFileSync('src/modules/company.tsx', 'utf8');
  assert.doesNotMatch(common, /System Date: 12\/05\/26/);
  assert.doesNotMatch(company, /System Date: 12\/05\/26/);
  for (const src of [common, company]) assert.match(src, /systemDate\(/);
});
