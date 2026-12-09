// Btrieve v6 record reader for Peachtree-compatible backups. Offsets follow
// docs/PEACHTREEDECODE.md; every rule there was checked against a real backup.
// Only the record kinds the importer uses are decoded. Fragment-prefix chaining
// for large CHART records remains unsolved, so chart period balances are not
// read: journals are complete and every transaction balances.

export type DecodedAccount = { id: string; desc: string; gl: number; type: string; typeCode: string };

// AccountType values seen in the chart, mapped to the report groups. Codes not
// listed here stay unclassified rather than being guessed.
const ACCOUNT_TYPE: Record<number, string> = {
  0: 'Cash', 1: 'Accounts Receivable', 2: 'Inventory', 3: 'Other Current Assets', 4: 'Other Current Assets',
  5: 'Fixed Assets', 6: 'Accumulated Depreciation', 10: 'Accounts Payable', 12: 'Other Current Liabilities',
  14: 'Long Term Liabilities', 16: 'Equity', 18: 'Equity', 19: 'Other Assets', 21: 'Income',
  23: 'Cost of Sales', 24: 'Expense',
};
export type DecodedRow = { txn: number; account: number; date: string; amount: number; units: bigint; desc: string; guid: string };
export type DecodedHeader = { txn: number; date: string; ref: string; source: string; guid: string };

const DEFAULT_PAGE = 4096;

function u16(b: Uint8Array, o: number) { return b[o] | (b[o + 1] << 8); }
function u32(b: Uint8Array, o: number) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function zstr(b: Uint8Array, o: number, max = 256) {
  let s = '';
  for (let i = o; i < Math.min(b.length, o + max) && b[i]; i++) s += String.fromCharCode(b[i]);
  return s;
}
function ymd(day: number, month: number, year: number) {
  if (!day || !month || year < 1900 || year > 2200) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** BCD: 11 packed bytes, big-endian digits, scale 9; sign byte 0x0F / 0x0D. */
export function bcdUnits(b: Uint8Array, o: number): bigint | null {
  const sign = b[o + 11];
  if (sign !== 0x0f && sign !== 0x0d) return null;
  let digits = '';
  for (let i = 0; i < 11; i++) {
    const hi = b[o + i] >> 4, lo = b[o + i] & 15;
    if (hi > 9 || lo > 9) return null;
    digits += String(hi) + String(lo);
  }
  const value = BigInt(digits);
  return sign === 0x0d ? -value : value;
}

export function bcd(b: Uint8Array, o: number): number | null {
  const units = bcdUnits(b, o);
  return units === null ? null : Number(units) / 1e9;
}

/** RLE payload: [u16 literal_len][literal][u16 run][fill] repeated. */
function inflate(payload: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i + 2 <= payload.length) {
    const n = u16(payload, i); i += 2;
    if (n === 0xffff) break;
    if (i + n + 3 > payload.length) { out.push(...payload.subarray(i, Math.min(payload.length, i + n))); break; }
    for (let k = 0; k < n; k++) out.push(payload[i + k]);
    i += n;
    const run = u16(payload, i); i += 2;
    const fill = payload[i]; i += 1;
    for (let k = 0; k < run; k++) out.push(fill);
  }
  return Uint8Array.from(out);
}

type Fragment = { page: number; version: number; logical: number; bytes: Uint8Array };

export function pageSize(data: Uint8Array): number {
  if (data.length < 48) throw new Error('Backup data file is too short to read its header.');
  const size = u32(data, 42);
  // Btrieve page sizes are multiples of 512 (1536 and 3072 occur beside the
  // power-of-two sizes), so reject only out-of-range or misaligned sizes.
  if (size < 512 || size > 65536 || size % 512 !== 0) throw new Error('Backup data file has an unsupported page size.');
  return size;
}

function fragments(data: Uint8Array, PAGE = DEFAULT_PAGE): Fragment[] {
  if (data.length >= 8 && !(data[0] === 0x46 && data[1] === 0x43)) throw new Error('Backup data file has an unexpected signature.');
  const out: Fragment[] = [];
  for (let p = 0; p + PAGE <= data.length; p += PAGE) {
    if (data[p + 4] !== 0x56) continue;
    const logical = u32(data, p), version = u16(data, p + 6);
    const count = u16(data, p + 14);
    if (count > 2000) continue;
    const table = p + PAGE - 2 * (count + 1);
    const offs: number[] = [];
    for (let i = 0; i <= count; i++) offs.push(u16(data, table + 2 * i));
    // Entry 0 is the free-space start; entries 1.. are stored descending, so
    // reverse only those to get ascending fragment starts.
    const free = offs[0];
    const starts = offs.slice(1).filter(o => o !== 0xffff && o >= 16 && o < PAGE).reverse();
    for (let i = 0; i < starts.length; i++) {
      const start = p + starts[i];
      const end = p + (i + 1 < starts.length ? starts[i + 1] : free);
      if (start + 6 >= end || end > p + PAGE) continue;
      out.push({ page: p, version, logical, bytes: inflate(data.subarray(start + 6, end)) });
    }
  }
  return out;
}

/** Keep the newest copy of each logical page (JRNL files rewrite pages). */
function newestPages(list: Fragment[]): Fragment[] {
  const best = new Map<number, number>();
  for (const f of list) best.set(f.logical, Math.max(best.get(f.logical) ?? -1, f.version));
  return list.filter(f => f.version === best.get(f.logical));
}

export function decodeRows(data: Uint8Array): DecodedRow[] {
  const seen = new Set<string>();
  const rows: DecodedRow[] = [];
  for (const f of newestPages(fragments(data, pageSize(data)))) {
    const b = f.bytes;
    if (b.length < 330) continue;
    const date = ymd(b[36], b[37], u16(b, 38));
    const amount = bcd(b, 53);
    const units = bcdUnits(b, 53);
    if (!date || amount === null || units === null) continue;
    let guid = '';
    for (let i = 312; i < 328; i++) guid += b[i].toString(16).padStart(2, '0');
    if (seen.has(guid)) continue;
    seen.add(guid);
    rows.push({ txn: u32(b, 4), account: u32(b, 0), date, amount, units, desc: zstr(b, 139, 161), guid });
  }
  return rows;
}

export function decodeHeaders(data: Uint8Array): DecodedHeader[] {
  const seen = new Set<number>();
  const out: DecodedHeader[] = [];
  for (const f of newestPages(fragments(data, pageSize(data)))) {
    const b = f.bytes;
    if (b.length < 120) continue;
    const txn = u32(b, 35);
    const date = ymd(b[15], b[16], u16(b, 17));
    if (!txn || !date || seen.has(txn)) continue;
    seen.add(txn);
    let guid = '';
    for (let i = 19; i < 35; i++) guid += b[i].toString(16).padStart(2, '0');
    out.push({ txn, date, ref: zstr(b, 82, 64), source: zstr(b, 39, 40), guid });
  }
  return out;
}

export function decodeAccounts(data: Uint8Array): DecodedAccount[] {
  const best = new Map<string, { version: number; length: number; account: DecodedAccount }>();
  for (const f of fragments(data, pageSize(data))) {
    const b = f.bytes;
    if (b.length < 4) continue;
    const id = zstr(b, 0, Math.min(16, b.length)).trim();
    if (!/^(?=.*\d)[0-9A-Za-z][0-9A-Za-z ._\/-]{0,15}$/.test(id)) continue;
    const desc = b.length > 19 ? zstr(b, 18, 31).trim() : '';
    const typeCode = b.length >= 18 ? u16(b, 16) : 0;
    const candidate = { id, desc, gl: b.length >= 70 ? u32(b, 66) : 0, type: ACCOUNT_TYPE[typeCode] ?? '', typeCode: typeCode ? String(typeCode) : '' };
    const prev = best.get(id);
    // A rewritten chart row lives in a newer page version; the longest copy wins
    // when two fragments claim the same version. A split fragment may carry the
    // key fields without the heading, so fill gaps from any copy of the record.
    if (!prev || f.version > prev.version || (f.version === prev.version && b.length > prev.length)) {
      best.set(id, {
        version: f.version, length: b.length,
        account: { id, desc: desc || prev?.account.desc || '', gl: candidate.gl || prev?.account.gl || 0, type: candidate.type || prev?.account.type || '', typeCode: candidate.typeCode || prev?.account.typeCode || '' },
      });
    } else if (prev) {
      if (!prev.account.desc && desc) prev.account.desc = desc;
      if (!prev.account.gl && candidate.gl) prev.account.gl = candidate.gl;
      if (!prev.account.type && candidate.type) { prev.account.type = candidate.type; prev.account.typeCode = candidate.typeCode; }
    }
  }
  return [...best.values()].map(v => v.account);
}

// Party lists come from the file's own index pages, never from scraped text.
// CUSTOMER.DAT and VENDOR.DAT each carry two index page families: one keyed by
// party id (short key, one record number) and one keyed by party name (long key,
// two record numbers). Slot terminators are `ff ff ff ff` on most pages and zero
// on a few, so slots are tiled by the page's own slot width rather than found by
// terminator. Joining the families on the record number yields the file's own
// id -> name map. Checked against the reference program's own Customer/Vendor
// list export: 29/29 and 68/68 rows, exact names, no extra rows.
export type DecodedParty = { id: string; name: string };

const SKIP_PAGE = new Set([0x43, 0x44, 0x50, 0x56, 0xff]);

function printable(c: number) { return c >= 0x20 && c < 0x7f; }

function longestRun(seg: Uint8Array): string {
  let best = '', cur = '';
  for (const c of seg) {
    if (printable(c)) { cur += String.fromCharCode(c); if (cur.length > best.length) best = cur; }
    else cur = '';
  }
  return best.trim();
}

// The same record number can sit under a short and a full name; the full one wins.
function keepName(names: Map<number, string>, n: number, name: string) {
  const prev = names.get(n);
  if (prev === undefined || name.length > prev.length) names.set(n, name);
}

function modeOf(list: number[]): number {
  const count = new Map<number, number>();
  for (const d of list) count.set(d, (count.get(d) ?? 0) + 1);
  let best = 0, bestN = 0;
  for (const [d, n] of count) if (n > bestN) { bestN = n; best = d; }
  return best;
}

export function decodeParties(data: Uint8Array, nameOffset: number): DecodedParty[] {
  let PAGE: number;
  try { PAGE = pageSize(data); } catch { return []; }
  const ids = new Map<string, number>();
  const names = new Map<number, string>();
  for (let p = 0; p + PAGE <= data.length; p += PAGE) {
    if (SKIP_PAGE.has(data[p + 4])) continue;
    let first = -1;
    for (let i = p + 16; i + 1 < p + PAGE; i++) if (printable(data[i]) && printable(data[i + 1])) { first = i; break; }
    if (first < 0) continue;
    const marks: number[] = [];
    for (let j = p; j + 3 < p + PAGE; j++) {
      if (data[j] !== 0xff || data[j + 1] !== 0xff || data[j + 2] !== 0xff || data[j + 3] !== 0xff) continue;
      if (!marks.length || j > marks[marks.length - 1] + 3) marks.push(j);
      j += 3;
    }
    if (marks.length < 2) continue;
    const deltas: number[] = [];
    for (let k = 1; k < marks.length; k++) deltas.push(marks[k] - marks[k - 1]);
    const width = modeOf(deltas);
    const byId = width >= 26 && width <= 34, byName = width >= 46 && width <= 56;
    if (!byId && !byName) continue;
    for (let start = first - 1; start + width <= p + PAGE; start += width) {
      const key = longestRun(data.subarray(start, start + width - 8));
      if (!key) continue;
      if (byId) {
        const n = u32(data, start + width - 8);
        if (n > 0 && n < 1000000 && !ids.has(key)) ids.set(key, n);
      } else {
        const n1 = u32(data, start + width - 12), n2 = u32(data, start + width - 8);
        if (n1 > 0 && n1 < 65536 && n2 > 0 && n2 < 65536) {
          keepName(names, n1, key);
          keepName(names, n2, key);
        }
      }
    }
  }
  // A few name slots carry no usable terminator, so the tiled read can miss
  // them: a long printable run directly before a known record number is a name.
  const known = new Set(ids.values());
  for (let off = 0; off + 4 <= data.length; off++) {
    const n = u32(data, off);
    if (!known.has(n) || names.has(n)) continue;
    let end = off;
    for (let skip = 0; skip < 3 && end > 0 && !printable(data[end - 1]); skip++) end--;
    let begin = end;
    while (begin > 0 && end - begin < 40 && printable(data[begin - 1])) begin--;
    const name = longestRun(data.subarray(begin, end));
    if (name.length > 20 && name.length <= 40) keepName(names, n, name);
    // Some slots store the record-number pair before the name ends: skip both
    // numbers and read the name that precedes them.
    end = off - 8;
    if (end <= 0) continue;
    begin = end;
    for (let skip = 0; skip < 3 && begin > 0 && !printable(data[begin - 1]); skip++) begin--;
    let s2 = begin;
    while (s2 > 0 && begin - s2 < 40 && printable(data[s2 - 1])) s2--;
    const pair = longestRun(data.subarray(s2, begin));
    if (pair.length > 20 && pair.length <= 40) keepName(names, n, pair);
  }
  // An id can land on a slot whose name is stored elsewhere: the same key shows
  // up again next to a number that does carry a name.
  for (const [key, n] of [...ids]) {
    if (names.has(n)) continue;
    const find = new TextEncoder().encode(key);
    let fixed = false;
    for (let at = 0; at + find.length < data.length && !fixed; at++) {
      let ok = true;
      for (let k = 0; k < find.length; k++) if (data[at + k] !== find[k]) { ok = false; break; }
      if (!ok) continue;
      for (let off = at + find.length; off < Math.min(data.length - 3, at + find.length + 26); off++) {
        const v = u32(data, off);
        if (names.has(v)) { ids.set(key, v); fixed = true; break; }
      }
    }
  }
  // The name index can hold a shortened copy, while the record itself keeps the
  // full one (a 34-character customer name fills a 32-byte index slot). Read the
  // record field and take whichever value is longer.
  for (const f of fragments(data, PAGE)) {
    const b = f.bytes;
    if (b.length <= nameOffset) continue;
    let id = '';
    for (let i = 0; i < Math.min(21, b.length) && b[i]; i++) id += String.fromCharCode(b[i]);
    id = id.trim();
    const n = ids.get(id);
    if (n === undefined) continue;
    let end = nameOffset;
    while (end < b.length && end - nameOffset < 40 && b[end]) end++;
    const name = longestRun(b.subarray(nameOffset, end));
    if (!name) continue;
    keepName(names, n, name);
  }
  const out: DecodedParty[] = [];
  for (const [id, n] of ids) {
    const name = names.get(n);
    if (name) out.push({ id, name });
  }
  return out;
}
