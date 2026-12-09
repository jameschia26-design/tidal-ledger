// Card 273: merge what this browser edited with what the server stored, without
// letting one side silently overwrite the other. Pure data in, pure data out.
import type { CompanyDoc, RecordsEdit } from './company';

export type MergeConflict = {
  section: string;
  id: string;
  field?: string;
  reason: 'edited-both' | 'deleted-both' | 'duplicate-id' | 'unkeyed-ambiguous';
};

export type MergeResult = { ok: true; edit: RecordsEdit } | { ok: false; conflicts: MergeConflict[] };

// The record-document keys buildEdit sends in RecordsEdit.records. The lists that
// travel as their own document sections (credits, memorized, assets, payroll) are
// not repeated here; missing records keys mean "not sent", never "deleted".
export const RECORD_KEYS = [
  'sales.quotes', 'sales.orders', 'sales.invoices', 'sales.receipts',
  'purchase.orders', 'purchase.receipts', 'purchase.bills', 'purchase.payments',
] as const;

const KEYED_SECTIONS = new Set([
  'accounts', 'customers', 'vendors', 'employees', 'items', 'salesTaxes', 'taxAgencies',
  'creditMemos', 'vendorCreditMemos', 'memorized', 'fixedAssets', 'payrollTaxes',
]);

const EDIT_KEYS = [
  'accounts', 'employees', 'salesTaxes', 'taxAgencies', 'creditMemos', 'vendorCreditMemos',
  'entries', 'records', 'defaults', 'memorized', 'fixedAssets', 'payrollTaxes', 'payChecks',
  'customers', 'vendors', 'items',
] as const;

type Plain = Record<string, unknown>;

function isPlainObject(value: unknown): value is Plain {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function definedKeys(value: Plain): string[] {
  return Object.keys(value).filter(key => value[key] !== undefined);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${definedKeys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  if (typeof value === 'number' && Number.isNaN(value)) return '"@NaN"';
  return JSON.stringify(value) ?? 'null';
}

// Structural equality: object key order is irrelevant, array order is not.
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ak = definedKeys(a);
    const bk = definedKeys(b);
    if (ak.length !== bk.length) return false;
    return ak.every(key => Object.prototype.hasOwnProperty.call(b, key) && b[key] !== undefined && deepEqual(a[key], b[key]));
  }
  return false;
}

function hasValue(record: Plain, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined;
}

function addConflict(conflicts: MergeConflict[], section: string, id: string, reason: MergeConflict['reason'], field?: string): void {
  conflicts.push(field === undefined ? { section, id, reason } : { section, id, field, reason });
}

function idOf(record: unknown): string | undefined {
  if (!isPlainObject(record)) return undefined;
  const id = record.id;
  if (typeof id === 'string') return id === '' ? undefined : id;
  if (typeof id === 'number' && Number.isFinite(id)) return String(id);
  return undefined;
}

// mergeValue walks one value with a common ancestor. Objects recurse per key; arrays
// and different scalars are atomic, so two edits of the same array conflict.
function mergeValue(
  base: unknown,
  local: unknown,
  remote: unknown,
  section: string,
  id: string,
  conflicts: MergeConflict[],
  field?: string,
): unknown {
  if (deepEqual(local, remote)) return local;
  if (deepEqual(local, base)) return remote;
  if (deepEqual(remote, base)) return local;
  // A pay check is the same check when its number differs only by leading zeros.
  // Its identity key already matched, so keep the local spelling instead of conflicting.
  if (section === 'payChecks' && field === 'checkNo') return local === undefined ? remote : local;
  const present = [base, local, remote].filter(value => value !== undefined);
  if (present.length > 0 && present.every(isPlainObject)) {
    const b = isPlainObject(base) ? base : {};
    const l = isPlainObject(local) ? local : {};
    const r = isPlainObject(remote) ? remote : {};
    const out: Plain = {};
    const keys = new Set([...definedKeys(b), ...definedKeys(l), ...definedKeys(r)]);
    for (const key of keys) {
      const value = mergeValue(b[key], l[key], r[key], section, id, conflicts, field === undefined ? key : `${field}.${key}`);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  addConflict(conflicts, section, id, 'edited-both', field);
  return undefined;
}

type Indexed = { map: Map<string, unknown>; order: string[] };

function indexList(
  list: unknown[],
  section: string,
  keyOf: (record: unknown) => string | undefined,
  conflicts: MergeConflict[],
): Indexed {
  const map = new Map<string, unknown>();
  const order: string[] = [];
  for (const record of list) {
    const key = keyOf(record);
    if (key === undefined) {
      addConflict(conflicts, section, idOf(record) ?? '', 'unkeyed-ambiguous');
      continue;
    }
    if (map.has(key)) {
      addConflict(conflicts, section, idOf(record) ?? key, 'duplicate-id');
      continue;
    }
    map.set(key, record);
    order.push(key);
  }
  return { map, order };
}

// Merges two indexes keyed by the same identity. Remote order wins; local-only
// additions are appended in local order.
function mergeIndexed(section: string, base: Indexed, local: Indexed, remote: Indexed, conflicts: MergeConflict[]): unknown[] {
  const out: unknown[] = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const inBase = base.map.has(id);
    const inLocal = local.map.has(id);
    const inRemote = remote.map.has(id);

    if (inLocal && inRemote) {
      const merged = mergeValue(base.map.get(id), local.map.get(id), remote.map.get(id), section, id, conflicts);
      if (merged !== undefined) out.push(merged);
      return;
    }
    if (inLocal) {
      if (inBase) {
        if (!deepEqual(local.map.get(id), base.map.get(id))) addConflict(conflicts, section, id, 'edited-both');
      } else {
        out.push(local.map.get(id));
      }
      return;
    }
    if (inRemote) {
      if (inBase) {
        if (!deepEqual(remote.map.get(id), base.map.get(id))) addConflict(conflicts, section, id, 'edited-both');
      } else {
        out.push(remote.map.get(id));
      }
    }
  };
  for (const id of remote.order) add(id);
  for (const id of local.order) add(id);
  return out;
}

function mergeKeyedList(
  section: string,
  base: unknown,
  local: unknown,
  remote: unknown,
  keyOf: (record: unknown) => string | undefined,
  conflicts: MergeConflict[],
): unknown[] | undefined {
  const asList = (value: unknown): unknown[] | undefined => (value === undefined ? [] : Array.isArray(value) ? value : undefined);
  const b = asList(base);
  const l = asList(local);
  const r = asList(remote);
  if (!b || !l || !r) {
    addConflict(conflicts, section, '', 'edited-both');
    return undefined;
  }
  return mergeIndexed(
    section,
    indexList(b, section, keyOf, conflicts),
    indexList(l, section, keyOf, conflicts),
    indexList(r, section, keyOf, conflicts),
    conflicts,
  );
}

function counts(list: unknown[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const value of list) {
    const key = canonical(value);
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

// Unkeyed rows have no identity. Additions auto-merge because they only append;
// once a side removes or replaces a base row the two sides cannot be told apart.
function mergeUnkeyedList(section: string, base: unknown[], local: unknown[], remote: unknown[], conflicts: MergeConflict[]): unknown[] | undefined {
  if (deepEqual(local, remote)) return local;
  if (deepEqual(local, base)) return remote;
  if (deepEqual(remote, base)) return local;

  const b = counts(base);
  const l = counts(local);
  const r = counts(remote);
  for (const [key, count] of b) {
    if ((l.get(key) ?? 0) < count || (r.get(key) ?? 0) < count) {
      addConflict(conflicts, section, '', 'unkeyed-ambiguous');
      return undefined;
    }
  }

  const out = [...remote];
  const have = counts(out);
  for (const value of local) {
    const key = canonical(value);
    const wanted = Math.max(r.get(key) ?? 0, l.get(key) ?? 0);
    if ((have.get(key) ?? 0) < wanted) {
      out.push(value);
      have.set(key, (have.get(key) ?? 0) + 1);
    }
  }
  return out;
}

function splitEntries(list: unknown[]): { keyed: unknown[]; unkeyed: unknown[] } {
  const keyed: unknown[] = [];
  const unkeyed: unknown[] = [];
  for (const entry of list) {
    const key = entryKey(entry);
    if (key === undefined) unkeyed.push(entry);
    else keyed.push(entry);
  }
  return { keyed, unkeyed };
}

function entryKey(entry: unknown): string | undefined {
  if (!isPlainObject(entry)) return undefined;
  return typeof entry.key === 'string' && entry.key !== '' ? entry.key : undefined;
}

function mergeEntries(base: unknown, local: unknown, remote: unknown, conflicts: MergeConflict[]): unknown[] | undefined {
  const asList = (value: unknown): unknown[] | undefined => (value === undefined ? [] : Array.isArray(value) ? value : undefined);
  const b = asList(base);
  const l = asList(local);
  const r = asList(remote);
  if (!b || !l || !r) {
    addConflict(conflicts, 'entries', '', 'edited-both');
    return undefined;
  }
  const bs = splitEntries(b);
  const ls = splitEntries(l);
  const rs = splitEntries(r);

  const keyed = mergeIndexed(
    'entries',
    indexList(bs.keyed, 'entries', entryKey, conflicts),
    indexList(ls.keyed, 'entries', entryKey, conflicts),
    indexList(rs.keyed, 'entries', entryKey, conflicts),
    conflicts,
  );
  const unkeyed = mergeUnkeyedList('entries', bs.unkeyed, ls.unkeyed, rs.unkeyed, conflicts) ?? [];

  // Keep the remote journal order, then append local-only rows in local order.
  const out: unknown[] = [];
  const emittedKeys = new Set<string>();
  const keyedByKey = new Map<string, unknown>();
  for (const value of keyed) {
    const key = entryKey(value);
    if (key !== undefined && !keyedByKey.has(key)) keyedByKey.set(key, value);
  }
  const unkeyedPool = [...unkeyed];
  const takeUnkeyed = (value: unknown): boolean => {
    const key = canonical(value);
    const index = unkeyedPool.findIndex(candidate => canonical(candidate) === key);
    if (index < 0) return false;
    out.push(unkeyedPool[index]);
    unkeyedPool.splice(index, 1);
    return true;
  };
  const pushKeyed = (key: string): void => {
    const value = keyedByKey.get(key);
    if (value === undefined) return;
    out.push(value);
    emittedKeys.add(key);
  };
  for (const entry of rs.unkeyed) takeUnkeyed(entry);
  for (const entry of rs.keyed) {
    const key = entryKey(entry);
    if (key !== undefined && !emittedKeys.has(key)) pushKeyed(key);
  }
  for (const entry of ls.unkeyed) takeUnkeyed(entry);
  for (const entry of ls.keyed) {
    const key = entryKey(entry);
    if (key !== undefined && !emittedKeys.has(key)) pushKeyed(key);
  }
  for (const value of unkeyedPool) out.push(value);
  for (const [key, value] of keyedByKey) if (!emittedKeys.has(key)) out.push(value);
  return out;
}

function mergeRecords(base: unknown, local: unknown, remote: unknown, conflicts: MergeConflict[]): Plain | undefined {
  const isSection = (value: unknown): value is Plain => value === undefined || isPlainObject(value);
  if (!isSection(base) || !isSection(local) || !isSection(remote)) {
    addConflict(conflicts, 'records', '', 'edited-both');
    return undefined;
  }
  const b = base ?? {};
  const l = local ?? {};
  const r = remote ?? {};
  const out: Plain = {};
  const keys = new Set([...definedKeys(b), ...definedKeys(l), ...definedKeys(r)]);
  for (const key of keys) {
    const inBase = hasValue(b, key);
    const inLocal = hasValue(l, key);
    const inRemote = hasValue(r, key);
    if (!inBase && !inLocal && !inRemote) continue;
    const bv = inBase ? b[key] : undefined;
    const lv = inLocal ? l[key] : bv;
    const rv = inRemote ? r[key] : bv;
    const merged = mergeKeyedList(`records.${key}`, bv, lv, rv, idOf, conflicts);
    if (merged !== undefined) out[key] = merged;
  }
  return out;
}

function payCheckKey(record: unknown): string | undefined {
  if (!isPlainObject(record)) return undefined;
  const num = String(record.checkNo ?? '').trim().toUpperCase().replace(/^0+/, '');
  return `${num}|${String(record.date ?? '')}|${String(record.id ?? '')}|${String(record.gross ?? '')}|${String(record.net ?? '')}`;
}

function mergeSection(section: string, base: unknown, local: unknown, remote: unknown, conflicts: MergeConflict[]): unknown {
  if (section === 'entries') return mergeEntries(base, local, remote, conflicts);
  if (section === 'records') return mergeRecords(base, local, remote, conflicts);
  if (section === 'payChecks') return mergeKeyedList('payChecks', base, local, remote, payCheckKey, conflicts);
  if (KEYED_SECTIONS.has(section)) return mergeKeyedList(section, base, local, remote, idOf, conflicts);
  return mergeValue(base, local, remote, section, section, conflicts);
}

export function mergeCompanyEdit(base: RecordsEdit | null | undefined, local: RecordsEdit, remote: RecordsEdit): MergeResult {
  const conflicts: MergeConflict[] = [];
  const b = (base ?? {}) as Plain;
  const l = local as Plain;
  const r = remote as Plain;
  const out: Plain = {};
  for (const key of EDIT_KEYS) {
    const inBase = hasValue(b, key);
    const inLocal = hasValue(l, key);
    const inRemote = hasValue(r, key);
    if (!inBase && !inLocal && !inRemote) continue;
    const bv = inBase ? b[key] : undefined;
    const lv = inLocal ? l[key] : bv;
    const rv = inRemote ? r[key] : bv;
    const merged = mergeSection(key, bv, lv, rv, conflicts);
    if (merged !== undefined) out[key] = merged;
  }
  if (conflicts.length > 0) return { ok: false, conflicts };
  return { ok: true, edit: out as RecordsEdit };
}

// The document shape buildEdit sends. Optional sections become empty lists so a
// company that never stored them still compares as "present and unchanged".
export function docToEdit(doc: CompanyDoc): RecordsEdit {
  return {
    rev: doc.rev,
    accounts: doc.accounts.map(a => ({ id: a.id, desc: a.desc, type: a.type, typeCode: a.typeCode })),
    employees: doc.employees.map(e => ({
      id: e.id, name: e.name, payMethod: e.payMethod, frequency: e.frequency, rate: e.rate,
      phone: e.phone, kind: e.kind, commission: e.commission, inactive: e.inactive, address: e.address,
      taxStatus: e.taxStatus, allowances: e.allowances, dob: e.dob, citizenship: e.citizenship,
      race: e.race, religion: e.religion, prFullCpf: e.prFullCpf, shgOverride: e.shgOverride,
    })),
    salesTaxes: (doc.salesTaxes ?? []).map(t => ({ ...t, agencies: [...t.agencies] })),
    taxAgencies: (doc.taxAgencies ?? []).map(a => ({ ...a })),
    creditMemos: doc.creditMemos ?? [],
    vendorCreditMemos: doc.vendorCreditMemos ?? [],
    entries: doc.entries.map(e => ({ key: e.key, date: e.date, ref: e.ref, memo: e.memo, posted: e.posted, void: e.void, lines: e.lines })),
    records: doc.records ?? {},
    defaults: doc.defaults,
    memorized: doc.memorized ?? [],
    fixedAssets: doc.fixedAssets ?? [],
    payrollTaxes: doc.payrollTaxes ?? [],
    payChecks: doc.payChecks ?? [],
    customers: doc.customers.map(p => ({ id: p.id, name: p.name, phone: p.phone, balance: p.balance })),
    vendors: doc.vendors.map(p => ({ id: p.id, name: p.name, phone: p.phone, balance: p.balance })),
    items: doc.items.map(i => ({ id: i.id, desc: i.desc, cls: i.cls, price: i.price, cost: i.cost, onHand: i.onHand, reorder: i.reorder, inactive: i.inactive })),
  };
}
