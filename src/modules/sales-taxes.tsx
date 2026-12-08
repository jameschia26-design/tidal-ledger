import { useState } from 'react';
import type { CSSProperties } from 'react';
import { ACCOUNTS, INVOICES, SALES_TAXES, TAX_AGENCIES, setTaxRecords } from '../demo';
import type { Invoice, SalesTax, TaxAgency } from '../demo';
import { isPersisting, sessionValue } from '../session';
import { openHelp } from '../ui/help';

/* Captured layouts: p-314 (the five choices), p-315 (total rate and agency
   count), p-316 (the cancel prompt) and the View All Sales Taxes page, which is
   one master tax table above the selected tax's agency table. A tax is one or
   more agencies, each with its own rate and payable account. Edits save with
   a signed-in company; the sample company stays session-only. */

const S: Record<string, CSSProperties> = {
  win: { width: 690, maxWidth: '100%', border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'pointer', padding: 0 },
  body: { padding: '14px 18px 10px', minHeight: 400 },
  head: { display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 12px' },
  pct: { fontSize: 38, lineHeight: '40px', color: '#4d7a58', fontWeight: 700 },
  h1: { margin: 0, fontSize: 19, fontWeight: 700, color: '#1c2733' },
  para: { margin: '0 0 12px', fontSize: 11, lineHeight: '16px' },
  question: { margin: '18px 0 10px 44px', fontSize: 11 },
  radios: { margin: '0 0 0 84px', display: 'grid', gap: 9 },
  radioRow: { display: 'flex', alignItems: 'center', gap: 7, fontSize: 11 },
  note: { margin: '12px 0 0 84px', padding: '6px 8px', border: '1px solid #c2a75a', background: '#fbf3d8', fontSize: 11, color: '#4a4127' },
  foot: { display: 'flex', alignItems: 'center', gap: 6, borderTop: '1px solid #b9b3a0', padding: '8px 10px', background: '#f4f1e6' },
  btn: { border: '1px solid #7f8c9b', background: '#f7f6f1', padding: '2px 14px', height: 22, font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733', cursor: 'pointer' },
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' },
  label: { display: 'flex', alignItems: 'center', gap: 6, margin: '0 0 8px', fontSize: 11 },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '1px 3px', height: 20, boxSizing: 'border-box', font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733' },
  table: { width: '100%', borderCollapse: 'collapse', background: '#fff', font: '11px Tahoma, Verdana, sans-serif', tableLayout: 'fixed' },
  th: { border: '1px solid #9aa59a', background: '#dcd6c4', padding: '2px 4px', fontWeight: 400, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden' },
  td: { border: '1px solid #c7c1ae', padding: '1px 4px', height: 21, boxSizing: 'border-box', overflow: 'hidden', whiteSpace: 'nowrap' },
  sub: { margin: '16px 0 4px', fontSize: 11, fontWeight: 700 },
  actions: { display: 'flex', flexWrap: 'wrap', gap: 4, margin: '12px 0 0' },
  card: { margin: '12px 0 0', padding: '8px 10px', border: '1px solid #b9b3a0', background: '#fbf8ec' },
  alert: { margin: '10px 0 0', padding: '6px 8px', border: '1px solid #a34a3a', background: '#fbe9e5', color: '#5b2016', fontSize: 11 },
  prompt: { margin: '18px auto', width: 360, border: '1px solid #1f3325', background: '#f4f1e6', boxShadow: '2px 2px 6px rgba(0,0,0,.35)' },
  promptTitle: { background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '3px 8px', fontWeight: 700, fontSize: 11 },
  promptBody: { padding: '18px 16px 14px', fontSize: 11 },
};

const CHOICES = [
  'Set up a new sales tax',
  'Edit an existing sales tax or sales tax agency',
  'Delete a sales tax or sales tax agency',
  'View all sales taxes and associated agencies',
  'Close the sales tax wizard',
];

const ACCOUNTS_FOR_TAX = () => ACCOUNTS.filter(a => !a.inactive);

type Page = 'choice' | 'new-rate' | 'new-agencies' | 'view';
type Editor = { kind: 'tax'; id: string; name: string; taxId: string; freight: boolean; inactive: boolean }
  | { kind: 'agency'; id: string; name: string; agencyId: string; rate: string; vendor: string; account: string; inactive: boolean };
type AgencyDraft = { name: string; id: string; rate: string; vendor: string; account: string };
type Action = 'view' | 'edit' | 'delete' | undefined;

const fmtRate = (n: number) => String(Math.round(n * 1000) / 1000);
const rateOk = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
const same = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();
const blankAgency = (): AgencyDraft => ({ name: '', id: '', rate: '', vendor: '', account: '' });

export function SalesTaxWizard({ onClose, initialAction }: { onClose?: () => void; initialAction?: Action } = {}) {
  const [closed, setClosed] = useState(false);
  const [closedNote, setClosedNote] = useState('');
  const [page, setPage] = useState<Page>(initialAction ? 'view' : 'choice');
  const [choice, setChoice] = useState(initialAction === 'edit' ? 1 : initialAction === 'delete' ? 2 : initialAction ? 3 : 0);
  const [taxes, setTaxes] = useState<SalesTax[]>(() => SALES_TAXES.map(t => ({ ...t, agencies: [...t.agencies] })));
  const [agencies, setAgencies] = useState<TaxAgency[]>(() => TAX_AGENCIES.map(a => ({ ...a })));
  const [selected, setSelected] = useState(SALES_TAXES[0]?.id ?? '');
  const [selectedAgency, setSelectedAgency] = useState('');
  const [changed, setChanged] = useState(false);
  const [errs, setErrs] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [askClose, setAskClose] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);

  // New-tax pages keep their own draft until Finish writes the records.
  const [name, setName] = useState('');
  const [taxId, setTaxId] = useState('');
  const [rate, setRate] = useState('0');
  const [count, setCount] = useState('1');
  const [freight, setFreight] = useState(false);
  const [drafts, setDrafts] = useState<AgencyDraft[]>([blankAgency()]);

  const tax = taxes.find(t => t.id === selected);
  const taxAgencies = tax ? tax.agencies.map(id => agencies.find(a => a.id === id)).filter((a): a is TaxAgency => !!a) : [];
  const moneyInvoices = (): Invoice[] => sessionValue<Invoice[]>('sales.invoices', INVOICES);
  const usedTaxCodes = () => new Set(moneyInvoices().map(i => i.taxCode).filter((c): c is string => !!c));

  function commit(nextTaxes: SalesTax[], nextAgencies: TaxAgency[]) {
    setTaxes(nextTaxes); setAgencies(nextAgencies); setTaxRecords(nextTaxes, nextAgencies); setChanged(true);
  }

  function requestClose() { setAskClose(true); }
  function closeNow() {
    setAskClose(false); setErrs([]); setNote(''); setEditor(null);
    const summary = changed
      ? (isPersisting() ? 'Sales tax changes are saved to this company.' : 'Sales tax changes stay in this session; the sample company is not saved.')
      : 'No sales tax was created, changed or deleted.';
    if (onClose) onClose(); else { setClosedNote(summary); setClosed(true); }
  }
  function resetNew() {
    setName(''); setTaxId(''); setRate('0'); setCount('1'); setFreight(false);
    setDrafts([blankAgency()]); setErrs([]); setNote('');
  }
  function choose(i: number) { setChoice(i); setErrs([]); setNote(''); }

  /* ---- new tax pages ---- */
  function newRateNext() {
    const e: string[] = [];
    const n = Number(rate);
    const rows = Number(count);
    if (!name.trim()) e.push('Sales tax name is required.');
    if (!taxId.trim()) e.push('Sales tax ID is required.');
    else if (taxes.some(t => same(t.id, taxId))) e.push(`Sales tax ID ${taxId.trim()} is already used.`);
    if (taxes.some(t => same(t.name, name))) e.push(`Sales tax name ${name.trim()} is already used.`);
    if (!rateOk(n)) e.push('Total rate must be between 0 and 100.');
    if (!Number.isInteger(rows) || rows < 1 || rows > 5) e.push('Number of individual rates must be between 1 and 5.');
    setErrs(e);
    if (e.length) return;
    setDrafts(Array.from({ length: rows }, (_, i) => drafts[i] ?? blankAgency()));
    setPage('new-agencies');
  }

  function newTaxFinish() {
    const e: string[] = [];
    const total = Number(rate);
    const built: TaxAgency[] = [];
    const seen = new Set<string>();
    drafts.forEach((d, i) => {
      const r = Number(d.rate);
      if (!d.name.trim()) e.push(`Agency ${i + 1}: name is required.`);
      if (!d.id.trim()) e.push(`Agency ${i + 1}: ID is required.`);
      else if (agencies.some(a => same(a.id, d.id)) || seen.has(d.id.trim().toUpperCase())) e.push(`Agency ${i + 1}: ID ${d.id.trim()} is already used.`);
      if (!rateOk(r)) e.push(`Agency ${i + 1}: rate must be between 0 and 100.`);
      if (!d.account) e.push(`Agency ${i + 1}: payable account is required.`);
      else if (!ACCOUNTS.some(a => a.id === d.account)) e.push(`Agency ${i + 1}: account ${d.account} is not in this company's chart.`);
      seen.add(d.id.trim().toUpperCase());
      built.push({ id: d.id.trim(), name: d.name.trim(), rate: r, vendor: d.vendor.trim() || undefined, account: d.account });
    });
    const sum = built.reduce((a, b) => a + b.rate, 0);
    if (e.length === 0 && Math.abs(sum - total) > 0.001) e.push(`Agency rates total ${fmtRate(sum)}; the sales tax rate is ${fmtRate(total)}. They must be equal.`);
    setErrs(e);
    if (e.length) return;
    const created: SalesTax = { id: taxId.trim(), name: name.trim(), rate: total, freight, agencies: built.map(a => a.id) };
    commit([...taxes, created], [...agencies, ...built]);
    setSelected(created.id); setPage('view'); setEditor(null);
    resetNew();
    setNote(`Sales tax ${created.name} ${isPersisting() ? 'saved to this company.' : 'kept for this session only; the sample company is not saved.'}`);
  }

  /* ---- edit / delete ---- */
  function openEditTax() {
    if (!tax) { setErrs(['Select a sales tax in the first table first.']); return; }
    setErrs([]); setNote('');
    setEditor({ kind: 'tax', id: tax.id, name: tax.name, taxId: tax.id, freight: tax.freight, inactive: !!tax.inactive });
  }
  function openEditAgency(agency: TaxAgency) {
    setErrs([]); setNote('');
    setEditor({ kind: 'agency', id: agency.id, name: agency.name, agencyId: agency.id, rate: fmtRate(agency.rate), vendor: agency.vendor ?? '', account: agency.account, inactive: !!agency.inactive });
  }
  function saveEditor() {
    if (!editor) return;
    const e: string[] = [];
    if (!editor.name.trim()) e.push('Name is required.');
    if (editor.kind === 'tax') {
      if (!editor.taxId.trim()) e.push('Sales tax ID is required.');
      else if (taxes.some(t => t.id !== editor.id && same(t.id, editor.taxId))) e.push(`Sales tax ID ${editor.taxId.trim()} is already used.`);
      if (taxes.some(t => t.id !== editor.id && same(t.name, editor.name))) e.push(`Sales tax name ${editor.name.trim()} is already used.`);
      if (editor.taxId.trim() !== editor.id && usedTaxCodes().has(editor.id)) e.push(`${editor.name.trim()} is used by an invoice, so its ID cannot change.`);
      setErrs(e);
      if (e.length) return;
      const id = editor.taxId.trim();
      const next = taxes.map(t => t.id === editor.id ? { ...t, id, name: editor.name.trim(), freight: editor.freight, inactive: editor.inactive || undefined } : t);
      commit(next, agencies);
      if (selected === editor.id) setSelected(id);
      setEditor(null); setNote(`Sales tax ${editor.name.trim()} updated${isPersisting() ? ' and saved' : ' for this session only'}.`);
      return;
    }
    const r = Number(editor.rate);
    if (!editor.agencyId.trim()) e.push('Agency ID is required.');
    else if (agencies.some(a => a.id !== editor.id && same(a.id, editor.agencyId))) e.push(`Agency ID ${editor.agencyId.trim()} is already used.`);
    if (!rateOk(r)) e.push('Agency rate must be between 0 and 100.');
    if (!editor.account) e.push('Payable account is required.');
    else if (!ACCOUNTS.some(a => a.id === editor.account)) e.push(`Account ${editor.account} is not in this company's chart.`);
    setErrs(e);
    if (e.length) return;
    const id = editor.agencyId.trim();
    const nextAgencies = agencies.map(a => a.id === editor.id
      ? { ...a, id, name: editor.name.trim(), rate: r, vendor: editor.vendor.trim() || undefined, account: editor.account, inactive: editor.inactive || undefined }
      : a);
    const nextTaxes = taxes.map(t => {
      if (!t.agencies.includes(editor.id)) return t;
      const ids = t.agencies.map(a => a === editor.id ? id : a);
      const sum = ids.reduce((n, aid) => n + (nextAgencies.find(a => a.id === aid)?.rate ?? 0), 0);
      return { ...t, agencies: ids, rate: Math.round(sum * 1000) / 1000 };
    });
    commit(nextTaxes, nextAgencies);
    setEditor(null); setNote(`Sales tax agency ${editor.name.trim()} updated${isPersisting() ? ' and saved' : ' for this session only'}.`);
  }

  function deleteTax() {
    if (!tax) { setErrs(['Select a sales tax in the first table first.']); return; }
    if (!window.confirm(`Delete sales tax ${tax.name}?`)) return;
    if (usedTaxCodes().has(tax.id)) {
      setErrs([`${tax.name} is used by an invoice and cannot be deleted.`]);
      return;
    }
    const orphans = tax.agencies.filter(id => !taxes.some(t => t.id !== tax.id && t.agencies.includes(id)));
    const nextTaxes = taxes.filter(t => t.id !== tax.id);
    const nextAgencies = agencies.filter(a => !orphans.includes(a.id));
    commit(nextTaxes, nextAgencies);
    setSelected(nextTaxes[0]?.id ?? '');
    setEditor(null); setErrs([]); setNote(`Sales tax ${tax.name} deleted${isPersisting() ? ' and saved' : ' for this session only'}.`);
  }

  function deleteAgency(agency: TaxAgency) {
    if (!window.confirm(`Delete sales tax agency ${agency.name}?`)) return;
    const used = usedTaxCodes();
    const parents = taxes.filter(t => t.agencies.includes(agency.id));
    const blocked = parents.find(t => used.has(t.id) || t.agencies.length <= 1);
    if (blocked) {
      setErrs([used.has(blocked.id)
        ? `${agency.name} is used by sales tax ${blocked.name}, which an invoice already uses.`
        : `${agency.name} is the only agency of ${blocked.name}; delete the tax instead.`]);
      return;
    }
    const nextAgencies = agencies.filter(a => a.id !== agency.id);
    const nextTaxes = taxes.map(t => t.agencies.includes(agency.id)
      ? { ...t, agencies: t.agencies.filter(a => a !== agency.id), rate: Math.round(t.agencies.filter(a => a !== agency.id).reduce((n, id) => n + (nextAgencies.find(a => a.id === id)?.rate ?? 0), 0) * 1000) / 1000 }
      : t);
    commit(nextTaxes, nextAgencies);
    if (selectedAgency === agency.id) setSelectedAgency('');
    setEditor(null); setErrs([]); setNote(`Sales tax agency ${agency.name} deleted${isPersisting() ? ' and saved' : ' for this session only'}.`);
  }

  /* ---- shared chrome ---- */
  function footer(primary: 'Next ›' | 'Finish', onPrimary: () => void, back: () => void, backDisabled = false) {
    return (
      <div style={S.foot}>
        <button type="button" style={S.btn} onClick={() => openHelp('sales-taxes')} title="Help: how this window works">? Help</button>
        <span style={{ flex: 1 }} />
        <button type="button" style={S.btn} onClick={requestClose} title="Cancel: leave the wizard; unsaved changes are discarded">Cancel</button>
        <button type="button" style={{ ...S.btn, opacity: backDisabled ? 0.5 : 1 }} disabled={backDisabled} onClick={back} title={backDisabled ? 'Back: this is the first page of the wizard' : 'Back to the previous page'}>‹ Back</button>
        <button type="button" style={S.btn} onClick={onPrimary} title={primary === 'Next ›' ? 'Next page' : 'Finish: save and close the wizard'}>{primary}</button>
      </div>
    );
  }

  if (closed) {
    return (
      <section style={S.win} aria-label="Set Up Sales Taxes">
        <div style={S.title}><span>Set Up Sales Taxes</span></div>
        <div style={{ padding: '16px 14px', fontSize: 12, color: '#3b3a33' }}>
          Window closed. <button className="btn sm" onClick={() => { setClosed(false); setClosedNote(''); }}>Reopen</button> {closedNote}
        </div>
      </section>
    );
  }

  const prompt = askClose && (
    <div style={S.prompt} role="alertdialog" aria-label="Cancel Sales Taxes wizard">
      <div style={S.promptTitle}>Fig Tree Accounting</div>
      <div style={S.promptBody}>
        <p style={{ margin: '0 0 16px' }}>Are you sure you want to cancel the Sales Taxes wizard?</p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <button type="button" style={{ ...S.btn, minWidth: 88 }} onClick={closeNow}>Yes</button>
          <button type="button" style={{ ...S.btn, minWidth: 88 }} onClick={() => setAskClose(false)}>No</button>
        </div>
      </div>
    </div>
  );

  const header = (heading: string) => (
    <div style={S.head}><span style={S.pct} aria-hidden="true">%</span><h2 style={S.h1}>{heading}</h2></div>
  );

  const errorBox = errs.length > 0 && (
    <div style={S.alert} role="alert"><ul style={{ margin: 0, paddingLeft: 16 }}>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>
  );

  if (page === 'choice') {
    return (
      <section style={S.win} aria-label="Set Up Sales Taxes">
        <div style={S.title}>
          <span aria-hidden="true">▦</span><span>Set Up Sales Taxes</span><span style={{ flex: 1 }} />
          <button data-window="min" type="button" style={S.tbBtn} aria-label="Minimize" >_</button>
          <button data-window="max" type="button" style={S.tbBtn} aria-label="Maximize" >▢</button>
          <button type="button" style={S.tbBtn} onClick={requestClose} aria-label="Close" title="Close the sales tax wizard">✕</button>
        </div>
        <div style={S.body}>
          {header('Sales Taxes')}
          <p style={S.para}>Sales taxes are amounts charged by a state, county, locality or other agency on items that you sell to your customers. Most service-based businesses do not collect sales taxes.</p>
          <p style={S.para}>If you sell items, you will need to set up how these sales taxes are calculated.</p>
          <p style={S.question}>What would you like to do?</p>
          <div role="radiogroup" aria-label="Sales tax task" style={S.radios}>
            {CHOICES.map((label, i) => (
              <label key={label} style={S.radioRow}>
                <input type="radio" name="sales-tax-task" checked={choice === i} onChange={() => choose(i)} />
                <span>{label}</span>
              </label>
            ))}
          </div>
          {note && <p style={S.note} role="status">{note}</p>}
          {errs.length > 0 && <div style={{ margin: '12px 0 0 84px' }}>{errorBox}</div>}
          {prompt && <div style={{ display: 'flex', justifyContent: 'center' }}>{prompt}</div>}
        </div>
        {footer('Next ›', () => {
          if (choice === 4) { requestClose(); return; }
          if (choice === 0) { resetNew(); setPage('new-rate'); return; }
          setErrs([]); setNote(''); setPage('view');
        }, () => {}, true)}
      </section>
    );
  }

  if (page === 'new-rate') {
    return (
      <section style={S.win} aria-label="Set Up Sales Taxes">
        <div style={S.title}>
          <span aria-hidden="true">▦</span><span>Set Up Sales Taxes</span><span style={{ flex: 1 }} />
          <button data-window="min" type="button" style={S.tbBtn} aria-label="Minimize" >_</button>
          <button data-window="max" type="button" style={S.tbBtn} aria-label="Maximize" >▢</button>
          <button type="button" style={S.tbBtn} onClick={requestClose} aria-label="Close" title="Close the sales tax wizard">✕</button>
        </div>
        <div style={S.body}>
          {header('Set Up New Sales Tax')}
          <p style={S.para}>A sales tax is comprised of one or more individual rates for a state, locality, or other taxing agency.</p>
          <div style={{ margin: '14px 0 10px 44px', display: 'grid', gap: 10, maxWidth: 420 }}>
            <label style={S.label}><span style={{ width: 150 }}>Sales tax name:</span>
              <input style={{ ...S.inp, flex: 1 }} value={name} onChange={e => setName(e.target.value)} aria-label="Sales tax name" /></label>
            <label style={S.label}><span style={{ width: 150 }}>Sales tax ID:</span>
              <input style={{ ...S.inp, flex: 1 }} value={taxId} onChange={e => setTaxId(e.target.value)} aria-label="Sales tax ID" /></label>
            <label style={S.label}><span style={{ width: 150 }}>What is the total rate that you will charge?</span>
              <input style={{ ...S.inp, width: 80, textAlign: 'right' }} value={rate} onChange={e => setRate(e.target.value)} aria-label="Total rate" /> %</label>
            <label style={S.label}><span style={{ width: 150 }}><span aria-hidden="true">* </span>How many individual rates make up this total rate?</span>
              <select style={S.inp} value={count} onChange={e => setCount(e.target.value)} aria-label="Number of individual rates">
                {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}
              </select></label>
            <label style={S.label}><span style={{ width: 150 }}>Tax freight:</span>
              <input type="checkbox" checked={freight} onChange={e => setFreight(e.target.checked)} aria-label="Tax freight" /></label>
          </div>
          <p style={{ ...S.para, margin: '12px 0 0 44px' }}>Next, you will enter the sales tax agencies that make up this sales tax.</p>
          <p style={{ ...S.para, margin: '24px 0 0 44px', color: '#7a2a1c' }}>* = required field</p>
          {errorBox}
        </div>
        {prompt}
        {footer('Next ›', newRateNext, () => { setErrs([]); setPage('choice'); })}
      </section>
    );
  }

  if (page === 'new-agencies') {
    const totalRate = Number(rate) || 0;
    const draftSum = drafts.reduce((n, d) => n + (Number(d.rate) || 0), 0);
    const setDraft = (i: number, patch: Partial<AgencyDraft>) => setDrafts(ds => ds.map((d, j) => j === i ? { ...d, ...patch } : d));
    return (
      <section style={S.win} aria-label="Set Up Sales Taxes">
        <div style={S.title}>
          <span aria-hidden="true">▦</span><span>Set Up Sales Taxes</span><span style={{ flex: 1 }} />
          <button data-window="min" type="button" style={S.tbBtn} aria-label="Minimize" >_</button>
          <button data-window="max" type="button" style={S.tbBtn} aria-label="Maximize" >▢</button>
          <button type="button" style={S.tbBtn} onClick={requestClose} aria-label="Close" title="Close the sales tax wizard">✕</button>
        </div>
        <div style={S.body}>
          {header('Sales Tax Agencies')}
          <p style={S.para}>{name || 'This sales tax'} collects {fmtRate(totalRate)}% in total. Enter the agency that charges each part of the rate; the agency accounts must total the sales tax rate.</p>
          <table style={S.table}>
            <thead><tr><th scope="col" style={S.th}>Sales Tax Agency Name</th><th scope="col" style={S.th}>Sales Tax Agency ID</th><th scope="col" style={S.th}>Rate</th><th scope="col" style={S.th}>Vendor</th><th scope="col" style={S.th}>Account</th></tr></thead>
            <tbody>
              {drafts.map((d, i) => (
                <tr key={i}>
                  <td style={S.td}><input style={{ ...S.inp, width: '100%' }} value={d.name} onChange={e => setDraft(i, { name: e.target.value })} aria-label={`Agency ${i + 1} name`} /></td>
                  <td style={S.td}><input style={{ ...S.inp, width: '100%' }} value={d.id} onChange={e => setDraft(i, { id: e.target.value })} aria-label={`Agency ${i + 1} ID`} /></td>
                  <td style={S.td}><input style={{ ...S.inp, width: '100%', textAlign: 'right' }} value={d.rate} onChange={e => setDraft(i, { rate: e.target.value })} aria-label={`Agency ${i + 1} rate`} /></td>
                  <td style={S.td}><input style={{ ...S.inp, width: '100%' }} value={d.vendor} onChange={e => setDraft(i, { vendor: e.target.value })} aria-label={`Agency ${i + 1} vendor`} /></td>
                  <td style={S.td}>
                    <select style={{ ...S.inp, width: '100%' }} value={d.account} onChange={e => setDraft(i, { account: e.target.value })} aria-label={`Agency ${i + 1} account`}>
                      <option value="">—</option>
                      {ACCOUNTS_FOR_TAX().map(a => <option key={a.id} value={a.id}>{a.id} {a.desc}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ ...S.para, marginTop: 8 }} role="status">Agency rates total {fmtRate(draftSum)} of {fmtRate(totalRate)}.</p>
          {errorBox}
        </div>
        {prompt}
        {footer('Finish', newTaxFinish, () => { setErrs([]); setPage('new-rate'); })}
      </section>
    );
  }

  /* ---- View All Sales Taxes: master taxes above the selected tax's agencies ---- */
  return (
    <section style={S.win} aria-label="Set Up Sales Taxes">
      <div style={S.title}>
        <span aria-hidden="true">▦</span><span>Set Up Sales Taxes</span><span style={{ flex: 1 }} />
        <button data-window="min" type="button" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" type="button" style={S.tbBtn} aria-label="Maximize" >▢</button>
        <button type="button" style={S.tbBtn} onClick={requestClose} aria-label="Close" title="Close the sales tax wizard">✕</button>
      </div>
      <div style={S.body}>
        {header('View All Sales Taxes')}
        <p style={S.para}>Select a sales tax in the first table below. The associated sales tax agencies appear in the bottom table.</p>
        <p style={S.sub}>Sales Taxes</p>
        <table style={S.table}>
          <thead><tr><th scope="col" style={S.th}>Sales Tax Name</th><th scope="col" style={S.th}>Sales Tax ID</th><th scope="col" style={S.th}>Rate</th><th scope="col" style={S.th}>Tax Freight</th></tr></thead>
          <tbody>
            {taxes.map(t => (
              <tr key={t.id}>
                <td style={S.td}><button type="button" className="link" onClick={() => { setSelected(t.id); setSelectedAgency(''); setEditor(null); setErrs([]); }} aria-label={`Select sales tax ${t.name}`}>{t.name}{t.inactive ? ' (inactive)' : ''}</button></td>
                <td style={S.td}>{t.id}</td>
                <td style={S.td}>{fmtRate(t.rate)}</td>
                <td style={S.td}>{t.freight ? 'Yes' : 'No'}</td>
              </tr>
            ))}
            {taxes.length === 0 && <tr><td style={S.td} colSpan={4}>No sales taxes are set up in this company.</td></tr>}
          </tbody>
        </table>
        <p style={S.sub}>Sales Tax Agencies for {tax ? `${tax.name} Sales Tax` : '<Sales Tax Name> Sales Tax'}</p>
        <table style={S.table}>
          <thead><tr><th scope="col" style={S.th}>Sales Tax Agency Name</th><th scope="col" style={S.th}>Sales Tax Agency ID</th><th scope="col" style={S.th}>Rate</th><th scope="col" style={S.th}>Vendor</th><th scope="col" style={S.th}>Account</th></tr></thead>
          <tbody>
            {taxAgencies.map(a => (
              <tr key={a.id}>
                <td style={S.td}><button type="button" className="link" onClick={() => setSelectedAgency(a.id)} aria-label={`Select sales tax agency ${a.name}`}>{a.name}{a.inactive ? ' (inactive)' : ''}</button></td>
                <td style={S.td}>{a.id}</td>
                <td style={S.td}>{fmtRate(a.rate)}</td>
                <td style={S.td}>{a.vendor || '—'}</td>
                <td style={S.td}>{a.account} {ACCOUNTS.find(x => x.id === a.account)?.desc ?? ''}</td>
              </tr>
            ))}
            {taxAgencies.length === 0 && <tr><td style={S.td} colSpan={5}>{tax ? `${tax.name} has no agencies.` : 'Select a sales tax to see its agencies.'}</td></tr>}
          </tbody>
        </table>

        <div style={S.actions}>
          <button type="button" className="btn sm" onClick={() => { resetNew(); setPage('new-rate'); }}>New tax</button>
          <button type="button" className="btn sm" onClick={openEditTax} disabled={!tax}>Edit tax</button>
          <button type="button" className="btn sm" onClick={deleteTax} disabled={!tax}>Delete tax</button>
          <button type="button" className="btn sm" onClick={() => (taxAgencies.find(a => a.id === selectedAgency) ?? taxAgencies[0]) && openEditAgency((taxAgencies.find(a => a.id === selectedAgency) ?? taxAgencies[0]))} disabled={!taxAgencies.length}>Edit agency</button>
          <button type="button" className="btn sm" onClick={() => (taxAgencies.find(a => a.id === selectedAgency) ?? taxAgencies[0]) && deleteAgency((taxAgencies.find(a => a.id === selectedAgency) ?? taxAgencies[0]))} disabled={!taxAgencies.length}>Delete agency</button>
        </div>

        {editor && (
          <div style={S.card} role="group" aria-label={editor.kind === 'tax' ? 'Edit Sales Tax' : 'Edit Sales Tax Agency'}>
            <p style={S.sub}>{editor.kind === 'tax' ? 'Edit Sales Tax' : 'Edit Sales Tax Agency'}</p>
            <div style={{ display: 'grid', gap: 8, maxWidth: 460 }}>
              <label style={S.label}><span style={{ width: 150 }}>Name:</span>
                <input style={{ ...S.inp, flex: 1 }} value={editor.name} onChange={e => setEditor({ ...editor, name: e.target.value })} aria-label="Name" /></label>
              <label style={S.label}><span style={{ width: 150 }}>ID:</span>
                <input style={{ ...S.inp, flex: 1 }} value={editor.kind === 'tax' ? editor.taxId : editor.agencyId}
                  onChange={e => setEditor(editor.kind === 'tax' ? { ...editor, taxId: e.target.value } : { ...editor, agencyId: e.target.value })} aria-label="ID" /></label>
              <label style={S.label}><span style={{ width: 150 }}>Inactive:</span>
                <input type="checkbox" checked={editor.inactive} onChange={e => setEditor({ ...editor, inactive: e.target.checked })} aria-label="Inactive" /></label>
              {editor.kind === 'tax' ? (
                <label style={S.label}><span style={{ width: 150 }}>Tax freight:</span>
                  <input type="checkbox" checked={editor.freight} onChange={e => setEditor({ ...editor, freight: e.target.checked })} aria-label="Tax freight" /></label>
              ) : (
                <>
                  <label style={S.label}><span style={{ width: 150 }}>Rate:</span>
                    <input style={{ ...S.inp, width: 80, textAlign: 'right' }} value={editor.rate} onChange={e => setEditor({ ...editor, rate: e.target.value })} aria-label="Agency rate" /></label>
                  <label style={S.label}><span style={{ width: 150 }}>Vendor:</span>
                    <input style={{ ...S.inp, flex: 1 }} value={editor.vendor} onChange={e => setEditor({ ...editor, vendor: e.target.value })} aria-label="Agency vendor" /></label>
                  <label style={S.label}><span style={{ width: 150 }}>Account:</span>
                    <select style={{ ...S.inp, flex: 1 }} value={editor.account} onChange={e => setEditor({ ...editor, account: e.target.value })} aria-label="Agency account">
                      <option value="">—</option>
                      {ACCOUNTS_FOR_TAX().map(a => <option key={a.id} value={a.id}>{a.id} {a.desc}</option>)}
                    </select></label>
                </>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
              <button type="button" className="btn primary" onClick={saveEditor}>Save</button>
              <button type="button" className="btn" onClick={() => { setEditor(null); setErrs([]); }}>Cancel</button>
            </div>
          </div>
        )}

        {errorBox}
        {note && <p style={{ ...S.para, marginTop: 10 }} role="status">{note}</p>}
      </div>
      {prompt}
      {footer('Finish', requestClose, () => { setErrs([]); setNote(''); setEditor(null); setPage('choice'); })}
    </section>
  );
}
