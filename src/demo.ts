// Synthetic demo fixtures, report catalog, and CSV builders for the Fig Tree preview.
// Everything here is invented demo data. No real company values.
import type { CompanyAccount, CompanyDefaults, CompanyFixedAsset, CompanyInfo, CompanyMemorized, CompanyPayrollTax } from './company';
import { fromCents, mulRate, roundMoney, sumCents, toCents } from './money';
import { notifyRecordsChanged, sessionValue, setSessionValue } from './session';

/** Same values, whatever the key order: a screen that only re-reads its list is
 *  not an edit, so it must not notify (and therefore must not autosave). */
function sameRows(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameRows(v, b[i]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
    const ka = Object.keys(left).filter(k => left[k] !== undefined).sort();
    const kb = Object.keys(right).filter(k => right[k] !== undefined).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && sameRows(left[k], right[k]));
  }
  return false;
}

export type Account = { id: string; desc: string; type: string; typeCode: string; inactive?: boolean; balance?: number };

// Heading hints mirror seed_import.py. Used only when an import carries no type;
// anything unrecognised stays Unclassified rather than being invented.
const TYPE_HINTS: [(string[]), string][] = [
  [['accumulated depreciation'], 'Accumulated Depreciation'],
  [['cost of', 'purchase', 'freight', 'cogs'], 'Cost of Sales'],
  [['receivable', 'debtor', 'amount due from'], 'Accounts Receivable'],
  [['payable', 'creditor', 'amount due to'], 'Accounts Payable'],
  [['inventory', 'stock'], 'Inventory'],
  [['retained earnings', 'share capital', 'capital', 'equity', 'reserves'], 'Equity'],
  [['fixed asset', 'property', 'equipment', 'renovation', 'motor vehicle', 'furniture'], 'Fixed Assets'],
  [['loan', 'deferred tax', 'provision'], 'Long Term Liabilities'],
  [['tax'], 'Other Current Liabilities'],
  [['sales', 'revenue', 'turnover'], 'Income'],
  [['cash', 'bank'], 'Cash'],
  [['salary', 'rental', 'travelling', 'fee', 'expense', 'insurance', 'utilities', 'advertising',
    'depreciation', 'subscription', 'professional'], 'Expense'],
];

export function canonicalAccountType(type: string): string {
  return type === 'Expenses' ? 'Expense' : type;
}

export function inferAccountType(desc: string): string {
  const text = desc.toLowerCase();
  for (const [words, type] of TYPE_HINTS) if (words.some(w => text.includes(w))) return type;
  return 'Unclassified';
}

let ACCOUNT_DATA: Account[] = [
  { id: '1000', desc: 'Synthetic Cash', type: 'Cash', typeCode: '0' },
  // Receivable/payable accounts mirror the reference fixture; their type codes are
  // not verified against Fig Tree exports yet, so they stay blank rather than invented.
  { id: '1100', desc: 'Synthetic Receivables', type: 'Accounts Receivable', typeCode: '' },
  { id: '2100', desc: 'Synthetic Payables', type: 'Accounts Payable', typeCode: '' },
  { id: '2200', desc: 'Synthetic Sales Tax Payable', type: 'Other Current Liabilities', typeCode: '' },
  { id: '2210', desc: 'Synthetic County Tax Payable', type: 'Other Current Liabilities', typeCode: '' },
  { id: '3000', desc: 'Synthetic Capital', type: 'Equity', typeCode: '16' },
  { id: '3100', desc: 'Synthetic Retained Earnings', type: 'Equity', typeCode: '18' },
  { id: '4000', desc: 'Synthetic Sales Income', type: 'Income', typeCode: '' },
  { id: '5000', desc: 'Synthetic Purchases', type: 'Cost of Sales', typeCode: '' },
  { id: '1500', desc: 'Synthetic Equipment', type: 'Fixed Assets', typeCode: '' },
  { id: '1550', desc: 'Synthetic Accumulated Depreciation', type: 'Accumulated Depreciation', typeCode: '' },
  { id: '6500', desc: 'Synthetic Depreciation Expense', type: 'Expense', typeCode: '' },
  { id: '7000', desc: 'Synthetic Salaries Expense', type: 'Expense', typeCode: '' },
  { id: '7010', desc: 'Synthetic Employer CPF Expense', type: 'Expense', typeCode: '' },
  { id: '2250', desc: 'Synthetic CPF Payable', type: 'Other Current Liabilities', typeCode: '' },
  { id: '2260', desc: 'Synthetic SDL Payable', type: 'Other Current Liabilities', typeCode: '' },
  { id: '2270', desc: 'Synthetic SHG Payable', type: 'Other Current Liabilities', typeCode: '' },
];

export type JLine = { account: string; desc: string; debit: number; credit: number };
export type JEntry = {
  id: number; key?: string; date: string; ref: string; memo: string; posted: boolean; void?: boolean; lines: JLine[];
};

// Mirrors tests/test_synthetic_fixture.py: one balanced funding entry, Dec 5 2026.
export function seedEntries(): JEntry[] {
  return [{
    id: 1, date: '2026-12-05', ref: 'JE-1', memo: 'Synthetic funding', posted: true,
    lines: [
      { account: '1000', desc: 'Synthetic funding', debit: 1250, credit: 0 },
      { account: '3000', desc: 'Synthetic funding', debit: 0, credit: 1250 },
    ],
  }];
}

/* One party record holds the whole record: the list row and every field the
   Maintain Customers/Vendors tabs show. `details` is keyed exactly as the field
   is on screen, so a value this build does not know is kept and shown again. */
export type Party = {
  id: string; name: string; phone: string; balance: number;
  details?: Record<string, string>;
  flags?: Record<string, boolean>;
  /** Credit limit in whole cents. Missing means no limit was set. */
  creditLimitCents?: number;
};

let CUSTOMER_DATA: Party[] = [
  { id: 'C001', name: 'Synthetic Customer A', phone: '(555) 010-0001', balance: 0, creditLimitCents: 500000,
    details: { billContact: 'Synthetic Contact A', addr1: '1 Synthetic Way', city: 'Synthetic City', st: 'CA', zip: '90001', country: 'USA', salesTax: 'Tax code 1', terms: 'Net 30' } },
  { id: 'C002', name: 'Synthetic Customer B', phone: '(555) 010-0002', balance: 0, creditLimitCents: 250000,
    details: { billContact: 'Synthetic Contact B', addr1: '2 Synthetic Way', city: 'Synthetic City', st: 'CA', zip: '90002', country: 'USA', salesTax: 'Tax code 1', terms: 'Net 15' } },
  { id: 'C003', name: 'Synthetic Customer C', phone: '(555) 010-0003', balance: 0, creditLimitCents: 100000,
    details: { billContact: 'Synthetic Contact C', addr1: '3 Synthetic Way', city: 'Synthetic City', st: 'CA', zip: '90003', country: 'USA', salesTax: 'Non-taxable', terms: 'Due on receipt' } },
];

let VENDOR_DATA: Party[] = [
  { id: 'V001', name: 'Synthetic Vendor A', phone: '(555) 020-0001', balance: 0, creditLimitCents: 500000,
    details: { billContact: 'Synthetic Buyer A', addr1: '4 Synthetic Way', city: 'Synthetic City', st: 'CA', zip: '90004', country: 'USA', terms: 'Net 30', type1099: 'None' } },
  { id: 'V002', name: 'Synthetic Vendor B', phone: '(555) 020-0002', balance: 0, creditLimitCents: 250000,
    details: { billContact: 'Synthetic Buyer B', addr1: '5 Synthetic Way', city: 'Synthetic City', st: 'CA', zip: '90005', country: 'USA', terms: 'Net 15', type1099: 'MISC' } },
];

// Synthetic maintain-form fixtures. Invented demo values only; never real company data.
export type BillComponent = { item: string; qty: number };
export type Item = {
  id: string; desc: string; cls: string; price: number; cost: number;
  onHand: number; reorder: number; inactive: boolean;
  commission?: boolean;
  // What one unit of an Assembly item is built from. Missing means no bill.
  components?: BillComponent[];
};

export const ITEM_CLASSES = [
  'Stock', 'Non-stock', 'Service', 'Labor', 'Assembly', 'Activity', 'Charge', 'Description Only',
];

/** Why a bill of materials cannot be saved, or '' when it can. One rule for the
 *  item form and any later reader: known component, not itself, no duplicate and
 *  no cycle, with a quantity above zero. */
export function bomProblem(items: Item[], assemblyId: string, components: BillComponent[]): string {
  const ids = new Set(items.map(i => i.id));
  const seen = new Set<string>();
  for (const row of components) {
    const id = (row.item ?? '').trim();
    const qty = Number(row.qty);
    if (!id) return 'Every bill-of-materials row needs a component item.';
    if (id === assemblyId) return `${assemblyId} cannot use itself as a component.`;
    if (!ids.has(id)) return `Component ${id} does not exist in this company.`;
    if (!Number.isFinite(qty) || qty <= 0) return `Component ${id} needs a quantity above zero.`;
    if (seen.has(id)) return `Component ${id} is listed twice in the bill of materials.`;
    seen.add(id);
  }
  const own = new Map(items.map(i => [i.id, i.components ?? [] as BillComponent[]]));
  own.set(assemblyId, components);
  const reaches = (id: string, path: Set<string>): boolean => {
    if (id === assemblyId) return true;
    if (path.has(id)) return false;
    path.add(id);
    return (own.get(id) ?? []).some(c => reaches(c.item, path));
  };
  for (const row of components) {
    if (reaches(row.item, new Set())) return `Component ${row.item} already contains ${assemblyId}; that would make a cycle.`;
  }
  return '';
}

export let ITEMS: Item[] = [
  { id: 'I001', desc: 'Synthetic Stock Widget', cls: 'Stock', price: 25, cost: 12, onHand: 100, reorder: 20, inactive: false },
  { id: 'I002', desc: 'Synthetic Service Hour', cls: 'Service', price: 85, cost: 0, onHand: 0, reorder: 0, inactive: false },
  { id: 'I003', desc: 'Synthetic Labor Hour', cls: 'Labor', price: 45, cost: 18, onHand: 0, reorder: 0, inactive: false },
  { id: 'I004', desc: 'Synthetic Assembly Kit', cls: 'Assembly', price: 120, cost: 60, onHand: 10, reorder: 5, inactive: false, components: [{ item: 'I001', qty: 2 }, { item: 'I005', qty: 1 }] },
  { id: 'I005', desc: 'Synthetic Non-stock Supply', cls: 'Non-stock', price: 9.5, cost: 4, onHand: 0, reorder: 0, inactive: false },
  { id: 'I006', desc: 'Synthetic Retired Part', cls: 'Stock', price: 15, cost: 7, onHand: 0, reorder: 0, inactive: true },
];

export type EmployeeKind = 'Employee' | 'Sales Rep' | 'Both';
export type Employee = { id: string; name: string; payMethod: string; frequency: string; rate: number; phone: string; address?: string; taxStatus?: string; allowances?: number; ddBank?: string; ddAccount?: string; kind?: EmployeeKind; commission?: number; inactive?: boolean; dob?: string; citizenship?: string; race?: string; religion?: string; prFullCpf?: boolean; shgOverride?: string };
// A sales rep is an employee flavour, not a separate record: the reference opens
// one Maintain Employees & Sales Reps window with the Employee/Sales Rep/Both radios.
export const isSalesRep = (e: Employee) => e.kind === 'Sales Rep' || e.kind === 'Both';
/** A rep who can be picked on new documents; inactive reps stay listed but are not offered. */
export const isActiveSalesRep = (e: Employee) => isSalesRep(e) && !e.inactive;
/** How many quotes, orders and invoices name this rep. */
export function repUsage(id: string): number {
  let n = 0;
  for (const [key, fallback] of [['sales.quotes', QUOTES], ['sales.orders', SALES_ORDERS], ['sales.invoices', INVOICES]] as const) {
    n += sessionValue<{ rep?: string }[]>(key, fallback as { rep?: string }[]).filter(d => d.rep === id).length;
  }
  return n;
}

// A sales tax is one or more agencies; each agency carries its own rate and the
// payable account the collected tax is credited to. Synthetic values only.
export type TaxAgency = { id: string; name: string; rate: number; vendor?: string; account: string; inactive?: boolean };
export type SalesTax = { id: string; name: string; rate: number; freight: boolean; agencies: string[]; inactive?: boolean };

export let TAX_AGENCIES: TaxAgency[] = [
  { id: 'TA001', name: 'Synthetic City Tax', rate: 4, account: '2200' },
  { id: 'TA002', name: 'Synthetic County Tax', rate: 2, account: '2210' },
  { id: 'TA003', name: 'Synthetic State Tax', rate: 5, account: '2200' },
];

export let SALES_TAXES: SalesTax[] = [
  { id: 'TAX001', name: 'Synthetic City & County Tax', rate: 6, freight: false, agencies: ['TA001', 'TA002'] },
  { id: 'TAX002', name: 'Synthetic State Tax', rate: 5, freight: true, agencies: ['TA003'] },
];

/** Tax setup is session-only, like invoices: the wizard writes this pair so the
 *  invoice form and posting engine read the same records it just edited. */
export function setTaxRecords(taxes: SalesTax[], agencies: TaxAgency[]): void {
  if (sameRows(taxes, SALES_TAXES) && sameRows(agencies, TAX_AGENCIES)) return;
  SALES_TAXES = taxes; TAX_AGENCIES = agencies;
  notifyRecordsChanged();
}

/** Employee and sales rep edits write here so every screen reads one list. */
export function setEmployeeRecords(next: Employee[]): void {
  if (sameRows(next, EMPLOYEES)) return;
  EMPLOYEES = next;
  notifyRecordsChanged();
}

export let EMPLOYEES: Employee[] = [
  { id: 'E001', name: 'Synthetic Employee A', payMethod: 'Hourly', frequency: 'Weekly', rate: 22.5, phone: '(555) 030-0001', address: '1 Synthetic Way', taxStatus: 'Single', allowances: 1, ddBank: 'Synthetic Bank', ddAccount: '****0001', kind: 'Both', commission: 2.5, dob: '1985-03-12', citizenship: 'Citizen', race: 'Chinese', religion: '', prFullCpf: false, shgOverride: 'Auto' },
  { id: 'E002', name: 'Synthetic Employee B', payMethod: 'Salary', frequency: 'Biweekly', rate: 1200, phone: '(555) 030-0002', address: '2 Synthetic Way', taxStatus: 'Married', allowances: 2, ddBank: 'Synthetic Bank', ddAccount: '****0002', dob: '1972-08-20', citizenship: 'PR_Yr2', race: 'Indian', religion: 'Hindu', prFullCpf: false, shgOverride: 'Auto' },
  { id: 'E003', name: 'Synthetic Employee C', payMethod: 'Hourly - Time Ticket', frequency: 'Weekly', rate: 19.75, phone: '(555) 030-0003', address: '3 Synthetic Way', taxStatus: 'Single', allowances: 0, ddBank: '', ddAccount: '' },
  { id: 'E004', name: 'Synthetic Sales Rep D', payMethod: 'Hourly', frequency: 'Weekly', rate: 0, phone: '(555) 030-0004', address: '4 Synthetic Way', kind: 'Sales Rep', commission: 5 },
];

export type Job = { id: string; desc: string; customer: string; status: string; estimate: number; actual: number };

export let JOBS: Job[] = [
  { id: 'J001', desc: 'Synthetic Jobsite A', customer: 'C001', status: 'Open', estimate: 5000, actual: 1250 },
  { id: 'J002', desc: 'Synthetic Jobsite B', customer: 'C002', status: 'Closed', estimate: 3000, actual: 3000 },
  { id: 'J003', desc: 'Synthetic Admin Job', customer: '', status: 'Open', estimate: 0, actual: 0 },
];

// Session-only inventory + job fixtures. Invented demo values only.
export type StockAdjustment = { id: string; date: string; item: string; change: number; reason: string };
export type AssemblyBuild = { id: string; date: string; assembly: string; qty: number; action?: 'build' | 'unbuild' };
export type SerialEntry = { item: string; serial: string };
export type CostCode = { code: string; desc: string };
export type JobPhase = { id: string; job: string; code: string; desc: string; estimate: number; actual: number };
export type TimeTicket = { id: string; date: string; employee: string; job: string; hours: number; desc: string };
export type JobCostRow = { job: string; desc: string; estimate: number; actual: number; ticketHours: number; ticketValue: number };

// Legacy mirror of the bills carried on item records. Screens read the item's
// own components; this map stays for callers that ask one record for its bill.
const billMap = (items: Item[]) => Object.fromEntries(items.filter(i => i.components?.length).map(i => [i.id, i.components!]));
export let ASSEMBLY_COMPONENTS: Record<string, BillComponent[]> = billMap(ITEMS);

export let COST_CODES: CostCode[] = [
  { code: 'LAB', desc: 'Synthetic labor' },
  { code: 'MAT', desc: 'Synthetic materials' },
  { code: 'SITE', desc: 'Synthetic site work' },
  { code: 'ADMIN', desc: 'Synthetic admin' },
];

export let JOB_PHASES: JobPhase[] = [
  { id: 'J001-01', job: 'J001', code: 'SITE', desc: 'Synthetic site prep', estimate: 2000, actual: 500 },
  { id: 'J001-02', job: 'J001', code: 'LAB', desc: 'Synthetic install labor', estimate: 3000, actual: 750 },
  { id: 'J002-01', job: 'J002', code: 'MAT', desc: 'Synthetic materials', estimate: 3000, actual: 3000 },
];

export let TIME_TICKETS: TimeTicket[] = [
  { id: 'T001', date: '2026-12-04', employee: 'E001', job: 'J001', hours: 8, desc: 'Synthetic site work' },
  { id: 'T002', date: '2026-12-05', employee: 'E003', job: 'J001', hours: 4, desc: 'Synthetic install help' },
];

export type Period = { n: number; start: string; end: string; status: string };

export let PERIODS: Period[] = [
  { n: 1, start: '2026-01-01', end: '2026-01-31', status: 'Closed' },
  { n: 2, start: '2026-02-01', end: '2026-02-28', status: 'Closed' },
  { n: 3, start: '2026-03-01', end: '2026-03-31', status: 'Closed' },
  { n: 4, start: '2026-04-01', end: '2026-04-30', status: 'Closed' },
  { n: 5, start: '2026-05-01', end: '2026-05-31', status: 'Closed' },
  { n: 6, start: '2026-06-01', end: '2026-06-30', status: 'Closed' },
  { n: 7, start: '2026-07-01', end: '2026-07-31', status: 'Closed' },
  { n: 8, start: '2026-08-01', end: '2026-08-31', status: 'Closed' },
  { n: 9, start: '2026-09-01', end: '2026-09-30', status: 'Closed' },
  { n: 10, start: '2026-10-01', end: '2026-10-31', status: 'Closed' },
  { n: 11, start: '2026-11-01', end: '2026-11-30', status: 'Open' },
  { n: 12, start: '2026-12-01', end: '2026-12-31', status: 'Current' },
  { n: 13, start: '2027-01-01', end: '2027-01-31', status: 'Open' },
  { n: 14, start: '2027-02-01', end: '2027-02-28', status: 'Open' },
  { n: 15, start: '2027-03-01', end: '2027-03-31', status: 'Open' },
  { n: 16, start: '2027-04-01', end: '2027-04-30', status: 'Open' },
  { n: 17, start: '2027-05-01', end: '2027-05-31', status: 'Open' },
  { n: 18, start: '2027-06-01', end: '2027-06-30', status: 'Open' },
  { n: 19, start: '2027-07-01', end: '2027-07-31', status: 'Open' },
  { n: 20, start: '2027-08-01', end: '2027-08-31', status: 'Open' },
  { n: 21, start: '2027-09-01', end: '2027-09-30', status: 'Open' },
  { n: 22, start: '2027-10-01', end: '2027-10-31', status: 'Open' },
  { n: 23, start: '2027-11-01', end: '2027-11-30', status: 'Open' },
  { n: 24, start: '2027-12-01', end: '2027-12-31', status: 'Open' },
];

/** Move the current period on the shared list the shell, journal and reports read. */
export function setCurrentPeriod(n: number): void {
  for (const p of PERIODS) {
    if (p.n === n) p.status = 'Current';
    else if (p.status === 'Current') p.status = 'Open';
  }
}

/* ---------- per-company fiscal year and accounting periods ---------- */

// The sample company keeps its synthetic calendar until another company opens.
export type FiscalSetup = { fiscalYearStart: string; closedThrough: string; confirmed: boolean };
let FISCAL_YEAR_START = '2026-01-01';
let CLOSED_THROUGH = '2026-10-31';
let FISCAL_CONFIRMED = true;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dayParts = (s: string) => s.split('-').map(Number);

/** An empty string or a real YYYY-MM-DD date. Nothing else may reach a period list. */
export function validIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = dayParts(s);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// Dates are handled in UTC so a local timezone can never shift a period boundary by a day.
function addMonths(start: string, months: number): string {
  const [y, m, d] = dayParts(start);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, lastDay))));
}

const dayBefore = (s: string) => iso(new Date(Date.parse(`${s}T00:00:00Z`) - 86400000));

/** Today as YYYY-MM-DD, or the sample's 12/05/26 style for the System Date pill. */
export const isoToday = (d = new Date()): string => iso(d);
export function systemDate(today = isoToday()): string {
  const [y, m, d] = today.split('-');
  return `${m}/${d}/${y.slice(2)}`;
}

/** Monthly periods from the company's fiscal start. The window runs for 12 months
    or through the fiscal year holding the last entry, whichever ends later, so no
    posting date inside the company's activity is left without a period. */
export function buildPeriods(fiscalYearStart: string, closedThrough: string, lastEntryDate = '', today = isoToday()): Period[] {
  const start = validIsoDate(fiscalYearStart) ? fiscalYearStart : `${today.slice(0, 4)}-01-01`;
  const lock = validIsoDate(closedThrough) ? closedThrough : '';
  const last = validIsoDate(lastEntryDate) ? lastEntryDate : '';
  let count = 12;
  // ponytail: a company is not expected to hold a century of unimported dates; the cap stops a bad date looping forever.
  while (last && last >= start && count < 1200 && addMonths(start, count) <= last) count += 12;
  const periods: Period[] = Array.from({ length: count }, (_, i) => {
    const ps = addMonths(start, i);
    const pe = dayBefore(addMonths(start, i + 1));
    return { n: i + 1, start: ps, end: pe, status: lock && pe <= lock ? 'Closed' : 'Open' };
  });
  const inside = periods.findIndex(p => today >= p.start && today <= p.end);
  let chosen = inside >= 0 ? inside : (today < periods[0].start ? 0 : periods.length - 1);
  // A period whose last day is on or before closedThrough is Closed, and a Closed
  // period is never promoted to Current: at a year end with the whole fiscal year
  // closed there is no current period, so every date in it is refused locally.
  if (periods[chosen].status === 'Closed') chosen = periods.findIndex(p => p.status === 'Open');
  if (chosen >= 0) periods[chosen].status = 'Current';
  return periods;
}

/** What a company document carries. A company saved without a fiscal year keeps
    today's default: its earliest entry's calendar year, and no period locked. */
export function defaultFiscalSetup(stored: { fiscalYearStart?: string; closedThrough?: string } | undefined, entryDates: string[], today = isoToday()): FiscalSetup {
  const start = validIsoDate(stored?.fiscalYearStart ?? '') ? stored!.fiscalYearStart! : '';
  if (start) {
    const closed = validIsoDate(stored?.closedThrough ?? '') ? stored!.closedThrough! : '';
    return { fiscalYearStart: start, closedThrough: closed, confirmed: true };
  }
  const earliest = entryDates.filter(validIsoDate).sort()[0];
  return { fiscalYearStart: `${(earliest ?? today).slice(0, 4)}-01-01`, closedThrough: '', confirmed: false };
}

/** Rebuild the shared period list for an opened company. The sample company is
    restored from its own snapshot, so this only runs for a real or blank company. */
export function applyCompanyPeriods(info: { fiscalYearStart?: string; closedThrough?: string } | undefined, entryDates: string[], today = isoToday()): FiscalSetup {
  const setup = defaultFiscalSetup(info, entryDates, today);
  FISCAL_YEAR_START = setup.fiscalYearStart;
  CLOSED_THROUGH = setup.closedThrough;
  FISCAL_CONFIRMED = setup.confirmed;
  PERIODS = buildPeriods(setup.fiscalYearStart, setup.closedThrough, entryDates.filter(validIsoDate).sort().pop() ?? '', today);
  return setup;
}

export function fiscalSetup(): FiscalSetup {
  return { fiscalYearStart: FISCAL_YEAR_START, closedThrough: CLOSED_THROUGH, confirmed: FISCAL_CONFIRMED };
}

/** The user has checked (or used) the derived fiscal year, so it is saved with the company. */
export function confirmFiscalYear(): FiscalSetup {
  FISCAL_CONFIRMED = true;
  return fiscalSetup();
}

/** Close or reopen one period. Closing locks every period that ends on or before
    it; reopening the first closed period unlocks that one and everything after it. */
export function setPeriodClosed(n: number, closed: boolean): void {
  const picked = PERIODS.find(p => p.n === n);
  if (!picked || picked.status === 'Current') return;
  const previous = PERIODS.find(p => p.n === n - 1);
  CLOSED_THROUGH = closed ? picked.end : previous ? previous.end : '';
  FISCAL_CONFIRMED = true;
  for (const p of PERIODS) if (p.status !== 'Current') p.status = CLOSED_THROUGH && p.end <= CLOSED_THROUGH ? 'Closed' : 'Open';
}

/** Year-End Wizard: lock the fiscal year and open the next one for posting. */
export function closeFiscalYear(today = isoToday()): void {
  if (!validIsoDate(FISCAL_YEAR_START)) return;
  const nextStart = addMonths(FISCAL_YEAR_START, 12);
  CLOSED_THROUGH = dayBefore(nextStart);
  FISCAL_CONFIRMED = true;
  const lastStart = PERIODS.length ? PERIODS[PERIODS.length - 1].start : nextStart;
  PERIODS = buildPeriods(FISCAL_YEAR_START, CLOSED_THROUGH, lastStart > nextStart ? lastStart : nextStart, today);
}

/** The fiscal year around a date, for report ranges and the year-end screens. */
export function fiscalYearWindow(today = isoToday()): { start: string; end: string } {
  const base = validIsoDate(FISCAL_YEAR_START) ? FISCAL_YEAR_START : `${today.slice(0, 4)}-01-01`;
  let k = 0;
  while (k < 100 && today >= addMonths(base, 12 * (k + 1))) k += 1;
  const start = today < base ? base : addMonths(base, 12 * k);
  return { start, end: dayBefore(addMonths(start, 12)) };
}

export function fiscalYearLabel(start: string): string {
  const fmt = (s: string) => {
    const [y, m, d] = dayParts(s);
    return `${new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)))} ${d}, ${y}`;
  };
  return `${fmt(start)} to ${fmt(dayBefore(addMonths(start, 12)))}`;
}

/** The two fiscal years Fig Tree keeps open, from the company's own setup. */
export function openFiscalYears(today = isoToday()): string[] {
  const first = fiscalYearWindow(today).start;
  return [fiscalYearLabel(first), fiscalYearLabel(addMonths(first, 12))];
}

export type BankTxn = { date: string; ref: string; desc: string; payment: number; deposit: number; cleared: boolean; void?: boolean; account?: string; payee?: string };

/** A written check, stored in the company's records. The ID and journal key are
 *  `check:<cash account>:<number>`, so saving or retrying the same check posts once. */
export type BankCheck = {
  id: string; account: string; number: string; date: string; payee: string; amount: number;
  expense: string; memo?: string; description?: string; void?: boolean; voidDate?: string;
};

/** One saved reconciliation: the statement date, ending balance in whole cents and
 *  the stable register keys the person cleared. A later save for the account replaces it. */
export type BankRec = { account: string; date: string; endingCents: number; cleared: string[] };

/** A register row built from the journal, saved checks, deposits or the session
 *  fixture. `rowKey` is what a reconciliation stores so a clear mark survives reload. */
export type RegisterRow = BankTxn & {
  rowKey: string; source: 'journal' | 'check' | 'deposit' | 'session';
  checkId?: string; journalId?: number; gl?: string;
};

export let BANK_TXNS: BankTxn[] = [
  { date: '2026-12-01', ref: 'DEP-101', desc: 'Synthetic receipt batch', payment: 0, deposit: 500, cleared: true },
  { date: '2026-12-03', ref: '101', desc: 'Synthetic vendor payment', payment: 200, deposit: 0, cleared: true, payee: 'Synthetic Vendor A' },
  { date: '2026-12-05', ref: 'JE-1', desc: 'Synthetic funding', payment: 0, deposit: 1250, cleared: false },
  { date: '2026-12-10', ref: '102', desc: 'Synthetic expense check', payment: 150, deposit: 0, cleared: false, payee: 'Synthetic Vendor B' },
  { date: '2026-12-15', ref: 'DEP-102', desc: 'Synthetic receipt in transit', payment: 0, deposit: 300, cleared: false },
  { date: '2026-11-28', ref: '99', desc: 'Synthetic prior outstanding', payment: 75, deposit: 0, cleared: false, payee: 'Synthetic Vendor C' },
];

export type CustomerDetail = {
  id: string; contact: string; address: string; terms: string; credit: number; taxable: boolean;
};

// Derived from the party records below; never a second stored copy.
export let CUSTOMER_DETAILS: CustomerDetail[] = [];

export type VendorDetail = {
  id: string; contact: string; address: string; terms: string; credit: number; form1099: string;
};

export let VENDOR_DETAILS: VendorDetail[] = [];

let COMPANY_DATA = {
  name: 'Synthetic Demo Co.', address: '1 Synthetic Way', phone: '(555) 000-0000',
  fiscalYear: 'Jan-Dec 2026', method: 'Accrual', posting: 'Real-time (demo)',
};

// Live bindings: the local seed swap in `applySeed` replaces these arrays, and
// every module that imports them sees the replacement.
export let ACCOUNTS: Account[] = ACCOUNT_DATA;
// Accounts added, changed or deactivated on the Account List for this session.
// Kept beside the company chart so Default Information's option lists read the
// same chart the operator just edited, without a reload.
const chartEdits = new Map<string, Account>();
// Stored accounts removed on the Account List. Without this, deleting a base row
// only dropped its overlay and the stored account came straight back.
const chartDeletes = new Set<string>();
/** This company's chart with this session's chart edits applied. */
export function liveChart(): Account[] {
  return ACCOUNTS.filter(a => !chartDeletes.has(a.id)).map(a => chartEdits.get(a.id) ?? a)
    .concat([...chartEdits.values()].filter(a => !chartDeletes.has(a.id) && !ACCOUNTS.some(b => b.id === a.id)));
}
export function saveChartAccount(a: Account, replaces?: string): void {
  // The dialog edits every field except the opening balance, so keep the balance
  // this account already had rather than dropping it on an ordinary rename.
  const previous = liveChart().find(x => x.id === (replaces ?? a.id));
  const next: Account = { ...a };
  if (next.balance === undefined && previous?.balance !== undefined) next.balance = previous.balance;
  chartDeletes.delete(a.id); chartEdits.set(a.id, next);
  // A changed ID is a rename, not a delete plus an add: every stored reference
  // and the opening balance move with it in the same step.
  if (replaces && replaces !== a.id) {
    chartEdits.delete(replaces); chartDeletes.add(replaces);
    renameAccountReferences(replaces, a.id);
  }
  notifyRecordsChanged();
}
export function deleteChartAccount(id: string): void { chartEdits.delete(id); chartDeletes.add(id); notifyRecordsChanged(); }
export function resetChartEdits(): void { chartEdits.clear(); chartDeletes.clear(); }
/** The chart exactly as RecordsDoc.Accounts stores it: every editable field plus the
 *  opening balance the account was loaded with, so a save cannot silently drop one. */
export function chartAccountsForSave(): CompanyAccount[] {
  return liveChart().map(a => {
    const out: CompanyAccount = { id: a.id, desc: a.desc, type: a.type, typeCode: a.typeCode };
    if (a.inactive) out.inactive = true;
    if (a.balance !== undefined) out.balance = a.balance;
    return out;
  });
}
export let CUSTOMERS: Party[] = CUSTOMER_DATA;
export let VENDORS: Party[] = VENDOR_DATA;

/** The stored terms a party record may carry. Same list as the Customer Defaults
 *  dialog and the document Terms pickers, so no party ever holds free text. */
export const PARTY_TERMS = ['', 'Use default terms', 'Net 30', 'Net 15', 'Due on receipt', 'C.O.D.', 'Prepaid',
  'Due in number of days', 'Due on day of next month', 'Due by end of month'];

export function partyTermsProblem(terms: string): string {
  return terms && !PARTY_TERMS.includes(terms)
    ? `${terms} is not one of the credit terms this build stores. Choose a listed term. Nothing changed.` : '';
}

/** A Luhn-valid 13-19 digit run (spaces/dashes ignored) anywhere in a party
 *  detail value: a card number. Ordinary long references fail Luhn and pass.
 *  Shared with the maintain form so the client and server refuse the same input. */
export function hasCardNumber(v: string): boolean {
  const digits: number[] = [];
  const flush = (): boolean => {
    const run = digits.splice(0, digits.length);
    if (run.length < 13 || run.length > 19) return false;
    let sum = 0;
    for (let i = run.length - 1; i >= 0; i--) {
      let d = run[i];
      if ((run.length - 1 - i) % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    return sum % 10 === 0;
  };
  let found = false;
  let over = false;
  const pushRun = (ch: string): void => {
    if (ch >= '0' && ch <= '9') {
      if (over) return;
      digits.push(ch.charCodeAt(0) - 48);
      if (digits.length > 19) { digits.splice(0, digits.length); over = true; }
      return;
    }
    if (ch === ' ' || ch === '-' || ch === '\t') return;
    if (over) { over = false; return; }
    if (flush()) found = true;
  };
  for (const ch of v ?? '') pushRun(ch);
  return flush() || found;
}

/** A credit limit is a non-negative amount with at most two decimal places, stored as whole cents. */
export function parseCreditLimit(text: string): { cents: number } | { error: string } {
  const raw = text.trim().replace(/[$,]/g, '');
  if (!raw) return { cents: 0 };
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return { error: 'Credit limit must be a non-negative amount with at most two decimal places. Nothing changed.' };
  }
  return { cents: toCents(Number(raw)) };
}

/** The one duplicate-ID check for every party create and rename path. */
export function partyIdProblem(rows: Party[], from: string, to: string): string {
  const next = to.trim();
  if (!next) return 'The new ID cannot be blank or spaces only. Nothing changed.';
  if (next.length > 20) return 'The new ID is limited to 20 characters in this demo. Nothing changed.';
  if (next !== from && rows.some(p => p.id.toUpperCase() === next.toUpperCase())) {
    return `${next} already exists (IDs are not case-sensitive). Nothing changed.`;
  }
  return '';
}

/** Rebuild the form-facing detail lists from the company's party records. The
 *  parties are the one stored copy: switching companies replaces them, and these
 *  lists with them, so no synthetic detail can reach a saved company. */
export function refreshPartyDetails(): void {
  CUSTOMER_DETAILS = CUSTOMERS.map(p => {
    const d = p.details ?? {};
    return {
      id: p.id, contact: d.billContact ?? '', address: d.addr1 ?? '', terms: d.terms ?? '',
      credit: (p.creditLimitCents ?? 0) / 100, taxable: d.salesTax !== 'Non-taxable',
    };
  });
  VENDOR_DETAILS = VENDORS.map(p => {
    const d = p.details ?? {};
    return {
      id: p.id, contact: d.billContact ?? '', address: d.addr1 ?? '', terms: d.terms ?? '',
      credit: (p.creditLimitCents ?? 0) / 100, form1099: d.type1099 || 'None',
    };
  });
}
refreshPartyDetails();

/** This party's detail row, read live from the stored record. */
export function partyDetailOf(kind: 'Customer' | 'Vendor', id: string): CustomerDetail | VendorDetail | undefined {
  return (kind === 'Customer' ? CUSTOMER_DETAILS : VENDOR_DETAILS).find(d => d.id === id);
}

/** This party's credit limit in whole cents, or 0 when none is set. */
export function partyCreditLimitCents(kind: 'Customer' | 'Vendor', id: string): number {
  const row = (kind === 'Customer' ? CUSTOMERS : VENDORS).find(p => p.id === id);
  return row?.creditLimitCents ?? 0;
}

/** Whether a save would actually change the stored party. Empty values and a missing
 *  flag read the same as an absent one, so pressing Save twice does not say Updated.
 *  A limit of 0 and no stored limit are the same: no limit. */
export function partySaveChanged(base: Party, next: Party): boolean {
  const details = (d?: Record<string, string>) => JSON.stringify(Object.entries(d ?? {})
    .filter(([, value]) => value !== '').sort(([a], [b]) => a.localeCompare(b)));
  const flags = (f?: Record<string, boolean>) => JSON.stringify(Object.keys(f ?? {}).filter(k => f?.[k]).sort());
  return base.name !== next.name || (base.phone ?? '') !== (next.phone ?? '')
    || (base.creditLimitCents ?? 0) !== (next.creditLimitCents ?? 0)
    || details(base.details) !== details(next.details)
    || flags(base.flags) !== flags(next.flags);
}

/** What a save carries for a party list: every stored field, not just the columns. */
export function partyRowsForSave(kind: 'customer' | 'vendor'): Party[] {
  const row = (p: Party): Party => ({
    id: p.id, name: p.name, phone: p.phone, balance: p.balance,
    details: p.details ? { ...p.details } : undefined,
    flags: p.flags ? { ...p.flags } : undefined,
    creditLimitCents: p.creditLimitCents,
  });
  return (kind === 'customer' ? CUSTOMERS : VENDORS).map(row);
}
export let COMPANY_INFO = COMPANY_DATA;
// Opening balances from a supplied list export. Empty for the synthetic demo.
export let OPENING_BALANCES: Map<string, number> = new Map();
// True once a local seed replaces the fixtures, so report notes stop claiming to be synthetic.
export let SEEDED = false;

export type LocalSeed = {
  company: string;
  accounts: { id: string; desc: string; type?: string; typeCode?: string; inactive?: boolean; balance?: number }[];
  customers: { name: string; id?: string; phone?: string; balance?: number; details?: Record<string, string>; flags?: Record<string, boolean>; creditLimitCents?: number }[];
  vendors: { name: string; id?: string; phone?: string; balance?: number; details?: Record<string, string>; flags?: Record<string, boolean>; creditLimitCents?: number }[];
  employees?: { id?: string; name: string; payMethod?: string; frequency?: string; rate?: number; phone?: string; address?: string; taxStatus?: string; allowances?: number; kind?: EmployeeKind; commission?: number; inactive?: boolean }[];
  items?: { id?: string; desc: string; cls?: string; price?: number; cost?: number; onHand?: number; reorder?: number; inactive?: boolean; components?: BillComponent[] }[];
  salesTaxes?: SalesTax[];
  taxAgencies?: TaxAgency[];
  entries?: { key?: string; date: string; ref?: string; memo?: string; lines: JLine[] }[];
  balances?: string;
};

/** Swap the synthetic fixtures for a locally imported company. Opening balances
 *  appear only when the importer was given a list export; nothing is invented. */
export function applySeed(seed: LocalSeed): void {
  SEEDED = true;
  // An import replaces the whole company, never merges with the previous one.
  clearCompanyRecords();
  ACCOUNTS = seed.accounts.map(a => {
    const account: Account = { id: a.id, desc: a.desc, type: a.type ? canonicalAccountType(a.type) : inferAccountType(a.desc), typeCode: a.typeCode ?? '' };
    if (a.inactive) account.inactive = true;
    if (typeof a.balance === 'number') account.balance = a.balance;
    return account;
  });
  // List-export balances already include every posted transaction, so imported
  // entries are subtracted to leave a true balance forward. Otherwise the same
  // movements would count twice. ponytail: one cut-off for the whole import; a
  // per-period split belongs with real transaction decoding.
  const moved = new Map<string, number>();
  for (const e of seed.entries ?? []) for (const l of e.lines) {
    moved.set(l.account, (moved.get(l.account) ?? 0) + toCents(l.debit ?? 0) - toCents(l.credit ?? 0));
  }
  OPENING_BALANCES = new Map(seed.accounts.filter(a => typeof a.balance === 'number')
    .map(a => [a.id, fromCents(toCents(a.balance as number) - (moved.get(a.id) ?? 0))]));
  CUSTOMERS = seed.customers.map((c, i) => ({
    id: c.id || `C${String(i + 1).padStart(3, '0')}`, name: c.name, phone: c.phone ?? c.details?.phone1 ?? '', balance: c.balance ?? 0,
    details: c.details, flags: c.flags, creditLimitCents: c.creditLimitCents,
  }));
  VENDORS = seed.vendors.map((v, i) => ({
    id: v.id || `V${String(i + 1).padStart(3, '0')}`, name: v.name, phone: v.phone ?? v.details?.phone1 ?? '', balance: v.balance ?? 0,
    details: v.details, flags: v.flags, creditLimitCents: v.creditLimitCents,
  }));
  EMPLOYEES = (seed.employees ?? []).map((e, i) => ({
    id: e.id || `E${String(i + 1).padStart(3, '0')}`, name: e.name,
    payMethod: e.payMethod || 'Hourly', frequency: e.frequency ?? '', rate: e.rate ?? 0, phone: e.phone ?? '',
    kind: e.kind ?? 'Employee', commission: e.commission ?? 0, inactive: e.inactive ?? false,
    address: e.address, taxStatus: e.taxStatus, allowances: e.allowances,
  }));
  ITEMS = (seed.items ?? []).map(i => ({
    id: i.id || '', desc: i.desc, cls: i.cls || '', price: i.price ?? 0,
    cost: i.cost ?? 0, onHand: i.onHand ?? 0, reorder: i.reorder ?? 0, inactive: i.inactive ?? false,
    ...(i.components?.length ? { components: i.components.map(c => ({ item: c.item, qty: c.qty })) } : {}),
  }));
  ASSEMBLY_COMPONENTS = billMap(ITEMS);
  TAX_AGENCIES = (seed.taxAgencies ?? []).map(a => ({ ...a }));
  SALES_TAXES = (seed.salesTaxes ?? []).map(t => ({ ...t, agencies: [...t.agencies] }));
  COMPANY_INFO = { ...COMPANY_DATA, name: seed.company };
  refreshPartyDetails();
}

export type DemoRole = 'Admin' | 'Accountant' | 'Viewer';
export const USER_ROLES: DemoRole[] = ['Admin', 'Accountant', 'Viewer'];
export type DemoUser = { id: string; name: string; role: DemoRole };

// Synthetic users only. Never real company values.
export const DEMO_USERS: DemoUser[] = [
  { id: 'U001', name: 'Synthetic Admin', role: 'Admin' },
  { id: 'U002', name: 'Synthetic Accountant', role: 'Accountant' },
  { id: 'U003', name: 'Synthetic Viewer', role: 'Viewer' },
];

export function userCsv(list: DemoUser[]): string {
  const body = list.map(u => [u.id, u.name, u.role].join(','));
  return 'User ID,Name,Role\n' + body.join('\n') + '\n';
}

// `details` holds the saved Company Information form; name/address/phone stay at
// the top because report headers and the status bar read them directly.
export type DemoCompany = {
  name: string; address: string; phone: string; fiscalYear: string; method: string; posting: string; details?: CompanyInfo;
  // Saved with the company so its calendar reopens as it was; empty until set up.
  fiscalYearStart?: string; closedThrough?: string;
};

/** Replace the live company record. Screens read COMPANY_INFO at render time, so
 *  a save here reaches the status bar, report headers and company home at once. */
export function setCompanyInfo(patch: Partial<DemoCompany>): void {
  COMPANY_INFO = { ...COMPANY_INFO, ...patch };
}
/** Start a blank company in this browser session: no accounts, parties or
 *  journal. Peachtree would create a starter chart; Fig Tree leaves the lists
 *  empty so nothing pretends to be company data the operator did not enter. */
export function createBlankCompany(info: DemoCompany): void {
  SEEDED = true;
  clearCompanyRecords();
  OPENING_BALANCES = new Map();
  COMPANY_INFO = { ...info };
  // A new company opens in its own fiscal year, not the sample company's 2026 calendar.
  applyCompanyPeriods({ fiscalYearStart: info.fiscalYearStart, closedThrough: info.closedThrough }, []);
  if (!info.fiscalYearStart) FISCAL_CONFIRMED = false;
}

/** Every record that belongs to the open company. Clearing all of them keeps a
 *  new or imported company from showing the previous company's data. */
function clearCompanyRecords(): void {
  chartEdits.clear();
  chartDeletes.clear();
  ACCOUNTS = []; CUSTOMERS = []; VENDORS = []; ITEMS = []; EMPLOYEES = [];
  TAX_AGENCIES = []; SALES_TAXES = [];
  JOBS = []; ASSEMBLY_COMPONENTS = {}; COST_CODES = []; JOB_PHASES = []; TIME_TICKETS = [];
  BANK_TXNS = [];
  QUOTES = []; SALES_ORDERS = []; INVOICES = []; RECEIPTS = [];
  CREDIT_MEMOS = []; VENDOR_CREDIT_MEMOS = []; MEMORIZED = []; FIXED_ASSETS = []; PAYROLL_TAXES = [];
  PURCHASE_ORDERS = []; GOODS_RECEIPTS = []; VENDOR_BILLS = []; VENDOR_PAYMENTS = [];
  PAY_CHECKS = []; PAYROLL_TAX_ROWS = [];
  refreshPartyDetails();
}



export type DemoBackup = {
  kind: 'figtree-demo-backup'; version: 1; exportedAt: string; note: string;
  company: DemoCompany; periods: Period[]; users: DemoUser[]; entries: JEntry[];
};

export function buildDemoBackup(company: DemoCompany, periods: Period[], users: DemoUser[], entries: JEntry[]): DemoBackup {
  return {
    kind: 'figtree-demo-backup', version: 1, exportedAt: new Date().toISOString(),
    note: 'Demo-only snapshot. Not a .ptb backup. Restores into this preview session only.',
    company: { ...company }, periods: periods.map(p => ({ ...p })),
    users: users.map(u => ({ ...u })),
    entries: entries.map(e => ({ ...e, lines: e.lines.map(l => ({ ...l })) })),
  };
}

const BACKUP_STATUSES = ['Open', 'Closed', 'Current'];

// Validates an unknown parsed-JSON value as a demo backup snapshot.
// Rejects .ptb binaries and anything that is not our JSON shape.
export function parseDemoBackup(raw: unknown): { ok: true; data: DemoBackup } | { ok: false; errors: string[] } {
  const errs: string[] = [];
  const b = raw as Partial<DemoBackup> | null;
  if (!b || typeof b !== 'object') return { ok: false, errors: ['File is not a demo backup snapshot.'] };
  if (b.kind !== 'figtree-demo-backup') errs.push('Not a demo backup file (missing figtree-demo-backup marker). Real .ptb backups are not imported.');
  if (b.version !== 1) errs.push('Unsupported backup version. Expected version 1.');
  const c = b.company as Partial<DemoCompany> | undefined;
  if (!c || typeof c.name !== 'string' || !c.name.trim()) errs.push('Company name is required.');
  if (!c || typeof c.address !== 'string') errs.push('Company address must be text.');
  if (!c || typeof c.phone !== 'string') errs.push('Company phone must be text.');
  if (!Array.isArray(b.periods)) errs.push('Periods must be a list.');
  else b.periods.forEach((p, i) => {
    const q = p as Partial<Period>;
    if (typeof q.n !== 'number' || !Number.isInteger(q.n) || q.n < 1) errs.push(`Period row ${i + 1}: number must be a positive integer.`);
    if (typeof q.start !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(q.start)) errs.push(`Period row ${i + 1}: start must be YYYY-MM-DD.`);
    if (typeof q.end !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(q.end)) errs.push(`Period row ${i + 1}: end must be YYYY-MM-DD.`);
    if (typeof q.status !== 'string' || !BACKUP_STATUSES.includes(q.status)) errs.push(`Period row ${i + 1}: status must be Open, Closed or Current.`);
  });
  if (!Array.isArray(b.users)) errs.push('Users must be a list.');
  else b.users.forEach((u, i) => {
    const q = u as Partial<DemoUser>;
    if (typeof q.id !== 'string' || !q.id.trim()) errs.push(`User row ${i + 1}: ID is required.`);
    if (typeof q.name !== 'string' || !q.name.trim()) errs.push(`User row ${i + 1}: name is required.`);
    if (q.role !== 'Admin' && q.role !== 'Accountant' && q.role !== 'Viewer') errs.push(`User row ${i + 1}: role must be Admin, Accountant or Viewer.`);
  });
  if (!Array.isArray(b.entries)) errs.push('Journal entries must be a list.');
  else b.entries.forEach((e, i) => {
    const q = e as Partial<JEntry>;
    if (typeof q.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(q.date)) errs.push(`Entry row ${i + 1}: date must be YYYY-MM-DD.`);
    if (typeof q.ref !== 'string' || !q.ref.trim()) errs.push(`Entry row ${i + 1}: reference is required.`);
    if (!Array.isArray(q.lines) || q.lines.length === 0) { errs.push(`Entry row ${i + 1}: needs at least one line.`); return; }
    let d = 0, cc = 0;
    for (const l of q.lines) {
      if (typeof l.account !== 'string' || !l.account) { errs.push(`Entry row ${i + 1}: line account is required.`); break; }
      if (typeof l.debit !== 'number' || typeof l.credit !== 'number' || !Number.isFinite(l.debit) || !Number.isFinite(l.credit) || l.debit < 0 || l.credit < 0) { errs.push(`Entry row ${i + 1}: amounts must be zero or more.`); break; }
      d += toCents(l.debit); cc += toCents(l.credit);
    }
    if (d !== cc) errs.push(`Entry row ${i + 1}: out of balance.`);
  });
  if (errs.length) return { ok: false, errors: errs };
  return { ok: true, data: b as DemoBackup };
}

export type RunKind = 'chart' | 'journal' | 'ledger' | 'trial' | 'fixed-assets' | 'customers' | 'vendors' | 'items' | 'employees' | 'jobs' | 'periods' | 'company-info' | 'users'
  | 'sales-journal' | 'cash-receipts' | 'purchase-journal' | 'cash-disbursements' | 'sales-tax'
  | 'customer-ledger' | 'vendor-ledger' | 'invoice-register' | 'quote-register'
  | 'aged-receivables' | 'aged-payables'
  | 'payroll-checks' | 'payroll-earnings' | 'payroll-tax'
  | 'inventory-valuation' | 'stock-status' | 'job-cost' | 'time-tickets' | 'audit-trail'
  | 'income-statement'
  | 'balance-sheet';
export type ReportDef = { name: string; desc: string; run?: RunKind };
export type ReportGroup = { name: string; blurb: string; reports: ReportDef[] };

export type ReportPreset = { account?: string; ref?: string; find?: string };

// Category names and covered-report descriptions follow the Fig Tree selector
// (screenshots rf2/rf3). Unlisted reports carry plain functional descriptions.
export const REPORT_GROUPS: ReportGroup[] = [
  {
    name: 'Accounts Receivable', blurb: 'Customers and sales',
    reports: [
      { name: 'AR print', desc: 'Custom version of Aged Receivables. Customers with outstanding invoices sorted by aging category.' },
      { name: 'Aged Receivables', desc: 'Customers with outstanding invoices sorted by aging category.', run: 'aged-receivables' },
      { name: 'Cash Receipts Journal', desc: 'Money received from customers displayed in journal format (showing debits and credits).', run: 'cash-receipts' },
      { name: 'Contact List', desc: 'Contact information for each customer, including contact name, phone number, job title, and address.', run: 'customers' },
      { name: 'Customer Ledgers', desc: 'Customers with detail transaction information and outstanding balances.', run: 'customer-ledger' },
      { name: 'Customer List', desc: 'Contact information for every customer, including name and telephone number.', run: 'customers' },
      { name: 'Customer Management Detail', desc: 'Invoices that are due with customer credit and balance information.' },
      { name: 'Customer Master File List', desc: 'Detail information for every customer.', run: 'customers' },
      { name: 'Customer Sales History', desc: 'Sales history for each customer, including cash sales (receipts).' },
      { name: 'Customer Transaction History', desc: 'Invoices and related transactions, by customer.' },
      { name: 'Invoice Register', desc: 'Invoice list showing date, quote number, customer name, and invoice amount.', run: 'invoice-register' },
      { name: 'Items Sold to Customers', desc: 'Quantity, amount, cost of sales, gross profit, and gross margin of items sold to customers.' },
      { name: 'Picklist Report', desc: 'Items on open sales orders. Used to pull items to fulfill a sales invoice.' },
      { name: 'Prospect List', desc: 'Contact information for prospects, including name and telephone number.' },
      { name: 'Quote Register', desc: 'Quote list showing quote date, quote-good-thru date, customer name, and quote amount.', run: 'quote-register' },
      { name: 'Sales Backorder Report', desc: 'Items on open sales orders. Can include drop shipments.' },
      { name: 'Sales Journal', desc: 'Sales transactions displayed in journal format (showing debits and credits).', run: 'sales-journal' },
      { name: 'Sales Tax Summary', desc: 'Sales tax collected by agency and payable account for the selected dates.', run: 'sales-tax' },
    ],
  },
  {
    name: 'Accounts Payable', blurb: 'Vendors and purchases',
    reports: [
      { name: 'Vendor List', desc: 'Contact information for every vendor, including name and telephone number.', run: 'vendors' },
      { name: 'Aged Payables', desc: 'Vendors with outstanding bills sorted by aging category.', run: 'aged-payables' },
      { name: 'Cash Disbursements Journal', desc: 'Money paid to vendors displayed in journal format.', run: 'cash-disbursements' },
      { name: 'Purchase Journal', desc: 'Purchase transactions displayed in journal format.', run: 'purchase-journal' },
      { name: 'Vendor Ledgers', desc: 'Vendors with detail transaction information and outstanding balances.', run: 'vendor-ledger' },
    ],
  },
  {
    name: 'Payroll', blurb: 'Employees and payroll',
    reports: [
      { name: 'Employee List', desc: 'Basic information for every employee.', run: 'employees' },
      { name: 'Payroll Journal', desc: 'Payroll checks displayed in journal format (stub demo amounts).', run: 'payroll-checks' },
      { name: 'Earnings Register', desc: 'Gross, deductions and net by employee and check (synthetic stub rows).', run: 'payroll-earnings' },
      { name: 'Tax Liability', desc: 'Withholding and employer stub liability by employee (synthetic stub rows).', run: 'payroll-tax' },
      { name: 'Quarterly Earnings Report', desc: 'Employee earnings summarized by quarter.' },
    ],
  },
  {
    name: 'General Ledger', blurb: 'Account information',
    reports: [
      { name: 'GL', desc: 'Custom version of General Ledger. Transactions in each account for the date or period range you select.', run: 'ledger' },
      { name: 'JV', desc: 'Custom version of General Journal. Posted general ledger transactions displayed in journal format (showing debits and credits).', run: 'journal' },
      { name: 'TB', desc: 'Custom version of General Ledger Trial Balance. Account balances as of the date or period you select.', run: 'trial' },
      { name: 'Account Variance', desc: 'Budget versus actual amounts and variance percent by period.' },
      { name: 'Budget', desc: 'Budget amounts for the period and year-to-date.' },
      { name: 'Cash Account Register', desc: 'Transactions in a cash account including a running balance.' },
      { name: 'Chart of Accounts', desc: 'General ledger account numbers, descriptions, and account types.', run: 'chart' },
      { name: 'General Journal', desc: 'Posted general ledger transactions displayed in journal format (showing debits and credits).', run: 'journal' },
      { name: 'General Ledger', desc: 'Transactions in each account for the date or period range you select.', run: 'ledger' },
      { name: 'General Ledger Trial Balance', desc: 'Account balances as of the date or period you select.', run: 'trial' },
      { name: 'Fixed Asset Register', desc: 'Fixed assets with cost, accumulated depreciation and net book value.', run: 'fixed-assets' },
      { name: 'Transaction Detail Report', desc: 'All transactions matching your search criteria.', run: 'journal' },
      { name: 'Working Trial Balance', desc: 'Worksheet to make adjustments to account balances.' },
    ],
  },
  {
    name: 'Financial Statements', blurb: 'Balance Sheets and Income Statements',
    reports: [
      { name: '<Standard> Balance Sheet', desc: 'Standard Balance Sheet showing assets, liabilities, and capital.', run: 'balance-sheet' },
      { name: '<Standard> Balance Sheet/Budg.', desc: 'Assets, liabilities, and capital as of a date with the corresponding budget balances.' },
      { name: '<Standard> Cash Flow', desc: 'Cash receipts, cash payments, and change in cash over a specified time.' },
      { name: '<Standard> GL Account Summary', desc: 'Beginning balance, activity, and ending balances by account.' },
      { name: '<Standard> Income - 12 Period', desc: 'Income and expenses for companies that use 12 periods per fiscal year.' },
      { name: '<Standard> Income 2 yrs', desc: 'Income and expenses for the current period and year-to-date this year and last year.' },
      { name: '<Standard> Income Stmt', desc: 'Income and expenses for the current period and year-to-date, including percentage of total per balance.', run: 'income-statement' },
      { name: '<Standard> Income/2 Budget-Per', desc: 'Compares period income and expenses to two budgets.' },
      { name: '<Standard> Income/2 Budget-YTD', desc: 'Compares year-to-date income and expenses to two budgets.' },
      { name: '<Standard> Income/Budget', desc: 'Compares period and year-to-date income and expenses to budgeted amounts.' },
      { name: '<Standard> Income/Budget-Per', desc: 'Compares period income and expenses to budgeted amounts and to actual amounts from last year.' },
      { name: '<Standard> Income/Budget-YTD', desc: 'Compares year-to-date income and expenses to year-to-date budgeted amounts and to actual amounts from last year.' },
      { name: '<Standard> Income/Earnings', desc: 'Combines the Income Statement and Statement of Retained Earnings for the current period and year-to-date.' },
      { name: '<Standard> Retained Earnings', desc: 'Shows the Statement of Retained Earnings for the current period and year-to-date.' },
      { name: '<Standard> Stmnt Changes', desc: 'Statement of changes in financial position for the current period and year-to-date.' },
    ],
  },
  {
    name: 'Inventory', blurb: 'Items and Services You Buy and Sell',
    reports: [
      { name: 'Assemblies Adjustment Journal', desc: 'General ledger transactions generated when assemblies were built or unbuilt.' },
      { name: 'Assembly List', desc: 'Assembly items and the number of components used in each assembly.' },
      { name: 'Bill of Materials Report', desc: 'Assemblies and information on components, including number, cost, and estimated cost to build.' },
      { name: 'Buyer Report', desc: 'Items by Buyer ID showing preferred vendor.' },
      { name: 'Component Use List', desc: 'Components and their respective assemblies.' },
      { name: 'Cost of Goods Sold Journal', desc: 'Cost of sales for each item at the time that they are sold.' },
      { name: 'Inventory Adjustment Journal', desc: 'Inventory adjustments displayed in journal format (showing debits and credits).' },
      { name: 'Inventory Profitability Report', desc: 'Units sold, cost, gross profit margin, adjustments, and percent of total profit.' },
      { name: 'Inventory Reorder Worksheet', desc: 'Worksheet to determine reorder amounts for stock and assembly items below minimum stock levels, including backorders and quantities on order.' },
      { name: 'Inventory Stock Status Report', desc: 'Quantity on hand, minimum stocking level, and reorder quantity for all inventory items (synthetic rows).', run: 'stock-status' },
      { name: 'Inventory Unit Activity Report', desc: 'Item purchases and sales for the current period or a selected date range.' },
      { name: 'Inventory Valuation Report', desc: 'Value and average cost for all items that are in stock.', run: 'inventory-valuation' },
      { name: 'Item Costing Report', desc: 'Items with costing information for quantities received and sold.' },
      { name: 'Item List', desc: 'Item information including ID, description, class, type, and quantity on hand.', run: 'items' },
      { name: 'Item Master List', desc: 'Detail information for all items.' },
      { name: 'Item Price List', desc: 'Items with quantity on hand and each available sales price.' },
      { name: 'Physical Inventory List', desc: 'Worksheet to check the actual number of items in a physical inventory vs. what Fig Tree reports as the quantity on hand.' },
    ],
  },
  {
    name: 'Job Reports', blurb: 'Jobs and costs',
    reports: [{ name: 'Job Cost Report', desc: 'Costs and revenue summarized by job.', run: 'job-cost' }],
  },
  {
    name: 'Account Reconciliation', blurb: 'Bank reconciliation',
    reports: [{ name: 'Bank Reconciliation Report', desc: 'Reconciled and outstanding bank transactions.' }],
  },
  {
    name: 'Time/Expense Reports', blurb: 'Time and expenses',
    reports: [{ name: 'Time and Expense Report', desc: 'Hours and expenses by employee and ticket.', run: 'time-tickets' }],
  },
  {
    name: 'Company Reports', blurb: 'Company setup information',
    reports: [
      { name: 'Audit Trail Report', desc: 'Changes made to maintenance items and transactions showing the ID of the user that made the latest change.', run: 'audit-trail' },
      { name: 'Chart of Accounts', desc: 'General ledger account numbers, descriptions, and account types.', run: 'chart' },
      { name: 'Company Information', desc: 'Name, address, and fiscal period setup.', run: 'company-info' },
      { name: 'Period List', desc: 'Fiscal periods with start, end and status.', run: 'periods' },
      { name: 'User List', desc: 'Session users with roles (synthetic records).', run: 'users' },
    ],
  },
  {
    name: 'Crystal Reports', blurb: 'Advanced Reporting Options',
    reports: [
      { name: 'Aged Payables v2008', desc: 'Lists each vendor with outstanding invoices sorted in the appropriate aging categories (Crystal 2008).' },
      { name: 'Aged Receivables v2008', desc: 'Lists each customer with outstanding invoices sorted in the appropriate aging categories (Crystal 2008).' },
      { name: 'Customer Balance Graph v2008', desc: 'Shows each customer and their balance in text and graphical format (Crystal 2008).' },
      { name: 'Customer Detail List v2008', desc: 'Lists detail information for each customer as entered in Maintain Customers/Prospects, including sales and payment information (Crystal 2008).' },
      { name: 'Customer Sales by Item v2008', desc: 'Lists information by inventory ID and description followed by customer sales information, including date of purchase, invoice number, and quantity purchased (Crystal 2008).' },
      { name: 'Customer Sales by Month v2008', desc: 'Shows sales by customer by month in a cross tab (spreadsheet) format (Crystal 2008).' },
      { name: 'Inventory Labels v2008', desc: 'Prints inventory labels in LL-30W format, 30 labels per page (Crystal 2008).' },
      { name: 'Items Sold by Month v2008', desc: 'Shows items sold by month in a cross tab (spreadsheet) format (Crystal 2008).' },
      { name: 'Purchases by Unit Price v2008', desc: 'Lists purchases for items in unit price order to help you select a vendor for your next purchase (Crystal 2008).' },
      { name: 'Vendor Balance Graph v2008', desc: 'Shows each vendor and their balance in text and graphical format (Crystal 2008).' },
      { name: 'Vendor Detail List v2008', desc: 'Lists detail information for each vendor as entered in Maintain Vendors, including purchase and payment information (Crystal 2008).' },
      { name: 'Void Check Register v2008', desc: 'Lists all voided disbursement and payroll checks for the selected date range (Crystal 2008).' },
    ],
  },
  {
    // The reference shows this group with no rows: no custom report groups exist in the fixture.
    name: 'Report Groups', blurb: 'Customized groups of reports',
    reports: [],
  },
];

export function findReport(name: string): ReportDef | null {
  for (const g of REPORT_GROUPS) for (const r of g.reports) if (r.name === name) return r;
  return null;
}

export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}/${d}/${String(y).slice(2)}`;
}

// Blank for zero, like the printed trial balance grid.
export function fmtCell(n: number): string {
  if (!n) return '';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function maxDate(entries: JEntry[]): string {
  return entries.reduce((a, e) => (e.date > a ? e.date : a), '2026-12-05');
}

export type AuditTrailRow = {
  date: string; time: string; user: string; action: string; window: string;
  trxId: string; trxRef: string; amount: number;
};

// Session journal entries shown as audit trail Adds. The capture prints
// "Not Available" for time and user (p-48).
export function auditTrailRows(entries: JEntry[]): AuditTrailRow[] {
  return [...entries]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
    .map(e => ({
      date: e.date, time: 'Not Available', user: 'Not Available', action: 'Add',
      window: 'General Journal Entry', trxId: e.ref, trxRef: e.memo,
      amount: e.lines.reduce((a, l) => a + l.debit, 0),
    }));
}

export function auditTrailCsv(rows: AuditTrailRow[]): string {
  const body = rows.map(r => [fmtDate(r.date), r.time, r.user, r.action, r.window, r.trxId, r.trxRef, r.amount.toFixed(2)].join(','));
  return 'Date,Time,User Name,Action,Window Name,Transaction ID,Transaction Reference,Amount\n' + body.join('\n') + '\n';
}

// Signed balances, debit-positive. postedOnly mirrors the posted-status filter.
export function balances(entries: JEntry[], asOf: string, postedOnly: boolean): Map<string, number> {
  // Accumulate whole cents, so a report total is exact however many rows it adds.
  const cents = new Map<string, number>();
  for (const [id, amount] of OPENING_BALANCES) cents.set(id, toCents(amount));
  for (const e of entries) {
    if (e.date > asOf) continue;
    if (e.void) continue;
    if (postedOnly && !e.posted) continue;
    for (const l of e.lines) cents.set(l.account, (cents.get(l.account) ?? 0) + toCents(l.debit) - toCents(l.credit));
  }
  return new Map([...cents].map(([id, amount]) => [id, fromCents(amount)]));
}

/** Trial-balance totals as whole cents, so the printed debit and credit columns
 *  cannot disagree through float noise. */
export function trialTotals(rows: TrialRow[]): { debitCents: number; creditCents: number } {
  return { debitCents: sumCents(rows.map(r => r.debit)), creditCents: sumCents(rows.map(r => r.credit)) };
}

// Column layouts below mirror the observed export headers parsed by
// chart_of_accounts_csv.py and general_journal_csv.py (synthetic values only).
// ponytail: period maps to calendar month; Fig Tree fiscal periods differ.
export const CHART_HEADER =
  'Account ID,Account Description,Account Type,Inactive,Tax Code,Next Check Number,Current Balance,1099 Settings';

export function chartCsv(bals: Map<string, number>): string {
  const rows = liveChart().map(a =>
    [a.id, a.desc, a.typeCode, 'FALSE', '', '', (bals.get(a.id) ?? 0).toFixed(2), '0'].join(','));
  return CHART_HEADER + '\n' + rows.join('\n') + '\n';
}

export const JOURNAL_HEADER =
  'Date,Reference,Date Clear in Bank Rec,Number of Distributions,G/L Account,Description,Amount,' +
  'Job ID,Used for Reimbursable Expenses,Transaction Period,Transaction Number,' +
  'Consolidated Transaction,Recur Number,Recur Frequency';

export function journalCsv(entries: JEntry[]): string {
  const sorted = [...entries].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id);
  const rows: string[] = [];
  for (const e of sorted) {
    const period = String(Number(e.date.slice(5, 7)));
    for (const l of e.lines) {
      const amount = (l.debit - l.credit).toFixed(2);
      rows.push([fmtDate(e.date), e.ref, '', String(e.lines.length), l.account, l.desc || e.memo,
        amount, '', 'FALSE', period, String(e.id), 'FALSE', '0', '0'].join(','));
    }
  }
  return JOURNAL_HEADER + '\n' + rows.join('\n') + '\n';
}

export type TrialRow = { id: string; desc: string; debit: number; credit: number };

export function trialCsv(rows: TrialRow[], totalD: number, totalC: number): string {
  const body = rows.map(r => [r.id, r.desc, r.debit.toFixed(2), r.credit.toFixed(2)].join(','));
  body.push(['TOTAL', '', totalD.toFixed(2), totalC.toFixed(2)].join(','));
  return 'Account ID,Account Description,Debit,Credit\n' + body.join('\n') + '\n';
}

export function partyCsv(kind: string, list: Party[]): string {
  const body = list.map(p => [p.id, p.name, p.phone, p.balance.toFixed(2)].join(','));
  return `${kind} ID,Name,Phone,Balance\n` + body.join('\n') + '\n';
}

export function itemCsv(list: Item[]): string {
  const body = list.map(i => [i.id, i.desc, i.cls, i.price.toFixed(2), i.onHand, i.inactive ? 'TRUE' : 'FALSE'].join(','));
  return 'Item ID,Description,Class,Price,On Hand,Inactive\n' + body.join('\n') + '\n';
}

export function employeeCsv(list: Employee[]): string {
  const body = list.map(e => [e.id, e.name, e.payMethod, e.frequency, e.rate, e.phone].join(','));
  return 'Employee ID,Name,Pay Method,Frequency,Rate,Phone\n' + body.join('\n') + '\n';
}

export function jobCsv(list: Job[]): string {
  const body = list.map(j => [j.id, j.desc, j.customer, j.status, j.estimate.toFixed(2), j.actual.toFixed(2)].join(','));
  return 'Job ID,Description,Customer,Status,Estimate,Actual\n' + body.join('\n') + '\n';
}

export const stockStatus = (item: Item): string =>
  item.onHand <= 0 ? 'Out' : item.onHand <= item.reorder ? 'Reorder' : 'OK';

export const itemValue = (item: Item): number => roundMoney(item.onHand * item.cost);

export function inventoryValuationCsv(list: Item[]): string {
  const body = list.map(i => [i.id, i.desc, i.cls, String(i.onHand), i.cost.toFixed(2), itemValue(i).toFixed(2)].join(','));
  const total = fromCents(sumCents(list.map(i => itemValue(i))));
  body.push(['TOTAL', '', '', '', '', total.toFixed(2)].join(','));
  return 'Item ID,Description,Class,On Hand,Unit Cost,Value\n' + body.join('\n') + '\n';
}

export function stockStatusCsv(list: Item[]): string {
  const body = list.map(i => [i.id, i.desc, String(i.onHand), String(i.reorder), stockStatus(i)].join(','));
  return 'Item ID,Description,On Hand,Reorder,Status\n' + body.join('\n') + '\n';
}

export function adjustmentCsv(list: StockAdjustment[]): string {
  const body = list.map(a => [a.id, a.date, a.item, String(a.change), a.reason].join(','));
  return 'Adjustment ID,Date,Item,Change,Reason\n' + body.join('\n') + '\n';
}

export function buildCsv(list: AssemblyBuild[]): string {
  const body = list.map(b => [b.id, b.date, b.assembly, String(b.qty)].join(','));
  return 'Build ID,Date,Assembly,Qty\n' + body.join('\n') + '\n';
}

export function serialCsv(list: SerialEntry[]): string {
  const body = list.map(s => [s.item, s.serial].join(','));
  return 'Item,Serial\n' + body.join('\n') + '\n';
}

export function phaseCsv(list: JobPhase[]): string {
  const body = list.map(p => [p.id, p.job, p.code, p.desc, p.estimate.toFixed(2), p.actual.toFixed(2)].join(','));
  return 'Phase ID,Job,Cost Code,Description,Estimate,Actual\n' + body.join('\n') + '\n';
}

export function costCodeCsv(list: CostCode[]): string {
  const body = list.map(c => [c.code, c.desc].join(','));
  return 'Cost Code,Description\n' + body.join('\n') + '\n';
}

export function timeTicketCsv(list: TimeTicket[]): string {
  const body = list.map(t => [t.id, t.date, t.employee, t.job, String(t.hours), t.desc].join(','));
  return 'Ticket ID,Date,Employee,Job,Hours,Description\n' + body.join('\n') + '\n';
}

// Synthetic job-cost roll-up: job estimate/actual plus ticket hours valued at employee rate.
export function jobCostRows(jobs: Job[], tickets: TimeTicket[], employees: Employee[]): JobCostRow[] {
  const rate = new Map(employees.map(e => [e.id, e.rate]));
  return jobs.map(j => {
    const jt = tickets.filter(t => t.job === j.id);
    const ticketHours = jt.reduce((a, t) => a + t.hours, 0);
    const ticketValue = jt.reduce((a, t) => a + t.hours * (rate.get(t.employee) ?? 0), 0);
    return { job: j.id, desc: j.desc, estimate: j.estimate, actual: j.actual, ticketHours, ticketValue };
  });
}

export function jobCostCsv(rows: JobCostRow[]): string {
  const body = rows.map(r => [r.job, r.desc, r.estimate.toFixed(2), r.actual.toFixed(2),
    String(r.ticketHours), r.ticketValue.toFixed(2), (r.actual + r.ticketValue).toFixed(2),
    (r.estimate - r.actual - r.ticketValue).toFixed(2)].join(','));
  return 'Job,Description,Estimate,Actual,Ticket Hours,Ticket Value,Total Cost,Variance\n' + body.join('\n') + '\n';
}

export function cashFlowCsv(tab: string, rows: { account: string; desc: string; amount: string }[], total: number): string {
  const body = rows.map(r => [r.account, r.desc, r.amount].join(','));
  return `Cash Flow Manager,${tab}\nAccount ID,Description,Starting Balance\n` + body.join('\n') + `\nTotal,${total.toFixed(2)}\n`;
}

export function budgetCsv(months: string[], rows: { id: string; name: string; total: number; cells: string[] }[]): string {
  const body = rows.map(r => [r.id, r.name, r.total.toFixed(2), ...r.cells].join(','));
  return ['Account ID,Account Name,Total', ...months].join(',') + '\n' + body.join('\n') + '\n';
}

export function periodCsv(list: Period[]): string {
  const body = list.map(p => [p.n, p.start, p.end, p.status].join(','));
  return 'Period,Start,End,Status\n' + body.join('\n') + '\n';
}

export function companyInfoCsv(): string {
  const c = COMPANY_INFO;
  const rows = [
    ['Company name', c.name], ['Address', c.address], ['Phone', c.phone],
    ['Fiscal year', c.fiscalYear], ['Accounting method', c.method], ['Posting method', c.posting],
  ];
  return 'Field,Value\n' + rows.map(r => r.join(',')).join('\n') + '\n';
}

export function bankTxnCsv(list: BankTxn[]): string {
  const body = list.map(r => [r.date, r.ref, r.desc, r.payment.toFixed(2), r.deposit.toFixed(2), r.cleared ? 'TRUE' : 'FALSE', r.void ? 'VOID' : ''].join(','));
  return 'Date,Reference,Description,Payment,Deposit,Cleared,Void\n' + body.join('\n') + '\n';
}

/* ---------- sales/purchase journals + ledgers (synthetic stubs, session-only) ---------- */

export type SalesPurchDocs = {
  quotes: Quote[]; orders: SalesOrder[]; invoices: Invoice[];
  receipts: Receipt[]; pos: PurchaseOrder[]; grs: GoodsReceipt[];
  bills: VendorBill[]; payments: VendorPayment[];
  credits: CreditMemo[]; vendorCredits: VendorCreditMemo[];
};

/** Every report, statement and form reads the open company's documents through this
 *  one accessor, so a saved company shows its own Records and never sample rows. A
 *  sample company has no session list, so the fixture is its document set. */
export function salesPurchDocs(): SalesPurchDocs {
  return {
    quotes: sessionValue('sales.quotes', QUOTES), orders: sessionValue('sales.orders', SALES_ORDERS),
    invoices: sessionValue('sales.invoices', INVOICES), receipts: sessionValue('sales.receipts', RECEIPTS),
    pos: sessionValue('purchase.orders', PURCHASE_ORDERS), grs: sessionValue('purchase.receipts', GOODS_RECEIPTS),
    bills: sessionValue('purchase.bills', VENDOR_BILLS), payments: sessionValue('purchase.payments', VENDOR_PAYMENTS),
    credits: sessionValue('sales.credits', CREDIT_MEMOS), vendorCredits: sessionValue('purchase.vendorCredits', VENDOR_CREDIT_MEMOS),
  };
}

/** A saved company always seeds the credit-memo lists into the session store, even when
 *  they are empty. An imported company has no session document list at all, so it keeps
 *  the balance-forward aging its export supplied. */
export const savedDocsLoaded = (): boolean => sessionValue<unknown>('sales.credits', undefined) !== undefined;

const creditSum = (credits?: AppliedCredit[]): number => sumCents((credits ?? []).map(c => c.amount));

// Applied credits lower the open balance like a receipt or payment would, but they
// live on the invoice/bill itself so every existing call site keeps its signature.
export const invoiceBalance = (inv: Invoice, receipts: Receipt[]): number =>
  fromCents(Math.max(0, toCents(invoiceTotal(inv))
    - sumCents(receipts.filter(r => r.invoice === inv.id).map(r => r.amount)) - creditSum(inv.credits)));

export const billBalance = (bill: VendorBill, payments: VendorPayment[]): number =>
  fromCents(Math.max(0, toCents(bill.amount)
    - sumCents(payments.filter(p => p.bill === bill.id).map(p => p.amount)) - creditSum(bill.credits)));

export type LedgerRow = { party: string; date: string; type: string; ref: string; charge: number; payment: number; balance: number; applied: string };

function ledgerRows(charges: { party: string; date: string; type: string; ref: string; amount: number; applied: string }[], paydowns: { party: string; date: string; type: string; ref: string; amount: number; applied: string }[]): LedgerRow[] {
  const by = new Map<string, { date: string; type: string; ref: string; charge: number; payment: number; applied: string }[]>();
  const push = (party: string, e: { date: string; type: string; ref: string; charge: number; payment: number; applied: string }) => {
    const l = by.get(party) ?? []; l.push(e); by.set(party, l);
  };
  for (const c of charges) push(c.party, { date: c.date, type: c.type, ref: c.ref, charge: c.amount, payment: 0, applied: c.applied });
  for (const p of paydowns) push(p.party, { date: p.date, type: p.type, ref: p.ref, charge: 0, payment: p.amount, applied: p.applied });
  const out: LedgerRow[] = [];
  for (const [party, es] of [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    es.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
    let bal = 0;
    for (const e of es) { bal += toCents(e.charge) - toCents(e.payment); out.push({ party, ...e, balance: fromCents(bal) }); }
  }
  return out;
}

export const customerLedgerRows = (docs: SalesPurchDocs): LedgerRow[] => ledgerRows(
  docs.invoices.map(i => ({ party: i.customer, date: i.date, type: 'Invoice', ref: i.id, amount: invoiceTotal(i), applied: [i.quote, i.order].filter(Boolean).join(', ') || '-' })),
  [
    ...docs.receipts.map(r => ({ party: r.customer, date: r.date, type: 'Receipt', ref: r.id, amount: r.amount, applied: r.applyId ? `into ${r.invoice} ${r.applyId}` : (r.invoice ? `into ${r.invoice}` : '-') })),
    ...docs.credits.map(m => ({ party: m.customer, date: m.date, type: 'Credit memo', ref: m.id, amount: creditMemoTotal(m), applied: m.appliedTo ? `into ${m.appliedTo}` : 'unapplied' })),
  ]);

export const vendorLedgerRows = (docs: SalesPurchDocs): LedgerRow[] => ledgerRows(
  docs.bills.map(b => ({ party: b.vendor, date: b.date, type: 'Bill', ref: b.id, amount: b.amount, applied: b.po ? `from ${b.po}` : '-' })),
  [
    ...docs.payments.map(p => ({ party: p.vendor, date: p.date, type: 'Payment', ref: p.id, amount: p.amount, applied: p.applyId ? `into ${p.bill} ${p.applyId}` : (p.bill ? `into ${p.bill}` : '-') })),
    ...docs.vendorCredits.map(m => ({ party: m.vendor, date: m.date, type: 'Credit memo', ref: m.id, amount: vendorCreditMemoTotal(m), applied: m.appliedTo ? `into ${m.appliedTo}` : 'unapplied' })),
  ]);

export const quoteRegisterCsv = (list: Quote[]): string =>
  'Quote ID,Customer,Date,Good Thru,Status,Amount\n' +
  list.map(q => [q.id, q.customer, q.date, q.goodThru, q.status, docTotal(q.lines).toFixed(2)].join(',')).join('\n') + '\n';

export const docSource = (d: { quote?: string; order?: string }): string =>
  [d.quote, d.order].filter(Boolean).join('+') || '-';

export const invoiceRegisterCsv = (list: Invoice[], receipts: Receipt[]): string =>
  'Invoice ID,Customer,Date,Source,Subtotal,Tax,Total,Balance\n' +
  list.map(i => [i.id, i.customer, i.date, docSource(i), docTotal(i.lines).toFixed(2),
    i.tax.toFixed(2), invoiceTotal(i).toFixed(2), invoiceBalance(i, receipts).toFixed(2)].join(',')).join('\n') + '\n';

export const salesJournalCsv = (list: Invoice[]): string =>
  'Date,Reference,Customer,Debit,Credit\n' +
  list.map(i => [i.date, i.id, i.customer, invoiceTotal(i).toFixed(2), invoiceTotal(i).toFixed(2)].join(',')).join('\n') + '\n';

export const cashReceiptsCsv = (list: Receipt[]): string =>
  'Date,Reference,Customer,Invoice,Debit,Credit\n' +
  list.map(r => [r.date, r.id, r.customer, r.invoice, r.amount.toFixed(2), r.amount.toFixed(2)].join(',')).join('\n') + '\n';

export const purchaseJournalCsv = (list: VendorBill[]): string =>
  'Date,Reference,Vendor Invoice,Vendor,Debit,Credit\n' +
  list.map(b => [b.date, b.id, b.invoiceNo, b.vendor, b.amount.toFixed(2), b.amount.toFixed(2)].join(',')).join('\n') + '\n';

export const cashDisbursementsCsv = (list: VendorPayment[]): string =>
  'Date,Reference,Bill,Vendor,Debit,Credit\n' +
  list.map(p => [p.date, p.id, p.bill, p.vendor, p.amount.toFixed(2), p.amount.toFixed(2)].join(',')).join('\n') + '\n';

export const customerLedgerCsv = (rows: LedgerRow[]): string =>
  'Customer,Date,Type,Reference,Applied,Charge,Payment,Balance\n' +
  rows.map(r => [r.party, r.date, r.type, r.ref, `"${r.applied}"`, r.charge.toFixed(2), r.payment.toFixed(2), r.balance.toFixed(2)].join(',')).join('\n') + '\n';

export const vendorLedgerCsv = (rows: LedgerRow[]): string =>
  'Vendor,Date,Type,Reference,Applied,Charge,Payment,Balance\n' +
  rows.map(r => [r.party, r.date, r.type, r.ref, `"${r.applied}"`, r.charge.toFixed(2), r.payment.toFixed(2), r.balance.toFixed(2)].join(',')).join('\n') + '\n';

/* ---------- aging (synthetic net-30 due dates, session docs included) ---------- */

export type AgingRow = { party: string; ref: string; date: string; due: string; balance: number; cur: number; d30: number; d60: number; d90: number };

const bucket = (ageDays: number, bal: number): [number, number, number, number] =>
  ageDays <= 0 ? [bal, 0, 0, 0] : ageDays <= 30 ? [0, bal, 0, 0] : ageDays <= 60 ? [0, 0, bal, 0] : [0, 0, 0, bal];

const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

// ponytail: a seeded company has balances but no decoded invoices, so each party
// shows one balance-forward line. Bucketed detail arrives with transaction import.
const balanceForward = (parties: Party[], asOf: string): AgingRow[] =>
  parties.filter(p => toCents(p.balance) !== 0).map(p => ({
    party: p.name, ref: 'Balance forward', date: asOf, due: asOf,
    balance: p.balance, cur: p.balance, d30: 0, d60: 0, d90: 0,
  })).sort((a, b) => a.party.localeCompare(b.party));

const creditBalance = (m: { id: string; date: string; party: string; total: number }, target: { credits?: AppliedCredit[] } | undefined): AgingRow | null => {
  const unapplied = toCents(m.total) - toCents(creditMemoApplied(m, target));
  if (unapplied <= 0) return null;
  // The whole memo posted to the control account; only the applied part lowers an
  // invoice. The rest is a party credit, so it must show here too or the aging total
  // would exceed the A/R (or A/P) balance on the trial balance.
  const amount = fromCents(-unapplied);
  return { party: m.party, ref: m.id, date: m.date, due: m.date, balance: amount, cur: amount, d30: 0, d60: 0, d90: 0 };
};

export const agedReceivables = (docs: SalesPurchDocs, asOf: string): AgingRow[] => {
  if (SEEDED && !savedDocsLoaded()) return balanceForward(CUSTOMERS, asOf);
  const open = docs.invoices
    .map(i => {
      const bal = invoiceBalance(i, docs.receipts);
      if (toCents(bal) <= 0) return null;
      const due = addDays(i.date, 30);
      const [cur, d30, d60, d90] = bucket(daysBetween(asOf, due), bal);
      return { party: i.customer, ref: i.id, date: i.date, due, balance: bal, cur, d30, d60, d90 };
    })
    .filter((r): r is AgingRow => r !== null);
  const credits = docs.credits
    .map(m => creditBalance({ id: m.id, date: m.date, party: m.customer, total: creditMemoTotal(m) }, docs.invoices.find(i => i.id === m.appliedTo)))
    .filter((r): r is AgingRow => r !== null);
  return [...open, ...credits].sort((a, b) => a.party.localeCompare(b.party) || a.due.localeCompare(b.due));
};

export const agedPayables = (docs: SalesPurchDocs, asOf: string): AgingRow[] => {
  if (SEEDED && !savedDocsLoaded()) return balanceForward(VENDORS, asOf);
  const open = docs.bills
    .map(b => {
      const bal = billBalance(b, docs.payments);
      if (toCents(bal) <= 0) return null;
      const due = addDays(b.date, 30);
      const [cur, d30, d60, d90] = bucket(daysBetween(asOf, due), bal);
      return { party: b.vendor, ref: b.id, date: b.date, due, balance: bal, cur, d30, d60, d90 };
    })
    .filter((r): r is AgingRow => r !== null);
  const credits = docs.vendorCredits
    .map(m => creditBalance({ id: m.id, date: m.date, party: m.vendor, total: vendorCreditMemoTotal(m) }, docs.bills.find(b => b.id === m.appliedTo)))
    .filter((r): r is AgingRow => r !== null);
  return [...open, ...credits].sort((a, b) => a.party.localeCompare(b.party) || a.due.localeCompare(b.due));
};

export const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const agingCsv = (rows: AgingRow[], who: string): string =>
  `${who},Reference,Date,Due,Balance,Current,1-30,31-60,61-90+\n` +
  rows.map(r => [r.party, r.ref, r.date, r.due, r.balance.toFixed(2), r.cur.toFixed(2), r.d30.toFixed(2), r.d60.toFixed(2), r.d90.toFixed(2)].join(',')).join('\n') + '\n';

export const salesOrderListCsv = (list: SalesOrder[]): string =>
  'Order ID,Customer,Date,Source,Status,Amount\n' +
  list.map(o => [o.id, o.customer, o.date, o.quote || '-', o.status, docTotal(o.lines).toFixed(2)].join(',')).join('\n') + '\n';

export const receiptListCsv = (list: Receipt[]): string =>
  'Receipt ID,Customer,Invoice,Date,Amount,Apply\n' +
  list.map(r => [r.id, r.customer, r.invoice, r.date, r.amount.toFixed(2), r.applyId || '-'].join(',')).join('\n') + '\n';

export const poListCsv = (list: PurchaseOrder[]): string =>
  'PO ID,Vendor,Date,Status,Amount\n' +
  list.map(p => [p.id, p.vendor, p.date, p.status, docTotal(p.lines).toFixed(2)].join(',')).join('\n') + '\n';

export const goodsReceiptListCsv = (list: GoodsReceipt[]): string =>
  'Receipt ID,PO,Date,Received,Amount\n' +
  list.map(g => [g.id, g.po, g.date, g.lines.map(l => `${l.item}x${l.qty}`).join(';'), docTotal(g.lines).toFixed(2)].join(',')).join('\n') + '\n';

export const billListCsv = (list: VendorBill[], payments: VendorPayment[]): string =>
  'Bill ID,Vendor,Invoice No,Date,Source,Amount,Balance\n' +
  list.map(b => [b.id, b.vendor, b.invoiceNo, b.date, b.po || '-', b.amount.toFixed(2), billBalance(b, payments).toFixed(2)].join(',')).join('\n') + '\n';

export const paymentListCsv = (list: VendorPayment[]): string =>
  'Payment ID,Vendor,Bill,Date,Amount,Apply\n' +
  list.map(p => [p.id, p.vendor, p.bill, p.date, p.amount.toFixed(2), p.applyId || '-'].join(',')).join('\n') + '\n';

export const creditMemoListCsv = (list: CreditMemo[], invoices: Invoice[]): string =>
  'Credit No.,Customer,Date,Reason,Total,Applied,Unapplied,Applied To\n' +
  list.map(m => {
    const applied = creditMemoApplied(m, invoices.find(i => i.id === m.appliedTo));
    const total = creditMemoTotal(m);
    return [m.id, m.customer, m.date, m.reason ?? '', total.toFixed(2), applied.toFixed(2),
      (total - applied).toFixed(2), m.appliedTo || '-'].join(',');
  }).join('\n') + '\n';

export const vendorCreditMemoListCsv = (list: VendorCreditMemo[], bills: VendorBill[]): string =>
  'Credit No.,Vendor,Date,Reason,Total,Applied,Unapplied,Applied To\n' +
  list.map(m => {
    const applied = creditMemoApplied(m, bills.find(b => b.id === m.appliedTo));
    const total = vendorCreditMemoTotal(m);
    return [m.id, m.vendor, m.date, m.reason ?? '', total.toFixed(2), applied.toFixed(2),
      (total - applied).toFixed(2), m.appliedTo || '-'].join(',');
  }).join('\n') + '\n';

/* ---------- sales + purchase fixtures (all synthetic, never real company values) ---------- */

export type DocLine = { item: string; qty: number; price: number };
// Each line is a whole-cent amount, exactly as it posts, so the document total and
// the journal always agree even for odd quantities and prices.
export const docTotal = (lines: DocLine[]): number =>
  fromCents(lines.reduce((total, l) => total + toCents(l.qty * l.price), 0));

export type Quote = { id: string; customer: string; date: string; goodThru: string; lines: DocLine[]; status: string };
export type SalesOrder = { id: string; customer: string; date: string; lines: DocLine[]; status: string; quote?: string };
export type AppliedCredit = { id: string; amount: number };
export type Invoice = { id: string; customer: string; date: string; quote: string; order?: string; lines: DocLine[]; tax: number; taxCode?: string; credits?: AppliedCredit[] };
export type CreditMemo = { id: string; customer: string; date: string; creditNo: string; reason?: string; lines: DocLine[]; tax: number; taxCode?: string; appliedTo?: string };
export type VendorCreditMemo = { id: string; vendor: string; date: string; creditNo: string; reason?: string; lines: DocLine[]; appliedTo?: string };
export type Receipt = { id: string; customer: string; invoice: string; date: string; amount: number; applyId?: string };
export type PurchaseOrder = { id: string; vendor: string; date: string; lines: DocLine[]; status: string };
export type GoodsReceipt = { id: string; po: string; date: string; lines: DocLine[] };
export type VendorBill = { id: string; vendor: string; invoiceNo: string; date: string; amount: number; po?: string; lines?: DocLine[]; credits?: AppliedCredit[] };
export type VendorPayment = { id: string; vendor: string; bill: string; date: string; amount: number; applyId?: string };

export let QUOTES: Quote[] = [
  { id: 'Q001', customer: 'C001', date: '2026-12-02', goodThru: '2026-12-31', status: 'Open', lines: [{ item: 'I001', qty: 4, price: 25 }] },
  { id: 'Q002', customer: 'C002', date: '2026-12-04', goodThru: '2026-12-31', status: 'Accepted', lines: [{ item: 'I002', qty: 2, price: 85 }] },
];

export let SALES_ORDERS: SalesOrder[] = [
  { id: 'SO001', customer: 'C001', date: '2026-12-03', status: 'Open', lines: [{ item: 'I001', qty: 4, price: 25 }] },
  { id: 'SO002', customer: 'C003', date: '2026-12-04', status: 'Fulfilled', lines: [{ item: 'I005', qty: 10, price: 9.5 }] },
];

export let INVOICES: Invoice[] = [
  { id: 'INV001', customer: 'C001', date: '2026-12-04', quote: 'Q001', tax: 6, taxCode: 'TAX001', lines: [{ item: 'I001', qty: 4, price: 25 }] },
  { id: 'INV002', customer: 'C002', date: '2026-12-05', quote: 'Q002', tax: 0, lines: [{ item: 'I002', qty: 2, price: 85 }] },
];

export let RECEIPTS: Receipt[] = [
  { id: 'R001', customer: 'C001', invoice: 'INV001', date: '2026-12-05', amount: 50 },
];

export let PURCHASE_ORDERS: PurchaseOrder[] = [
  { id: 'PO001', vendor: 'V001', date: '2026-12-02', status: 'Open', lines: [{ item: 'I001', qty: 20, price: 12 }] },
  { id: 'PO002', vendor: 'V002', date: '2026-12-03', status: 'Received', lines: [{ item: 'I005', qty: 30, price: 4 }] },
];

export let GOODS_RECEIPTS: GoodsReceipt[] = [
  { id: 'GR001', po: 'PO002', date: '2026-12-04', lines: [{ item: 'I005', qty: 30, price: 4 }] },
];

export let VENDOR_BILLS: VendorBill[] = [
  { id: 'BILL001', vendor: 'V001', invoiceNo: 'VINV-101', date: '2026-12-04', amount: 240 },
  { id: 'BILL002', vendor: 'V002', invoiceNo: 'VINV-102', date: '2026-12-05', amount: 120 },
];

export let VENDOR_PAYMENTS: VendorPayment[] = [
  { id: 'PAY001', vendor: 'V001', bill: 'BILL001', date: '2026-12-05', amount: 100 },
];

// Credit memos start empty: the sample company has no returns to invent.
export type Memorized = CompanyMemorized;
export type FixedAsset = CompanyFixedAsset;
export type PayrollTax = CompanyPayrollTax;
// Singapore statutory rows used by the sample company. CPF and SHG rates come
// from the effective-dated tables in payroll-sg.ts; SDL uses the editable row.
export let PAYROLL_TAXES: PayrollTax[] = [
  { id: 'CPF', name: 'CPF', kind: 'cpf', rate: 0, wageLimit: 8000, minAmount: 0, maxAmount: 0, paidBy: 'Both', liabilityAccount: '2250', expenseAccount: '7010' },
  { id: 'SDL', name: 'Skills Development Levy', kind: 'sdl', rate: 0.25, wageLimit: 4500, minAmount: 2, maxAmount: 11.25, paidBy: 'Employer', liabilityAccount: '2260', expenseAccount: '7010' },
  { id: 'SHG', name: 'Self-Help Group', kind: 'shg', rate: 0, wageLimit: 0, minAmount: 0, maxAmount: 0, paidBy: 'Employee', liabilityAccount: '2270' },
];
// One synthetic asset so the register and depreciation run have a working example.
export let FIXED_ASSETS: FixedAsset[] = [
  { id: 'FA001', description: 'Synthetic Delivery Van', cls: 'Vehicle', dateAcquired: '2026-01-01', cost: 24000, salvage: 2400, lifeMonths: 60, method: 'Straight-line', assetAccount: '1500', accumDepAccount: '1550', expenseAccount: '6500', accumulated: 0 },
];
// A sample monthly invoice template. Synthetic values only.
export let MEMORIZED: Memorized[] = [
  { id: 'MEM001', name: 'Monthly stock invoice', kind: 'invoice', frequency: 'monthly', nextDate: '2027-01-05', body: { customer: 'C001', taxCode: 'TAX001', terms: 'Net 30', shipTo: '', rep: '', po: '', lines: [{ item: 'I001', qty: 4, price: 25 }] } },
];
export let CREDIT_MEMOS: CreditMemo[] = [];
export let VENDOR_CREDIT_MEMOS: VendorCreditMemo[] = [];

export const invoiceTotal = (inv: Invoice): number => fromCents(toCents(docTotal(inv.lines)) + toCents(inv.tax));
export const creditMemoTotal = (m: CreditMemo): number => fromCents(toCents(docTotal(m.lines)) + toCents(m.tax));
export const vendorCreditMemoTotal = (m: VendorCreditMemo): number => fromCents(toCents(docTotal(m.lines)));

/** The amount of a credit memo actually sitting against an invoice/bill, as recorded there. */
export const creditMemoApplied = (m: { id: string }, target?: { credits?: AppliedCredit[] }): number =>
  (target?.credits ?? []).find(c => c.id === m.id)?.amount ?? 0;

export type PayCheckTax = { id: string; name: string; employee: number; employer: number; liability: string; expense?: string };
export type PayCheck = { date: string; id: string; name: string; gross: number; net: number; cash: string; void?: boolean; payEnd?: string; deductions?: number; checkNo?: string; taxes?: PayCheckTax[]; employerTaxes?: number };

// Synthetic payroll stubs. Never real company values.
export let PAY_CHECKS: PayCheck[] = [
  { date: '2026-12-05', id: 'E001', name: 'Synthetic Employee A', gross: 900, net: 810, cash: '1000', payEnd: '2026-12-05', deductions: 90, checkNo: '501' },
  { date: '2026-12-05', id: 'E002', name: 'Synthetic Employee B', gross: 1200, net: 1080, cash: '1000', payEnd: '2026-12-05', deductions: 120, checkNo: '502' },
];

export type PayrollTaxRow = { id: string; name: string; quarter: string; gross: number; withholding: number; fica: number };

export let PAYROLL_TAX_ROWS: PayrollTaxRow[] = [
  { id: 'E001', name: 'Synthetic Employee A', quarter: 'Q4 2026', gross: 900, withholding: 90, fica: 68.85 },
  { id: 'E002', name: 'Synthetic Employee B', quarter: 'Q4 2026', gross: 1200, withholding: 120, fica: 91.8 },
];

export type DepositLine = { receipt: string; amount: number };
export type DepositSlip = { id: string; date: string; account: string; receipts: string[]; total: number; memo: string; lines?: DepositLine[] };

/** The receipts this session or company holds. Receive Money writes this key; the
 *  receipt list, Apply Receipts and Select for Deposit all read it here. */
export function savedReceipts(): Receipt[] {
  return sessionValue<Receipt[]>('sales.receipts', RECEIPTS);
}

/** Deposit tickets the company carries. A company that never stored one has none. */
export function savedDeposits(): DepositSlip[] {
  return sessionValue<DepositSlip[]>('bank.deposits', []);
}

export function setSavedDeposits(rows: DepositSlip[], notify = false): void {
  setSessionValue('bank.deposits', rows);
  if (notify) notifyRecordsChanged();
}

export function depositedReceiptIds(deposits: DepositSlip[]): Set<string> {
  return new Set(deposits.flatMap(d => d.receipts));
}

/** Receipts no deposit ticket covers yet. */
export function openDepositReceipts(receipts: Receipt[], deposits: DepositSlip[]): Receipt[] {
  const covered = depositedReceiptIds(deposits);
  return receipts.filter(r => !covered.has(r.id));
}

/** One exact-cent line per covered receipt, and their integer sum as dollars. */
export function depositLinesFor(receipts: Receipt[], ids: string[]): { lines: DepositLine[]; total: number } | { reason: string } {
  const lines: DepositLine[] = [];
  for (const id of ids) {
    const r = receipts.find(x => x.id === id);
    if (!r) return { reason: `Receipt ${id} is no longer in this company, so nothing was saved.` };
    lines.push({ receipt: r.id, amount: fromCents(toCents(r.amount)) });
  }
  return { lines, total: fromCents(sumCents(lines.map(l => l.amount))) };
}

/** Why a deposit ticket may not be saved; empty when it may. Existing tickets are
 *  checked at save time so a receipt already on one is never covered twice. */
export function depositProblem(d: DepositSlip, receipts: Receipt[], existing: DepositSlip[]): string {
  const owners = new Map<string, string>();
  for (const other of existing) if (other.id !== d.id) for (const id of other.receipts) owners.set(id, other.id);
  const seen = new Set<string>();
  for (const id of d.receipts) {
    if (seen.has(id)) return `Receipt ${id} is listed twice on deposit ${d.id}, so nothing was saved.`;
    seen.add(id);
    if (owners.has(id)) return `Receipt ${id} is already on deposit ${owners.get(id)}, so nothing was saved.`;
    if (!receipts.some(r => r.id === id)) return `Receipt ${id} is no longer in this company, so nothing was saved.`;
  }
  const built = depositLinesFor(receipts, d.receipts);
  if ('reason' in built) return built.reason;
  if (toCents(d.total) !== toCents(built.total)) {
    return `Deposit ${d.id} total ${fromCents(toCents(d.total)).toFixed(2)} does not equal its receipts ${built.total.toFixed(2)}, so nothing was saved.`;
  }
  if (d.lines && (d.lines.length !== built.lines.length || d.lines.some((l, i) => l.receipt !== built.lines[i]?.receipt || toCents(l.amount) !== toCents(built.lines[i]?.amount ?? 0)))) {
    return `Deposit ${d.id} lines do not match the receipts it covers, so nothing was saved.`;
  }
  return '';
}

export function payCheckCsv(list: PayCheck[]): string {
  const body = list.map(c => [c.date, c.checkNo ?? '', c.id, c.name, c.gross.toFixed(2), (c.deductions ?? c.gross - c.net).toFixed(2), c.net.toFixed(2), c.cash, c.void ? 'VOID' : ''].join(','));
  return 'Check Date,Check No,Employee ID,Employee Name,Gross,Deductions,Net,Cash Account,Void\n' + body.join('\n') + '\n';
}

export function payrollEarningsCsv(list: PayCheck[]): string {
  const body = list.map(c => [c.date, c.payEnd ?? c.date, c.id, c.name, c.gross.toFixed(2), (c.deductions ?? c.gross - c.net).toFixed(2), c.net.toFixed(2)].join(','));
  return 'Check Date,Pay Period End,Employee ID,Employee Name,Gross,Deductions,Net\n' + body.join('\n') + '\n';
}

export function payrollTaxCsv(list: PayrollTaxRow[]): string {
  const body = list.map(t => [t.quarter, t.id, t.name, t.gross.toFixed(2), t.withholding.toFixed(2), t.fica.toFixed(2)].join(','));
  return 'Quarter,Employee ID,Employee Name,Gross,Withholding,FICA (stub)\n' + body.join('\n') + '\n';
}

export function depositSlipCsv(list: DepositSlip[]): string {
  const body = list.map(d => [d.id, d.date, d.account, d.receipts.join(';'), d.total.toFixed(2), d.memo].join(','));
  return 'Deposit ID,Date,Account,Receipts,Total,Memo\n' + body.join('\n') + '\n';
}

export function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------------------------------------------------------------- posting engine
   Business documents create posted journal entries through the double-entry layer.
   Accounts are resolved from the company's own chart by type, never guessed from an
   id; when a needed account is missing the document is saved but nothing posts, and
   the caller tells the user why. Balances and reports read those entries. */

export type PostKind = 'invoice' | 'receipt' | 'bill' | 'payment' | 'creditMemo' | 'vendorCredit' | 'payroll' | 'check';

export type PostOutcome = { entry: Omit<JEntry, 'id'> } | { reason: string };

/** What the posting callback reports back to the screen that saved the document. */
export type PostResult = { ok: true; message: string } | { ok: false; reason: string };

const byType = (chart: Account[], ...types: string[]): Account | undefined =>
  chart.find(a => !a.inactive && types.some(t => a.type.toLowerCase() === t.toLowerCase()));

/** Cash accounts in the chart as it stands now, including this company's chart edits. */
export function cashAccounts(): Account[] {
  return liveChart().filter(a => !a.inactive && ['Cash', 'Bank', 'Checking'].includes(a.type));
}

export function postingAccounts(chart: Account[] = liveChart()) {
  return {
    cash: byType(chart, 'Cash', 'Bank', 'Checking'),
    ar: byType(chart, 'Accounts Receivable'),
    ap: byType(chart, 'Accounts Payable'),
    income: byType(chart, 'Income', 'Sales', 'Revenue'),
    expense: byType(chart, 'Cost of Sales', 'Expenses', 'Expense', 'Purchases'),
    tax: byType(chart, 'Sales Tax', 'Tax Payable', 'Sales Taxes'),
  };
}

const money = roundMoney;
/** Sales tax for a net amount at a percentage rate, rounded to cents. */
export const taxAmount = (net: number, rate: number): number => fromCents(mulRate(toCents(net), rate));

/** Next sequence number for a document prefix: one past the highest number any listed
 *  record already uses, so a gap is never reused and a number held elsewhere never repeats.
 *  Computed from the records themselves, never from a stored counter that can lag.
 *  Split receipts carry a suffixed id (A003-INV001), so a suffix after '-' still counts. */
export function docSeq(prefix: string, ...lists: { id: string }[][]): number {
  const re = new RegExp(`^${prefix}(\\d+)(?:-|$)`);
  let top = 0;
  for (const list of lists) for (const d of list) {
    const m = re.exec(d.id);
    if (m) top = Math.max(top, Number(m[1]));
  }
  return top + 1;
}
export const nextDocNo = (prefix: string, ...lists: { id: string }[][]): string => `${prefix}${String(docSeq(prefix, ...lists)).padStart(3, '0')}`;
/** Every sales document list as the session holds it now, so a number is checked against the latest records, not a render-time copy. */
export function salesDocLists(): { id: string }[][] {
  return [
    sessionValue<{ id: string }[]>('sales.quotes', QUOTES), sessionValue<{ id: string }[]>('sales.orders', SALES_ORDERS),
    sessionValue<{ id: string }[]>('sales.invoices', INVOICES), sessionValue<{ id: string }[]>('sales.receipts', RECEIPTS),
    sessionValue<{ id: string }[]>('sales.credits', CREDIT_MEMOS),
  ];
}
const itemDesc = (id: string) => ITEMS.find(i => i.id === id)?.desc ?? id;

/** How much of a credit memo one invoice or bill can take: the smaller of the memo
    and what is still open, never below zero. Excess stays unapplied. */
export const creditApplyAmount = (memoTotal: number, open: number): number =>
  fromCents(Math.max(0, Math.min(toCents(memoTotal), toCents(open))));

type TaxShare = { account: string; amount: number; desc: string };

/** Split a collected tax across its agencies' payable accounts, in whole cents by
    largest remainder. Throws the operator-facing reason when the setup cannot post. */
function taxShares(tax: number, taxCode: string | undefined, label: string): TaxShare[] {
  const taxRec = SALES_TAXES.find(t => t.id === taxCode);
  if (!taxRec) throw new Error(`Sales tax ${taxCode} is not set up in this company, so nothing posted.`);
  if (taxRec.rate <= 0) throw new Error(`Sales tax ${taxRec.name} has no rate, so nothing posted.`);
  const agencies: TaxAgency[] = [];
  for (const id of taxRec.agencies) {
    const agency = TAX_AGENCIES.find(x => x.id === id);
    if (!agency) throw new Error(`Sales tax ${taxRec.name} is missing one of its agencies, so nothing posted.`);
    agencies.push(agency);
  }
  if (!agencies.length) throw new Error(`Sales tax ${taxRec.name} has no agencies, so nothing posted.`);
  const chart = liveChart();
  const missing = agencies.find(x => !chart.some(a => a.id === x.account));
  if (missing) throw new Error(`Sales tax agency ${missing.name} has no payable account in this company's chart, so nothing posted.`);
  // Allocate whole cents by largest remainder, so the agency shares always add
  // back to the tax and no share can come out negative.
  const taxCents = toCents(tax);
  const raw = agencies.map(agency => taxCents * agency.rate / taxRec.rate);
  const shares = raw.map(r => Math.floor(r));
  const left = taxCents - shares.reduce((n, c) => n + c, 0);
  raw.map((r, i) => [r - Math.floor(r), i] as const).sort((x, y) => y[0] - x[0])
    .slice(0, left).forEach(([, i]) => { shares[i] += 1; });
  // Keep one line per agency even when two agencies share a payable account, so
  // the tax summary can report each agency's share rather than a merged total.
  return agencies.map((agency, i) => ({
    account: agency.account, amount: fromCents(shares[i]), desc: `${agency.name}, ${label}`,
  })).filter(s => s.amount !== 0);
}

/** Entry for a business document, or the reason the chart cannot carry it. An entry
    that would not balance to the cent is refused rather than posted. */
export function documentEntry(kind: PostKind, doc: Invoice | Receipt | VendorBill | VendorPayment | CreditMemo | VendorCreditMemo | PayCheck | BankCheck, cashId?: string): PostOutcome {
  // One check for every document that reaches the journal: a closed period posts nothing.
  const why = periodProblem(doc.date);
  if (why) return { reason: why };
  const out = buildDocumentEntry(kind, doc, cashId);
  if ('entry' in out) {
    const debit = sumCents(out.entry.lines.map(l => l.debit));
    const credit = sumCents(out.entry.lines.map(l => l.credit));
    if (debit !== credit) {
      return { reason: `The entry would not balance (debit ${fromCents(debit).toFixed(2)}, credit ${fromCents(credit).toFixed(2)}), so nothing posted.` };
    }
  }
  return out;
}

function buildDocumentEntry(kind: PostKind, doc: Invoice | Receipt | VendorBill | VendorPayment | CreditMemo | VendorCreditMemo | PayCheck | BankCheck, cashId?: string): PostOutcome {
  // Built per call: a chart edit made after the company opened must be what posts.
  const chart = liveChart();
  const a = postingAccounts(chart);
  const need = (acct: Account | undefined, what: string) => acct ?? (() => { throw new Error(`No ${what} account in this company's chart, so nothing posted.`); })();
  try {
    if (kind === 'invoice') {
      const inv = doc as Invoice;
      const net = toCents(docTotal(inv.lines));
      const tax = toCents(inv.tax);
      const total = net + tax;
      if (total <= 0) return { reason: 'Invoice total is zero, so nothing posted.' };
      const ar = need(a.ar, 'accounts receivable');
      const income = need(a.income, 'income');
      const lines: JLine[] = [{ account: ar.id, desc: `Invoice ${inv.id}`, debit: fromCents(total), credit: 0 }];
      for (const l of inv.lines) {
        const amount = toCents(l.qty * l.price);
        if (amount !== 0) lines.push({ account: income.id, desc: itemDesc(l.item), debit: 0, credit: fromCents(amount) });
      }
      if (tax !== 0 && inv.taxCode) {
        // Credit each agency's own payable account. A tax that cannot be split
        // posts nothing rather than crediting an account the operator did not pick.
        for (const s of taxShares(fromCents(tax), inv.taxCode, `invoice ${inv.id}`)) {
          lines.push({ account: s.account, desc: s.desc, debit: 0, credit: s.amount });
        }
      } else if (tax !== 0) {
        lines.push({ account: (a.tax ?? income).id, desc: `Sales tax, invoice ${inv.id}`, debit: 0, credit: fromCents(tax) });
      }
      return { entry: { date: inv.date, ref: inv.id, memo: `Sales invoice ${inv.id}`, posted: true, lines } };
    }
    if (kind === 'receipt') {
      const r = doc as Receipt;
      const amount = fromCents(toCents(r.amount));
      if (amount <= 0) return { reason: 'Receipt amount is zero, so nothing posted.' };
      const cash = need(cashId ? chart.find(x => x.id === cashId) : a.cash, 'cash');
      const ar = need(a.ar, 'accounts receivable');
      return { entry: { date: r.date, ref: r.id, memo: `Receipt ${r.id}, invoice ${r.invoice}`, posted: true, lines: [
        { account: cash.id, desc: `Receipt ${r.id}`, debit: amount, credit: 0 },
        { account: ar.id, desc: `Invoice ${r.invoice}`, debit: 0, credit: amount },
      ] } };
    }
    if (kind === 'bill') {
      const b = doc as VendorBill;
      const amount = fromCents(toCents(b.amount));
      if (amount <= 0) return { reason: 'Bill amount is zero, so nothing posted.' };
      const ap = need(a.ap, 'accounts payable');
      const expense = need(a.expense, 'expense');
      return { entry: { date: b.date, ref: b.id, memo: `Vendor bill ${b.invoiceNo || b.id}`, posted: true, lines: [
        { account: expense.id, desc: `Bill ${b.invoiceNo || b.id}`, debit: amount, credit: 0 },
        { account: ap.id, desc: `Vendor bill ${b.id}`, debit: 0, credit: amount },
      ] } };
    }
    if (kind === 'creditMemo') {
      const cm = doc as CreditMemo;
      const net = toCents(docTotal(cm.lines));
      const tax = toCents(cm.tax);
      const total = net + tax;
      if (total <= 0) return { reason: 'Credit memo total is zero, so nothing posted.' };
      const ar = need(a.ar, 'accounts receivable');
      const income = need(a.income, 'income');
      // Exact reverse of the invoice: credit A/R for the total, debit income per
      // line, and debit the tax either by agency account or the chart's tax account.
      const lines: JLine[] = [{ account: ar.id, desc: `Credit memo ${cm.id}`, debit: 0, credit: fromCents(total) }];
      for (const l of cm.lines) {
        const amount = toCents(l.qty * l.price);
        if (amount !== 0) lines.push({ account: income.id, desc: itemDesc(l.item), debit: fromCents(amount), credit: 0 });
      }
      if (tax !== 0) {
        if (cm.taxCode) {
          for (const s of taxShares(fromCents(tax), cm.taxCode, `credit memo ${cm.id}`)) {
            lines.push({ account: s.account, desc: s.desc, debit: s.amount, credit: 0 });
          }
        } else {
          const taxAcct = a.tax;
          if (!taxAcct) return { reason: "No sales tax account in this company's chart, so nothing posted." };
          lines.push({ account: taxAcct.id, desc: `Sales tax, credit memo ${cm.id}`, debit: fromCents(tax), credit: 0 });
        }
      }
      return { entry: { date: cm.date, ref: cm.id, memo: `Credit memo ${cm.id}, customer ${cm.customer}`, posted: true, lines } };
    }
    if (kind === 'payroll') {
      const p = doc as PayCheck;
      const gross = toCents(p.gross);
      const net = toCents(p.net);
      if (gross <= 0) return { reason: 'Gross pay is zero, so nothing posted.' };
      const wages = chart.find(x => x.id === '7000');
      if (!wages) return { reason: 'No salaries expense account (7000) in this chart, so nothing posted.' };
      const cash = need(cashId ? chart.find(x => x.id === cashId) : a.cash, 'cash');
      const lines: JLine[] = [{ account: wages.id, desc: `Pay ${p.name}`, debit: fromCents(gross), credit: 0 }];
      for (const t of p.taxes ?? []) {
        if (!chart.some(x => x.id === t.liability)) return { reason: `The ${t.name} liability account is missing from the chart, so nothing posted.` };
        if (t.employer > 0) {
          const expense = chart.find(x => x.id === t.expense);
          if (!expense) return { reason: `The ${t.name} employer expense account is missing from the chart, so nothing posted.` };
          lines.push({ account: expense.id, desc: `Employer ${t.name}`, debit: fromCents(toCents(t.employer)), credit: 0 });
        }
        const total = toCents(t.employee) + toCents(t.employer);
        if (total > 0) lines.push({ account: t.liability, desc: t.name, debit: 0, credit: fromCents(total) });
      }
      const deductions = toCents(p.deductions ?? fromCents(gross - net));
      const employeeTaxes = sumCents((p.taxes ?? []).map(t => t.employee));
      const other = Math.max(0, deductions - employeeTaxes);
      if (other > 0) lines.push({ account: wages.id, desc: 'Other deductions', debit: 0, credit: fromCents(other) });
      lines.push({ account: cash.id, desc: `Check ${p.checkNo ?? p.id}`, debit: 0, credit: fromCents(net) });
      // The key makes posting idempotent: the same check can never add a second journal row.
      return { entry: { key: `pay-${p.checkNo ?? p.id}`, date: p.date, ref: `PAY-${p.checkNo ?? p.id}`, memo: `Payroll check ${p.checkNo ?? p.id}, ${p.name}`, posted: true, lines } };
    }
    if (kind === 'check') {
      const c = doc as BankCheck;
      const amount = toCents(c.amount);
      if (amount <= 0) return { reason: 'Check Amount must exceed zero, so nothing posted.' };
      if (!c.payee.trim()) return { reason: 'A check needs a payee, so nothing posted.' };
      const cash = need(chart.find(x => x.id === c.account && !x.inactive), 'cash');
      const expense = need(chart.find(x => x.id === c.expense && !x.inactive), 'expense');
      return { entry: {
        key: `check:${c.account}:${c.number}`,
        date: c.date,
        ref: c.number,
        memo: `Check ${c.number}, ${c.payee}`,
        posted: true,
        lines: [
          { account: expense.id, desc: c.description || c.memo || `Check ${c.number}`, debit: fromCents(amount), credit: 0 },
          { account: cash.id, desc: `Check ${c.number}`, debit: 0, credit: fromCents(amount) },
        ],
      } };
    }
    if (kind === 'vendorCredit') {
      const v = doc as VendorCreditMemo;
      const amount = fromCents(toCents(docTotal(v.lines)));
      if (amount <= 0) return { reason: 'Vendor credit memo total is zero, so nothing posted.' };
      const ap = need(a.ap, 'accounts payable');
      const expense = need(a.expense, 'expense');
      return { entry: { date: v.date, ref: v.id, memo: `Vendor credit memo ${v.id}`, posted: true, lines: [
        { account: ap.id, desc: `Vendor credit ${v.id}`, debit: amount, credit: 0 },
        { account: expense.id, desc: `Credit memo ${v.id}`, debit: 0, credit: amount },
      ] } };
    }
    const p = doc as VendorPayment;
    const amount = fromCents(toCents(p.amount));
    if (amount <= 0) return { reason: 'Payment amount is zero, so nothing posted.' };
    const ap = need(a.ap, 'accounts payable');
    const cash = need(cashId ? chart.find(x => x.id === cashId) : a.cash, 'cash');
    return { entry: { date: p.date, ref: p.id, memo: `Payment ${p.id}, bill ${p.bill}`, posted: true, lines: [
      { account: ap.id, desc: `Bill ${p.bill}`, debit: amount, credit: 0 },
      { account: cash.id, desc: `Payment ${p.id}`, debit: 0, credit: amount },
    ] } };
  } catch (err) {
    return { reason: err instanceof Error ? err.message : 'Nothing posted.' };
  }
}

/** The posted entry for a document, matched on its reference (split receipts use
    '<applyId>-<invoiceId>'), or undefined when the document never posted. */
export function documentEntryFor(entries: JEntry[], ref: string): JEntry | undefined {
  return ref ? entries.find(e => e.ref === ref) : undefined;
}

/* Check numbers compare without leading zeros: 0505 and 505 are one check. */
export const normCheckNo = (no?: string) => (no ?? '').trim().replace(/^0+(?=\d)/, '');

/** Journal rows a report may list or total. The journal screen keeps a void row for
    audit and marks it (void); a report must not count it, because balances do not. */
export const reportEntries = (entries: JEntry[]): JEntry[] => entries.filter(e => !e.void);

/* Voiding a recorded check takes effect on its void date. The check's own journal
   row (key pay-<no>) is never edited, and neither is the check's stored lines. The
   void is a separate reversal row (key void-<no>) dated on the void date, so every
   balance before that date stays as it was. Unvoid marks that reversal void: it stays
   listed for audit and leaves balances. Refused, with nothing changed: a void date
   before the check date, a date outside the fiscal periods or in a Closed period,
   a void of a check already void, an unvoid whose reversal sits in a Closed period,
   and a posting that uses an account the chart no longer has. */
export function periodProblem(date: string, periods: Period[] = PERIODS): string {
  const p = periods.find(x => date >= x.start && date <= x.end);
  if (!p) return `${fmtDate(date)} falls outside the fiscal periods, so nothing changed.`;
  return p.status === 'Closed' ? `${fmtDate(date)} falls in Closed period ${p.n}, so nothing changed.` : '';
}

export type PayVoidOutcome = { entries: JEntry[]; check: PayCheck } | { reason: string };

export function applyPayVoid(entries: JEntry[], check: PayCheck, voided: boolean, date: string, periods: Period[], chart: Account[]): PayVoidOutcome {
  const no = check.checkNo ?? check.id;
  const orig = entries.find(e => e.key === `pay-${no}`);
  const rev = entries.find(e => e.key === `void-${no}`);
  if (!voided) {
    if (!check.void) return { reason: `Check ${no} is not void.` };
    const why = rev ? periodProblem(rev.date, periods) : '';
    if (why) return { reason: why };
    const next = rev ? entries.map(e => (e === rev ? { ...e, void: true } : e)) : entries;
    return { entries: next, check: { ...check, void: false } };
  }
  if (check.void) return { reason: `Check ${no} is already void.` };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { reason: 'Void date must be a date (YYYY-MM-DD).' };
  if (date < check.date) return { reason: `The void date ${fmtDate(date)} is before the check date ${fmtDate(check.date)}, so nothing changed.` };
  const why = periodProblem(date, periods);
  if (why) return { reason: why };
  const done = { ...check, void: true };
  // A check that never posted has nothing to reverse, so only its flag changes.
  if (!orig) return { entries, check: done };
  for (const l of orig.lines) {
    if (!chart.some(a => a.id === l.account)) return { reason: `Account ${l.account} is missing from the chart, so nothing was voided.` };
  }
  const reversal = {
    key: `void-${no}`, date, ref: `VOID-${no}`, memo: `Void payroll check ${no}, ${check.name}`, posted: true, void: false,
    lines: orig.lines.map(l => ({ account: l.account, desc: `Void ${l.desc}`, debit: l.credit, credit: l.debit })),
  };
  if (rev) return { entries: entries.map(e => (e === rev ? { ...reversal, id: e.id } : e)), check: done };
  const id = entries.reduce((n, e) => Math.max(n, e.id), 0) + 1;
  return { entries: [...entries, { ...reversal, id }], check: done };
}

/* Written checks live in the company's records and post through the same journal
   path as every other document. The number is never reused: it is computed from the
   stored checks and the register rows, and a duplicate for the same account is refused. */
export const checkKey = (account: string, number: string): string => `check:${account}:${normCheckNo(number)}`;

export function nextCheckNumber(checks: BankCheck[], rows: BankTxn[], account: string): string {
  let top = 102;
  for (const c of checks) {
    if (c.account !== account) continue;
    const n = Number(normCheckNo(c.number));
    if (Number.isFinite(n)) top = Math.max(top, n);
  }
  for (const r of rows) {
    if (r.account && r.account !== account) continue;
    if (r.payment <= 0 || !/^\d+$/.test(r.ref)) continue;
    top = Math.max(top, Number(r.ref));
  }
  return String(top + 1);
}

export function checkNumberInUse(checks: BankCheck[], rows: BankTxn[], account: string, number: string): boolean {
  const wanted = normCheckNo(number);
  if (checks.some(c => c.account === account && normCheckNo(c.number) === wanted)) return true;
  return rows.some(r => (!r.account || r.account === account) && r.payment > 0 && normCheckNo(r.ref) === wanted);
}

export type CheckVoidOutcome = { entry: Omit<JEntry, 'id'> } | { reason: string };

/** The reversing entry for a written check. The check's own row is never edited; the
 *  reversal is a separate keyed row dated on the void date, so earlier balances stay. */
export function checkVoidEntry(check: BankCheck, original: JEntry | undefined, date: string, periods: Period[] = PERIODS, chart: Account[] = liveChart()): CheckVoidOutcome {
  if (check.void) return { reason: `Check ${check.number} is already void.` };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { reason: 'Void date must be a date (YYYY-MM-DD).' };
  if (date < check.date) return { reason: `The void date ${fmtDate(date)} is before the check date ${fmtDate(check.date)}, so nothing changed.` };
  const why = periodProblem(date, periods);
  if (why) return { reason: why };
  if (!original) return { reason: `Check ${check.number} has no posted journal entry to reverse, so nothing changed.` };
  for (const l of original.lines) {
    if (!chart.some(a => a.id === l.account)) return { reason: `Account ${l.account} is missing from the chart, so nothing was voided.` };
  }
  return { entry: {
    key: `void-check:${check.account}:${check.number}`,
    date,
    ref: `VOID-${check.number}`,
    memo: `Void check ${check.number}, ${check.payee}`,
    posted: true,
    lines: original.lines.map(l => ({ account: l.account, desc: `Void ${l.desc}`, debit: l.credit, credit: l.debit })),
  } };
}

/** One register for a cash account: posted journal cash lines, saved checks, saved
 *  deposits, then any session-only rows (the demo fixture or an unsaved adjustment).
 *  A reconciliation's cleared keys are applied here, so a tick survives reload. */
export function bankRegisterRows(input: {
  account: string; entries: JEntry[]; checks: BankCheck[]; deposits: DepositSlip[];
  session: BankTxn[]; recs: BankRec[];
}): RegisterRow[] {
  const { account, entries, checks, deposits, session, recs } = input;
  let rec: BankRec | undefined;
  for (const r of recs) if (r.account === account) rec = r;
  const cleared = new Set(rec?.cleared ?? []);
  const rows: RegisterRow[] = [];
  for (const entry of entries) {
    if (entry.void || entry.posted === false) continue;
    // A written check is listed from its stored record, not again from its journal
    // row; its void reversal is shown as the check's void mark.
    if (entry.key && (entry.key.startsWith('void-check:') || checks.some(c => checkKey(c.account, c.number) === entry.key))) continue;
    entry.lines.forEach((line, k) => {
      if (line.account !== account) return;
      const cents = toCents(line.debit) - toCents(line.credit);
      if (cents === 0) return;
      const rowKey = `je:${entry.key ?? `id-${entry.id}`}${k ? `:${k}` : ''}`;
      rows.push({
        date: entry.date, ref: entry.ref, desc: line.desc || entry.memo,
        payment: cents < 0 ? fromCents(-cents) : 0, deposit: cents > 0 ? fromCents(cents) : 0,
        cleared: cleared.has(rowKey), account, rowKey, source: 'journal', journalId: entry.id,
      });
    });
  }
  for (const c of checks) {
    if (c.account !== account) continue;
    const rowKey = checkKey(c.account, c.number);
    const desc = [c.payee, c.memo, c.description].filter(Boolean).join(' — ') || `Check ${c.number}`;
    rows.push({
      date: c.date, ref: c.number,
      desc: c.void && c.voidDate ? `${desc} — voided ${fmtDate(c.voidDate)}` : desc,
      payment: fromCents(toCents(c.amount)), deposit: 0, cleared: cleared.has(rowKey),
      account, rowKey, source: 'check', checkId: c.id || rowKey, void: c.void, payee: c.payee, gl: c.expense,
    });
  }
  // Deposit tickets are worksheets, not money: Receive Money already posted the
  // cash, so a ticket row is informational and carries no cash amount. The posted
  // journal cash lines above stay the sole money source, and every caller that
  // sums deposit minus payment stays correct without changing.
  for (const d of deposits) {
    if (d.account && d.account !== account) continue;
    const rowKey = `dep:${d.id}`;
    rows.push({
      date: d.date, ref: d.id, desc: d.memo || 'Synthetic deposit', payment: 0,
      deposit: 0, cleared: cleared.has(rowKey),
      account: d.account || account, rowKey, source: 'deposit',
    });
  }
  const listedCash = new Set(rows.filter(r => r.source === 'journal').map(r => `${r.date}|${r.ref}|${r.payment}|${r.deposit}`));
  session.forEach((r, i) => {
    if (r.account && r.account !== account) return;
    // A saved check, deposit or posted journal line is not shown twice.
    if (deposits.some(d => d.id === r.ref)) return;
    if (checks.some(c => c.account === (r.account ?? account) && normCheckNo(c.number) === normCheckNo(r.ref))) return;
    if (listedCash.has(`${r.date}|${r.ref}|${r.payment}|${r.deposit}`)) return;
    const rowKey = (r as RegisterRow).rowKey ?? `bank:${i}`;
    rows.push({ ...r, account: r.account ?? account, rowKey, source: 'session', cleared: !!r.cleared || cleared.has(rowKey) });
  });
  return rows;
}

/* Payroll owns a check's own journal row (pay-) and its void reversal (void-). Changing either
   by hand (un-posting, or editing and re-saving it in the General Journal) would move a dated
   balance, so both paths refuse with this reason and leave the entries untouched. */
export const PAYROLL_OWNED = 'Pay cheques are posted and voided from Payroll.';
export const isPayrollRow = (e: { key?: string } | undefined): boolean => !!e?.key && (e.key.startsWith('pay-') || e.key.startsWith('void-'));
/* Posted / unposted toggle for one journal row. A void row never re-posts. */
export type TogglePostOutcome = { entries: JEntry[]; reason?: string };
export function togglePosted(entries: JEntry[], id: number): TogglePostOutcome {
  const row = entries.find(e => e.id === id);
  if (!row || row.void) return { entries };
  if (isPayrollRow(row)) return { entries, reason: PAYROLL_OWNED };
  // Unposting or reposting moves a dated balance, so a closed period is refused here too.
  const why = periodProblem(row.date);
  if (why) return { entries, reason: why };
  return { entries: entries.map(e => (e.id === id ? { ...e, posted: !e.posted } : e)) };
}

/* Companies saved by the earlier repair flagged the check's own journal row void,
   which dropped it from every date. Restore that row and post the matching reversal
   dated on the check date, so every balance matches what the flagged row gave. */
export function migrateLegacyPayVoids(entries: JEntry[], checks: PayCheck[]): JEntry[] {
  let out = entries;
  for (const c of checks) {
    if (!c.void) continue;
    const no = c.checkNo ?? c.id;
    const row = out.find(e => e.key === `pay-${no}`);
    if (!row || !row.void) continue;
    out = out.map(e => (e === row ? { ...e, void: false, posted: true } : e));
    if (out.some(e => e.key === `void-${no}`)) continue;
    const id = out.reduce((n, e) => Math.max(n, e.id), 0) + 1;
    out = [...out, {
      id, key: `void-${no}`, date: c.date, ref: `VOID-${no}`, memo: `Void payroll check ${no}, ${c.name}`, posted: true, void: false,
      lines: row.lines.map(l => ({ account: l.account, desc: `Void ${l.desc}`, debit: l.credit, credit: l.debit })),
    }];
  }
  return out;
}

// Deep snapshot taken once at module load, before any screen or import mutates a
// fixture. Selecting the sample company restores exactly this state.
const SYNTHETIC = JSON.parse(JSON.stringify({
  ACCOUNTS, CUSTOMERS, VENDORS, ITEMS, EMPLOYEES, JOBS, ASSEMBLY_COMPONENTS, COST_CODES,
  JOB_PHASES, TIME_TICKETS, PERIODS, BANK_TXNS, CUSTOMER_DETAILS, VENDOR_DETAILS,
  QUOTES, SALES_ORDERS, INVOICES, RECEIPTS, PURCHASE_ORDERS, GOODS_RECEIPTS,
  SALES_TAXES, TAX_AGENCIES,
  VENDOR_BILLS, VENDOR_PAYMENTS, PAY_CHECKS, PAYROLL_TAX_ROWS, COMPANY_INFO,
  CREDIT_MEMOS, VENDOR_CREDIT_MEMOS, MEMORIZED, FIXED_ASSETS, PAYROLL_TAXES,
})) as Record<string, any>;

export function restoreSyntheticCompany(): void {
  chartEdits.clear();
  chartDeletes.clear();
  ACCOUNTS = structuredClone(SYNTHETIC.ACCOUNTS);
  CUSTOMERS = structuredClone(SYNTHETIC.CUSTOMERS);
  VENDORS = structuredClone(SYNTHETIC.VENDORS);
  ITEMS = structuredClone(SYNTHETIC.ITEMS);
  EMPLOYEES = structuredClone(SYNTHETIC.EMPLOYEES);
  JOBS = structuredClone(SYNTHETIC.JOBS);
  ASSEMBLY_COMPONENTS = structuredClone(SYNTHETIC.ASSEMBLY_COMPONENTS);
  COST_CODES = structuredClone(SYNTHETIC.COST_CODES);
  JOB_PHASES = structuredClone(SYNTHETIC.JOB_PHASES);
  TIME_TICKETS = structuredClone(SYNTHETIC.TIME_TICKETS);
  PERIODS = structuredClone(SYNTHETIC.PERIODS);
  BANK_TXNS = structuredClone(SYNTHETIC.BANK_TXNS);
  QUOTES = structuredClone(SYNTHETIC.QUOTES);
  SALES_ORDERS = structuredClone(SYNTHETIC.SALES_ORDERS);
  INVOICES = structuredClone(SYNTHETIC.INVOICES);
  RECEIPTS = structuredClone(SYNTHETIC.RECEIPTS);
  PURCHASE_ORDERS = structuredClone(SYNTHETIC.PURCHASE_ORDERS);
  GOODS_RECEIPTS = structuredClone(SYNTHETIC.GOODS_RECEIPTS);
  VENDOR_BILLS = structuredClone(SYNTHETIC.VENDOR_BILLS);
  VENDOR_PAYMENTS = structuredClone(SYNTHETIC.VENDOR_PAYMENTS);
  CREDIT_MEMOS = structuredClone(SYNTHETIC.CREDIT_MEMOS);
  VENDOR_CREDIT_MEMOS = structuredClone(SYNTHETIC.VENDOR_CREDIT_MEMOS);
  MEMORIZED = structuredClone(SYNTHETIC.MEMORIZED);
  FIXED_ASSETS = structuredClone(SYNTHETIC.FIXED_ASSETS);
  PAYROLL_TAXES = structuredClone(SYNTHETIC.PAYROLL_TAXES);
  PAY_CHECKS = structuredClone(SYNTHETIC.PAY_CHECKS);
  PAYROLL_TAX_ROWS = structuredClone(SYNTHETIC.PAYROLL_TAX_ROWS);
  SALES_TAXES = structuredClone(SYNTHETIC.SALES_TAXES);
  TAX_AGENCIES = structuredClone(SYNTHETIC.TAX_AGENCIES);
  COMPANY_INFO = structuredClone(SYNTHETIC.COMPANY_INFO);
  FISCAL_YEAR_START = '2026-01-01';
  CLOSED_THROUGH = '2026-10-31';
  FISCAL_CONFIRMED = true;
  OPENING_BALANCES = new Map();
  SEEDED = false;
  refreshPartyDetails();
}

// ---- Record references (card 258). One place says what uses a record, and one
// place renames or removes it, so a Change ID never leaves a stale ID behind.
export type RefKind = 'customer' | 'vendor' | 'item' | 'employee' | 'job' | 'po' | 'receipt';
export type RefUse = { where: string; count: number; ids?: string[] };
type MemoBody = { customer?: string; vendor?: string; rep?: string; lines?: DocLine[] };
const memoBody = (m: Memorized): MemoBody => (m.body && typeof m.body === 'object' ? m.body : {}) as MemoBody;
const usesItem = (lines: DocLine[] | undefined, id: string) => (lines ?? []).some(l => l.item === id);

/** Every place this record id is used, as the session currently holds it. An empty
 *  result means nothing refers to the record, so Delete is allowed. */
export function referencesTo(kind: RefKind, id: string, entries?: JEntry[]): RefUse[] {
  const L = <T>(key: string, fallback: T[]): T[] => sessionValue<T[]>(key, fallback);
  // The journal lives in app state; main.tsx mirrors it to the session store so a
  // screen that was handed no entries still sees a manual row that names the record.
  const journal = entries ?? sessionValue<JEntry[]>('journal.entries', []);
  const invoices = L<Invoice>('sales.invoices', INVOICES), quotes = L<Quote>('sales.quotes', QUOTES);
  const orders = L<SalesOrder>('sales.orders', SALES_ORDERS), receipts = L<Receipt>('sales.receipts', RECEIPTS);
  const credits = L<CreditMemo>('sales.credits', CREDIT_MEMOS), bills = L<VendorBill>('purchase.bills', VENDOR_BILLS);
  const pos = L<PurchaseOrder>('purchase.orders', PURCHASE_ORDERS), grs = L<GoodsReceipt>('purchase.receipts', GOODS_RECEIPTS);
  const payments = L<VendorPayment>('purchase.payments', VENDOR_PAYMENTS), vcredits = L<VendorCreditMemo>('purchase.vendorCredits', VENDOR_CREDIT_MEMOS);
  const memos = L<Memorized>('memorized', MEMORIZED), checks = L<PayCheck>('payChecks', PAY_CHECKS);
  const assets = L<FixedAsset>('fixedAssets', FIXED_ASSETS);
  const lined = [...invoices, ...quotes, ...orders, ...bills, ...pos, ...grs, ...credits, ...vcredits];
  const uses: [string, number, string[]?][] = [];
  switch (kind) {
    case 'customer':
      uses.push(['sales invoices', invoices.filter(d => d.customer === id).length], ['quotes', quotes.filter(d => d.customer === id).length],
        ['sales orders', orders.filter(d => d.customer === id).length], ['receipts', receipts.filter(d => d.customer === id).length],
        ['credit memos', credits.filter(d => d.customer === id).length], ['jobs', JOBS.filter(j => j.customer === id).length],
        ['memorized templates', memos.filter(m => memoBody(m).customer === id).length]);
      break;
    case 'vendor':
      uses.push(['vendor bills', bills.filter(d => d.vendor === id).length], ['purchase orders', pos.filter(d => d.vendor === id).length],
        ['payments', payments.filter(d => d.vendor === id).length], ['vendor credit memos', vcredits.filter(d => d.vendor === id).length],
        ['memorized templates', memos.filter(m => memoBody(m).vendor === id).length], ['sales tax agencies', TAX_AGENCIES.filter(a => a.vendor === id).length]);
      break;
    case 'item': {
      const assemblies = ITEMS.filter(i => (i.components ?? []).some(x => x.item === id)).map(i => i.id);
      const builds = sessionValue<AssemblyBuild[]>('inventory.builds', []).filter(b => b.assembly === id).map(b => b.id);
      uses.push(['documents and credit lines', lined.filter(d => usesItem(d.lines, id)).length],
        ['memorized templates', memos.filter(m => usesItem(memoBody(m).lines, id)).length],
        ['assembly bill of materials', ITEMS.filter(i => i.id === id && (i.components?.length ?? 0) > 0).length],
        ['bill of materials components', assemblies.length, assemblies],
        ['assembly builds', builds.length, builds]);
      break;
    }
    case 'employee':
      uses.push(['time tickets', TIME_TICKETS.filter(t => t.employee === id).length], ['pay checks', checks.filter(c => c.id === id).length],
        ['sales documents as rep', [...invoices, ...quotes, ...orders].filter(d => (d as { rep?: string }).rep === id).length],
        ['memorized templates', memos.filter(m => memoBody(m).rep === id).length]);
      break;
    case 'job':
      uses.push(['phases', JOB_PHASES.filter(p => p.job === id).length], ['time tickets', TIME_TICKETS.filter(t => t.job === id).length]);
      break;
    case 'po':
      uses.push(['vendor bills', bills.filter(b => b.po === id).length], ['goods receipts', grs.filter(g => g.po === id).length]);
      break;
    case 'receipt':
      break;
  }
  uses.push(['journal entries', journal.filter(e => e.ref === id).length]);
  uses.push(['fixed assets', assets.filter(a => Object.values(a).some(v => v === id)).length]);
  return uses.filter(([, n]) => n > 0).map(([where, count, ids]) => (ids ? { where, count, ids } : { where, count }));
}

/** Why an item cannot be deleted, or '' when nothing uses it. One guard for every
 *  delete path, so a component a bill needs is refused with the same reason. */
export function itemDeleteProblem(id: string): string {
  const uses = referencesTo('item', id);
  if (!uses.length) return '';
  const named = uses.map(u => {
    if (!u.ids?.length) return `${u.count} ${u.where}`;
    const shown = u.ids.slice(0, 2).join(', ');
    const more = u.ids.length > 2 ? ` and ${u.ids.length - 2} more` : '';
    if (u.where === 'bill of materials components') return `${u.ids.length === 1 ? 'assembly' : 'assemblies'} ${shown}${more} (bill of materials)`;
    if (u.where === 'assembly builds') return `${u.ids.length === 1 ? 'build' : 'builds'} ${shown}${more}`;
    return `${u.where} ${shown}${more}`;
  });
  return `${id} cannot be deleted: used by ${named.join(', ')}. Mark it Inactive instead.`;
}

/** An account value saved by a defaults dialog may be the plain id (vendor, item,
 *  GL defaults) or "id · description" (customer defaults, record pickers). */
const accountIdOf = (value?: string): string => (value ?? '').split(/\s+[·—]\s+/)[0]?.trim() ?? '';
const refsAccount = (values: (string | undefined)[], id: string): boolean =>
  values.some(value => accountIdOf(value) === id);

/** Every stored place that names an account: journal lines, memorized journal
 *  templates, defaults, fixed assets, sales tax agencies, payroll taxes, pay
 *  checks and the bank register. An empty result means Delete is allowed. */
export function chartAccountUses(id: string, entries?: JEntry[], templates?: Memorized[]): RefUse[] {
  const journal = entries ?? sessionValue<JEntry[]>('journal.entries', []);
  const memos = templates ?? sessionValue<Memorized[]>('memorized', MEMORIZED);
  const defaults = sessionValue<CompanyDefaults | undefined>('company.defaults', undefined);
  const assets = sessionValue<FixedAsset[]>('fixedAssets', FIXED_ASSETS);
  const payrollTaxes = sessionValue<PayrollTax[]>('payrollTaxes', PAYROLL_TAXES);
  const checks = sessionValue<PayCheck[]>('payChecks', PAY_CHECKS);
  const bank = sessionValue<BankTxn[]>('bank.rows', BANK_TXNS);
  const lines = journal.reduce((n, e) => n + e.lines.filter(l => l.account === id).length, 0);
  const memoLines = memos.filter(m => m.kind === 'journal').reduce((n, m) => {
    const body = memoBody(m);
    const rows = (body.lines ?? []) as unknown as { account?: string }[];
    return n + rows.filter(l => l.account === id).length;
  }, 0);
  const customerDefaults = defaults?.customers ?? {};
  const vendorDefaults = defaults?.vendors;
  const itemDefaults = defaults?.items;
  const itemClassAccounts = Object.values(itemDefaults?.gl ?? {}).flatMap(g => [g.sales, g.inventory, g.cogs]);
  const uses: [string, number][] = [
    ['journal lines', lines],
    ['memorized journal templates', memoLines],
    ['customer defaults', [customerDefaults.glSales, customerDefaults.glDiscount, customerDefaults.fcAccount].filter(v => accountIdOf(v) === id).length],
    ['vendor defaults', [vendorDefaults?.expenseAccount, vendorDefaults?.discountAccount].filter(v => accountIdOf(v) === id).length],
    ['item defaults', [...itemClassAccounts, itemDefaults?.freightAccount].filter(v => accountIdOf(v) === id).length],
    ['GL defaults', accountIdOf(defaults?.gl?.roundingAccount) === id ? 1 : 0],
    ['fixed assets', assets.filter(a => refsAccount([a.assetAccount, a.accumDepAccount, a.expenseAccount], id)).length],
    ['sales tax agencies', TAX_AGENCIES.filter(a => accountIdOf(a.account) === id).length],
    ['payroll taxes', payrollTaxes.filter(t => refsAccount([t.liabilityAccount, t.expenseAccount], id)).length],
    ['pay checks', checks.filter(c => accountIdOf(c.cash) === id || (c.taxes ?? []).some(t => refsAccount([t.liability, t.expense], id))).length],
    ['bank register', bank.filter(r => accountIdOf(r.account) === id).length],
    ['deposit tickets', savedDeposits().filter(d => accountIdOf(d.account) === id).length],
    // A nonzero balance is money on that account, not a preference.
    ['opening balances', toCents(OPENING_BALANCES.get(id) ?? 0) !== 0 ? 1 : 0],
  ];
  return uses.filter(([, n]) => n > 0).map(([where, count]) => ({ where, count }));
}

/** The value a saved account reference holds may be the plain id or "id · description";
 *  a rename keeps whatever followed the id. */
function renameAccountValue(value: string | undefined, from: string, to: string): string {
  if (!value) return '';
  const id = accountIdOf(value);
  return id === from ? `${to}${value.slice(value.indexOf(id) + id.length)}` : value;
}

/** Moves an account ID through everything chartAccountUses counts, so a Change ID
 *  never leaves journal lines, defaults, assets, tax setup, pay checks or the bank
 *  register pointing at the old number. Opening balances move with the account. */
function renameAccountReferences(from: string, to: string): void {
  const swap = (value?: string) => renameAccountValue(value, from, to);
  // Opening balances are the balance forward the Beginning Balances table shows.
  if (OPENING_BALANCES.has(from)) {
    const balance = OPENING_BALANCES.get(from) as number;
    OPENING_BALANCES = new Map(OPENING_BALANCES);
    OPENING_BALANCES.delete(from);
    OPENING_BALANCES.set(to, balance);
  }
  // The journal lives in app state, mirrored into the session store on load/save.
  const journal = sessionValue<JEntry[] | undefined>('journal.entries', undefined);
  if (journal) setSessionValue('journal.entries', journal.map(e => ({
    ...e, lines: e.lines.map(l => (l.account === from ? { ...l, account: to } : l)),
  })));
  journalAccountRename?.(from, to);
  editList('memorized', () => MEMORIZED, v => { MEMORIZED = v; }, list => list.map(m => {
    const body = memoBody(m);
    const lines = body.lines as unknown as { account?: string }[] | undefined;
    return lines?.some(l => l.account === from)
      ? { ...m, body: { ...body, lines: lines.map(l => (l.account === from ? { ...l, account: to } : l)) } as MemoBody }
      : m;
  }));
  const defaults = sessionValue<CompanyDefaults | undefined>('company.defaults', undefined);
  if (defaults) {
    const customer = defaults.customers ?? {};
    const items = defaults.items;
    const classGl = Object.fromEntries(Object.entries(items.gl ?? {}).map(([cls, g]) => [cls, {
      ...g, sales: swap(g.sales), inventory: swap(g.inventory), cogs: swap(g.cogs),
    }]));
    // 1099 settings are keyed by account ID, so the key has to move too.
    const type1099 = { ...defaults.vendors.type1099 };
    if (from in type1099) { type1099[to] = type1099[from]; delete type1099[from]; }
    setSessionValue('company.defaults', {
      ...defaults,
      customers: { ...customer, glSales: swap(customer.glSales), glDiscount: swap(customer.glDiscount), fcAccount: swap(customer.fcAccount) },
      vendors: { ...defaults.vendors, expenseAccount: swap(defaults.vendors.expenseAccount), discountAccount: swap(defaults.vendors.discountAccount), type1099 },
      items: { ...items, gl: classGl, freightAccount: swap(items.freightAccount) },
      gl: { ...defaults.gl, roundingAccount: swap(defaults.gl.roundingAccount) },
    });
  }
  editList('fixedAssets', () => FIXED_ASSETS, v => { FIXED_ASSETS = v; },
    rows => rows.map(a => ({ ...a, assetAccount: swap(a.assetAccount), accumDepAccount: swap(a.accumDepAccount), expenseAccount: swap(a.expenseAccount) })));
  TAX_AGENCIES = TAX_AGENCIES.map(a => (a.account === from ? { ...a, account: to } : a));
  editList('payrollTaxes', () => PAYROLL_TAXES, v => { PAYROLL_TAXES = v; },
    rows => rows.map(t => ({ ...t, liabilityAccount: swap(t.liabilityAccount), expenseAccount: swap(t.expenseAccount) })));
  editList('payChecks', () => PAY_CHECKS, v => { PAY_CHECKS = v; }, rows => rows.map(c => {
    const taxes = c.taxes?.map(t => ({ ...t, liability: swap(t.liability), expense: swap(t.expense) }));
    return { ...c, cash: swap(c.cash), ...(taxes ? { taxes } : {}) };
  }));
  editList('bank.rows', () => BANK_TXNS, v => { BANK_TXNS = v; },
    rows => rows.map(r => ({ ...r, account: r.account ? swap(r.account) : r.account })));
  const deposits = savedDeposits();
  if (deposits.some(d => d.account === from)) setSavedDeposits(deposits.map(d => ({ ...d, account: d.account === from ? to : d.account })));
}

// Store-backed document list: the session value when a screen has written one, otherwise the module fixture. Both are rewritten so reports and screens agree.
function editList<T>(key: string, get: () => T[], put: (v: T[]) => void, fn: (rows: T[]) => T[]): void {
  // The session copy wins once a screen has written one; the module fixture is
  // updated too so a report built from the fixture stays in step.
  const live = sessionValue<T[] | undefined>(key, undefined);
  if (live !== undefined) setSessionValue(key, fn(live));
  put(fn(get()));
}

/** Renames a record id and rewrites every reference to it in one step. The caller checks the new id is free. */
export function renameReferences(kind: RefKind, from: string, to: string): void {
  const renameDoc = <T extends { id: string }>(key: string, get: () => T[], put: (v: T[]) => void): void =>
    editList(key, get, put, rows => rows.map(r => (r.id === from ? { ...r, id: to } : r)));
  const swap = <T extends object>(rows: T[], field: keyof T): T[] =>
    rows.map(r => (r[field] === (from as unknown) ? ({ ...r, [field]: to }) as T : r));
  // Only documents that carry item lines (receipts and payments do not) are rewritten.
  const relines = <T extends { lines?: DocLine[] }>(rows: T[]): T[] =>
    rows.map(r => (r.lines ? { ...r, lines: r.lines.map(l => (l.item === from ? { ...l, item: to } : l)) } : r));
  const memo = (fn: (b: MemoBody) => MemoBody) => (list: Memorized[]): Memorized[] => list.map(m => ({ ...m, body: fn(memoBody(m)) }));
  // Each document list, with the field that names the party or item on it.
  const docs = (field: string) => (fn: (rows: any[]) => any[]) => {
    const lists: [string, () => any[], (v: any[]) => void, string[]][] = [
      ['sales.invoices', () => INVOICES, v => { INVOICES = v; }, ['customer', 'rep']],
      ['sales.quotes', () => QUOTES, v => { QUOTES = v; }, ['customer', 'rep']],
      ['sales.orders', () => SALES_ORDERS, v => { SALES_ORDERS = v; }, ['customer', 'rep']],
      ['sales.receipts', () => RECEIPTS, v => { RECEIPTS = v; }, ['customer']],
      ['sales.credits', () => CREDIT_MEMOS, v => { CREDIT_MEMOS = v; }, ['customer']],
      ['purchase.bills', () => VENDOR_BILLS, v => { VENDOR_BILLS = v; }, ['vendor']],
      ['purchase.orders', () => PURCHASE_ORDERS, v => { PURCHASE_ORDERS = v; }, ['vendor']],
      ['purchase.receipts', () => GOODS_RECEIPTS, v => { GOODS_RECEIPTS = v; }, []],
      ['purchase.payments', () => VENDOR_PAYMENTS, v => { VENDOR_PAYMENTS = v; }, ['vendor']],
      ['purchase.vendorCredits', () => VENDOR_CREDIT_MEMOS, v => { VENDOR_CREDIT_MEMOS = v; }, ['vendor']],
    ];
    for (const [key, get, put, fields] of lists) if (fields.includes(field) || field === '*') editList(key, get, put, fn);
  };
  const memos = (fn: (list: Memorized[]) => Memorized[]) => editList('memorized', () => MEMORIZED, v => { MEMORIZED = v; }, fn);
  switch (kind) {
    case 'customer':
      docs('customer')(rows => swap(rows, 'customer'));
      memos(memo(b => (b.customer === from ? { ...b, customer: to } : b)));
      JOBS = swap(JOBS, 'customer');
      CUSTOMERS = swap(CUSTOMERS, 'id');
      break;
    case 'vendor':
      docs('vendor')(rows => swap(rows, 'vendor'));
      memos(memo(b => (b.vendor === from ? { ...b, vendor: to } : b)));
      TAX_AGENCIES = swap(TAX_AGENCIES, 'vendor');
      VENDORS = swap(VENDORS, 'id');
      break;
    case 'item':
      docs('*')(rows => relines(rows));
      memos(memo(b => ({ ...b, lines: b.lines ? b.lines.map(l => (l.item === from ? { ...l, item: to } : l)) : b.lines })));
      ITEMS = swap(ITEMS, 'id').map(i => (i.components
        ? { ...i, components: i.components.map(c => (c.item === from ? { ...c, item: to } : c)) }
        : i));
      ASSEMBLY_COMPONENTS = billMap(ITEMS);
      // Recorded builds name the assembly, so they follow a Change ID too.
      {
        const buildRows = sessionValue<AssemblyBuild[]>('inventory.builds', []);
        if (buildRows.some(b => b.assembly === from)) {
          setSessionValue('inventory.builds', buildRows.map(b => (b.assembly === from ? { ...b, assembly: to } : b)));
        }
      }
      break;
    case 'employee':
      docs('rep')(rows => swap(rows, 'rep'));
      memos(memo(b => (b.rep === from ? { ...b, rep: to } : b)));
      TIME_TICKETS = swap(TIME_TICKETS, 'employee');
      // The payroll tax report reads these rows by employee ID; a stale ID hides them.
      PAYROLL_TAX_ROWS = swap(PAYROLL_TAX_ROWS, 'id');
      editList('payChecks', () => PAY_CHECKS, v => { PAY_CHECKS = v; }, rows => swap(rows, 'id'));
      EMPLOYEES = swap(EMPLOYEES, 'id');
      break;
    case 'job':
      JOB_PHASES = swap(JOB_PHASES, 'job');
      TIME_TICKETS = swap(TIME_TICKETS, 'job');
      JOBS = swap(JOBS, 'id');
      break;
    case 'po':
      // Every list goes through editList: a screen's session copy is what the save
      // snapshot writes, so updating the module array alone never reaches the server.
      renameDoc('purchase.orders', () => PURCHASE_ORDERS, v => { PURCHASE_ORDERS = v; });
      editList('purchase.bills', () => VENDOR_BILLS, v => { VENDOR_BILLS = v; }, rows => swap(rows, 'po'));
      editList('purchase.receipts', () => GOODS_RECEIPTS, v => { GOODS_RECEIPTS = v; }, rows => swap(rows, 'po'));
      journalRefRename?.(from, to);
      break;
    case 'receipt':
      renameDoc('purchase.receipts', () => GOODS_RECEIPTS, v => { GOODS_RECEIPTS = v; });
      journalRefRename?.(from, to);
      break;
  }
  refreshPartyDetails();
  notifyRecordsChanged();
}

// The journal rows live in app state, not the session store; main.tsx registers how
// to rewrite a document number there so a PO or receipt rename leaves no stale ref.
let journalRefRename: ((from: string, to: string) => void) | undefined;
export function onJournalRefRename(fn: ((from: string, to: string) => void) | undefined): void { journalRefRename = fn; }
// Journal lines also live in app state, so a chart Change ID registers how to rewrite them.
let journalAccountRename: ((from: string, to: string) => void) | undefined;
export function onJournalAccountRename(fn: ((from: string, to: string) => void) | undefined): void { journalAccountRename = fn; }

/** Removes a record. Callers must check referencesTo first: this does not rewrite other records. */
// The party screens keep their own list state; the company save reads the module arrays, so a
// record added, renamed or edited on screen must be written back here before the next autosave.
export function setItemRecords(rows: Item[]): void {
  // A screen that mounts with the company's own list is not an edit.
  if (sameRows(rows, ITEMS)) return;
  ITEMS = rows.map(i => (i.components ? { ...i, components: i.components.map(c => ({ ...c })) } : { ...i }));
  ASSEMBLY_COMPONENTS = billMap(ITEMS);
  notifyRecordsChanged();
}

// Inventory lists travel in the company's records document, like the sales and
// purchase documents. A company that never stored one reads it as empty.
export const INVENTORY_RECORD_KEYS = ['inventory.adjustments', 'inventory.builds', 'inventory.serials'] as const;
export type InventoryRecordKey = typeof INVENTORY_RECORD_KEYS[number];

export function inventoryRecords<T>(key: InventoryRecordKey): T[] {
  return sessionValue<T[]>(key, []);
}

export function setInventoryRecords<T>(key: InventoryRecordKey, rows: T[], notify = true): void {
  const changed = !sameRows(rows, sessionValue<unknown[]>(key, []));
  setSessionValue(key, rows);
  if (notify && changed) notifyRecordsChanged();
}

/** What one save carries: only lists that hold a row, so an empty company sends nothing. */
export function inventoryRecordRows(): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const key of INVENTORY_RECORD_KEYS) {
    const rows = inventoryRecords<unknown>(key);
    if (rows.length > 0) out[key] = rows;
  }
  return out;
}

/** Seed the lists from a saved company document. A missing list is empty, never stale. */
export function loadInventoryRecords(records: Record<string, unknown[]> | undefined): void {
  for (const key of INVENTORY_RECORD_KEYS) {
    const rows = records?.[key];
    setSessionValue(key, Array.isArray(rows) ? rows : []);
  }
}

export function setParties(kind: 'customer' | 'vendor', rows: Party[]): void {
  const current = kind === 'customer' ? CUSTOMERS : VENDORS;
  // Opening the list must not look like an edit when the rows already match.
  if (sameRows(rows, current)) return;
  const copy = rows.map(p => ({ ...p }));
  if (kind === 'customer') CUSTOMERS = copy; else VENDORS = copy;
  refreshPartyDetails();
  notifyRecordsChanged();
}

export function deleteRecord(kind: RefKind, id: string): void {
  const drop = <T extends { id: string }>(rows: T[]): T[] => rows.filter(r => r.id !== id);
  switch (kind) {
    case 'customer': CUSTOMERS = drop(CUSTOMERS); break;
    case 'vendor': VENDORS = drop(VENDORS); break;
    case 'item': ITEMS = drop(ITEMS); break;
    case 'employee': EMPLOYEES = drop(EMPLOYEES); break;
    case 'job': JOBS = drop(JOBS); break;
    case 'po': editList('purchase.orders', () => PURCHASE_ORDERS, v => { PURCHASE_ORDERS = v; }, drop); break;
    case 'receipt': editList('purchase.receipts', () => GOODS_RECEIPTS, v => { GOODS_RECEIPTS = v; }, drop); break;
  }
  refreshPartyDetails();
  notifyRecordsChanged();
}
