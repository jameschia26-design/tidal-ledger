// Card 273: merge what this browser edited with what the server stored, without
// letting one side silently overwrite the other. Pure data in, pure data out.
import type { CompanyDoc, CompanyEntry, EntryPatch, RecordsEdit } from './company';
import { emptyDefaults } from './defaults';

export type MergeConflict = {
  section: string;
  id: string;
  field?: string;
  reason: 'edited-both' | 'deleted-both' | 'duplicate-id' | 'unkeyed-ambiguous';
};

export type MergeResult = { ok: true; edit: RecordsEdit; notices?: string[] } | { ok: false; conflicts: MergeConflict[] };

// The record-document keys buildEdit sends in RecordsEdit.records. The lists that
// travel as their own document sections (credits, memorized, assets, payroll) are
// not repeated here; missing records keys mean "not sent", never "deleted".
export const RECORD_KEYS = [
  'sales.quotes', 'sales.orders', 'sales.invoices', 'sales.receipts',
  'purchase.orders', 'purchase.receipts', 'purchase.bills', 'purchase.payments',
  'bank.deposits', 'bank.checks', 'bank.reconciliations',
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

// A section the screen carries only in its empty form is not an edit when the
// saved document has none. Without this, Retry sends an empty defaults object or
// empty list the server never stored, just because the editor always fills them.
function isAbsentShape(section: string, value: unknown): boolean {
  if (value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (section === 'defaults') return deepEqual(value, emptyDefaults());
  if (isPlainObject(value)) return definedKeys(value).length === 0;
  return false;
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
    // Remote absence is filled from the baseline so a real local edit still wins.
    // But an empty filler unchanged from that baseline is not an edit: sending it
    // would create a defaults object or list the server never had.
    if (!inRemote && (!inBase || deepEqual(l[key], b[key])) && isAbsentShape(key, l[key])) continue;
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

// A build this screen added with the same id and content the server already holds
// is one entry, not two. Name it so the merge can say so instead of folding silently.
function foldedBuildNotices(base: unknown, local: unknown, remote: unknown): string[] {
  const builds = (value: unknown): unknown[] => {
    if (!isPlainObject(value)) return [];
    const records = value.records;
    if (!isPlainObject(records)) return [];
    const rows = records['inventory.builds'];
    return Array.isArray(rows) ? rows : [];
  };
  const inBase = new Set(builds(base).map(idOf));
  const remoteById = new Map(builds(remote).map(row => [idOf(row), row]));
  const ids = builds(local).flatMap(row => {
    const id = idOf(row);
    if (id === undefined || inBase.has(id)) return [];
    const other = remoteById.get(id);
    return other !== undefined && deepEqual(row, other) ? [id] : [];
  });
  return [...new Set(ids)];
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
    // Remote absence is filled from the baseline so a real local edit still wins.
    // But an empty filler unchanged from that baseline is not an edit: sending it
    // would create a defaults object or list the server never had.
    if (!inRemote && (!inBase || deepEqual(l[key], b[key])) && isAbsentShape(key, l[key])) continue;
    const bv = inBase ? b[key] : undefined;
    const lv = inLocal ? l[key] : bv;
    const rv = inRemote ? r[key] : bv;
    const merged = mergeSection(key, bv, lv, rv, conflicts);
    if (merged !== undefined) out[key] = merged;
  }
  if (conflicts.length > 0) return { ok: false, conflicts };
  const notices = foldedBuildNotices(b, l, r);
  return notices.length ? { ok: true, edit: out as RecordsEdit, notices } : { ok: true, edit: out as RecordsEdit };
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
    customers: doc.customers.map(p => ({ id: p.id, name: p.name, phone: p.phone, balance: p.balance, details: p.details, flags: p.flags, creditLimitCents: p.creditLimitCents })),
    vendors: doc.vendors.map(p => ({ id: p.id, name: p.name, phone: p.phone, balance: p.balance, details: p.details, flags: p.flags, creditLimitCents: p.creditLimitCents })),
    items: doc.items.map(i => ({ id: i.id, desc: i.desc, cls: i.cls, price: i.price, cost: i.cost, onHand: i.onHand, reorder: i.reorder, inactive: i.inactive, ...(i.components?.length ? { components: i.components.map(c => ({ item: c.item, qty: c.qty })) } : {}) })),
  };
}

// Card 274: an autosave sends only the sections that differ from the last saved
// document. Sending everything is what made a one-character edit upload the whole
// company; sending less is only safe if the missing sections are known unchanged.
const DIFF_KEYS = [...EDIT_KEYS, 'periods'] as const;

function patchEntries(base: unknown, patch: EntryPatch): unknown[] {
  const remove = new Set(patch.delete.filter(key => typeof key === 'string' && key !== ''));
  const out: unknown[] = [];
  const index = new Map<string, number>();
  for (const entry of Array.isArray(base) ? base : []) {
    const key = entryKey(entry);
    if (key !== undefined && remove.has(key)) continue;
    if (key !== undefined) index.set(key, out.length);
    out.push(entry);
  }
  for (const entry of patch.upsert) {
    const key = entryKey(entry);
    const at = key === undefined ? undefined : index.get(key);
    if (at === undefined) {
      if (key !== undefined) index.set(key, out.length);
      out.push(entry);
    } else {
      out[at] = entry;
    }
  }
  return out;
}

// A keyed patch is worth sending only when applying it reproduces the screen's
// journal exactly. Unkeyed rows, duplicates and reordering cannot be expressed,
// so the caller sends the whole list instead.
function entryPatchFor(base: unknown, local: unknown[]): EntryPatch | null {
  const baseList = Array.isArray(base) ? base : [];
  const baseByKey = new Map<string, unknown>();
  for (const entry of baseList) {
    const key = entryKey(entry);
    if (key !== undefined && !baseByKey.has(key)) baseByKey.set(key, entry);
  }
  const upsert: CompanyEntry[] = [];
  const present = new Set<string>();
  for (const entry of local) {
    const key = entryKey(entry);
    if (key === undefined) continue;
    present.add(key);
    if (!baseByKey.has(key) || !deepEqual(baseByKey.get(key), entry)) upsert.push(entry as CompanyEntry);
  }
  const remove: string[] = [];
  for (const key of baseByKey.keys()) if (!present.has(key)) remove.push(key);
  if (upsert.length === 0 && remove.length === 0) return null;
  const patch: EntryPatch = { upsert, delete: remove };
  return deepEqual(patchEntries(baseList, patch), local) ? patch : null;
}

// What to PUT for the state the screen shows now. Sections equal to the baseline
// are left out, so the server keeps its stored copy; records lists are compared
// per key. With no baseline the whole edit travels, which is the old behaviour.
export function diffEdit(base: RecordsEdit | null | undefined, local: RecordsEdit): RecordsEdit {
  const l = local as Plain;
  const b = isPlainObject(base) ? (base as Plain) : undefined;
  if (!b) return local;
  const out: Plain = { rev: l.rev };
  for (const key of DIFF_KEYS) {
    if (key === 'records' || !hasValue(l, key)) continue;
    if (key === 'entries') {
      // Only a baseline that already holds a journal can be patched against.
      const patch = hasValue(b, key) && Array.isArray(b.entries) ? entryPatchFor(b.entries, l.entries as unknown[]) : null;
      if (patch) { out.entryPatch = patch; continue; }
    }
    // The saved copy has no such section and this screen holds only its empty
    // filler (a retry baseline can be built this way): that is not a change.
    if (!hasValue(b, key) && isAbsentShape(key, l[key])) continue;
    if (!hasValue(b, key) || !deepEqual(l[key], b[key])) out[key] = l[key];
  }
  if (isPlainObject(l.records)) {
    const br = isPlainObject(b.records) ? b.records : {};
    const changed: Plain = {};
    for (const key of definedKeys(l.records)) {
      if (!deepEqual(l.records[key], br[key])) changed[key] = l.records[key];
    }
    if (definedKeys(changed).length > 0) out.records = changed;
  }
  return out as RecordsEdit;
}

// After a save the baseline becomes what the server now holds: what was sent
// merged into the old baseline, so a section edited while the save was in flight
// still differs from it and is sent next time. A failed save never calls this.
export function advanceBaseline(base: RecordsEdit | null | undefined, sent: RecordsEdit): RecordsEdit {
  const b = isPlainObject(base) ? (base as Plain) : undefined;
  if (!b) return structuredClone(sent);
  const s = sent as Plain;
  const out: Plain = structuredClone(b);
  const patch = isPlainObject(s.entryPatch) ? (s.entryPatch as unknown as EntryPatch) : undefined;
  if (patch) out.entries = patchEntries(out.entries ?? b.entries, patch);
  else if (hasValue(s, 'entries')) out.entries = s.entries;
  if (hasValue(s, 'rev')) out.rev = s.rev;
  for (const key of DIFF_KEYS) {
    if (key === 'entries' || key === 'records') continue;
    if (hasValue(s, key)) out[key] = s[key];
  }
  if (isPlainObject(s.records)) {
    const records: Plain = isPlainObject(out.records) ? { ...(out.records as Plain) } : {};
    for (const key of definedKeys(s.records)) records[key] = (s.records as Plain)[key];
    out.records = records;
  }
  return out as RecordsEdit;
}
