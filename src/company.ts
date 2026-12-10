import { AuthError, apiDelete, apiGet, apiPost, apiPut } from './auth';
import type { SaveStatus } from './save-queue';

export type CompanyLine = { account: string; desc: string; debit: number; credit: number };
export type CompanyEntry = { key?: string; date: string; ref: string; memo: string; posted: boolean; void?: boolean; lines: CompanyLine[] };
export type CompanyAccount = { id: string; desc: string; type?: string; typeCode?: string; inactive?: boolean; balance?: number };
export type CompanyParty = { id: string; name: string; phone?: string; balance: number; details?: Record<string, string>; flags?: Record<string, boolean>; creditLimitCents?: number };
export type CompanyEmployee = { id: string; name: string; payMethod?: string; frequency?: string; rate?: number; phone?: string; kind?: 'Employee' | 'Sales Rep' | 'Both'; commission?: number; inactive?: boolean; address?: string; taxStatus?: string; allowances?: number; dob?: string; citizenship?: string; race?: string; religion?: string; prFullCpf?: boolean; shgOverride?: string };
export type CompanyItem = { id: string; desc: string; cls?: string; price?: number; cost?: number; onHand?: number; reorder?: number; inactive?: boolean; components?: { item: string; qty: number }[] };
export type CompanyTaxAgency = { id: string; name: string; rate: number; vendor?: string; account: string; inactive?: boolean };
export type CompanySalesTax = { id: string; name: string; rate: number; freight: boolean; agencies: string[]; inactive?: boolean };
// What Maintain > Company Information edits. Stored inside the company document,
// so the name and the details are saved by the same request.
export type CompanyInfo = {
  name: string; address: string; city: string; st: string; zip: string; country: string;
  phone: string; fax: string; website: string; email: string;
  fedId: string; stateId: string; stateUnempId: string; formOfBusiness: string;
  // The company's own accounting calendar. Empty means it has not been set up yet.
  fiscalYearStart?: string; closedThrough?: string;
};
export type CompanyDocLine = { item: string; qty: number; price: number };
export type CompanyCreditMemo = {
  id: string; customer: string; date: string; creditNo: string; reason?: string;
  lines: CompanyDocLine[]; tax: number; taxCode?: string; appliedTo?: string;
};
export type CompanyVendorCreditMemo = {
  id: string; vendor: string; date: string; creditNo: string; reason?: string;
  lines: CompanyDocLine[]; appliedTo?: string;
};
// Maintain > Default Information. The dialogs edit one object per area; new
// records read these values when they open a blank form.
export type DefaultCustom = { labels: string[]; enabled: boolean[] };
export type VendorDefaults = {
  terms: string; netDays: string; discDays: string; discPct: string; creditLimit: string;
  expenseAccount: string; discountAccount: string; purchaseDiscExpense: boolean;
  ageBy: string; aging: string[]; custom: DefaultCustom; type1099: Record<string, string>;
};
export type EmployeeDefaults = { payMethod: string; payFrequency: string };
export type ItemClassDefault = { sales: string; inventory: string; cogs: string; costing: string };
export type InventoryDefaults = {
  allowDuplicateSku: boolean; allowDuplicatePart: boolean; defaultClass: string;
  includeOpenPOs: boolean; invoiceWarning: string; orderWarning: string;
  autoDropShip: boolean; autoNonDropShip: boolean;
  gl: Record<string, ItemClassDefault>; freightAccount: string;
  taxTypes: { desc: string; taxable: boolean }[]; shipMethods: string[];
  custom: DefaultCustom; priceLevels: { name: string; enabled: boolean; calc: string }[];
};
export type JobDefaults = { custom: DefaultCustom };
export type StatementDefaults = {
  printActivity: boolean; balanceAtLeast: string; invoiceDaysPastDue: string;
  negativeBalances: string; zeroBalances: string; statementType: string; printCompany: boolean;
  dunning: string[]; dunningDays: string[];
};
export type GLDefaults = { roundingAccount: string; segments: { desc: string; length: string; separator: string }[] };
export type CompanyDefaults = {
  vendors: VendorDefaults; employees: EmployeeDefaults; items: InventoryDefaults;
  jobs: JobDefaults; statements: StatementDefaults; gl: GLDefaults;
  // The Customer Defaults dialog's own fields, stored by key so a saved value is
  // never renamed or dropped. See emptyCustomerDefaults for the keys.
  customers?: Record<string, string>;
};

export type MemorizedKind = 'invoice' | 'bill' | 'journal';
export type CompanyMemorized = {
  id: string; name: string; kind: MemorizedKind;
  frequency: 'weekly' | 'monthly' | 'quarterly' | 'yearly';
  nextDate: string; lastRun?: string;
  // The saved form values, without an id or date. Narrowed by kind in the UI.
  body: unknown;
};

export type CompanyFixedAsset = {
  id: string; description: string; cls: string; dateAcquired: string;
  // A stable identity the register assigns once and never changes, so editing the ID
  // cannot move or re-post the months already depreciated in the journal.
  assetKey?: string;
  // Months whose journal history is shared with another row with the same ID; never posted for this row.
  heldMonths?: string[];
  cost: number; salvage: number; lifeMonths: number; method: 'Straight-line';
  assetAccount: string; accumDepAccount: string; expenseAccount: string;
  accumulated: number; inactive?: boolean;
  disposed?: { date: string; proceeds: number };
};

export type PayrollTaxKind = 'cpf' | 'sdl' | 'shg' | 'percent';
export type CompanyPayrollTax = {
  id: string; name: string; kind: PayrollTaxKind;
  rate: number; wageLimit: number; minAmount: number; maxAmount: number;
  paidBy: 'Employee' | 'Employer' | 'Both';
  liabilityAccount: string; expenseAccount?: string; inactive?: boolean;
};

export type CompanyPayCheckTax = { id: string; name: string; employee: number; employer: number; liability: string; expense?: string };
// A recorded pay check. Kept in the company document so the register and the
// next check number survive leaving the Payroll screen.
export type CompanyPayCheck = {
  checkNo?: string; date: string; id: string; name: string; gross: number; net: number; cash: string;
  void?: boolean; payEnd?: string; deductions?: number; taxes?: CompanyPayCheckTax[]; employerTaxes?: number;
};

export type CompanyDoc = {
  // The saved revision this document was read at; every records save sends it back.
  rev?: number;
  company: string;
  companyInfo?: CompanyInfo;
  accounts: CompanyAccount[];
  customers: CompanyParty[];
  vendors: CompanyParty[];
  employees: CompanyEmployee[];
  items: CompanyItem[];
  salesTaxes?: CompanySalesTax[];
  taxAgencies?: CompanyTaxAgency[];
  creditMemos?: CompanyCreditMemo[];
  vendorCreditMemos?: CompanyVendorCreditMemo[];
  entries: CompanyEntry[];
  balances?: string;
  defaults?: CompanyDefaults;
  memorized?: CompanyMemorized[];
  fixedAssets?: CompanyFixedAsset[];
  payrollTaxes?: CompanyPayrollTax[];
  payChecks?: CompanyPayCheck[];
  // Sales and purchase documents, one JSON list per screen key. Applied credits
  // live on the invoice or bill, so they only restore from here.
  records?: Record<string, unknown[]>;
};
export type SavedCompany = { id: string; tenantId?: string; rev?: number; name: string; updatedAt: string; accounts: number; entries: number };
export type DeletedCompany = SavedCompany & { deletedAt?: string };
// The file File > Restore writes and reads. format and version let the reader refuse
// anything that is not a Fig Tree company file before it creates a company.
export type CompanyFile = { format: 'figtree-company'; version: 1; exportedAt: string; company: CompanyDoc };
// A keyed backup row that looks like an entry this browser made without a backup
// key. It was added, not matched, so the import result lists it for review.
export type PossibleDuplicate = { date: string; ref: string; memo: string; amount: number };

export type MergeStats = {
  addedAccounts: number; addedCustomers: number; addedVendors: number; addedEmployees: number;
  addedItems: number; addedSalesTaxes: number; addedTaxAgencies: number; addedEntries: number; skippedEntries: number;
  addedCreditMemos: number; addedVendorCreditMemos: number;
  possibleDuplicates?: PossibleDuplicate[];
};

export async function listCompanies(binding: string): Promise<SavedCompany[]> {
  const result = await apiGet<{ companies?: unknown }>('/companies', binding);
  if (!Array.isArray(result.companies)) throw new Error('Saved companies could not be read.');
  return result.companies.map((row) => {
    const c = row as Partial<SavedCompany>;
    if (typeof c?.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name) throw new Error('Saved companies could not be read.');
    return {
      id: c.id, name: c.name, tenantId: typeof c.tenantId === 'string' && c.tenantId ? c.tenantId : undefined,
      updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : '',
      accounts: Number(c.accounts) || 0, entries: Number(c.entries) || 0,
    };
  });
}

export async function getCompany(binding: string, id: string): Promise<CompanyDoc> {
  const doc = await apiGet<CompanyDoc>(`/companies/${encodeURIComponent(id)}`, binding);
  if (!doc || typeof doc.company !== 'string' || !Array.isArray(doc.accounts) || !Array.isArray(doc.entries)) {
    throw new Error('That company record is incomplete and was not opened.');
  }
  return doc;
}

// Reads the stored company as a downloadable file. The server owns the stored
// document, so the download is a read and another tab's unsaved edits are not included.
export async function exportCompany(binding: string, id: string): Promise<CompanyFile> {
  const file = await apiGet<CompanyFile>(`/companies/${encodeURIComponent(id)}/export`, binding);
  if (!file || file.format !== 'figtree-company' || file.version !== 1 || !file.company || typeof file.company.company !== 'string') {
    throw new Error('The company file could not be read. Nothing was downloaded.');
  }
  return file;
}

function fileDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// The server refuses a document over this size; refuse a JSON file before reading it all.
export const COMPANY_FILE_MAX_BYTES = 32 * 1024 * 1024;
export function companyFileSizeError(size: number): string {
  return size > COMPANY_FILE_MAX_BYTES ? 'This company file is larger than 32 MiB and cannot be opened.' : '';
}

// File > Restore is always a create. Import may create or merge, so only restore is forced.
// Both the .ptb and .json readers go through this, so neither can offer a merge.
export function restoreTarget(name: string, mode: 'import' | 'restore', date = new Date()): { name: string; createOnly: boolean } {
  return mode === 'restore' ? { name: restoredCompanyName(name, date), createOnly: true } : { name, createOnly: false };
}

// A saved company download is only safe when every edit on screen has reached the server.
// The pending flag is set before the autosave debounce, so a download cannot skip a fresh edit.
export function backupReadiness(editsPending: boolean, status: SaveStatus = 'idle'): { ready: boolean; reason: string } {
  if (status === 'conflict') return { ready: false, reason: 'This company was changed elsewhere. Resolve the conflict with Retry before downloading.' };
  if (status === 'failed') return { ready: false, reason: 'Changes have not been saved. Retry saving before downloading the company file.' };
  if (editsPending || status === 'saving') return { ready: false, reason: 'Changes are still being saved. Download is available once the status says all changes are saved.' };
  return { ready: true, reason: '' };
}

// The download keeps only characters that are safe in a header and a file name.
export function companyFileName(name: string, date = new Date()): string {
  const mapped = name.replace(/[^A-Za-z0-9._ -]/g, '-');
  const safe = mapped.replace(/ /g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'company';
  return `figtree-${safe}-${fileDate(date)}.json`;
}

// A restore never overwrites: the file becomes a new company with a dated name.
export function restoredCompanyName(name: string, date = new Date()): string {
  return `${name.trim()} (restored ${fileDate(date)})`;
}

// Validates a parsed JSON value as a company file. A .ptb backup is binary and is
// handled by the .ptb reader instead; this only accepts the File > Restore format.
export function parseCompanyFile(raw: unknown): { ok: true; doc: CompanyDoc } | { ok: false; error: string } {
  const file = raw as Partial<CompanyFile> | null;
  if (!file || typeof file !== 'object' || Array.isArray(file)) return { ok: false, error: 'That file is not a Fig Tree company file.' };
  if (file.format !== 'figtree-company') return { ok: false, error: 'Not a Fig Tree company file. Choose a file downloaded with Download company file.' };
  if (file.version !== 1) return { ok: false, error: 'Unsupported company file version. Expected version 1.' };
  if (typeof file.exportedAt !== 'string') return { ok: false, error: 'The company file has no export date.' };
  const doc = file.company as Partial<CompanyDoc> | null;
  if (!doc || typeof doc !== 'object') return { ok: false, error: 'The company file has no company data.' };
  if (typeof doc.company !== 'string' || !doc.company.trim()) return { ok: false, error: 'Company name is required.' };
  const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  for (const key of ['accounts', 'customers', 'vendors', 'employees', 'items', 'entries'] as const) {
    const list = doc[key];
    if (!Array.isArray(list)) return { ok: false, error: `The company file is missing its ${key} list.` };
    for (let i = 0; i < list.length; i++) {
      if (!isRecord(list[i])) return { ok: false, error: `The ${key} list has a malformed record at row ${i + 1}.` };
    }
  }
  for (let i = 0; i < doc.entries!.length; i++) {
    const lines = (doc.entries![i] as Record<string, unknown>).lines;
    if (!Array.isArray(lines)) return { ok: false, error: `Journal entry ${i + 1} has no lines and cannot be restored.` };
    for (let j = 0; j < lines.length; j++) {
      if (!isRecord(lines[j])) return { ok: false, error: `Journal entry ${i + 1} has a malformed line at row ${j + 1}.` };
    }
  }
  for (const key of ['salesTaxes', 'taxAgencies', 'creditMemos', 'vendorCreditMemos', 'memorized', 'fixedAssets', 'payrollTaxes', 'payChecks'] as const) {
    const list = doc[key];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list)) return { ok: false, error: `The company file has a malformed ${key} list.` };
    for (let i = 0; i < list.length; i++) {
      if (!isRecord(list[i])) return { ok: false, error: `The ${key} list has a malformed record at row ${i + 1}.` };
    }
  }
  // The fiscal setup travels with the company; a bad date would break every period.
  const info = doc.companyInfo as Record<string, unknown> | undefined;
  if (info && (info.fiscalYearStart !== undefined || info.closedThrough !== undefined)) {
    const day = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (info.fiscalYearStart !== undefined && !day(info.fiscalYearStart)) return { ok: false, error: 'The company file has a malformed fiscal year start.' };
    if (info.closedThrough !== undefined && info.closedThrough !== '' && !day(info.closedThrough)) return { ok: false, error: 'The company file has a malformed closed-through date.' };
  }
  const records = doc.records;
  if (records !== undefined && records !== null) {
    if (!isRecord(records)) return { ok: false, error: 'The company file has a malformed records list.' };
    for (const [key, list] of Object.entries(records)) {
      if (!Array.isArray(list)) return { ok: false, error: `The saved ${key} records are malformed.` };
      for (let i = 0; i < list.length; i++) {
        if (!isRecord(list[i])) return { ok: false, error: `The saved ${key} records have a malformed row ${i + 1}.` };
      }
    }
  }
  return { ok: true, doc: doc as CompanyDoc };
}

// Recently deleted companies. The server only returns those from the last 30 days,
// older rows are purged by the eviction job, so this list is the restore window.
export async function listDeletedCompanies(binding: string): Promise<DeletedCompany[]> {
  const result = await apiGet<{ companies?: unknown }>('/companies/deleted', binding);
  if (!Array.isArray(result.companies)) throw new Error('Recently deleted companies could not be read.');
  return result.companies.map((row) => {
    const c = row as Partial<DeletedCompany>;
    if (typeof c?.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name) throw new Error('Recently deleted companies could not be read.');
    return {
      id: c.id, name: c.name, tenantId: typeof c.tenantId === 'string' && c.tenantId ? c.tenantId : undefined,
      updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : '',
      accounts: Number(c.accounts) || 0, entries: Number(c.entries) || 0,
      deletedAt: typeof c.deletedAt === 'string' ? c.deletedAt : undefined,
    };
  });
}

// Brings back a company deleted in the last 30 days, keeping its id and records.
export async function restoreCompany(binding: string, id: string): Promise<SavedCompany> {
  const saved = await apiPost<SavedCompany>(`/companies/${encodeURIComponent(id)}/restore`, {}, binding);
  if (typeof saved?.id !== 'string' || !saved.id) throw new Error('The company could not be restored.');
  return saved;
}

export async function createCompany(binding: string, doc: CompanyDoc, tenant?: string): Promise<SavedCompany> {
  const saved = await apiPost<SavedCompany>('/companies', tenant ? { ...doc, tenant } : doc, binding);
  if (typeof saved?.id !== 'string' || !saved.id) throw new Error('The company could not be saved.');
  return saved;
}

// Delete and restore belong to a workspace admin. The member list already says
// which role the caller has, so the dialog can refuse before sending anything.
// Unknown membership information (an older server or a fake API) is left to the server.
export function canDeleteCompany(memberships: { tenant: string; role: string }[] | undefined, tenantId: string | undefined): boolean {
  if (!tenantId || !memberships || memberships.length === 0) return true;
  const own = memberships.find(m => m.tenant === tenantId);
  return own?.role === 'admin';
}

export async function mergeCompany(binding: string, id: string, doc: CompanyDoc): Promise<{ company: CompanyDoc; stats: MergeStats }> {
  const result = await apiPost<{ company?: CompanyDoc; stats?: MergeStats }>(`/companies/${encodeURIComponent(id)}/import`, doc, binding);
  if (!result?.company || !result.stats) throw new Error('The import could not be merged.');
  return { company: result.company, stats: result.stats };
}

// A save or import over the server's 32 MiB limit comes back as 413. The shared
// helper words every refusal as a sign-in problem, so the caller needs this.
export const TOO_LARGE_MESSAGE = 'This company is too large to save. Try removing old entries or contact support.';
export function tooLargeMessage(err: unknown): string {
  return err instanceof AuthError && err.status === 413 ? TOO_LARGE_MESSAGE : '';
}

// A journal validation refusal is a permanent 400 naming the entry, date or amount
// that is wrong, and a closed period is a permanent 422 with the same plain
// sentence periodProblem shows. A membership or workspace refusal (403
// admin_required or forbidden, 400 bad_tenant) is just as final: retrying the same
// screen with the same account can never succeed. Retrying the save stops and the
// edits stay, with the plain sentence the shared helper gives the code.
export function saveRefusal(err: unknown): { status: 'failed'; message: string; retry: false } | null {
  if (!(err instanceof AuthError)) return null;
  const permanent = (err.status === 400 && (err.code.startsWith('entry_') || err.code === 'bad_tenant'))
    || (err.status === 422 && err.code === 'period_closed')
    || (err.status === 403 && (err.code === 'admin_required' || err.code === 'forbidden'));
  return permanent ? { status: 'failed', message: err.message, retry: false } : null;
}

export type EntryPatch = { upsert: CompanyEntry[]; delete: string[] };

// Autosave of what the screens edit: staff, taxes, credits, journal and documents.
// Sections left out are kept as stored; a save that carries no chart keeps the stored one.
export type RecordsEdit = {
  // The revision the browser loaded. The server refuses a save from an older one.
  rev?: number;
  // The company's fiscal setup. Omitted until the user confirms it, so an old
  // company is not silently locked or given a fiscal year it never chose.
  periods?: { fiscalYearStart: string; closedThrough: string };
  accounts?: CompanyAccount[];
  employees?: CompanyEmployee[]; salesTaxes?: CompanySalesTax[]; taxAgencies?: CompanyTaxAgency[];
  creditMemos?: CompanyCreditMemo[]; vendorCreditMemos?: CompanyVendorCreditMemo[];
  entries?: CompanyEntry[];
  // A journal edit that only touches keyed entries travels as an upsert/delete
  // patch. It is mutually exclusive with entries; the server refuses both at once.
  entryPatch?: EntryPatch;
  records?: Record<string, unknown[]>; defaults?: CompanyDefaults; memorized?: CompanyMemorized[]; fixedAssets?: CompanyFixedAsset[]; payrollTaxes?: CompanyPayrollTax[]; payChecks?: CompanyPayCheck[];
  customers?: CompanyParty[]; vendors?: CompanyParty[]; items?: CompanyItem[];
};
// A save whose only content is the revision it was built from. A screen that
// merely displayed data produces one; sending it would bump the company revision
// with no edit, so every save path skips it instead.
const EDIT_SECTIONS = ['periods', 'accounts', 'employees', 'salesTaxes', 'taxAgencies', 'creditMemos', 'vendorCreditMemos', 'entries', 'entryPatch', 'records', 'defaults', 'memorized', 'fixedAssets', 'payrollTaxes', 'payChecks', 'customers', 'vendors', 'items'] as const;
export function recordsEditIsEmpty(edit: RecordsEdit): boolean {
  return EDIT_SECTIONS.every(key => (edit as Record<string, unknown>)[key] === undefined);
}
export async function saveRecords(binding: string, id: string, edit: RecordsEdit, keepalive = false): Promise<SavedCompany> {
  const saved = await apiPut<SavedCompany>(`/companies/${encodeURIComponent(id)}/records`, edit, binding, keepalive);
  if (typeof saved?.id !== 'string' || !saved.id) throw new Error('The changes could not be saved.');
  return saved;
}

// Saves the company name and Company Information. The server keeps every other
// part of the company as it is: this editor never loaded them.
export async function updateCompany(binding: string, id: string, edit: { company: string; companyInfo: CompanyInfo }): Promise<SavedCompany> {
  const saved = await apiPut<SavedCompany>(`/companies/${encodeURIComponent(id)}`, edit, binding);
  if (typeof saved?.id !== 'string' || !saved.id) throw new Error('The company details could not be saved.');
  return saved;
}

// Moves one saved company and its document to Recently Deleted. The server answers
// 404 for a company that is not the caller's or was already deleted, which surfaces as an error.
export async function deleteCompany(binding: string, id: string): Promise<void> {
  let result: { deleted?: unknown };
  try {
    result = await apiDelete<{ deleted?: unknown }>(`/companies/${encodeURIComponent(id)}?confirm=${DELETE_WORD}`, binding);
  } catch (err) {
    // The shared helper words every refusal as a sign-in problem; say what happened to this company.
    if (err instanceof AuthError && err.code === 'admin_required') throw new Error(err.message);
    if (err instanceof AuthError && err.status === 404) throw new Error('That company was already deleted or is not in this account. Nothing was deleted.');
    if (err instanceof AuthError && (err.status === 403 || err.status === 401)) throw new Error('The delete was refused because the session changed. Nothing was deleted; recheck the session and try again.');
    throw err;
  }
  if (result?.deleted !== true) throw new Error('The company could not be deleted.');
}

// The exact sentence the delete confirmation shows. The counts come from the saved summary.
// One word, sent in the query so the request itself carries the confirmation.
export const DELETE_WORD = 'DELETE';
export function deleteWarning(c: SavedCompany): string {
  return `This moves ${c.name} and all its entries (${c.accounts} accounts, ${c.entries} entries) to Recently Deleted. You can restore it for 30 days, after which it is permanently deleted. Type ${DELETE_WORD} to confirm.`;
}
