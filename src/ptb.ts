// Browser-side reader for a Peachtree-compatible .ptb backup (a ZIP of Btrieve
// files). It recovers what the backup actually exposes without guessing:
// account numbers and headings from CHART.DAT, and party names from
// CUSTOMER.DAT / VENDOR.DAT. Balances, dates and transactions are not decoded;
// callers must say so rather than show invented figures.

import { decodeAccounts, decodeHeaders, decodeParties, decodeRows } from './btrieve';

export type PtbEntry = { key?: string; date: string; ref?: string; memo?: string; lines: { account: string; desc: string; debit: number; credit: number }[] };
export type PtbCompany = {
  accounts: { id: string; desc: string; type?: string; typeCode?: string }[];
  customers: { id: string; name: string }[];
  vendors: { id: string; name: string }[];
  entries: PtbEntry[];
  files: string[];
  note: string;
};

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRY = 128 * 1024 * 1024;
const MAX_TOTAL = 512 * 1024 * 1024;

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
  let total = 0;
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
    total += size;
    if (total > MAX_TOTAL) throw new Error('Backup expands beyond the safe import limit.');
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
  const localCsize = v.getUint32(e.offset + 18, true);
  const start = e.offset + 30 + nlen + xlen;
  if (localCsize !== e.csize) throw new Error('Backup directory and member disagree on size.');
  if (start + e.csize > buf.byteLength) throw new Error('Backup member runs past the file.');
  const slice = new Uint8Array(buf, start, e.csize);
  if (e.method === 0) {
    if (slice.length !== e.size) throw new Error('Backup member size does not match its directory entry.');
    return slice;
  }
  if (e.method !== 8) throw new Error('Unsupported compression in backup.');
  const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > e.size || length > MAX_ENTRY) { await reader.cancel(); throw new Error('Backup member expands beyond its declared size.'); }
    chunks.push(value);
  }
  if (length !== e.size) throw new Error('Backup member size does not match its directory entry.');
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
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

// Party names come from raw pages, so a run of bytes can look like text without being a
// name: v,O#4 and z]A sit in page fill before the first real record. Keep runs that read
// like names (letters dominate, no code-like symbols) and drop the rest. The vendor and
// customer list exports are the authoritative source when they are available.
const NAME_SYMBOL = /[#_=@^~|$`{}<>?[\]\\]/;
// Latin-1 letters and vowels, so accented names (Société, Café) are not junk.
const LETTER = /[A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff]/;
const VOWEL = /[aeiouy\u00e0-\u00e6\u00e8-\u00ef\u00f2-\u00f6\u00f9-\u00fc]/i;
const NAME_GLUE = /^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/;

// A page boundary can leave one printable punctuation byte attached to a real
// name (';Rotiboy...', 'Cash sales]'); trim it before judging the run.
export function cleanPartyName(text: string): string {
  return text.trim().replace(NAME_GLUE, '');
}

export function plausiblePartyName(text: string): boolean {
  const name = cleanPartyName(text);
  if (name.length < 3 || name.length > 60) return false;
  if (NAME_SYMBOL.test(name) || /[0-9]/.test(name)) return false;
  const letters = [...name].filter(c => LETTER.test(c)).length;
  if (letters < 3) return false;
  // Every name carries a vowel; consonant clusters with none are binary noise.
  return VOWEL.test(name);
}

export function partyNames(list: string[]): { name: string }[] {
  const seen = new Map<string, string>();
  for (const text of list) {
    if (!plausiblePartyName(text)) continue;
    const name = cleanPartyName(text);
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
  // Party lists are decoded from the file's own index pages, so ids and names
  // come from the backup rather than from list order. Old backups without those
  // pages fall back to the filtered text runs and say so.
  const customerBytes = await inflate(buf, customer), vendorBytes = await inflate(buf, vendor);
  let customers = decodeParties(customerBytes, 1284), vendors = decodeParties(vendorBytes, 37);
  let dropped = 0;
  if (!customers.length || !vendors.length) {
    const customerRuns = runs(customerBytes), vendorRuns = runs(vendorBytes);
    customers = partyNames(customerRuns).map(p => ({ id: '', name: p.name }));
    vendors = partyNames(vendorRuns).map(p => ({ id: '', name: p.name }));
    dropped = Math.max(0, customerRuns.length - customers.length) + Math.max(0, vendorRuns.length - vendors.length);
  }
  const chartBytes = await inflate(buf, chart);
  let accounts = pairAccounts(runs(chartBytes));
  let decodedAccounts: { id: string; desc: string; gl: number; type: string; typeCode: string }[] = [];
  try {
    decodedAccounts = decodeAccounts(chartBytes);
    if (decodedAccounts.length) {
      const printable = new Map(accounts.map(a => [a.id, a.desc]));
      accounts = decodedAccounts.map(a => ({ id: a.id, desc: a.desc || printable.get(a.id) || `Account ${a.id}`, type: a.type || undefined, typeCode: a.typeCode }));
    }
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
    // Journal rows carry the internal GL number; reports join on the chart's
    // account ID, so translate before anything is imported.
    const byGl = new Map<number, string>();
    for (const a of decodedAccounts) {
      const prev = byGl.get(a.gl);
      if (prev && prev !== a.id) throw new Error('The backup chart maps two accounts to the same internal number, so its journal cannot be matched safely.');
      byGl.set(a.gl, a.id);
    }
    if (rows.length && byGl.size === 0) throw new Error('The backup journal could not be matched to its chart, so nothing was imported.');
    const unknown = new Set(rows.filter(r => !byGl.has(r.account)).map(r => r.account));
    if (unknown.size) throw new Error(`${unknown.size} journal account${unknown.size === 1 ? '' : 's'} could not be matched to the chart (decoded ${decodedAccounts.length} chart accounts, ${byGl.size} internal mappings), so nothing was imported.`);
    // Exact scaled-integer check: binary floating point loses cents on large values.
    const totals = (group: typeof rows) => {
      let debit = 0n, credit = 0n;
      for (const r of group) {
        if (r.units > 0n) debit += r.units;
        else credit -= r.units;
      }
      return { debit, credit };
    };
    const validDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
    const byTxn = new Map<number, typeof rows>();
    for (const r of rows) {
      const arr = byTxn.get(r.txn);
      if (arr) arr.push(r); else byTxn.set(r.txn, [r]);
    }
    const bad = [...byTxn.values()].filter(g => {
      const { debit, credit } = totals(g);
      return debit !== credit || !validDate(g[0].date);
    }).length;
    if (bad) throw new Error(`${bad} journal transaction${bad === 1 ? ' is' : 's are'} incomplete or out of balance, so nothing was imported.`);
    journal = [...byTxn].filter(([, g]) => totals(g).debit > 0n).sort((a, b) => a[0] - b[0]).map(([txn, group]) => {
      const head = headers.get(txn);
      return {
        key: head?.guid || group[0].guid,
        date: head?.date || group[0].date,
        ref: head?.ref || String(txn),
        memo: head?.source || '',
        lines: group.map(r => ({
          account: byGl.get(r.account)!, desc: r.desc,
          debit: r.amount > 0 ? r.amount : 0, credit: r.amount < 0 ? -r.amount : 0,
        })),
      };
    });
  }

  return {
    accounts,
    customers,
    vendors,
    entries: journal,
    files: list.map(e => e.name),
    note: [journal.length
      ? `Chart headings, ${customers.length} customers, ${vendors.length} vendors and ${journal.length} balanced journal entries read from the backup. Opening balances before the earliest entry are not decoded, so reports start from the imported entries.`
      : `Chart headings and ${customers.length + vendors.length} customer and vendor records read from the backup. Journal rows were not found; balances stay zero rather than invented.`,
    ...(dropped > 0 ? [`${dropped} scraped byte runs were not names and were skipped.`] : []),
    ...(customers.some(c => !c.id) || vendors.some(v => !v.id)
      ? ['This backup carries no party index pages, so party IDs follow list order; a Vendor/Customer list export gives the real IDs.']
      : [])].join(' '),
  };
}
