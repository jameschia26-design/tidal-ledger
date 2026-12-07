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
  if (size < 512 || size > 65536 || (size & (size - 1)) !== 0) throw new Error('Backup data file has an unsupported page size.');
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
