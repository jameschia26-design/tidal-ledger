import { useState } from 'react';
import {
  CUSTOMERS, EMPLOYEES, INVOICES, ITEMS, MEMORIZED, SALES_TAXES, VENDOR_BILLS, VENDORS,
  docTotal, documentEntry, fmtDate, isActiveSalesRep, liveChart, nextDocNo, periodProblem, salesDocLists, taxAmount,
} from '../demo';
import type { DocLine, Invoice, JLine, Memorized, PostResult, VendorBill } from '../demo';
import type { MemorizedKind } from '../company';
import { isPersisting, useSessionState } from '../session';
import { roundMoney } from '../money';

/* Header fields a template keeps on an invoice; the same extras sales.tsx carries on InvoiceX. */
type InvoiceDoc = Invoice & { terms?: string; shipTo?: string; rep?: string; po?: string };

/** Today's date for the Due count only. The sample company is a fixed demo date;
    a saved company uses the machine's local date. Never triggers a run. */
export function today(): string {
  if (!isPersisting()) return '2026-12-05';
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const FREQS: Memorized['frequency'][] = ['weekly', 'monthly', 'quarterly', 'yearly'];
const KIND_LABEL: Record<MemorizedKind, string> = { invoice: 'Sales invoice', bill: 'Vendor bill', journal: 'General journal' };

export function useMemorized() {
  return useSessionState<Memorized[]>('memorized', MEMORIZED);
}

/** Advance a date by one frequency, clamping to the month's last day (Jan 31 + 1 month = Feb 28/29). */
export function advanceDate(date: string, frequency: Memorized['frequency']): string {
  const [y, m, d] = date.split('-').map(Number);
  if (frequency === 'weekly') {
    const t = new Date(Date.UTC(y, m - 1, d + 7));
    return t.toISOString().slice(0, 10);
  }
  const months = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** The next free general journal reference: one past the highest JE<n> on the live journal,
    so a gap is never reused and a template run cannot repeat a number already in the ledger. */
export function nextJournalRef(entries: { ref: string }[]): string {
  let top = 0;
  for (const e of entries) {
    const m = /^JE-(\d+)$/i.exec(e.ref ?? '');
    if (m) top = Math.max(top, Number(m[1]));
  }
  return `JE-${top + 1}`;
}

/** How many scheduled dates have already passed; the user still runs them one at a time. */
export function dueCount(nextDate: string, frequency: Memorized['frequency'], on = today()): number {
  let date = nextDate, n = 0;
  while (date < on && n < 99) { date = advanceDate(date, frequency); n++; }
  return n;
}

export function MemorizedList({ onPost, onJournal, onClose, journalEntries = [] }: {
  onPost?: (kind: 'invoice' | 'bill', doc: Invoice | VendorBill) => PostResult;
  onJournal?: (e: { date: string; ref: string; memo: string; posted: boolean; lines: JLine[] }) => boolean;
  onClose?: () => void;
  journalEntries?: { ref: string }[];
}) {
  const [memorized, setMemorized] = useMemorized();
  const [invoices, setInvoices] = useSessionState<Invoice[]>('sales.invoices', INVOICES);
  const [bills, setBills] = useSessionState<VendorBill[]>('purchase.bills', VENDOR_BILLS);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Memorized | null>(null);

  function edit(m: Memorized) { setEditing(m.id); setDraft(structuredClone(m)); setMsg(''); setBad(false); }
  function saveEdit() {
    if (!draft || !draft.name.trim()) { setMsg('A name is required.'); setBad(true); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.nextDate)) { setMsg('Next date must be YYYY-MM-DD.'); setBad(true); return; }
    setMemorized(ls => ls.map(x => (x.id === draft.id ? { ...draft, name: draft.name.trim() } : x)));
    setEditing(null); setDraft(null); setBad(false); setMsg('Template saved. Nothing was posted.');
  }
  function remove(m: Memorized) {
    if (!window.confirm(`Delete memorized transaction “${m.name}”? Documents already created stay.`)) return;
    setMemorized(ls => ls.filter(x => x.id !== m.id)); setMsg('Template deleted. Nothing was posted.'); setBad(false);
  }

  function run(m: Memorized) {
    setMsg(''); setBad(false);
    const date = m.nextDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setMsg(`${m.name}: next date is invalid.`); setBad(true); return; }
    const why = periodProblem(date);
    if (why) { setMsg(`${m.name}: ${why}`); setBad(true); return; }
    if (m.kind === 'invoice') {
      const b = m.body as { customer?: string; taxCode?: string; terms?: string; shipTo?: string; rep?: string; po?: string; lines?: DocLine[] };
      if (!b.customer || !CUSTOMERS.some(c => c.id === b.customer)) { setMsg(`${m.name}: customer ${b.customer ?? ''} is no longer in this company.`); setBad(true); return; }
      if (!Array.isArray(b.lines) || b.lines.length === 0) { setMsg(`${m.name}: the template has no lines.`); setBad(true); return; }
      if (b.lines.some(l => !ITEMS.some(i => i.id === l.item))) { setMsg(`${m.name}: an item on the template no longer exists.`); setBad(true); return; }
      const taxRec = SALES_TAXES.find(t => t.id === b.taxCode && !t.inactive);
      // A template that had tax must keep it; silently posting at zero tax would
      // understate the sale, so refuse when the code was deleted or inactivated.
      if (b.taxCode && !taxRec) { setMsg(`${m.name}: sales tax ${b.taxCode} is no longer in this company, so nothing was posted.`); setBad(true); return; }
      if (b.rep && !EMPLOYEES.some(e => e.id === b.rep && isActiveSalesRep(e))) { setMsg(`${m.name}: sales rep ${b.rep} is no longer active, so nothing was posted.`); setBad(true); return; }
      const net = docTotal(b.lines);
      const doc: InvoiceDoc = { id: nextDocNo('INV', invoices, ...salesDocLists()), customer: b.customer, date, quote: '', tax: taxRec ? taxAmount(net, taxRec.rate) : 0, taxCode: taxRec?.id, lines: b.lines,
        terms: b.terms, shipTo: b.shipTo, rep: b.rep, po: b.po };
      const out = onPost?.('invoice', doc);
      if (!out?.ok) { setMsg(`${m.name}: could not run. ${out?.reason ?? 'No posting path is open.'}`); setBad(true); return; }
      setInvoices(ls => [...ls, doc]);
      setMsg(`Created invoice ${doc.id} dated ${fmtDate(date)}. ${out.message}`);
    } else if (m.kind === 'bill') {
      const b = m.body as { vendor?: string; invoiceNo?: string; discount?: number; lines?: DocLine[] };
      if (!b.vendor || !VENDORS.some(v => v.id === b.vendor)) { setMsg(`${m.name}: vendor ${b.vendor ?? ''} is no longer in this company.`); setBad(true); return; }
      if (!Array.isArray(b.lines) || b.lines.length === 0) { setMsg(`${m.name}: the template has no lines.`); setBad(true); return; }
      if (b.lines.some(l => !ITEMS.some(i => i.id === l.item))) { setMsg(`${m.name}: an item on the template no longer exists.`); setBad(true); return; }
      const total = docTotal(b.lines);
      const discount = Number(b.discount) || 0;
      const doc: VendorBill = { id: nextDocNo('BILL', bills), vendor: b.vendor, invoiceNo: b.invoiceNo || `MEM-${m.id}`, date, amount: roundMoney(Math.max(0, total - discount)), lines: b.lines };
      const out = onPost?.('bill', doc);
      if (!out?.ok) { setMsg(`${m.name}: could not run. ${out?.reason ?? 'No posting path is open.'}`); setBad(true); return; }
      setBills(ls => [...ls, doc]);
      setMsg(`Created bill ${doc.id} dated ${fmtDate(date)}. ${out.message}`);
    } else {
      const b = m.body as { ref?: string; memo?: string; lines?: JLine[] };
      const lines = b.lines ?? [];
      const chart = liveChart();
      const gone = lines.find(l => !chart.some(a => a.id === l.account));
      if (gone) { setMsg(`${m.name}: account ${gone.account} is no longer in this company, so nothing was posted.`); setBad(true); return; }
      const debit = lines.reduce((n, l) => n + (Number(l.debit) || 0), 0);
      const credit = lines.reduce((n, l) => n + (Number(l.credit) || 0), 0);
      if (lines.length < 2 || Math.abs(debit - credit) > 0.004 || debit <= 0) { setMsg(`${m.name}: the journal template is not balanced.`); setBad(true); return; }
      if (!onJournal) { setMsg(`${m.name}: no journal is open.`); setBad(true); return; }
      // A template holds no document number: every run takes the next free one, so two runs
      // never share a reference and the journal list and drill-to-reference stay unambiguous.
      const ref = nextJournalRef(journalEntries);
      const accepted = onJournal({ date, ref, memo: b.memo || m.name, posted: true, lines });
      // A refused row leaves nextDate where it was and is not reported as posted.
      if (accepted === false) { setMsg(`${m.name}: the general journal refused this entry, so nothing was posted and the next date is unchanged. The reason is shown above.`); setBad(true); return; }
      setMsg(`Posted journal ${ref} dated ${fmtDate(date)}.`);
    }
    const next = advanceDate(date, m.frequency);
    setMemorized(ls => ls.map(x => (x.id === m.id ? { ...x, nextDate: next, lastRun: date } : x)));
  }

  return <div>
    <div className="page-heading"><div className="eyebrow">Maintain</div><h1>Memorized Transactions</h1>
      <p>Templates save a form without its document number or date. Nothing runs on a timer; run one occurrence when you choose.</p></div>
    <div className="rtoolbar"><span className="spacer" /><button className="btn" disabled={!onClose} onClick={onClose}>Close</button></div>
    {msg && <p className={bad ? 'alert' : 'ok'} role={bad ? 'alert' : 'status'}>{msg}</p>}
    <table className="grid">
      <thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Frequency</th><th scope="col">Next date</th><th scope="col">Last run</th><th scope="col">Due</th><th scope="col">Actions</th></tr></thead>
      <tbody>
        {memorized.map(m => {
          const due = dueCount(m.nextDate, m.frequency);
          return <tr key={m.id}>
            <td>{m.name}</td><td>{KIND_LABEL[m.kind]}</td><td>{m.frequency}</td><td>{fmtDate(m.nextDate)}</td><td>{m.lastRun ? fmtDate(m.lastRun) : '—'}</td>
            <td>{due > 0 ? `${due} occurrence${due === 1 ? '' : 's'} due` : 'Not due'}</td>
            <td><button className="btn sm" onClick={() => run(m)}>Run now</button>{' '}<button className="btn sm" onClick={() => edit(m)}>Edit</button>{' '}<button className="btn sm" onClick={() => remove(m)}>Delete</button></td>
          </tr>;
        })}
        {memorized.length === 0 && <tr><td colSpan={7}>No memorized transactions in this company. Use Memorize on a journal, invoice or bill form.</td></tr>}
      </tbody>
    </table>
    {draft && editing && <div className="entry-card" style={{ marginTop: 12 }}>
      <h2 className="h2">Edit memorized transaction</h2>
      <div className="form">
        <label className="fld"><span>Name</span><input id="memorized-name" name="name" value={draft.name} maxLength={200} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <label className="fld"><span>Frequency</span><select id="memorized-frequency" name="frequency" value={draft.frequency} onChange={e => setDraft({ ...draft, frequency: e.target.value as Memorized['frequency'] })}>{FREQS.map(f => <option key={f}>{f}</option>)}</select></label>
        <label className="fld"><span>Next date</span><input id="memorized-next-date" name="nextDate" type="date" value={draft.nextDate} onChange={e => setDraft({ ...draft, nextDate: e.target.value })} /></label>
      </div>
      <div className="row-end"><button className="btn" onClick={() => { setEditing(null); setDraft(null); }}>Cancel</button><button className="btn primary" onClick={saveEdit}>Save template</button></div>
    </div>}
    <p className="muted">Running a template posts exactly one document. If the next date is past, the Due column counts occurrences; run them one at a time rather than back-posting silently. A missing customer, vendor, item or account, a removed sales tax or rep, or an unbalanced journal refuses the run.</p>
  </div>;
}

/** Build a template body from an invoice form. */
export function invoiceTemplate(h: { customer: string; terms: string; shipTo: string; rep: string; po: string }, taxCode: string, lines: DocLine[]): unknown {
  return { customer: h.customer, terms: h.terms, shipTo: h.shipTo, rep: h.rep, po: h.po, taxCode, lines };
}
