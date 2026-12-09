import { AuthError, apiDelete, apiGet, apiPost, apiPut } from './auth';

export type CompanyLine = { account: string; desc: string; debit: number; credit: number };
export type CompanyEntry = { key?: string; date: string; ref: string; memo: string; posted: boolean; void?: boolean; lines: CompanyLine[] };
export type CompanyAccount = { id: string; desc: string; type?: string; typeCode?: string; balance?: number };
export type CompanyParty = { id: string; name: string; phone?: string; balance: number };
export type CompanyEmployee = { id: string; name: string; payMethod?: string; frequency?: string; rate?: number; phone?: string; kind?: 'Employee' | 'Sales Rep' | 'Both'; commission?: number; inactive?: boolean; address?: string; taxStatus?: string; allowances?: number; dob?: string; citizenship?: string; race?: string; religion?: string; prFullCpf?: boolean; shgOverride?: string };
export type CompanyItem = { id: string; desc: string; cls?: string; price?: number; cost?: number; onHand?: number; reorder?: number; inactive?: boolean };
export type CompanyTaxAgency = { id: string; name: string; rate: number; vendor?: string; account: string; inactive?: boolean };
export type CompanySalesTax = { id: string; name: string; rate: number; freight: boolean; agencies: string[]; inactive?: boolean };
// What Maintain > Company Information edits. Stored inside the company document,
// so the name and the details are saved by the same request.
export type CompanyInfo = {
  name: string; address: string; city: string; st: string; zip: string; country: string;
  phone: string; fax: string; website: string; email: string;
  fedId: string; stateId: string; stateUnempId: string; formOfBusiness: string;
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
export type SavedCompany = { id: string; rev?: number; name: string; updatedAt: string; accounts: number; entries: number };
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
      id: c.id, name: c.name,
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

export async function createCompany(binding: string, doc: CompanyDoc): Promise<SavedCompany> {
  const saved = await apiPost<SavedCompany>('/companies', doc, binding);
  if (typeof saved?.id !== 'string' || !saved.id) throw new Error('The company could not be saved.');
  return saved;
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

// Autosave of what the screens edit: staff, taxes, credits, journal and documents.
// Sections left out are kept as stored; a save that carries no chart keeps the stored one.
export type RecordsEdit = {
  // The revision the browser loaded. The server refuses a save from an older one.
  rev?: number;
  accounts?: CompanyAccount[];
  employees?: CompanyEmployee[]; salesTaxes?: CompanySalesTax[]; taxAgencies?: CompanyTaxAgency[];
  creditMemos?: CompanyCreditMemo[]; vendorCreditMemos?: CompanyVendorCreditMemo[];
  entries?: CompanyEntry[]; records?: Record<string, unknown[]>; defaults?: CompanyDefaults; memorized?: CompanyMemorized[]; fixedAssets?: CompanyFixedAsset[]; payrollTaxes?: CompanyPayrollTax[]; payChecks?: CompanyPayCheck[];
  customers?: CompanyParty[]; vendors?: CompanyParty[]; items?: CompanyItem[];
};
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

// Permanently deletes one saved company and its document. The server answers 404 for
// a company that is not the caller's or was already deleted, which surfaces as an error.
export async function deleteCompany(binding: string, id: string): Promise<void> {
  let result: { deleted?: unknown };
  try {
    result = await apiDelete<{ deleted?: unknown }>(`/companies/${encodeURIComponent(id)}?confirm=${DELETE_WORD}`, binding);
  } catch (err) {
    // The shared helper words every refusal as a sign-in problem; say what happened to this company.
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
  return `This permanently deletes ${c.name} and all its entries (${c.accounts} accounts, ${c.entries} entries). Type ${DELETE_WORD} to confirm.`;
}
