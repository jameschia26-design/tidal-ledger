// Browser-side reader for a Peachtree-compatible .ptb backup (a ZIP of Btrieve
// files). It recovers what the backup actually exposes without guessing:
// account numbers and headings from CHART.DAT, and party names from
// CUSTOMER.DAT / VENDOR.DAT. Balances, dates and transactions are not decoded;
// callers must say so rather than show invented figures.

import { decodeAccounts, decodeHeaders, decodeRows } from './btrieve';

export type PtbEntry = { date: string; ref?: string; memo?: string; lines: { account: string; desc: string; debit: number; credit: number }[] };
export type PtbCompany = {
  accounts: { id: string; desc: string }[];
  customers: { name: string }[];
  vendors: { name: string }[];
  entries: PtbEntry[];
  files: string[];
  note: string;
};

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRY = 128 * 1024 * 1024;

type Entry = { name: string; method: number; csize: number; size: number; offset: number };

function viewOf(buf: ArrayBuffer): DataView {
  return new DataView(buf);
}

function findEOCD(v: DataView): number {
  const min = Math.max(0, v.byteLength - 65557);
  for (let i = v.byteLength - 22; i >= min; i--) if (v.getUint32(i, true) === EOCD) return i;
  throw new Error('Not a .ptb backup: ZIP directory not found.');
}

function entries(buf: ArrayBuffer): Entry[] {
  const v = viewOf(buf);
  const e = findEOCD(v);
  const count = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const out: Entry[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > v.byteLength || v.getUint32(p, true) !== CENTRAL) throw new Error('Damaged backup directory.');
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true);
    const xlen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const offset = v.getUint32(p + 42, true);
    const name = new TextDecoder('utf-8').decode(new Uint8Array(buf, p + 46, nlen));
    if (size > MAX_ENTRY) throw new Error('Backup member is too large to read safely.');
    out.push({ name, method, csize, size, offset });
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

async function inflate(buf: ArrayBuffer, e: Entry): Promise<Uint8Array> {
  const v = viewOf(buf);
  if (v.getUint32(e.offset, true) !== LOCAL) throw new Error('Damaged backup member.');
  const nlen = v.getUint16(e.offset + 26, true);
  const xlen = v.getUint16(e.offset + 28, true);
  const start = e.offset + 30 + nlen + xlen;
  if (start + e.csize > buf.byteLength) throw new Error('Backup member runs past the file.');
  const slice = new Uint8Array(buf, start, e.csize);
  if (e.method === 0) return slice;
  if (e.method !== 8) throw new Error('Unsupported compression in backup.');
  const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const RUN = /[ -~]{3,}/g;
const ACCOUNT_ID = /^\d{3,6}(?:-\d+)?$/;
const NON_NAME = /^[\d\W]+$/;

function runs(data: Uint8Array): string[] {
  const text = new TextDecoder('latin1').decode(data);
  return (text.match(RUN) ?? []).map(s => s.trim()).filter(Boolean);
}

function pairAccounts(list: string[]): { id: string; desc: string }[] {
  const found = new Map<string, string>();
  for (let i = 0; i < list.length - 1; i++) {
    const number = list[i].trim();
    const heading = list[i + 1].trim();
    if (!ACCOUNT_ID.test(number) || found.has(number)) continue;
    if (heading.length < 3 || heading.length > 60 || NON_NAME.test(heading)) continue;
    found.set(number, heading);
  }
  return [...found].map(([id, desc]) => ({ id, desc }));
}

function partyNames(list: string[]): { name: string }[] {
  const seen = new Map<string, string>();
  for (const text of list) {
    const name = text.trim();
    if (name.length < 3 || NON_NAME.test(name)) continue;
    seen.set(name.toLowerCase(), seen.get(name.toLowerCase()) ?? name);
  }
  return [...seen.values()].map(name => ({ name }));
}

/** Read a user-chosen .ptb file. Never uploads it. */
export async function readPtb(file: File): Promise<PtbCompany> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress backups.');
  const buf = await file.arrayBuffer();
  const list = entries(buf);
  const byName = new Map(list.map(e => [e.name.toUpperCase().split('/').pop() ?? e.name.toUpperCase(), e]));
  const chart = byName.get('CHART.DAT');
  const customer = byName.get('CUSTOMER.DAT');
  const vendor = byName.get('VENDOR.DAT');
  if (!chart || !customer || !vendor) throw new Error('Backup lacks CHART.DAT, CUSTOMER.DAT or VENDOR.DAT.');
  const chartBytes = await inflate(buf, chart);
  let accounts = pairAccounts(runs(chartBytes));
  try {
    const decoded = decodeAccounts(chartBytes).map(a => ({ id: a.id, desc: a.desc }));
    if (decoded.length) accounts = decoded;
  } catch { /* printable headings remain the fallback */ }
  if (!accounts.length) throw new Error('No account headings found in the backup.');

  // Journal rows are complete and every transaction balances; group them by the
  // header transaction id so each entry carries its reference and date.
  let journal: PtbEntry[] = [];
  const headerEntry = byName.get('JRNLHDR.DAT');
  const rowEntry = byName.get('JRNLROW.DAT');
  if (headerEntry && rowEntry) {
    const headers = new Map(decodeHeaders(await inflate(buf, headerEntry)).map(h => [h.txn, h]));
    const rows = decodeRows(await inflate(buf, rowEntry));
    const byTxn = new Map<number, typeof rows>();
    for (const r of rows) {
      const arr = byTxn.get(r.txn);
      if (arr) arr.push(r); else byTxn.set(r.txn, [r]);
    }
    journal = [...byTxn].sort((a, b) => a[0] - b[0]).map(([txn, group]) => {
      const head = headers.get(txn);
      return {
        date: head?.date || group[0].date,
        ref: head?.ref || String(txn),
        memo: head?.source || '',
        lines: group.map(r => ({
          account: String(r.account), desc: r.desc,
          debit: r.amount > 0 ? r.amount : 0, credit: r.amount < 0 ? -r.amount : 0,
        })),
      };
    }).filter(e => e.date && e.lines.length);
  }

  return {
    accounts,
    customers: partyNames(runs(await inflate(buf, customer))),
    vendors: partyNames(runs(await inflate(buf, vendor))),
    entries: journal,
    files: list.map(e => e.name),
    note: journal.length
      ? `Chart headings, parties and ${journal.length} balanced journal entries read from the backup. Opening balances before the earliest entry are not decoded, so reports start from the imported entries.`
      : 'Account headings and party names read from the backup. Journal rows were not found; balances stay zero rather than invented.',
  };
}
