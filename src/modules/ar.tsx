import { Fragment, useEffect, useState } from 'react';
import {
  CUSTOMERS, VENDORS, setParties,
  customerLedgerCsv, customerLedgerRows, deleteRecord, download, fmtDate, hasCardNumber, liveChart, partyDetailOf, partyIdProblem, partySaveChanged, partyTermsProblem, parseCreditLimit, referencesTo, renameReferences, vendorLedgerCsv, vendorLedgerRows, PARTY_TERMS,
} from '../demo';
import type { DemoCompany, DemoUser, Party, Period, SalesPurchDocs } from '../demo';
import { FindBox } from '../ui/common';
import { WIN } from '../ui/win-theme';
import { TYPES_1099, accountId, accountOptions, cloneDefaults, emptyCustomerDefaults, missingAccountNote, newCustomerFields, newVendorFields, termsFor, useCompanyDefaults, usableAccount } from '../defaults';
import { isPersisting, useSessionState } from '../session';
import { openHelp } from '../ui/help';

/* Look, feel, placement and navigation only. Balances, posting and reports are
   synthetic preview values; nothing here is established accounting parity.
   Placement follows the captured Fig Tree windows: p-01 customer list,
   p-03..p-08 customer tabs, p-09 vendor list, p-10..p-13 vendor tabs. */

type PartyDetail = { id: string; contact: string; address: string; terms: string; credit: number };

/* Details are read live from the stored party records (partyDetailOf), so a company
   switch never leaves the previous company's or the sample's details on screen. */

/* ---------- captured chrome (inline: this file owns no stylesheet) ---------- */

const S: Record<string, React.CSSProperties> = {
  ...WIN,
  num: { textAlign: 'right' },
};

function TBtn({ icon, label, onClick, disabled, caret, title }: {
  icon?: string; label: string; onClick?: () => void; disabled?: boolean; caret?: boolean; title?: string;
}) {
  return (
    <button type="button" style={{ ...S.tbtn, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }} onClick={onClick} disabled={disabled}
      title={title ?? (onClick ? label : `${label}: not available yet`)}>
      {icon && <span style={S.tglyph} aria-hidden="true">{icon}</span>}
      <span>{label}{caret ? ' ▾' : ''}</span>
    </button>
  );
}

function Win({ title, caption, bar, foot, onClose, children }: {
  title: string; caption?: string; bar: React.ReactNode; foot?: React.ReactNode; onClose?: () => void; children: React.ReactNode;
}) {
  return (
    <section style={S.win} aria-label={title}>
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>{title}</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={S.tbBtn} aria-label="Maximize" >▢</button>
        {onClose && <button data-window="close" style={S.tbBtn} onClick={onClose} aria-label={`Close ${title}`} title={`Close ${title}`}>✕</button>}
      </div>
      {caption && <div style={S.caption}>{caption}</div>}
      <div style={S.bar} role="toolbar" aria-label={`${title} toolbar`}>{bar}</div>
      {children}
      {foot && <div style={S.foot}>{foot}</div>}
    </section>
  );
}

/* ---------- shared helpers ---------- */

function matches(rows: Party[], find: string, field = 'Customer ID') {
  if (!find) return rows;
  const q = find.toLowerCase();
  return rows.filter(p => {
    const d = (partyDetailOf('Customer', p.id) ?? partyDetailOf('Vendor', p.id)) as PartyDetail | undefined;
    const map: Record<string, string> = {
      'Customer ID': p.id, 'Vendor ID': p.id, 'Customer Name': p.name, 'Vendor Name': p.name,
      Contact: d?.contact ?? '', 'Telephone 1': p.phone, Type: '',
    };
    return (map[field] ?? p.id).toLowerCase().includes(q);
  });
}

function nextId(kind: 'Customer' | 'Vendor', rows: Party[]) {
  const prefix = kind === 'Customer' ? 'C' : 'V';
  const top = rows.reduce((n, r) => Math.max(n, Number(r.id.replace(/\D/g, '')) || 0), 0);
  return `${prefix}${String(top + 1).padStart(3, '0')}`;
}

const TASKS: Record<'Customer' | 'Vendor', string[]> = {
  Customer: ['View sales invoices', 'View sales orders', 'View quotes', 'View payments received', 'View all jobs',
    'View item sales by customer', 'Create sales invoice', 'Create sales order', 'Create quote', 'Create receipt'],
  Vendor: ['View purchases', 'View purchase orders', 'View payments', 'View vendor credit memos',
    'Create payment', 'Create purchase', 'Create purchase order', 'Create vendor credit memo'],
};

const REPORTS: Record<'Customer' | 'Vendor', string[]> = {
  Customer: ['Aged Receivables'],
  Vendor: ['Aged Payables', 'Check Register', 'Items Purchased from Vendors'],
};

const SEARCH_FIELDS: Record<'Customer' | 'Vendor', string[]> = {
  Customer: ['Customer ID', 'Customer Name', 'Contact', 'Telephone 1', 'Type'],
  Vendor: ['Vendor ID', 'Vendor Name', 'Contact', 'Telephone 1', 'Type'],
};

/* ---------- list window (p-01 / p-09) ---------- */

function ListWindow({ kind, rows, sel, onOpen, onNew, onClose }: {
  kind: 'Customer' | 'Vendor'; rows: Party[]; sel: string | null;
  onOpen: (id: string) => void; onNew: () => void; onClose?: () => void;
}) {
  const [find, setFind] = useState('');
  const [applied, setApplied] = useState('');
  const [field, setField] = useState(SEARCH_FIELDS[kind][0]);
  const shown = matches(rows, applied, field);
  const det = (id: string) => partyDetailOf(kind, id) as PartyDetail | undefined;
  return (
    <Win title={`${kind} List`} onClose={onClose} bar={<>
      <TBtn icon="✚" label="New" onClick={onNew} />
      <TBtn icon="▤" label="Open" onClick={() => sel && onOpen(sel)} disabled={!sel}
        title={sel ? `Open ${sel} in Maintain` : 'Select a record in the grid to open it'} />
      <TBtn icon="⎙" label="Print" onClick={() => window.print()} />
      <TBtn icon="⟳" label="Refresh" onClick={() => { setFind(''); setApplied(''); setField(SEARCH_FIELDS[kind][0]); }}
        title={isPersisting() ? 'Clear the search and show all records in this company' : 'Clear the search and show all sample records in this session'} />
      <span style={{ flex: 1 }} />
    </>}>
      <div className="ph-wrap" style={S.search}>
        <span>Search for:</span>
        <input id={`${kind.toLowerCase()}-list-find`} name={`${kind.toLowerCase()}-find`} style={{ ...S.inp, width: 150 }} value={find} onChange={e => setFind(e.target.value)} placeholder="Enter Search Text" aria-label={`Search ${kind.toLowerCase()}s`} />
        <span>in</span>
        <select id={`${kind.toLowerCase()}-list-field`} name={`${kind.toLowerCase()}-find-field`} style={{ ...S.inp, width: 130 }} value={field} onChange={e => setField(e.target.value)} aria-label="Search field">
          {SEARCH_FIELDS[kind].map(f => <option key={f}>{f}</option>)}
        </select>
        <button className="btn sm" onClick={() => setApplied(find)} disabled={!find} title={find ? 'Filter the list' : 'Type text to search'}>Search</button>
        <button className="btn sm" onClick={() => { setFind(''); setApplied(''); }}>Clear Search</button>
        <span style={{ flex: 1 }} />
        <strong style={{ fontSize: 15 }}>{kind} List</strong>
      </div>
      <div className="ph-stack" style={S.panel}>
        <div className="ph-tasks" style={S.tasks}>
          <strong>Tasks</strong>
          <ul style={{ listStyle: 'none', margin: '4px 0 10px', padding: 0, lineHeight: '16px' }}>
            {TASKS[kind].map(t => <li key={t}><span style={{ color: '#2c4632', fontSize: 11 }} title="Shortcut: not available yet">{t}</span></li>)}
          </ul>
          <strong>Reports</strong>
          <ul style={{ listStyle: 'none', margin: '4px 0 10px', padding: 0, lineHeight: '16px' }}>
            {REPORTS[kind].map(t => <li key={t}><span style={{ color: '#2c4632', fontSize: 11 }} title="Report: not available yet">{t}</span></li>)}
          </ul>
          <div style={{ textAlign: 'right', fontSize: 11, marginBottom: 10 }}>More Shortcuts ▸</div>
          <button className="btn sm" disabled style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            title="Open the module from the navigation pane">
            <span aria-hidden="true">👤</span>{kind === 'Customer' ? 'Customers & Sales' : 'Vendors & Purchases'}
          </button>
          <p style={{ margin: '14px 0 0', fontWeight: 700, fontSize: 12 }}>{kind}s Listed: {shown.length}</p>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="grid compact" aria-label={`${kind} list`}>
            <thead>
              <tr>
                <th scope="col">{kind} ID ▾</th><th scope="col">{kind} Name</th><th scope="col">Contact</th>
                <th scope="col">Telephone 1</th><th scope="col">Type</th><th scope="col" style={S.num}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(p => (
                <tr key={p.id} style={p.id === sel ? { background: '#e6eef8' } : undefined} onClick={() => onOpen(p.id)}>
                  <td><button className="link" style={{ fontSize: 'inherit' }} onClick={() => onOpen(p.id)}>{p.id}</button></td>
                  <td>{p.name || <span className="muted">(unnamed)</span>}</td>
                  <td>{det(p.id)?.contact ?? ''}</td>
                  <td>{p.phone}</td>
                  <td><span className="muted">—</span></td>
                  <td style={S.num}>{p.balance.toFixed(2)}</td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={6}>No {kind.toLowerCase()} records match this search. Clear Search to see all.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div style={S.foot}>{isPersisting()
        ? `${kind} records are saved with this company. The ageing report shows one balance-forward line per party unless ${kind === 'Customer' ? 'invoices' : 'bills'} are recorded.`
        : `Sample ${kind.toLowerCase()} records that are not saved. Balances are zero: no ${kind === 'Customer' ? 'invoices' : 'bills'} exist in this demo. Type is blank because the sample records carry no party types.`}</div>
    </Win>
  );
}

/* ---------- maintain window shell (p-03 / p-10) ---------- */

const CUSTOMER_TABS = ['General', 'Contacts', 'Addresses', 'History', 'Sales Info', 'Payment & Credit'];
const CUSTOMER_CUSTOM_LABELS = ['Second Contact', 'Reference', 'Mailing List?', 'Multiple Sites?', ''];
const VENDOR_TABS = ['General', 'Addresses', 'History', 'Purchase Info'];

/* Unsaved edits per record, kept in the session store (not autosaved) so leaving the module and coming back keeps them. */
type PartyDraft = { base: Party; v: Record<string, string>; b: Record<string, boolean> };

function PartyWorkspace({ kind }: { kind: 'Customer' | 'Vendor' }) {
  const seed = kind === 'Customer' ? CUSTOMERS : VENDORS;
  const [drafts, setDrafts] = useSessionState<Record<string, PartyDraft>>(`party.drafts.${kind}`, {}, false);
  // Rows are the stored seed only: an unsaved draft never joins the stored list.
  const [rows, setRows] = useState<Party[]>(() => [...seed]);
  // A draft left behind by navigating away reopens as the pending form, not a stored row.
  const [pending, setPending] = useState<Party | null>(() => Object.values(drafts).find(d => !seed.some(s => s.id === d.base.id))?.base ?? null);
  // Selection is kept with the drafts so returning to the module reopens the same record.
  const [sel, setSel] = useSessionState<string | null>(`party.sel.${kind}`, seed[0]?.id ?? null, false);
  const [notice, setNotice] = useState('');
  const row = rows.find(p => p.id === sel) ?? rows[0];
  // New opens an unsaved draft form only: nothing is stored until a valid
  // Save inserts the row once. Navigating away drops the draft with no revision bump.
  const addNew = () => { setPending({ id: nextId(kind, [...rows, ...(pending ? [pending] : [])]), name: '', phone: '', balance: 0 }); setSel(null); setNotice(''); };
  // Mirror the on-screen list into the company document array so an autosave carries it.
  useEffect(() => { setParties(kind === 'Customer' ? 'customer' : 'vendor', rows); }, [rows, kind]);
  const kindKey = kind.toLowerCase() as 'customer' | 'vendor';
  const changeId = (from: string, to: string): string => {
    const problem = partyIdProblem(rows, from, to);
    if (problem) return problem;
    const next = to.trim();
    if (next === from) return '';
    renameReferences(kindKey, from, next);
    setRows(ls => ls.map(p => (p.id === from ? { ...p, id: next } : p)));
    setDrafts(ds => { const { [from]: moved, ...rest } = ds; return moved ? { ...rest, [next]: { ...moved, base: { ...moved.base, id: next } } } : rest; });
    setSel(next);
    setNotice(`Renamed ${from} to ${next}. Every invoice, bill, ledger and report now shows ${next}.`);
    return '';
  };
  const deleteParty = (id: string): string => {
    const uses = referencesTo(kindKey, id);
    if (uses.length) return `${id} cannot be deleted: used by ${uses.map(u => `${u.count} ${u.where}`).join(', ')}. Mark it Inactive instead.`;
    deleteRecord(kindKey, id);
    setRows(ls => ls.filter(p => p.id !== id));
    setDraft(id, null);
    setSel(rows.find(p => p.id !== id)?.id ?? null);
    setNotice(`Deleted ${id}.`);
    return '';
  };
  const setDraft = (id: string, d: PartyDraft | null) => setDrafts(ds => {
    if (!d && !(id in ds)) return ds;
    const next = { ...ds };
    if (d) next[id] = d; else delete next[id];
    return next;
  });
  const save = (p: Party) => {
    if (!rows.some(x => x.id === p.id)) {
      // A new valid Save inserts the row once (existing updater assumes row exists).
      setRows(ls => (ls.some(x => x.id === p.id) ? ls.map(x => (x.id === p.id ? p : x)) : [...ls, p]));
    } else {
      setRows(ls => ls.map(x => (x.id === p.id ? p : x)));
    }
    setDraft(p.id, null); setPending(null);
  };
  const shownBase = pending ?? row;
  if (!row && !pending) return (
    <div>
      <ListWindow kind={kind} rows={rows} sel={null} onOpen={(id) => { setPending(null); setSel(id); }} onNew={addNew} />
      <p className="muted">No {kind.toLowerCase()} records in this company yet. Use New to add the first one.</p>
    </div>
  );
  const det = partyDetailOf(kind, shownBase.id) as PartyDetail | undefined;
  return (
    <div>
      <ListWindow kind={kind} rows={rows} sel={pending ? null : shownBase.id} onOpen={(id) => { setPending(null); setSel(id); }} onNew={addNew} />
      {notice && <p className="muted" role="status">{notice}</p>}
      <MaintainTabs kind={kind.toLowerCase() as 'customer' | 'vendor'} key={shownBase.id} base={shownBase} detail={det}
        onSave={save} onNew={addNew} draft={drafts[shownBase.id]} onDraft={d => setDraft(shownBase.id, d)}
        onChangeId={changeId} onDelete={deleteParty} />
    </div>
  );
}

export function CustomerWorkspace() { return <PartyWorkspace kind="Customer" />; }
export function VendorWorkspace() { return <PartyWorkspace kind="Vendor" />; }

/* ---------- maintain tabs ---------- */

function L({ children }: { children: React.ReactNode }) { return <div style={S.label}>{children}</div>; }

/* Customer and contact fields share keys but must not share ids or names. */
export const CUSTOMER_FIELD_PREFIX = 'party';
export const CONTACT_FIELD_PREFIX = 'contact';
export function partyFieldId(prefix: string, k: string) { return `${prefix}-${k}`; }
export function partyFieldLabel(label: string | undefined, k: string) {
  const caption = label?.replace(/\s*[:*]\s*$/, '').trim();
  return caption || k;
}

/* The contact form's fields, in screen order; the id prefix keeps them apart from the customer form. */
export const CONTACT_FIELDS: { k: string; label: string; width?: number; options?: string[] }[] = [
  { k: 'name', label: 'Company name' },
  { k: 'jobTitle', label: 'Job title' },
  { k: 'phone1', label: 'Telephone 1', width: 145 },
  { k: 'phone2', label: 'Telephone 2', width: 145 },
  { k: 'fax', label: 'Fax', width: 145 },
  { k: 'email', label: 'E-mail', width: 145 },
  { k: 'gender', label: 'Gender', width: 110, options: ['', 'Unknown', 'Female', 'Male'] },
];
export const CONTACT_EXTRA_LABELS = { nameTitle: 'Title', addrKind: 'Address', useCompany: 'Use' } as const;

function Text({ k, v, set, width, readOnly, placeholder, label, prefix }: {
  k: string; v: Record<string, string>; set: (k: string, x: string) => void; width?: number | string; readOnly?: boolean; placeholder?: string;
  label?: string; prefix?: string;
}) {
  // The contact form shares labels but must not share values with the general tab.
  const key = prefix === CONTACT_FIELD_PREFIX ? `contact_${k}` : k;
  return <input id={partyFieldId(prefix ?? CUSTOMER_FIELD_PREFIX, k)} name={key} style={{ ...S.inp, width: width ?? '100%', background: readOnly ? '#e3dfd0' : '#fff' }} value={v[key] ?? ''} readOnly={readOnly} placeholder={placeholder} onChange={e => set(key, e.target.value)} aria-label={partyFieldLabel(label, k)} />;
}

function Pick({ k, v, set, options, width, label, prefix }: {
  k: string; v: Record<string, string>; set: (k: string, x: string) => void; options: string[]; width?: number | string;
  label?: string; prefix?: string;
}) {
  const key = prefix === CONTACT_FIELD_PREFIX ? `contact_${k}` : k;
  return (
    <select id={partyFieldId(prefix ?? CUSTOMER_FIELD_PREFIX, k)} name={key} style={{ ...S.inp, width: width ?? '100%' }} value={v[key] ?? ''} onChange={e => set(key, e.target.value)} aria-label={partyFieldLabel(label, k)}>
      {options.map(o => <option key={o}>{o}</option>)}
    </select>
  );
}

function Chk({ k, b, set, children }: { k: string; b: Record<string, boolean>; set: (k: string, x: boolean) => void; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 12 }}>
      <input id={`party-${k}`} name={k} type="checkbox" checked={b[k]} onChange={e => set(k, e.target.checked)} />{children}
    </label>
  );
}

const CUSTOMER_TYPES = ['', 'Commercial', 'Individual', 'Retail', 'Wholesale'];
const SALES_REPS = ['', 'Sales Rep A', 'Sales Rep B'];
const SHIP_VIA = ['Airborne', 'FedEx', 'UPS', 'US Mail', 'Customer pickup'];
const PRICE_LEVELS = ['Price Level 1', 'Price Level 2', 'Price Level 3'];
const VENDOR_TYPES = ['', 'Supplier', 'Subcontractor', 'Service'];
const PERIOD_LABELS = ['Dec 31, 2026', 'Nov 30, 2026', 'Oct 31, 2026', 'Sep 30, 2026', 'Aug 31, 2026', 'Jul 31, 2026',
  'Jun 30, 2026', 'May 31, 2026', 'Apr 30, 2026', 'Mar 31, 2026', 'Feb 28, 2026', 'Jan 31, 2026'];

export function MaintainTabs({ kind, base, detail, onSave, onNew, draft, onDraft, onChangeId, onDelete }: {
  kind: 'customer' | 'vendor'; base: Party; detail: PartyDetail | undefined;
  onSave: (p: Party) => void; onNew: () => void; draft?: PartyDraft; onDraft: (d: PartyDraft | null) => void;
  onChangeId?: (from: string, to: string) => string; onDelete?: (id: string) => string;
}) {
  const [idDialog, setIdDialog] = useState<string | null>(null);
  const [idError, setIdError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tabs = kind === 'customer' ? CUSTOMER_TABS : VENDOR_TABS;
  const [companyDefaults] = useCompanyDefaults();
  const blankParty = !base.name;
  const vendorDefaults = companyDefaults.vendors;
  const customerDefaults = { ...emptyCustomerDefaults(), ...companyDefaults.customers };
  const accountChoices = accountOptions();
  // Saved Default Information applies to a new record of its own kind; a customer
  // never reads vendor defaults and a vendor never reads customer defaults.
  const freshVendor = blankParty && kind === 'vendor' ? newVendorFields(vendorDefaults) : undefined;
  const freshCustomer = blankParty && kind === 'customer' ? newCustomerFields(customerDefaults) : undefined;
  const expenseNote = blankParty && kind === 'vendor' ? missingAccountNote(vendorDefaults.expenseAccount) : '';
  const [tab, setTab] = useState('General');
  const seedV = (): Record<string, string> => {
    const defaults: Record<string, string> = {
    name: base.name, phone1: base.phone, phone2: '', fax: '', email: '', web: '',
    billContact: '', accountNo: '', addr1: '', addr2: '', city: '', st: '', zip: '',
    country: 'USA', salesTax: 'Tax code 1', custType: '', custom1: '', custom2: '', custom3: '', custom4: '', custom5: '',
    salRep: '', glSales: freshCustomer?.glSales ?? '', openPO: '', shipVia: 'Airborne', resale: '', priceLevel: 'Price Level 1',
    cardName: '', cardAddr: '', cardCity: '', cardSt: '', cardZip: '', cardCountry: 'USA', cardNo: '', expMonth: '', expYear: '',
    payMethod: 'Check', cashAccount: '', vendorType: '', type1099: freshVendor?.type1099 ?? 'None', expenseAcct: freshVendor?.expenseAcct ?? '', purchaseRep: '', taxId: '',
    since: 'Dec 5, 2026', lastInvDate: '', lastInvAmt: '0.00', lastPayDate: '', lastPayAmt: '0.00', avgDays: '', lastStmt: '',
    nameTitle: 'Title', gender: '', jobTitle: '', terms: freshVendor?.terms ?? freshCustomer?.terms ?? 'Use default terms', useCompany: 'Company Name', addrKind: 'Bill To',
    copyTo: kind === 'customer' ? 'Ship to Address 1' : 'Remit to Address 1',
    defPay: 'Mailing Address', defPO: 'Mailing Address', defShip: 'Mailing Address',
    };
    // What this record saved wins over the defaults; the name and phone always come
    // from the list row, and the limit is stored as whole cents.
    return {
      ...defaults, ...(base.details ?? {}),
      name: base.name, phone1: base.phone,
      creditLimit: base.creditLimitCents !== undefined
        ? (base.creditLimitCents / 100).toFixed(2)
        : (((kind === 'customer' ? customerDefaults.creditLimit : vendorDefaults.creditLimit) || '0.00')),
    };
  };
  const seedB = (): Record<string, boolean> => ({
    prospect: false, inactive: false, defaultShipContact: false, emailRep: false, replaceItem: false,
    useLastReceipt: true, useDefaultTerms: true,
    ...(base.flags ?? {}),
  });
  const [v, setV] = useState<Record<string, string>>(() => draft?.v ?? seedV());
  const [b, setB] = useState<Record<string, boolean>>(() => draft?.b ?? seedB());
  const termDefaults = kind === 'customer' ? customerDefaults : vendorDefaults;
  const termsOptions = Array.from(new Set([...PARTY_TERMS.filter(Boolean), ...(termDefaults.terms ? [termDefaults.terms] : [])]));
  const termsShown = { ...termsFor(termDefaults, v.terms), creditLimit: v.creditLimit || '0.00' };
  // Keep edits that differ from a fresh record; a clean record leaves no draft behind.
  useEffect(() => {
    const clean = JSON.stringify(v) === JSON.stringify(seedV()) && JSON.stringify(b) === JSON.stringify(seedB());
    onDraft(clean ? null : { base, v, b });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, b]);
  const [batch, setBatch] = useState<'Paper form' | 'E-mail'>('Paper form');
  const [replaceWith, setReplaceWith] = useState<'UPC/SKU' | 'Part number'>('UPC/SKU');
  const [saved, setSaved] = useState('');
  const set = (k: string, x: string) => setV(s => ({ ...s, [k]: x }));
  const setb = (k: string, x: boolean) => setB(s => ({ ...s, [k]: x }));
  const idLabel = kind === 'customer' ? 'Customer' : 'Vendor';

  function save(andNew = false) {
    if (!v.name.trim()) { setSaved('Enter a name before saving. Nothing was changed.'); return; }
    const termsProblem = partyTermsProblem(v.terms);
    if (termsProblem) { setSaved(termsProblem); return; }
    const limit = parseCreditLimit(v.creditLimit);
    if ('error' in limit) { setSaved(limit.error); return; }
    // Every value on every tab is stored with the company. A credit limit is kept
    // separately as whole cents, so it is the one field not copied into details.
    // A full card number is never stored: only the last four digits are kept (card 320).
    // A Luhn-valid 13-19 digit run anywhere else is refused with the same sentence.
    const cardProblem = Object.entries(v).find(([key, value]) => key !== 'cardNo' && hasCardNumber(value));
    if (cardProblem) { setSaved('Customer and vendor card numbers are not stored; keep only the last four digits. Nothing changed.'); return; }
    const cardDigits = (v.cardNo ?? '').replace(/\D/g, '');
    const details = Object.fromEntries(Object.entries({ ...v, cardNo: cardDigits.length > 4 ? `•••• ${cardDigits.slice(-4)}` : v.cardNo }).filter(([key]) => key !== 'creditLimit'));
    const tooLong = Object.entries(details).find(([key, value]) => key.length > 80 || value.length > 500);
    if (tooLong) { setSaved(`The ${tooLong[0]} value is too long; keep it to 500 characters. Nothing changed.`); return; }
    const next: Party = { ...base, name: v.name.trim(), phone: v.phone1, details, flags: { ...b }, creditLimitCents: limit.cents };
    if (!partySaveChanged(base, next)) {
      setSaved(`${base.id} was not changed, so nothing was saved.`);
      if (andNew) onNew();
      return;
    }
    onSave(next);
    setSaved(`Updated ${base.id}.`);
    if (andNew) onNew();
  }
  function reset() { setV(seedV()); setB(seedB()); setSaved(''); }

  /* ---- sub-layouts ---- */

  const addressSplit = (
    <div style={{ display: 'grid', gridTemplateColumns: '129px 25px 36px', gap: 3 }}>
      <Text k="city" v={v} set={set} label="City" />
      <Text k="st" v={v} set={set} label="ST" />
      <Text k="zip" v={v} set={set} label="Zip" />
    </div>
  );

  const generalCustomer = (
    <>
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '118px 1fr 1fr', columnGap: 8, rowGap: 6, marginTop: 10 }}>
        <L>Bill to contact:</L>
        <div><Text k="billContact" v={v} set={set} width={230} label="Bill to contact" /></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Customer type:</L><Pick k="custType" v={v} set={set} options={CUSTOMER_TYPES} width={90} label="Customer type" />
        </div>

        <L>Account number:</L>
        <div><Text k="accountNo" v={v} set={set} width={230} label="Account number" /></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Telephone 1:</L><Text k="phone1" v={v} set={set} width={199} label="Telephone 1" />
        </div>

        <L>Billing address:</L>
        <div style={{ display: 'grid', gap: 3 }}>
          <Text k="addr1" v={v} set={set} width={230} label="Billing address" />
          <Text k="addr2" v={v} set={set} width={230} label="Billing address line 2" />
        </div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Telephone 2:</L><Text k="phone2" v={v} set={set} width={199} label="Telephone 2" />
        </div>

        <L>City, ST, Zip:</L>
        <div>{addressSplit}</div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Fax:</L><Text k="fax" v={v} set={set} width={199} label="Fax" />
        </div>

        <L>Country:</L>
        <div><Text k="country" v={v} set={set} width={148} label="Country" /></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>E-mail:</L>
          <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}><Text k="email" v={v} set={set} width={199} label="E-mail" /></div>
        </div>

        <L>Sales tax:</L>
        <div><Pick k="salesTax" v={v} set={set} options={['Tax code 1', 'Tax code 2', 'Non-taxable']} width={148} label="Sales tax" /></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Web site:</L>
          <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}><Text k="web" v={v} set={set} width={199} label="Web site" /></div>
        </div>

        <span /><div><button className="btn sm" disabled title="This address is already used as the ship-to address in this demo">Copy to Ship Address 1</button></div><span />
      </div>
      {customFields(freshCustomer?.customLabels.some(Boolean) ? freshCustomer.customLabels : CUSTOMER_CUSTOM_LABELS)}
    </>
  );

  const generalVendor = (
    <>
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '118px 1fr 1fr', columnGap: 8, rowGap: 6, marginTop: 10 }}>
        <L>Contact:</L>
        <div><Text k="billContact" v={v} set={set} width={193} label="Contact" /></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Vendor Type:</L><Pick k="vendorType" v={v} set={set} options={VENDOR_TYPES} width={110} label="Vendor Type" />
        </div>

        <L>Account Number:</L>
        <div><Text k="accountNo" v={v} set={set} width={193} label="Account Number" /></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>1099 Type:</L><Pick k="type1099" v={v} set={set} options={TYPES_1099} width={90} label="1099 Type" />
        </div>

        <L>Mailing Address:</L>
        <div><Text k="addr1" v={v} set={set} width={193} label="Mailing Address" /></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>*Expense Account:</L>
          <div>
            <Pick k="expenseAcct" v={v} set={set} options={accountChoices.map(o => o.label)} width={145} label="Expense Account" />
            {expenseNote && <div role="note" style={{ ...S.hint, marginTop: 2 }}>{expenseNote}</div>}
          </div>
        </div>

        <L>City, ST, Zip:</L>
        <div>{addressSplit}</div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Telephone 1:</L><Text k="phone1" v={v} set={set} width={140} label="Telephone 1" />
        </div>

        <L>Country:</L>
        <div><Text k="country" v={v} set={set} width={148} label="Country" /></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Telephone 2:</L><Text k="phone2" v={v} set={set} width={140} label="Telephone 2" />
        </div>

        <span /><div><button className="btn sm" disabled title="This address is already used as the remit-to address in this demo">Copy to Remit To Address 1</button></div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Fax:</L><Text k="fax" v={v} set={set} width={140} label="Fax" />
        </div>

        <span /><span />
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>E-mail:</L>
          <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}><Text k="email" v={v} set={set} width={140} label="E-mail" /></div>
        </div>

        <span /><span />
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', columnGap: 6, alignItems: 'center' }}>
          <L>Web Site:</L>
          <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}><Text k="web" v={v} set={set} width={140} label="Web Site" /></div>
        </div>
      </div>
      {freshVendor ? customFields(freshVendor.customLabels, freshVendor.customOn) : customFields(['Office Manager', 'Account Rep', 'Special Note', '', ''])}
    </>
  );

  function customFields(labels: string[], on?: boolean[]) {
    const keys = ['custom1', 'custom2', 'custom3', 'custom4', 'custom5'];
    return (
      <div style={S.group}>
        <span style={S.legend}>Customizable Fields</span>
        <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: 'repeat(3, auto)', gridAutoFlow: 'column', columnGap: 26, rowGap: 6 }}>
          {labels.map((label, i) => (
            <div key={i}>
              <div style={{ fontSize: 12 }}>{i + 1}. {label}</div>
              <Text k={keys[i]} v={v} set={set} width={187} readOnly={!label || on?.[i] === false} label={label ? `${i + 1}. ${label}` : `Custom field ${i + 1}`} />
            </div>
          ))}
        </div>
        <div style={{ textAlign: 'right', marginTop: 8 }}>
          <span style={{ color: '#2c4632', textDecoration: 'underline', fontSize: 11 }} title="Field customisation is not available yet">Customize these fields for your business</span>
        </div>
      </div>
    );
  }

  const contactsTab = (
    <>
      <div style={S.group}>
        <span style={S.legend}>Contact Selection</span>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span>Select a contact:</span>
          <select id="contact-select" name="contact" style={{ ...S.inp, flex: 1 }} aria-label="Select a contact"><option>{detail?.contact || '(no contacts)'}</option></select>
          <button className="btn sm" disabled title="Contacts are not stored; edit the bill-to contact fields below">New Contact</button>
          <button className="btn sm" disabled title="Contacts are not stored; edit the bill-to contact fields below">Save Contact</button>
          <button className="btn sm" disabled title="Contacts are not stored; edit the bill-to contact fields below">Delete Contact</button>
        </div>
      </div>
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
        <div style={S.group}>
          <span style={S.legend}>Contact Information</span>
          <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '84px 1fr', columnGap: 6, rowGap: 4, alignItems: 'center' }}>
            <L>Contact name:</L>
            <div style={{ display: 'grid', gridTemplateColumns: '50px 1fr 32px 52px 44px', gap: 2 }}>
              <Pick k="nameTitle" v={v} set={set} options={['Title', 'Mr.', 'Ms.', 'Dr.']} prefix={CONTACT_FIELD_PREFIX} label={CONTACT_EXTRA_LABELS.nameTitle} />
              <Text k="first" v={v} set={set} prefix={CONTACT_FIELD_PREFIX} placeholder="First" label="First name" />
              <Text k="mi" v={v} set={set} prefix={CONTACT_FIELD_PREFIX} placeholder="MI" label="MI" />
              <Text k="last" v={v} set={set} prefix={CONTACT_FIELD_PREFIX} placeholder="Last" label="Last name" />
              <Text k="suffix" v={v} set={set} prefix={CONTACT_FIELD_PREFIX} placeholder="Suffix" label="Suffix" />
            </div>
            {CONTACT_FIELDS.map(f => (
              <Fragment key={f.k}>
                <L>{f.label}:</L>
                {f.options
                  ? <Pick k={f.k} v={v} set={set} options={f.options} width={f.width} prefix={CONTACT_FIELD_PREFIX} label={f.label} />
                  : <Text k={f.k} v={v} set={set} width={f.width} prefix={CONTACT_FIELD_PREFIX} label={f.label} />}
              </Fragment>
            ))}
          </div>
          <p style={{ fontWeight: 700, fontSize: 11, margin: '8px 0 0' }}>This is the bill to contact for this customer.</p>
        </div>
        <div style={S.group}>
          <span style={S.legend}>Address Information</span>
          <div style={{ display: 'grid', gridTemplateColumns: '70px 1fr auto', columnGap: 6, rowGap: 6, alignItems: 'center' }}>
            <L>Address:</L><Pick k="addrKind" v={v} set={set} options={['Bill To', 'Ship To']} prefix={CONTACT_FIELD_PREFIX} label={CONTACT_EXTRA_LABELS.addrKind} /><button className="btn sm" disabled style={{ padding: '3px 6px' }} title="Only the bill-to address is editable in this demo">New Address</button>
            <span /><span style={{ textAlign: 'right' }}><button className="btn sm" disabled style={{ padding: '3px 6px' }} title="Only the bill-to address is editable in this demo">Edit Address</button></span><span />
          </div>
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 12 }}>Notes:</div>
            <textarea id="contact-notes" name="contact_notes" style={{ ...S.inp, width: '100%', height: 56, resize: 'none' }} aria-label="Notes" value={v.contact_notes ?? ''} onChange={e => set('contact_notes', e.target.value)} />
            <div style={{ fontSize: 10, color: '#7a7666', textAlign: 'right' }}>Use Ctrl+Enter to move to the next line.</div>
          </div>
          <div style={{ marginTop: 10 }}>
            <Chk k="defaultShipContact" b={b} set={setb}>This is the default ship-to contact for this customer.</Chk>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
              <span>Use</span><Pick k="useCompany" v={v} set={set} options={['Company Name']} width={100} prefix={CONTACT_FIELD_PREFIX} label={CONTACT_EXTRA_LABELS.useCompany} /><span>in the ship-to address.</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );

  const customerAddresses = (
    <>
      <div style={{ display: 'flex', gap: 40, marginTop: 6 }}>
        <div style={{ fontSize: 12 }}>Billing address: <span style={{ color: '#7a7666' }}>{v.addr1 || '—'} {v.city} {v.st} {v.zip}</span></div>
        <div style={{ fontSize: 12 }}>Billing sales tax: <span style={{ color: '#7a7666' }}>{v.salesTax}</span></div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '18px 0 6px' }}>
        <span>Copy billing address to:</span>
        <Pick k="copyTo" v={v} set={set} options={['Ship to Address 1']} width={150} label="Copy billing address to" />
        <button className="btn sm" disabled title="Address 1 already mirrors the billing address here">Copy</button>
      </div>
      <table className="grid compact" aria-label="Ship-to addresses">
        <thead><tr><th scope="col" style={{ width: 44 }}>Ship to</th><th scope="col">Address Line 1</th><th scope="col">Address Line 2</th><th scope="col">City</th><th scope="col" style={{ width: 44 }}>ST</th><th scope="col">Zip Code</th><th scope="col">Country</th><th scope="col">Sales Tax</th></tr></thead>
        <tbody>
          {Array.from({ length: 11 }, (_, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>{i === 0 ? v.addr1 : ''}</td><td />
              <td>{i === 0 ? v.city : ''}</td><td>{i === 0 ? v.st : ''}</td><td>{i === 0 ? v.zip : ''}</td>
              <td>{i === 0 ? v.country : ''}</td><td>{i === 0 ? v.salesTax : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  const historyGrid = (cols: [string, string]) => (
    <table className="grid compact" aria-label="Period history">
      <thead><tr><th scope="col" style={{ width: '50%' }}>Period</th><th scope="col" style={S.num}>{cols[0]}</th><th scope="col" style={S.num}>{cols[1]}</th></tr></thead>
      <tbody>{PERIOD_LABELS.map(p => <tr key={p}><td>{p}</td><td /><td /></tr>)}</tbody>
    </table>
  );

  const historyTab = (
    <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1.1fr', gap: 26, marginTop: 6, alignItems: 'start' }}>
      <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '124px 1fr', columnGap: 6, rowGap: 10, alignItems: 'center' }}>
        <L>{kind === 'customer' ? 'Customer' : 'Vendor'} since:</L><Pick k="since" v={v} set={set} options={['Dec 5, 2026', 'Nov 30, 2026']} width={98} label={`${kind === 'customer' ? 'Customer' : 'Vendor'} since`} />
        <L>Last invoice date:</L><Pick k="lastInvDate" v={v} set={set} options={['', 'Dec 1, 2026', 'Nov 12, 2026']} width={98} label="Last invoice date" />
        <L>Last invoice amount:</L><Text k="lastInvAmt" v={v} set={set} width={98} readOnly label="Last invoice amount" />
        <L>Last payment date:</L><Pick k="lastPayDate" v={v} set={set} options={['', 'Dec 3, 2026', 'Nov 20, 2026']} width={98} label="Last payment date" />
        <L>Last payment amount:</L><Text k="lastPayAmt" v={v} set={set} width={98} readOnly label="Last payment amount" />
        {kind === 'customer' && <><L>Avg days to pay invoices:</L><Text k="avgDays" v={v} set={set} width={98} readOnly label="Avg days to pay invoices" /></>}
        {kind === 'customer' && <><L>Last statement date:</L><Pick k="lastStmt" v={v} set={set} options={['', 'Nov 30, 2026']} width={98} label="Last statement date" /></>}
      </div>
      <div>
        {historyGrid(kind === 'customer' ? ['Sales', 'Receipts'] : ['Payments', 'Purchases'])}
        <div style={{ textAlign: 'center', marginTop: 10 }}>
          <button className="btn sm" disabled title="Beginning balances are not stored; the history grid is read-only">{kind === 'customer' ? 'Customer' : 'Vendor'} Beginning Balances</button>
        </div>
      </div>
    </div>
  );

  const salesInfo = (
    <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: 12, marginTop: 10 }}>
      <div style={S.group}>
        <span style={S.legend}>Sales Defaults</span>
        <div style={{ display: 'grid', gridTemplateColumns: '104px 1fr auto', columnGap: 6, rowGap: 6, alignItems: 'center' }}>
          <L>Sales rep:</L><Pick k="salRep" v={v} set={set} options={SALES_REPS} width={84} label="Sales rep" /><span />
          <L>*GL sales account:</L><Pick k="glSales" v={v} set={set} options={accountChoices.map(o => o.label)} width={84} label="GL sales account" />
          <span>{freshCustomer?.glSalesNote ? <span role="note">Default {freshCustomer.glSalesNote.toLowerCase()}</span> : null}</span>
          <L>Open PO number:</L><Text k="openPO" v={v} set={set} width={175} label="Open PO number" /><span />
          <L>Ship via:</L><Pick k="shipVia" v={v} set={set} options={SHIP_VIA} width={84} label="Ship via" />
          <span style={{ color: '#2c4632', textDecoration: 'underline', fontSize: 11 }} title="Ship method editing is not available yet">Customize the ship methods</span>
          <L>Resale number:</L><Text k="resale" v={v} set={set} width={175} label="Resale number" /><span />
          <L>Pricing level:</L><Pick k="priceLevel" v={v} set={set} options={PRICE_LEVELS} width={84} label="Pricing level" />
          <span style={{ color: '#2c4632', textDecoration: 'underline', fontSize: 11 }} title="Price level editing is not available yet">Customize the price levels</span>
        </div>
      </div>
      <div style={S.group}>
        <span style={S.legend}>Form Options</span>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', fontSize: 12 }}>
          <span style={{ color: '#2c4632', textDecoration: 'underline' }}>Batch delivery method:</span>
          {(['Paper form', 'E-mail'] as const).map(o => (
            <label key={o} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" id={`batch-${kind}-${o}`} aria-label={`Batch delivery method: ${o}`} name={`batch-${kind}`} checked={batch === o} onChange={() => setBatch(o)} />{o}
            </label>
          ))}
        </div>
        <div style={{ marginTop: 14 }}><Chk k="emailRep" b={b} set={setb}>E-mail {kind === 'customer' ? 'sales' : 'purchase'} rep when using batch processing to send forms</Chk></div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 16 }}>
          <Chk k="replaceItem" b={b} set={setb}>Replace item ID with:</Chk>
          {(['UPC/SKU', 'Part number'] as const).map(o => (
            <label key={o} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 12 }}>
              <input type="radio" id={`replace-${kind}-${o}`} aria-label={`Replace item ID with: ${o}`} name={`replace-${kind}`} checked={replaceWith === o} disabled={!b.replaceItem} onChange={() => setReplaceWith(o)} />{o}
            </label>
          ))}
        </div>
      </div>
    </div>
  );

  const paymentCredit = (
    <>
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1.05fr 1fr', gap: 12, marginTop: 10 }}>
        <div style={S.group}>
          <span style={S.legend}>Credit Card Information</span>
          <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '106px 1fr', columnGap: 6, rowGap: 5, alignItems: 'center' }}>
            <L>Cardholder's name:</L><Text k="cardName" v={v} set={set} width={195} label="Cardholder's name" />
            <L>Address:</L><Text k="cardAddr" v={v} set={set} width={195} label="Address" />
            <L>City, ST, Zip:</L>
            <div style={{ display: 'grid', gridTemplateColumns: '129px 25px 36px', gap: 3 }}>
              <Text k="cardCity" v={v} set={set} label="City" /><Text k="cardSt" v={v} set={set} label="ST" /><Text k="cardZip" v={v} set={set} label="Zip" />
            </div>
            <L>Country:</L><Text k="cardCountry" v={v} set={set} width={130} label="Country" />
            <L>Credit card number:</L><Text k="cardNo" v={v} set={set} width={135} label="Credit card number" />
            <L>Expiration date:</L>
            <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
              <Text k="expMonth" v={v} set={set} width={30} label="Expiration month" /><span>/</span><Text k="expYear" v={v} set={set} width={30} label="Expiration year" /><span style={{ fontSize: 11 }}>(MM/YY)</span>
            </div>
          </div>
        </div>
        <div style={S.group}>
          <span style={S.legend}>Terms and Credit</span>
          <Pick k="terms" v={v} set={set} options={termsOptions} width={160} label="Terms" />
          <div style={{ marginTop: 14, fontSize: 12, lineHeight: '16px' }}>
            <div>Net due in {termsShown.netDays} days</div>
            <div>Discount in {termsShown.discDays} days</div>
            <div>Discount Percent: {termsShown.discPct} %</div>
            <div style={{ display: 'grid', gridTemplateColumns: '110px 90px', alignItems: 'center', gap: 4 }}>
              <span>Credit Limit: $</span><Text k="creditLimit" v={v} set={set} width={90} label="Credit Limit" />
            </div>
            <div>Credit status: {blankParty ? (customerDefaults.creditStatus || '(not set)') : 'Notify over limit'}</div>
          </div>
        </div>
      </div>
      <div style={S.group}>
        <span style={S.legend}>Receipt Settings</span>
        <Chk k="useLastReceipt" b={b} set={setb}>Use payment method and cash account from last saved receipt.</Chk>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '104px 1fr', columnGap: 6, rowGap: 6, alignItems: 'center', marginTop: 10 }}>
          <L>Payment method:</L><Pick k="payMethod" v={v} set={set} options={['Check', 'Cash', 'Credit card']} width={140} label="Payment method" />
          <L>Cash account:</L><Pick k="cashAccount" v={v} set={set} options={['', '10100 · Checking']} width={140} label="Cash account" />
        </div>
      </div>
    </>
  );

  const vendorAddresses = (
    <>
      <div style={{ marginTop: 6, fontSize: 12 }}>Mailing Address: <span style={{ color: '#7a7666' }}>{v.addr1 || '—'} {v.city} {v.st} {v.zip}</span></div>
      <div style={S.group}>
        <span style={S.legend}>Address Defaults</span>
        <div style={{ fontSize: 12, marginBottom: 8 }}>Select default addresses for the following transactions:</div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '104px 1fr', columnGap: 6, rowGap: 5, alignItems: 'center' }}>
          <L>Payments:</L><Pick k="defPay" v={v} set={set} options={['Mailing Address', 'Remit to Address 1']} width={160} label="Payments address" />
          <L>Purchase Orders:</L><Pick k="defPO" v={v} set={set} options={['Mailing Address', 'Remit to Address 1']} width={160} label="Purchase Orders address" />
          <L>Shipments:</L><Pick k="defShip" v={v} set={set} options={['Mailing Address', 'Remit to Address 1']} width={160} label="Shipments address" />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '18px 0 6px' }}>
        <span>Copy Mailing Address to:</span>
        <Pick k="copyTo" v={v} set={set} options={['Remit to Address 1']} width={150} label="Copy Mailing Address to" />
        <button className="btn sm" disabled title="Address 1 already mirrors the mailing address here">Copy</button>
      </div>
      <table className="grid compact" aria-label="Remit-to addresses">
        <thead><tr><th scope="col" style={{ width: 48 }}>Remit to</th><th scope="col">Recipient</th><th scope="col">Address Line 1</th><th scope="col">Address Line 2</th><th scope="col">City</th><th scope="col" style={{ width: 44 }}>ST</th><th scope="col">Zip Code</th><th scope="col">Country</th></tr></thead>
        <tbody>
          {Array.from({ length: 11 }, (_, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>{i === 0 ? v.name : ''}</td>
              <td>{i === 0 ? v.addr1 : ''}</td><td />
              <td>{i === 0 ? v.city : ''}</td><td>{i === 0 ? v.st : ''}</td><td>{i === 0 ? v.zip : ''}</td>
              <td>{i === 0 ? v.country : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  const purchaseInfo = (
    <>
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: 12, marginTop: 10 }}>
        <div style={S.group}>
          <span style={S.legend}>Purchase Defaults</span>
          <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr auto', columnGap: 6, rowGap: 6, alignItems: 'center' }}>
            <L>Purchase Rep:</L><Pick k="purchaseRep" v={v} set={set} options={['', 'Buyer A', 'Buyer B']} width={102} label="Purchase Rep" /><span />
            <L>Tax ID Number:</L><Text k="taxId" v={v} set={set} width={130} label="Tax ID Number" /><span />
            <L>Ship Via:</L><Pick k="shipVia" v={v} set={set} options={SHIP_VIA} width={102} label="Ship Via" />
            <span style={{ color: '#2c4632', textDecoration: 'underline', fontSize: 11 }} title="Ship method editing is not available yet">Customize the ship methods</span>
          </div>
        </div>
        <div style={S.group}>
          <span style={S.legend}>Form Options</span>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', fontSize: 12 }}>
            <span style={{ color: '#2c4632', textDecoration: 'underline' }}>Batch Delivery Method:</span>
            {(['Paper form', 'E-mail'] as const).map(o => (
              <label key={o} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="radio" id={`batch-vendor-${o}`} aria-label={`Batch Delivery Method: ${o}`} name="batch-vendor" checked={batch === o} onChange={() => setBatch(o)} />{o}
              </label>
            ))}
          </div>
          <div style={{ marginTop: 12 }}><Chk k="emailRep" b={b} set={setb}>E-mail purchase rep when using batch processing to send forms</Chk></div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
            <Chk k="replaceItem" b={b} set={setb}>Replace Item ID with:</Chk>
            {(['UPC/SKU', 'Part number'] as const).map(o => (
              <label key={o} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 12 }}>
                <input type="radio" id={`replace-vendor-${o}`} aria-label={`Replace Item ID with: ${o}`} name="replace-vendor" checked={replaceWith === o} disabled={!b.replaceItem} onChange={() => setReplaceWith(o)} />{o}
              </label>
            ))}
          </div>
        </div>
      </div>
      <div style={S.group}>
        <span style={S.legend}>Terms and Credit</span>
        <Pick k="terms" v={v} set={set} options={termsOptions} width={160} label="Terms" />
        <div style={{ marginTop: 14, fontSize: 12, lineHeight: '16px' }}>
          <div>Net due in {termsShown.netDays} days</div>
          <div>Discount in {termsShown.discDays} days</div>
          <div>Discount Percent: {termsShown.discPct} %</div>
          <div style={{ display: 'grid', gridTemplateColumns: '110px 90px', alignItems: 'center', gap: 4 }}>
            <span>Credit Limit: $</span><Text k="creditLimit" v={v} set={set} width={90} label="Credit Limit" />
          </div>
        </div>
      </div>
    </>
  );

  const body = tab === 'General' ? (kind === 'customer' ? generalCustomer : generalVendor)
    : tab === 'Contacts' ? contactsTab
      : tab === 'Addresses' ? (kind === 'customer' ? customerAddresses : vendorAddresses)
        : tab === 'History' ? historyTab
          : tab === 'Sales Info' ? salesInfo
            : tab === 'Payment & Credit' ? paymentCredit
              : tab === 'Purchase Info' ? purchaseInfo : null;

  return (
    <Win
      title={kind === 'customer' ? 'Maintain Customers' : 'Maintain Vendors'}
      caption={kind === 'customer' ? 'Maintain Customers/Prospects' : 'Maintain Vendors'}
      bar={<>
        <TBtn icon="✕" label="Discard changes" onClick={reset} title="Discard changes: throw away unsaved edits on this record. Nothing is stored." />
        <TBtn icon="✚" label="New" onClick={onNew} />
        <TBtn icon="▤" label="List" onClick={() => setTab('General')} title="The list window sits above this record" />
        <TBtn icon="💾" label="Save" onClick={() => save()} />
        <TBtn icon="💾" label="Save & New" onClick={() => save(true)} />
        <TBtn icon="✕" label="Delete" onClick={() => { setActionMsg(''); setConfirmDelete(true); }} title={`Delete this ${kind} if nothing refers to it`} />
        <TBtn icon="⇄" label="Change ID" onClick={() => { setActionMsg(''); setIdError(''); setIdDialog(base.id); }} title={`Rename this ${kind} ID and every record that uses it`} />
        <TBtn icon="▤" label="Reports" caret disabled title="Open Reports &amp; Forms from the menu for party reports" />
      </>}
      foot={saved || 'Save changes to update this record. Some fields are not available yet.'}
    >
      {idDialog !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label={`Change ${idLabel} ID`}>
          <div className="dialog">
            <div className="dialog-title"><span>Change {idLabel} ID</span><button className="x" onClick={() => setIdDialog(null)} aria-label={`Close Change ${idLabel} ID`}>✕</button></div>
            <p>Every record that refers to {base.id} follows the new ID.</p>
            <div className="form">
              <label className="fld"><span>New {idLabel} ID</span><input id="change-id-input" name="new-id" value={idDialog} onChange={e => setIdDialog(e.target.value)} aria-label={`New ${idLabel} ID`} /></label>
              {idError && <p className="alert" role="alert">{idError}</p>}
            </div>
            <div className="row-end">
              <button className="btn" onClick={() => setIdDialog(null)}>Cancel</button>
              <button className="btn primary" onClick={() => {
                const err = onChangeId?.(base.id, idDialog) ?? '';
                if (err) { setIdError(err); return; }
                setIdDialog(null);
              }}>OK</button>
            </div>
          </div>
        </div>
      )}
      {confirmDelete && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label={`Delete ${idLabel}`}>
          <div className="dialog">
            <div className="dialog-title"><span>Delete {idLabel}</span></div>
            <p>Delete {base.id}{base.name ? ` ${base.name}` : ''}?</p>
            <div className="row-end">
              <button className="btn" onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button className="btn primary" onClick={() => {
                const err = onDelete?.(base.id) ?? '';
                setConfirmDelete(false);
                setActionMsg(err);
              }}>Delete</button>
            </div>
          </div>
        </div>
      )}
      <div style={S.body}>
        {actionMsg && <p role="alert" style={{ margin: '0 0 8px', color: '#8a1f11', fontWeight: 600 }}>{actionMsg}</p>}
        <div style={{ ...S.card, paddingBottom: 8 }}>
          <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '112px 1fr 1fr', columnGap: 8, rowGap: 4, alignItems: 'center' }}>
            <L>*{idLabel === 'Customer' ? 'Customer ID' : 'Vendor ID'}:</L>
            <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
              <select id="party-record-id" name="record-id" style={{ ...S.inp, width: 232 }} value={base.id} disabled
                title="Pick a record in the list window above; this screen shows the selected one"
                aria-label={`${idLabel} ID`}><option>{base.id}</option></select>
              <button className="btn sm" disabled style={{ padding: '2px 5px' }} title="Pick a record in the list window above to change records">◄</button>
              <button className="btn sm" disabled style={{ padding: '2px 5px' }} title="Pick a record in the list window above to change records">►</button>
            </div>
            <div style={{ display: 'grid', gap: 2, alignContent: 'center' }}>
              {kind === 'customer' && <Chk k="prospect" b={b} set={setb}>Prospect</Chk>}
              <Chk k="inactive" b={b} set={setb}>Inactive</Chk>
            </div>
            <L>Name:</L>
            <div><Text k="name" v={v} set={set} width={232} label="Name" /></div>
          </div>

          <div className="tabs" style={{ margin: '10px 0 0', borderBottom: '0', gap: 0 }} role="tablist" aria-label={`${kind} sections`}>
            {tabs.map((t, i) => (
              <button key={t} role="tab" id={`tab-${kind}-${i}`} aria-selected={t === tab} aria-controls={`panel-${kind}`}
                style={{ border: '1px solid #8b94a1', borderBottom: t === tab ? '1px solid #f7f5ea' : '1px solid #8b94a1', background: t === tab ? '#f7f5ea' : '#e9e4d2', padding: '3px 10px', fontSize: 11, cursor: 'pointer', marginRight: 1, fontWeight: t === tab ? 700 : 400, position: 'relative', top: 1 }}
                onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <div id={`panel-${kind}`} role="tabpanel" aria-labelledby={`tab-${kind}-${tabs.indexOf(tab)}`}
            style={{ border: '1px solid #8b94a1', background: '#f7f5ea', padding: '6px 12px 12px', minHeight: 330 }}>
            {body}
          </div>
        </div>
      </div>
    </Win>
  );
}

/* ---------- customer defaults (p-36 capture) ---------- */

const CD_TABS = ['Terms and Credit', 'Account Aging', 'Custom Fields', 'Finance Charges', 'Pay Methods'];
const CD_TERMS = ['C.O.D.', 'Prepaid', 'Due in number of days', 'Due on day of next month', 'Due by end of month'];
const CD_CREDIT = ['No Credit Limit', 'Notify Over Limit', 'Always Notify', 'Hold Over Limit', 'Always Hold'];
const CD_MUTED: React.CSSProperties = { color: '#7a7666', fontSize: 11, lineHeight: '15px' };
const CD_NOTE = 'The contents of this tab were not captured. Fields follow the Fig Tree help topic wording for this tab; their placement and values here are illustrative placeholders.';

export function CustomerDefaultsDialog() {
  const [saved, setSaved] = useCompanyDefaults();
  const accountChoices = ['<Undefined Account>', ...accountOptions('', liveChart()).slice(1).map(o => o.label)];
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState(CD_TABS[0]);
  // Same values the company document holds, so OK saves and Cancel restores them.
  const applied = { ...emptyCustomerDefaults(), ...saved.customers };
  const [draft, setDraft] = useState<Record<string, string>>(applied);
  const [msg, setMsg] = useState('');
  const set = (k: string, x: string) => setDraft(s => ({ ...s, [k]: x }));
  const chk = (k: string, label: string) => (
    <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
      <input id={`default-${k}`} name={k} type="checkbox" checked={draft[k] === 'true'} onChange={e => set(k, e.target.checked ? 'true' : 'false')} />{label}
    </label>
  );
  const ok = () => {
    setSaved(cloneDefaults({ ...saved, customers: { ...draft } }));
    setMsg(isPersisting() ? 'Customer defaults saved with this company. A new customer record reads them when it opens.' : 'Customer defaults applied for this browser session. Open a saved company to keep them with the company.');
  };
  const cancel = () => { setDraft(applied); setMsg('Changes discarded. The last saved customer defaults are back.'); };
  const close = () => { setDraft(applied); setMsg(''); setOpen(false); };
  const glSalesNote = draft.glSales && !usableAccount(accountId(draft.glSales)) ? missingAccountNote(accountId(draft.glSales)) : '';

  if (!open) {
    return (
      <section style={S.win} aria-label="Customer Defaults (closed)">
        <div style={S.title}><span aria-hidden="true">❖</span><span>Customer Defaults</span></div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 12px', background: '#fff' }}>
          <span>Customer Defaults closed. Nothing was saved or posted.</span>
          <button className="btn sm" onClick={() => setOpen(true)}>Open Customer Defaults</button>
        </div>
      </section>
    );
  }

  const termsTab = (
    <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 6 }}>
      <div style={S.group}>
        <span style={S.legend}>Standard Terms</span>
        <div style={{ ...CD_MUTED, marginBottom: 6 }}>Sets Default Terms, Credit Limit, and Credit Status</div>
        {CD_TERMS.map(t => (
          <label key={t} style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 12 }}>
            <input type="radio" id={`cd-terms-${t}`} name="cd-terms" aria-label={t} checked={draft.terms === t} onChange={() => set('terms', t)} />{t}
          </label>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 78px auto', columnGap: 6, rowGap: 6, alignItems: 'center', alignContent: 'start', marginTop: 12 }}>
        <L>Net due in</L><Text k="netDays" v={draft} set={set} prefix="default" label="Net due in" /><span>days</span>
        <L>Discount in</L><Text k="discDays" v={draft} set={set} prefix="default" label="Discount in" /><span>days</span>
        <L>Discount Percent:</L><Text k="discPct" v={draft} set={set} prefix="default" label="Discount Percent" /><span>%</span>
        <L>Credit Limit:</L><Text k="creditLimit" v={draft} set={set} prefix="default" label="Credit Limit" /><span />
        <L>Credit Status:</L><Pick k="creditStatus" v={draft} set={set} prefix="default" options={CD_CREDIT} width={150} label="Credit Status" /><span />
      </div>
      <div style={{ ...S.group, gridColumn: '1 / -1', marginTop: 6 }}>
        <span style={S.legend}>GL Link Accounts</span>
        <div style={{ ...CD_MUTED, textAlign: 'center', marginBottom: 8 }}>Sets Default Accounts for new Customer Records; the Sales Account can also be changed in each Customer Record.</div>
        <div style={{ display: 'grid', gridTemplateColumns: '120px 200px', columnGap: 6, rowGap: 6, alignItems: 'center' }}>
          <L>GL Sales Account</L>
          <Pick k="glSales" v={draft} set={set} prefix="default" options={accountChoices} label="GL Sales Account" />
          {glSalesNote && <span role="note" style={CD_MUTED}>{glSalesNote}</span>}
          <L>Discount GL Account</L>
          <Pick k="glDiscount" v={draft} set={set} prefix="default" options={accountChoices} label="Discount GL Account" />
        </div>
        <div style={{ ...CD_MUTED, marginTop: 6 }}>This chart has no discount account, so Discount GL Account stays &lt;Undefined Account&gt;. GL Sales defaults to the chart's receivable account when one exists.</div>
      </div>
    </div>
  );

  const agingTab = (
    <>
      <p style={CD_MUTED}>{CD_NOTE}</p>
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={S.group}>
          <span style={S.legend}>Age Invoices By</span>
          {['Invoice Date', 'Due Date'].map(o => (
            <label key={o} style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 12 }}>
              <input type="radio" id={`cd-age-${o}`} name="cd-age" aria-label={o} checked={draft.ageBy === o} onChange={() => set('ageBy', o)} />{o}
            </label>
          ))}
        </div>
        <div style={S.group}>
          <span style={S.legend}>Aging Categories</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'auto 78px', columnGap: 6, rowGap: 6, alignItems: 'center' }}>
            <L>1st column, # of Days</L><Text k="age1" v={draft} set={set} prefix="default" label="1st column, # of Days" />
            <L>2nd column, # of Days</L><Text k="age2" v={draft} set={set} prefix="default" label="2nd column, # of Days" />
            <L>3rd column, # of Days</L><Text k="age3" v={draft} set={set} prefix="default" label="3rd column, # of Days" />
          </div>
          <div style={{ ...CD_MUTED, marginTop: 6 }}>The fourth column shows anything older than the third. Statement-day settings are not available yet.</div>
        </div>
      </div>
    </>
  );

  const customFieldsTab = (
    <>
      <p style={CD_MUTED}>{CD_NOTE}</p>
      <div style={S.group}>
        <span style={S.legend}>Customizable Fields</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 220px', columnGap: 8, rowGap: 6, alignItems: 'center' }}>
          {[1, 2, 3, 4, 5].map(n => (
            <Fragment key={n}>
              <L>{n}. Field label</L><Text k={`cf${n}`} v={draft} set={set} prefix="default" label={`${n}. Field label`} />
            </Fragment>
          ))}
        </div>
        <div style={{ ...CD_MUTED, marginTop: 8 }}>The captured dialog shows five custom fields for customer records; the labels shown in the capture were not captured.</div>
      </div>
    </>
  );

  const financeTab = (
    <>
      <p style={CD_MUTED}>{CD_NOTE}</p>
      <div style={S.group}>
        <span style={S.legend}>Finance Charges</span>
        {chk('fcOn', 'Charge finance charges')}
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 100px auto', columnGap: 6, rowGap: 6, alignItems: 'center', marginTop: 10 }}>
          <L>On invoices</L><Text k="fcGrace" v={draft} set={set} prefix="default" label="On invoices" /><span>days overdue</span>
          <L>On invoices up to</L><Text k="fcUpTo" v={draft} set={set} prefix="default" label="On invoices up to" /><span />
          <L>Annual interest rate</L><Text k="fcRate" v={draft} set={set} prefix="default" label="Annual interest rate" /><span>%</span>
          <L>Maximum annual interest rate</L><Text k="fcMaxRate" v={draft} set={set} prefix="default" label="Maximum annual interest rate" /><span>%</span>
          <L>Minimum finance charge</L><Text k="fcMin" v={draft} set={set} prefix="default" label="Minimum finance charge" /><span />
        </div>
        <div style={{ marginTop: 8 }}>{chk('fcCompound', 'Charge interest on finance charges')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 200px', columnGap: 6, rowGap: 6, alignItems: 'center', marginTop: 10 }}>
          <L>Finance charge G/L account</L><Pick k="fcAccount" v={draft} set={set} prefix="default" options={accountChoices} label="Finance charge G/L account" />
          <L>Appears on invoices and statements as</L><Text k="fcLabel" v={draft} set={set} prefix="default" label="Appears on invoices and statements as" />
        </div>
      </div>
    </>
  );

  const payMethodsTab = (
    <>
      <p style={CD_MUTED}>{CD_NOTE}</p>
      <div style={S.group}>
        <span style={S.legend}>Customer Payment Methods</span>
        <div style={{ ...CD_MUTED, marginBottom: 6 }}>Up to 10 methods. In Fig Tree this list appears in Sales/Invoicing and Receipts; deposit-ticket ID settings were not captured.</div>
        <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridAutoFlow: 'column', gridTemplateRows: 'repeat(5, auto)', columnGap: 24, rowGap: 4 }}>
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '22px 1fr', gap: 6, alignItems: 'center' }}>
              <span>{i + 1}.</span><Text k={`pm${i + 1}`} v={draft} set={set} prefix="default" label={`Payment method ${i + 1}`} />
            </div>
          ))}
        </div>
      </div>
    </>
  );

  const body = tab === 'Terms and Credit' ? termsTab : tab === 'Account Aging' ? agingTab
    : tab === 'Custom Fields' ? customFieldsTab : tab === 'Finance Charges' ? financeTab : payMethodsTab;

  return (
    <section style={S.win} aria-label="Customer Defaults">
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>Customer Defaults</span><span style={{ flex: 1 }} />
        <button style={S.tbBtn} onClick={close} aria-label="Close" title="Close and discard unsaved changes">✕</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px', background: '#fff' }}>
        <div style={{ padding: '8px 10px 10px' }}>
          <div className="tabs" style={{ margin: 0, borderBottom: 0, gap: 0 }} role="tablist" aria-label="Customer defaults sections">
            {CD_TABS.map((t, i) => (
              <button key={t} role="tab" id={`cd-tab-${i}`} aria-selected={t === tab} aria-controls="cd-panel"
                style={{ border: '1px solid #8b94a1', borderBottom: t === tab ? '1px solid #fff' : '1px solid #8b94a1', background: t === tab ? '#fff' : '#e9e4d2', padding: '3px 10px', fontSize: 11, cursor: 'pointer', marginRight: 1, fontWeight: t === tab ? 700 : 400, position: 'relative', top: 1 }}
                onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <div id="cd-panel" role="tabpanel" aria-labelledby={`cd-tab-${CD_TABS.indexOf(tab)}`}
            style={{ border: '1px solid #8b94a1', background: '#fff', padding: '8px 12px 12px', minHeight: 300 }}>
            {body}
          </div>
        </div>
        <div style={{ display: 'grid', alignContent: 'start', gap: 6, padding: '10px 8px', borderLeft: '1px solid #c9c2ab', background: '#f4f1e6' }}>
          <button className="btn sm" onClick={ok}>OK</button>
          <button className="btn sm" onClick={cancel}>Cancel</button>
          <button className="btn sm" onClick={() => openHelp('customer-defaults')} title="Help: how this window works">Help</button>
        </div>
      </div>
      <div style={S.foot}>{msg || 'OK keeps these defaults for this company. A new Customer record reads them when it opens; saved companies keep them with the company.'}</div>
    </section>
  );
}

/* ---------- ledgers (drill target for list balances) ---------- */

function LedgerView({ kind, docs }: { kind: 'Customer' | 'Vendor'; docs: SalesPurchDocs }) {
  const [find, setFind] = useState('');
  const all = kind === 'Customer' ? customerLedgerRows(docs) : vendorLedgerRows(docs);
  const rows = all.filter(r => !find || `${r.party} ${r.ref} ${r.type} ${r.applied}`.toLowerCase().includes(find.toLowerCase()));
  const debit = rows.reduce((n, r) => n + r.charge, 0);
  const credit = rows.reduce((n, r) => n + r.payment, 0);
  const lower = kind.toLowerCase();
  return (
    <div>
      <div className="page-heading"><div className="eyebrow">Reports</div><h1>{kind} Ledgers</h1><p>{kind} transactions with running balance for the current period.</p></div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => window.print()}>Print</button>
        <button className="btn" onClick={() => download(`${lower}-ledger.csv`, kind === 'Customer' ? customerLedgerCsv(rows) : vendorLedgerCsv(rows))}>Export CSV</button>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">{kind}</th><th scope="col">Date</th><th scope="col">Reference</th><th scope="col">Type</th><th scope="col">Applied / From</th><th scope="col" className="num">Debit</th><th scope="col" className="num">Credit</th><th scope="col" className="num">Balance</th></tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={i}><td>{r.party}</td><td>{fmtDate(r.date)}</td><td>{r.ref}</td><td>{r.type}</td><td>{r.applied}</td><td className="num">{r.charge.toFixed(2)}</td><td className="num">{r.payment.toFixed(2)}</td><td className="num">{r.balance.toFixed(2)}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={8}>No {lower} ledger rows. {kind === 'Customer' ? 'Invoices add charges; receipts add payments.' : 'Bills add charges; payments add paydowns.'}</td></tr>}
          {rows.length > 0 && <tr className="total-row"><td colSpan={5}>Totals ({rows.length} rows)</td><td className="num">{debit.toFixed(2)}</td><td className="num">{credit.toFixed(2)}</td><td className="num">{(debit - credit).toFixed(2)}</td></tr>}
        </tbody>
      </table>
      <p className="muted">Stub ledger: seed {kind === 'Customer' ? 'invoices plus seed and session receipts' : 'bills plus seed and session payments'}. Session {kind === 'Customer' ? 'quotes/orders' : 'POs/receipts'} do not appear until {kind === 'Customer' ? 'invoiced' : 'billed'}. Applied shows converted-from and split-apply refs.</p>
    </div>
  );
}

export function CustomerLedgerView({ docs }: { docs: SalesPurchDocs }) { return <LedgerView kind="Customer" docs={docs} />; }
export function VendorLedgerView({ docs }: { docs: SalesPurchDocs }) { return <LedgerView kind="Vendor" docs={docs} />; }

/* ---------- company setup: info + periods + users + backup ---------- */

export type CompanySession = { company: DemoCompany; periods: Period[]; users: DemoUser[] };
