import type { FixedAsset } from './demo';

// Fixed-asset identity and journal-key helpers. They run on every load/save in the app
// entry, so they live outside the lazy Fixed Assets screen module.
export const canonId = (id: string) => id.trim().toUpperCase();

// Every journal row created in this browser gets a key before its first save, so
// the save can upsert that row instead of uploading the whole journal. Rows that
// already came from the server keep their key; a keyed retry matches the same row.
const randomEntryKey = (): string =>
  `je-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;

export function newEntryKey(taken: Iterable<string | undefined>, make: () => string = randomEntryKey): string {
  const used = new Set(taken);
  for (;;) {
    const key = make();
    if (key && !used.has(key)) return key;
  }
}

/** Give every keyless row one stable key, leaving keyed rows untouched. */
export function withEntryKeys<T extends { key?: string }>(rows: T[], make?: () => string): T[] {
  const used = new Set(rows.map(row => row.key).filter((key): key is string => !!key));
  return rows.map(row => {
    if (row.key) return row;
    const key = newEntryKey(used, make);
    used.add(key);
    return { ...row, key };
  });
}
export const keyOf = (a: FixedAsset) => canonId(a.assetKey ?? '') || canonId(a.id);

export function withAssetKeys(assets: FixedAsset[]): FixedAsset[] {
  const used = new Set<string>();
  return assets.map(a => {
    const base = keyOf(a);
    let key = base, n = 1;
    while (used.has(key)) key = `${base}#${++n}`;
    used.add(key);
    return a.assetKey === key ? a : { ...a, assetKey: key };
  });
}

export const depKey = (a: FixedAsset, month: string) => `dep-${keyOf(a)}-${month}`;

const DEP_KEY = /^\s*dep-\s*(.*?)\s*-\s*(\d{4}-\d{2})\s*$/;

export function depPosted(entries: { key?: string }[], a: FixedAsset, month: string): boolean {
  const want = keyOf(a);
  return entries.some(e => { const m = DEP_KEY.exec(e.key ?? ''); return !!m && m[2] === month && canonId(m[1]) === want; });
}

export function holdSharedHistory(assets: FixedAsset[], entries: { key?: string }[]): FixedAsset[] {
  const shared = duplicateIds(assets);
  const held = new Map<string, Set<string>>();
  for (const e of entries) {
    const m = DEP_KEY.exec(e.key ?? '');
    if (!m || !shared.has(canonId(m[1]))) continue;
    const id = canonId(m[1]);
    held.set(id, new Set([...(held.get(id) ?? []), m[2]]));
  }
  if (!held.size) return assets;
  return assets.map(a => {
    const months = held.get(canonId(a.id));
    if (!months) return a;
    const merged = [...new Set([...(a.heldMonths ?? []), ...months])].sort();
    return merged.length === (a.heldMonths ?? []).length ? a : { ...a, heldMonths: merged };
  });
}

export function reattributeDepKeys<T extends { key?: string }>(assets: FixedAsset[], entries: T[]): T[] {
  const groups = new Map<string, FixedAsset[]>();
  for (const a of assets) { const id = canonId(a.id); groups.set(id, [...(groups.get(id) ?? []), a]); }
  return entries.map(e => {
    const m = DEP_KEY.exec(e.key ?? '');
    if (!m) return e;
    const id = canonId(m[1]);
    const rows = groups.get(id);
    if (!rows || rows.length !== 1 || keyOf(rows[0]) !== id) return e;
    const key = `dep-${id}-${m[2]}`;
    return e.key === key ? e : { ...e, key };
  });
}

export function duplicateIds(assets: FixedAsset[]): Set<string> {
  const count = new Map<string, number>();
  for (const a of assets) { const k = canonId(a.id); count.set(k, (count.get(k) ?? 0) + 1); }
  return new Set([...count].filter(([, n]) => n > 1).map(([k]) => k));
}
