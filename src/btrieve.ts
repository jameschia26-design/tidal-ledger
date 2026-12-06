// Btrieve v6 record reader for Peachtree-compatible backups. Offsets follow
// docs/PEACHTREEDECODE.md; every rule there was checked against a real backup.
// Only the record kinds the importer uses are decoded. Fragment-prefix chaining
// for large CHART records remains unsolved, so chart period balances are not
// read: journals are complete and every transaction balances.

export type DecodedAccount = { id: string; desc: string; gl: number };
export type DecodedRow = { txn: number; account: number; date: string; amount: number; desc: string; guid: string };
export type DecodedHeader = { txn: number; date: string; ref: string; source: string };

const PAGE = 4096;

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
export function bcd(b: Uint8Array, o: number): number | null {
  const sign = b[o + 11];
  if (sign !== 0x0f && sign !== 0x0d) return null;
  let digits = '';
  for (let i = 0; i < 11; i++) {
    const hi = b[o + i] >> 4, lo = b[o + i] & 15;
    if (hi > 9 || lo > 9) return null;
    digits += String(hi) + String(lo);
  }
  const value = Number(digits) / 1e9;
  if (!Number.isFinite(value)) return null;
  return sign === 0x0d ? -value : value;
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

function fragments(data: Uint8Array): Fragment[] {
  const out: Fragment[] = [];
  for (let p = 0; p + PAGE <= data.length; p += PAGE) {
    if (data[p + 4] !== 0x56) continue;
    const logical = u32(data, p), version = u16(data, p + 6);
    const count = u16(data, p + 14);
    if (count > 2000) continue;
    const table = p + PAGE - 2 * (count + 1);
    const offs: number[] = [];
    for (let i = 0; i <= count; i++) offs.push(u16(data, table + 2 * i));
    const asc = offs.reverse();
    const free = asc[0];
    const starts = asc.slice(1).filter(o => o !== 0xffff && o > 16 && o < PAGE);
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
  for (const f of newestPages(fragments(data))) {
    const b = f.bytes;
    if (b.length < 330) continue;
    const date = ymd(b[36], b[37], u16(b, 38));
    const amount = bcd(b, 53);
    if (!date || amount === null) continue;
    let guid = '';
    for (let i = 312; i < 328; i++) guid += b[i].toString(16).padStart(2, '0');
    if (seen.has(guid)) continue;
    seen.add(guid);
    rows.push({ txn: u32(b, 4), account: u32(b, 0), date, amount, desc: zstr(b, 139, 161), guid });
  }
  return rows;
}

export function decodeHeaders(data: Uint8Array): DecodedHeader[] {
  const seen = new Set<number>();
  const out: DecodedHeader[] = [];
  for (const f of newestPages(fragments(data))) {
    const b = f.bytes;
    if (b.length < 120) continue;
    const txn = u32(b, 35);
    const date = ymd(b[15], b[16], u16(b, 17));
    if (!txn || !date || seen.has(txn)) continue;
    seen.add(txn);
    out.push({ txn, date, ref: zstr(b, 82, 64), source: zstr(b, 39, 40) });
  }
  return out;
}

export function decodeAccounts(data: Uint8Array): DecodedAccount[] {
  const seen = new Set<string>();
  const out: DecodedAccount[] = [];
  for (const f of fragments(data)) {
    const b = f.bytes;
    if (b.length < 70) continue;
    const id = zstr(b, 0, 16).trim();
    const desc = zstr(b, 18, 31).trim();
    if (!/^\d{3,6}(?:-\d+)?$/.test(id) || !desc || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, desc, gl: u32(b, 66) });
  }
  return out;
}
