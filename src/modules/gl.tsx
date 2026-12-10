import { Fragment, useMemo, useRef, useState } from 'react';
import {
  ASSEMBLY_COMPONENTS, BANK_TXNS, COMPANY_INFO, COST_CODES, CREDIT_MEMOS, CUSTOMER_DETAILS, CUSTOMERS, DEMO_USERS, EMPLOYEES,
  FIXED_ASSETS, GOODS_RECEIPTS, INVOICES, ITEM_CLASSES, ITEMS, JOB_PHASES, JOBS, PAYROLL_TAX_ROWS, PAY_CHECKS, PERIODS, PURCHASE_ORDERS, QUOTES,
  OPENING_BALANCES, RECEIPTS, REPORT_GROUPS, SALES_ORDERS, SEEDED, TAX_AGENCIES, TIME_TICKETS, USER_ROLES, VENDOR_BILLS, VENDOR_CREDIT_MEMOS, VENDOR_DETAILS, VENDOR_PAYMENTS, VENDORS,
  addDays, auditTrailCsv, auditTrailRows, agedPayables, agedReceivables, agingCsv, adjustmentCsv, balances, bankTxnCsv, nextDocNo, billBalance, billListCsv, buildCsv, buildDemoBackup, cashDisbursementsCsv, cashReceiptsCsv, chartCsv,
  costCodeCsv, customerLedgerCsv, customerLedgerRows, depositSlipCsv, docSource, docTotal, download, employeeCsv, fmtCell, fmtDate,
  companyInfoCsv, fiscalYearWindow, goodsReceiptListCsv, inventoryValuationCsv, invoiceBalance, invoiceRegisterCsv, invoiceTotal, itemCsv, itemValue, jobCostCsv,
  jobCostRows, jobCsv, journalCsv, maxDate, parseDemoBackup, partyCsv, payCheckCsv, paymentListCsv, payrollEarningsCsv, payrollTaxCsv,
  periodCsv, phaseCsv, poListCsv, purchaseJournalCsv, quoteRegisterCsv, receiptListCsv, reportEntries, salesJournalCsv, salesOrderListCsv,
  serialCsv, stockStatus, stockStatusCsv, timeTicketCsv, trialCsv, trialTotals, userCsv, vendorLedgerCsv, vendorLedgerRows,
  chartAccountUses, deleteChartAccount, liveChart, saveChartAccount, salesPurchDocs, savedDocsLoaded,
} from '../demo';
import type { Account, AppliedCredit, AssemblyBuild, BankTxn, CostCode, DemoBackup, DemoCompany, DemoRole, DemoUser, DepositSlip, DocLine, Employee, FixedAsset, GoodsReceipt, Invoice, Item, JEntry, JLine, Job, JobPhase, LedgerRow, Party, PayCheck, PayrollTaxRow, Period, PurchaseOrder, Quote, Receipt, ReportDef, ReportPreset, SalesOrder, SalesPurchDocs, SerialEntry, StockAdjustment, TimeTicket, TrialRow, VendorBill, VendorPayment } from '../demo';


import { FindBox, type PostFilter } from '../ui/common';
import { fromCents, toCents } from '../money';
import { WIN } from '../ui/win-theme';
import { advanceDate, nextJournalRef, useMemorized } from './memorized';
import { isPersisting, sessionValue } from '../session';
import { openHelp } from '../ui/help';

const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  '16': 'Equity-does not close',
  '18': 'Equity-Retained Earnings',
};
const accountTypeLabel = (a: Account) => ACCOUNT_TYPE_LABEL[a.typeCode] ?? a.type;

/* ---------- maintain chart of accounts (captures p-22, p-23) ---------- */

/* p-23 shows only "Accounts Payable" in the open combo; the rest are the Fig Tree-standard
   account types named in the card. */
const ACCOUNT_TYPES = [
  'Accounts Payable', 'Accounts Receivable', 'Accumulated Depreciation', 'Cash', 'Cost of Sales',
  'Equity-does not close', 'Equity-gets closed', 'Expense', 'Fixed Assets', 'Income', 'Inventory',
  'Long Term Liabilities', 'Other Assets', 'Other Current Assets', 'Other Current Liabilities',
  'Other Expense', 'Other Income', 'Payroll Liabilities', 'Sales Tax Payable',
];
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const periodLabel = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTH_ABBR[m - 1]} ${d}, ${y}`;
};
const plainAmount = (n: number) => (n === 0 ? '' : n < 0 ? `(${(-n).toFixed(2)})` : n.toFixed(2));

function MaintainChart({ accounts, entries, initial, canDelete, onSave, onDelete, onClose }: {
  accounts: Account[];
  entries: JEntry[];
  initial: Account | null;
  canDelete: (id: string) => boolean;
  // The old ID is passed when the operator changed it, so the save can rename
  // every stored reference instead of deleting the old row and orphaning them.
  onSave: (a: Account, replaces?: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [id, setId] = useState(initial?.id ?? '');
  const [desc, setDesc] = useState(initial?.desc ?? '');
  const [type, setType] = useState(initial?.type ?? 'Cash');
  const [anchor, setAnchor] = useState<Account | null>(initial);
  const [inactive, setInactive] = useState(Boolean(initial?.inactive));
  const [showBeginning, setShowBeginning] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [lookup, setLookup] = useState(false);
  const [reports, setReports] = useState(false);

  const key = id.trim();
  const pos = accounts.findIndex(a => a.id === key);
  const current = pos >= 0 ? accounts[pos] : null;
  const typeOptions = type && !ACCOUNT_TYPES.includes(type) ? [type, ...ACCOUNT_TYPES] : ACCOUNT_TYPES;

  const load = (a: Account) => { setAnchor(a); setId(a.id); setDesc(a.desc); setType(a.type); setInactive(Boolean(a.inactive)); setErrors([]); setNote(''); };
  const blank = () => { setAnchor(null); setId(''); setDesc(''); setType('Cash'); setInactive(false); setErrors([]); setNote(''); };

  /* Newest-first synthetic periods; activity comes from this session's journal lines for the ID. */
  const hist = useMemo(() => {
    const byPeriod = new Map<number, { d: number; c: number }>();
    for (const e of entries) for (const l of e.lines) {
      if (l.account !== key) continue;
      const p = periodOf(e.date);
      const v = byPeriod.get(p) ?? { d: 0, c: 0 };
      v.d += l.debit; v.c += l.credit; byPeriod.set(p, v);
    }
    let run = 0;
    return PERIODS.map(p => {
      const v = byPeriod.get(p.n) ?? { d: 0, c: 0 };
      run += v.d - v.c;
      return { p, d: v.d, c: v.c, run };
    }).reverse();
  }, [entries, key]);

  function save(thenNew: boolean) {
    const nextId = id.trim();
    const errs: string[] = [];
    if (!nextId) errs.push('Account ID is required.');
    else if (accounts.some(a => a.id.toLowerCase() === nextId.toLowerCase() && a.id !== anchor?.id)) errs.push(`Account ID ${nextId} is already used in the chart.`);
    if (!desc.trim()) errs.push('Description is required.');
    setErrors(errs);
    setNote('');
    if (errs.length) return;
    const acct: Account = { id: nextId, desc: desc.trim(), type, typeCode: anchor && anchor.type === type ? anchor.typeCode : '', inactive, balance: anchor?.balance };
    const oldId = anchor?.id;
    // One save carries the new ID and rewrites every reference to the old one.
    onSave(acct, oldId && oldId !== acct.id ? oldId : undefined);
    setAnchor(acct);
    setNote(isPersisting() ? `Saved ${acct.id} to this company.` : `Saved ${acct.id} in this session.`);
    if (thenNew) blank();
  }

  const deleteRefusal = (accountId: string) => {
    const uses = chartAccountUses(accountId, entries);
    return uses.length ? `${accountId} cannot be deleted: used by ${uses.map(u => `${u.count} ${u.where}`).join(', ')}. Mark it Inactive instead.` : '';
  };

  function del() {
    const a = current;
    if (!a) return;
    if (!canDelete(a.id)) { setErrors([deleteRefusal(a.id)]); return; }
    onDelete(a.id);
    blank();
    setNote(isPersisting() ? `Removed ${a.id} from this company.` : `Removed ${a.id} from this session.`);
  }

  const deletable = !!current && current.id === key && canDelete(key);

  return (
    <section style={{ ...S.win, boxShadow: '0 3px 12px rgba(0, 0, 0, 0.35)' }} role="dialog" aria-modal="false" aria-label="Maintain Chart of Accounts">
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>Maintain Chart of Accounts</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={S.tbBtn} aria-label="Maximize" >▢</button>
        <button style={S.tbBtn} onClick={onClose} aria-label="Close" title="Close this dialog and return to the Account List">✕</button>
      </div>
      <div style={{ ...S.search, gap: 12, padding: '2px 8px', fontSize: 11 }} aria-hidden="true">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m}>{m}</span>)}
      </div>
      <div style={S.bar} role="toolbar" aria-label="Maintain Chart of Accounts toolbar">
        <TBtn icon="✕" label="Close" onClick={onClose} title="Close this dialog and return to the Account List" />
        <TBtn icon="✚" label="New" onClick={blank} title="Start a blank account" />
        <TBtn icon="▤" label="List" onClick={onClose} title="Return to the Account List" />
        <TBtn icon="💾" label="Save" onClick={() => save(false)} title={isPersisting() ? 'Validate and save this account with the company' : 'Validate and add or update this account for this session'} />
        <TBtn icon="💾＋" label="Save & New" onClick={() => save(true)} title="Save, then start another blank account" />
        <TBtn icon="✖" label="Delete" onClick={del} disabled={!deletable}
          title={deletable ? 'Remove this account from the chart' : 'An account used by a journal line cannot be deleted; mark it Inactive instead'} />
        <TBtn icon="🆔" label="Change ID" disabled title="Changing an account ID is not available yet." />
        <div className="menu-wrap" style={{ marginLeft: 4 }}>
          <TBtn icon="▤" label="Reports" caret onClick={() => setReports(o => !o)} />
          {reports && (
            <ul className="menu">
              {ACCOUNT_REPORTS.map(r => (
                <li key={r}><button className="menu-item" onClick={() => { setReports(false); onClose(); }}
                  title={`Close this dialog, then display ${r} from Reports & Forms › General Ledger`}>{r}</button></li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div style={S.body}>
        <div style={{ textAlign: 'center', color: '#8b8677', fontSize: 17, marginBottom: 10 }}>Maintain Chart of Accounts</div>
        {errors.length > 0 && <div className="alert" role="alert"><ul>{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
        <div style={{ display: 'grid', gridTemplateColumns: '106px auto 1fr auto', gap: '6px 8px', alignItems: 'center' }}>
          <label htmlFor="mcoa-id" style={{ textAlign: 'right' }}><span aria-hidden="true">*</span>Account ID:</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span className="menu-wrap" style={{ display: 'inline-flex' }}>
              <input id="mcoa-id" value={id} list="mcoa-ids" onChange={e => { setId(e.target.value); setErrors([]); }}
                style={{ ...S.inp, width: 130 }} aria-label="Account ID" />
              <button type="button" style={S.dpBtn} onClick={() => setLookup(o => !o)} aria-label="Look up account" title="Look up an account in the chart">▾</button>
              {lookup && (
                <ul className="menu" style={{ maxHeight: 190, overflowY: 'auto' }}>
                  {accounts.map(a => (
                    <li key={a.id}><button className="menu-item" onClick={() => { load(a); setLookup(false); }}>{a.id} — {a.desc}</button></li>
                  ))}
                </ul>
              )}
            </span>
            <datalist id="mcoa-ids">{accounts.map(a => <option key={a.id} value={a.id}>{a.desc}</option>)}</datalist>
            <button type="button" style={S.tbBtn} onClick={() => pos > 0 && load(accounts[pos - 1])} disabled={pos <= 0}
              aria-label="Previous account" title="Previous account in the chart">◀</button>
            <button type="button" style={S.tbBtn} onClick={() => pos >= 0 && pos < accounts.length - 1 && load(accounts[pos + 1])}
              disabled={pos < 0 || pos >= accounts.length - 1} aria-label="Next account" title="Next account in the chart">▶</button>
          </div>
          <span />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <input id="mcoa-inactive" name="inactive" type="checkbox" checked={inactive} onChange={e => setInactive(e.target.checked)} aria-label="Inactive" /> Inactive
          </label>

          <label htmlFor="mcoa-desc" style={{ textAlign: 'right' }}>Description:</label>
          <input id="mcoa-desc" value={desc} onChange={e => { setDesc(e.target.value); setErrors([]); }}
            style={{ ...S.inp, width: 250 }} aria-label="Description" />
          <span /><span />

          <label htmlFor="mcoa-type" style={{ textAlign: 'right' }}><span aria-hidden="true">*</span>Account Type:</label>
          <select id="mcoa-type" value={type} onChange={e => setType(e.target.value)} style={{ ...S.inp, width: 250 }} aria-label="Account type">
            {typeOptions.map(t => <option key={t}>{t}</option>)}
          </select>
          <span />
          <button className="btn sm" onClick={() => setShowBeginning(v => !v)} aria-expanded={showBeginning}
            title="Show the opening balance each account starts from">Account Beginning Balances</button>
        </div>
        <div style={{ border: '1px solid #7f8c9b', marginTop: 10, background: '#fff', maxHeight: 178, overflowY: 'auto' }}>
          <table className="grid compact" aria-label="Period history" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: '22%' }}>Period History</th>
                <th scope="col" style={S.num}>Debits</th>
                <th scope="col" style={S.num}>Credits</th>
                <th scope="col" style={S.num}>Period Activity</th>
                <th scope="col" style={S.num}>Running Balance</th>
              </tr>
            </thead>
            <tbody>
              {hist.map(h => (
                <tr key={h.p.n}>
                  <td>{periodLabel(h.p.end)}</td>
                  <td style={S.num}>{plainAmount(h.d)}</td>
                  <td style={S.num}>{plainAmount(h.c)}</td>
                  <td style={S.num}>{plainAmount(h.d - h.c)}</td>
                  <td style={S.num}>{plainAmount(h.run)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {showBeginning && (
          <div style={{ border: '1px solid #7f8c9b', marginTop: 8, background: '#fff', maxHeight: 150, overflowY: 'auto' }}>
            <table className="grid compact" aria-label="Account Beginning Balances" style={{ width: '100%' }}>
              <thead><tr><th scope="col">Account ID</th><th scope="col">Description</th><th scope="col" style={S.num}>Beginning Balance</th></tr></thead>
              <tbody>
                {accounts.filter(a => Math.abs(OPENING_BALANCES.get(a.id) ?? 0) > 0.004 || !SEEDED).map(a => (
                  <tr key={a.id}><td>{a.id}</td><td>{a.desc}</td><td style={S.num}>{(OPENING_BALANCES.get(a.id) ?? 0).toFixed(2)}</td></tr>
                ))}
                {SEEDED && accounts.every(a => Math.abs(OPENING_BALANCES.get(a.id) ?? 0) <= 0.004) && (
                  <tr><td colSpan={3}>No opening balances were imported with this company.</td></tr>
                )}
              </tbody>
            </table>
            <p style={{ margin: 0, padding: '6px 8px', fontSize: 11, color: '#7a7666' }}>
              {SEEDED
                ? 'Balances come from the supplied list export. The per-period split is not imported, so only the opening figure is known.'
                : 'No opening balances are stored in this demo, so every account starts at zero.'}
            </p>
          </div>
        )}
      </div>
      {current && current.id === key && !canDelete(key) && (
        <p role="alert" style={{ margin: '4px 8px 0', fontSize: 11, color: '#8a2b1f' }}>{deleteRefusal(current.id)}</p>
      )}
      <div style={S.foot}>
        {note && <span style={{ color: '#3c5f36' }}>{note} </span>}
        Chart changes are saved with a saved company. Period history is read-only.
      </div>
    </section>
  );
}

const ACCOUNT_SEARCH_FIELDS = ['Account ID', 'Description', 'Type'];
const ACCOUNT_TASKS = ['View all general journal entries', 'Open General Journal', 'Reconcile account', 'Open Account Register'];
const ACCOUNT_REPORTS = ['Account Reconciliation', 'Account Register', 'Account Variance', 'Chart of Accounts', 'General Journal', 'General Ledger'];

export function ChartList({ entries, onClose }: { entries: JEntry[]; onClose?: () => void }) {
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [field, setField] = useState(ACCOUNT_SEARCH_FIELDS[0]);
  const [sel, setSel] = useState<string | null>(null);
  const [asc, setAsc] = useState(true);
  const [rev, setRev] = useState(0);
  const [dlg, setDlg] = useState<{ a: Account | null } | null>(null);
  const bals = useMemo(() => balances(entries, maxDate(entries), false), [entries]);
  // This session's chart edits are shared with Default Information, so an account
  // added or deactivated here is offered or dropped there without a reload.
  const chart = useMemo(() => liveChart(), [rev]);
  const shown = useMemo(() => {
    const f = applied.toLowerCase();
    return chart
      .filter(a => !f || (field === 'Description' ? a.desc : field === 'Type' ? accountTypeLabel(a) : a.id).toLowerCase().includes(f))
      .sort((x, y) => (asc ? x.id.localeCompare(y.id) : y.id.localeCompare(x.id)));
  }, [chart, applied, field, asc]);

  const canDelete = (id: string) => chartAccountUses(id, entries).length === 0;
  const saveAccount = (a: Account, replaces?: string) => { saveChartAccount(a, replaces); setRev(r => r + 1); };
  const deleteAccount = (id: string) => { deleteChartAccount(id); setRev(r => r + 1); };

  // Refresh redraws the chart this company already has. Clearing the edit overlay
  // here used to throw a saved company back to the accounts it was opened with.
  function refresh() { setQ(''); setApplied(''); setField(ACCOUNT_SEARCH_FIELDS[0]); setSel(null); setAsc(true); setRev(r => r + 1); setDlg(null); }

  return (
    <>
    <section style={S.win} aria-label="Account List">
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>Account List</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={S.tbBtn} aria-label="Maximize" >▢</button>
        {onClose && <button data-window="close" style={S.tbBtn} onClick={onClose} aria-label="Close Account List"
          title="Close the Account List">✕</button>}
      </div>
      <div style={S.bar} role="toolbar" aria-label="Account List toolbar">
        <TBtn icon="✚" label="New" onClick={() => setDlg({ a: null })} title={isPersisting() ? 'Maintain Chart of Accounts: add an account to this company' : 'Maintain Chart of Accounts: add an account for this session'} />
        <TBtn icon="▤" label="Open" onClick={() => setDlg({ a: shown.find(a => a.id === sel) ?? null })} disabled={!sel}
          title={sel ? `Open ${sel} in Maintain Chart of Accounts` : 'Select an account in the grid to open it'} />
        <TBtn icon="⎙" label="Print" onClick={() => window.print()} />
        <TBtn icon="⟳" label="Refresh" onClick={refresh} title="Reload the accounts and reset the filters" />
        <TBtn icon="⇩" label="Export CSV" onClick={() => download('chart-of-accounts.csv', chartCsv(bals))}
          title="Writes a CSV file that Excel opens" />
      </div>
      <div className="ph-wrap" style={S.search}>
        <span>Search for:</span>
        <input id="account-list-find" name="account-find" style={{ ...S.inp, width: 150 }} value={q} onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') setApplied(q); }} placeholder="Enter Search Text" aria-label="Search accounts" />
        <span>in</span>
        <select id="account-list-field" name="account-find-field" style={{ ...S.inp, width: 130 }} value={field} onChange={e => setField(e.target.value)} aria-label="Search field">
          {ACCOUNT_SEARCH_FIELDS.map(f => <option key={f}>{f}</option>)}
        </select>
        <button className="btn sm" onClick={() => setApplied(q)} disabled={!q} title={q ? 'Filter the grid' : 'Type text to search'}>Search</button>
        <button className="btn sm" onClick={() => { setQ(''); setApplied(''); }}>Clear Search</button>
        <span style={{ flex: 1 }} />
        <strong style={{ fontSize: 15 }}>Account List</strong>
      </div>
      <div className="ph-stack" style={S.panel}>
        <div className="ph-tasks" style={S.tasks}>
          <strong>Tasks</strong>
          <ul style={{ listStyle: 'none', margin: '4px 0 10px', padding: 0, lineHeight: '16px' }}>
            {ACCOUNT_TASKS.map(t => <li key={t}><span style={{ color: '#2c4632', fontSize: 11 }} title="Not available yet.">{t}</span></li>)}
          </ul>
          <strong>Reports</strong>
          <ul style={{ listStyle: 'none', margin: '4px 0 10px', padding: 0, lineHeight: '16px' }}>
            {ACCOUNT_REPORTS.map(t => <li key={t}><span style={{ color: '#2c4632', fontSize: 11 }} title="Open Reports &amp; Forms › General Ledger to display this report">{t}</span></li>)}
          </ul>
          <button className="btn sm" disabled style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            title="Open Banking from the navigation pane">
            <span aria-hidden="true">🏦</span>Banking
          </button>
          <p style={{ margin: '14px 0 0', fontWeight: 700, fontSize: 12 }}>Accounts listed: {shown.length}</p>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="grid compact" aria-label="Chart of accounts">
            <thead>
              <tr>
                <th scope="col" style={{ width: 170 }} aria-sort={asc ? 'ascending' : 'descending'}>
                  <button type="button" onClick={() => setAsc(a => !a)} title="Sort by account ID"
                    style={{ border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'inherit' }}>Account ID {asc ? '▴' : '▾'}</button>
                </th>
                <th scope="col">Description</th>
                <th scope="col" style={{ width: 210 }}>Type</th>
                <th scope="col" style={{ width: 150, textAlign: 'right' }}>Running Balance</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(a => {
                const bal = bals.get(a.id) ?? 0;
                return (
                  <tr key={a.id} style={a.id === sel ? { background: '#e6eef8' } : undefined} onClick={() => setSel(a.id)}
                    onDoubleClick={() => setDlg({ a })} title="Double-click to open Maintain Chart of Accounts">
                    <td><button className="link" style={{ fontSize: 'inherit' }} onClick={() => setSel(a.id)} title={a.id}>{a.id}</button></td>
                    <td>{a.desc}</td>
                    <td>{accountTypeLabel(a)}</td>
                    <td style={{ textAlign: 'right', color: bal < 0 ? '#b00020' : undefined }}>{bal < 0 ? `(${money(-bal)})` : money(bal)}</td>
                  </tr>
                );
              })}
              {shown.length === 0 && <tr><td colSpan={4}>No accounts match the search.</td></tr>}
              {Array.from({ length: Math.max(0, 14 - shown.length) }, (_, i) => (
                <tr key={`blank-${i}`} aria-hidden="true"><td>&nbsp;</td><td /><td /><td /></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div style={S.foot}>Accounts and journal entries are saved with a saved company.</div>
    </section>
    {dlg && (
      <MaintainChart accounts={chart.slice().sort((x, y) => x.id.localeCompare(y.id))} entries={entries} initial={dlg.a}
        canDelete={canDelete} onSave={saveAccount} onDelete={deleteAccount} onClose={() => setDlg(null)} />
    )}
    </>
  );
}

/* ---------- general journal: list window (p-16) then entry form ---------- */

/* Captured window chrome, inline: this file owns no stylesheet. */
const S: Record<string, React.CSSProperties> = {
  ...WIN,
  num: { textAlign: 'right' },
  dpBtn: { ...WIN.btn20, borderLeft: 0, borderRadius: '0 7px 7px 0', width: 24 },
};

function TBtn({ icon, label, onClick, disabled, caret, title }: {
  icon?: string; label: string; onClick?: () => void; disabled?: boolean; caret?: boolean; title?: string;
}) {
  return (
    <button type="button" style={{ ...S.tbtn, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }} onClick={onClick} disabled={disabled}
      title={title ?? (onClick ? label : `${label}: Not available yet.`)}>
      {icon && <span style={S.tglyph} aria-hidden="true">{icon}</span>}
      <span>{label}{caret ? ' ▾' : ''}</span>
    </button>
  );
}

const DATE_RANGES = ['This Period', 'This Month', 'This Year', 'All Dates'] as const;
type DateRange = (typeof DATE_RANGES)[number];
const SEARCH_FIELDS = ['Reference No.', 'Date', 'Amount', 'Period'];
const currentPeriod = () => PERIODS.find(p => p.status === 'Current') ?? PERIODS[PERIODS.length - 1];
// The open fiscal year follows the company's own fiscal start, not the calendar
// year or the last row of the period list.
const fiscalYearEnd = () => fiscalYearWindow().end;

function rangeFor(r: DateRange): { from: string; to: string } {
  if (r === 'This Period') { const p = currentPeriod(); return { from: p.start, to: p.end }; }
  if (r === 'This Month') { const p = currentPeriod(); return { from: p.start, to: p.end }; }
  if (r === 'This Year') { const fy = fiscalYearWindow(); return { from: fy.start, to: fy.end }; }
  return { from: '', to: '' };
}

// M/D/YYYY like the captured range text; fmtDate gives M/D/YY.
function longDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}/${d}/${y}`;
}

function periodOf(iso: string) {
  return PERIODS.find(p => iso >= p.start && iso <= p.end)?.n ?? Number(iso.slice(5, 7));
}

const entryAmount = (e: JEntry) => e.lines.reduce((a, l) => a + l.debit, 0);
const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const JOURNAL_TASKS = ['View all accounts', 'Open Account Register'];
const JOURNAL_REPORTS = ['<Standard> Balance Sheet', 'Chart of Accounts', 'General Journal', 'General Ledger', 'General Ledger Trial Balance', '<Standard> Income Statement'];

function JournalList({ entries, onNew, onOpen, onClose, initialRef }: {
  entries: JEntry[]; onNew: () => void; onOpen: (e: JEntry) => void; onClose?: () => void; initialRef?: string;
}) {
  // Documents link here with their reference; open on that entry, widening the
  // date range when the entry falls outside the current period.
  const [range, setRange] = useState<DateRange>(() => {
    const e = initialRef ? entries.find(x => x.ref === initialRef) : undefined;
    const p = rangeFor('This Period');
    return e && (e.date < p.from || e.date > p.to) ? 'All Dates' : 'This Period';
  });
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [field, setField] = useState(SEARCH_FIELDS[0]);
  const [sel, setSel] = useState<number | null>(() => entries.find(x => x.ref === initialRef)?.id ?? null);
  const [asc, setAsc] = useState(true);
  const { from, to } = rangeFor(range);
  const rangeText = from ? `${longDate(from)} to ${longDate(to)}` : 'All dates';

  const shown = useMemo(() => {
    const f = applied.toLowerCase();
    const hit = (e: JEntry) => {
      if (!f) return true;
      const v = field === 'Date' ? longDate(e.date) : field === 'Amount' ? money(entryAmount(e)) : field === 'Period' ? String(periodOf(e.date)) : e.ref;
      return v.toLowerCase().includes(f);
    };
    return entries
      .filter(e => (!from || e.date >= from) && (!to || e.date <= to) && hit(e))
      .sort((a, b) => (asc ? a.date.localeCompare(b.date) || a.id - b.id : b.date.localeCompare(a.date) || b.id - a.id));
  }, [entries, from, to, applied, field, asc]);

  const selected = entries.find(e => e.id === sel) ?? null;

  function refresh() {
    setRange('This Period'); setQ(''); setApplied(''); setField(SEARCH_FIELDS[0]); setSel(null); setAsc(true);
  }

  return (
    <section style={S.win} aria-label="General Journal List">
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>General Journal List</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={S.tbBtn} aria-label="Maximize" >▢</button>
        {onClose && <button data-window="close" style={S.tbBtn} onClick={onClose} aria-label="Close General Journal List"
          title="Close the General Journal List">✕</button>}
      </div>
      <div style={S.bar} role="toolbar" aria-label="General Journal List toolbar">
        <TBtn icon="✚" label="New" onClick={onNew} title="New general journal entry" />
        <TBtn icon="▤" label="Open" onClick={() => selected && onOpen(selected)} disabled={!selected}
          title={selected ? `Open ${selected.ref}` : 'Select an entry in the grid to open it'} />
        <TBtn icon="⎙" label="Print" onClick={() => window.print()} />
        <TBtn icon="⟳" label="Refresh" onClick={refresh} title="Reload the entries and reset the filters" />
        <TBtn icon="⇩" label="Export CSV" onClick={() => download('general-journal.csv', journalCsv(entries))}
          title="Writes a CSV file that Excel opens" />
      </div>
      <div className="ph-wrap" style={S.search}>
        <label htmlFor="journal-list-range">Date Range:</label>
        <select id="journal-list-range" name="journal-date-range" style={{ ...S.inp, width: 130 }} value={range} onChange={e => setRange(e.target.value as DateRange)} aria-label="Date range">
          {DATE_RANGES.map(r => <option key={r}>{r}</option>)}
        </select>
        <span>{rangeText}</span>
        <span style={{ flex: 1 }} />
        <strong style={{ fontSize: 15 }}>General Journal List</strong>
      </div>
      <div className="ph-wrap" style={S.search}>
        <label htmlFor="journal-list-find">Search for:</label>
        <input id="journal-list-find" name="journal-find" style={{ ...S.inp, width: 150 }} value={q} onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') setApplied(q); }} placeholder="Enter Search Text" aria-label="Search journal entries" />
        <span>in</span>
        <select id="journal-list-field" name="journal-find-field" style={{ ...S.inp, width: 130 }} value={field} onChange={e => setField(e.target.value)} aria-label="Search field">
          {SEARCH_FIELDS.map(f => <option key={f}>{f}</option>)}
        </select>
        <button className="btn sm" onClick={() => setApplied(q)} disabled={!q} title={q ? 'Filter the grid' : 'Type text to search'}>Search</button>
        <button className="btn sm" onClick={() => { setQ(''); setApplied(''); }}>Clear Search</button>
      </div>
      <div className="ph-stack" style={S.panel}>
        <div className="ph-tasks" style={S.tasks}>
          <strong>Tasks</strong>
          <ul style={{ listStyle: 'none', margin: '4px 0 10px', padding: 0, lineHeight: '16px' }}>
            {JOURNAL_TASKS.map(t => <li key={t}><span style={{ color: '#2c4632', fontSize: 11 }} title="Not available yet.">{t}</span></li>)}
          </ul>
          <strong>Reports</strong>
          <ul style={{ listStyle: 'none', margin: '4px 0 10px', padding: 0, lineHeight: '16px' }}>
            {JOURNAL_REPORTS.map(t => <li key={t}><span style={{ color: '#2c4632', fontSize: 11 }} title="Open Reports &amp; Forms › General Ledger to display this report">{t}</span></li>)}
          </ul>
          <button className="btn sm" disabled style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            title="Open Banking from the navigation pane">
            <span aria-hidden="true">🏦</span>Banking
          </button>
          <p style={{ margin: '14px 0 0', fontWeight: 700, fontSize: 12 }}>Journal Entries Listed: {shown.length}</p>
        </div>
        <div style={{ overflowX: 'auto', minHeight: 380 }}>
          <table className="grid compact" aria-label="General journal entries">
            <thead>
              <tr>
                <th scope="col">Reference No.</th>
                <th scope="col" style={{ width: 70 }}>Period</th>
                <th scope="col" style={{ width: 130 }} aria-sort={asc ? 'ascending' : 'descending'}>
                  <button type="button" onClick={() => setAsc(a => !a)} title="Sort by date"
                    style={{ border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'inherit' }}>Date {asc ? '▴' : '▾'}</button>
                </th>
                <th scope="col" style={S.num}>Amount</th>
                <th scope="col" style={{ width: 150 }}>Reverse Transaction</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(e => (
                <tr key={e.id} style={e.id === sel ? { background: '#e6eef8' } : undefined}
                  onClick={() => setSel(e.id)} onDoubleClick={() => onOpen(e)}>
                  <td>
                    <button className="link" style={{ fontSize: 'inherit' }} onClick={() => setSel(e.id)}
                      onDoubleClick={() => onOpen(e)} title="Select, then Open, to review this entry">{e.ref || <span className="muted">(no reference)</span>}</button>
                    {e.void && <span className="muted" title="Voided: this entry no longer counts in balances"> (void)</span>}
                  </td>
                  <td>{periodOf(e.date)}</td>
                  <td>{longDate(e.date)}</td>
                  <td style={S.num}>{money(entryAmount(e))}</td>
                  <td><input id={`journal-reverse-${e.id}`} name={`journal-reverse-${e.id}`} type="checkbox" disabled aria-label={`Reverse ${e.ref || 'entry'}`} title="Reversing a transaction is not available yet." /></td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={5}>No journal entries match the date range and search.</td></tr>}
              {Array.from({ length: Math.max(0, 13 - shown.length) }, (_, i) => (
                <tr key={`blank-${i}`} aria-hidden="true"><td>&nbsp;</td><td /><td /><td /><td /></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {selected && (
        <div aria-label="Selected journal entry" style={{ borderTop: '1px solid #9aa59a', background: '#fbfaf5', padding: '6px 12px 10px' }}>
          <p style={{ margin: '0 0 4px', fontSize: 12 }}><strong>{selected.ref || '(no reference)'}</strong> · {longDate(selected.date)} · {selected.memo}</p>
          <table className="grid compact" aria-label="Entry lines">
            <thead><tr><th scope="col">Account</th><th scope="col">Description</th><th scope="col" className="num">Debit</th><th scope="col" className="num">Credit</th></tr></thead>
            <tbody>
              {selected.lines.map((l, i) => (
                <tr key={i}><td>{l.account}</td><td>{l.desc}</td><td className="num">{l.debit ? money(l.debit) : ''}</td><td className="num">{l.credit ? money(l.credit) : ''}</td></tr>
              ))}
            </tbody>
            <tfoot><tr className="total-row"><td colSpan={2}>Totals</td><td className="num">{money(selected.lines.reduce((n, l) => n + l.debit, 0))}</td><td className="num">{money(selected.lines.reduce((n, l) => n + l.credit, 0))}</td></tr></tfoot>
          </table>
        </div>
      )}
      <div style={S.foot}>Journal entries are saved with a saved company.</div>
    </section>
  );
}

type DraftLine = { account: string; desc: string; debit: string; credit: string };
const blankLine = (): DraftLine => ({ account: '', desc: '', debit: '', credit: '' });

function draftLines(e: JEntry | null): DraftLine[] {
  if (!e) return [blankLine(), blankLine()];
  return e.lines.map(l => ({ account: l.account, desc: l.desc, debit: l.debit ? String(l.debit) : '', credit: l.credit ? String(l.credit) : '' }));
}

const ROW_COUNT = 9;
const padLines = (ls: DraftLine[]) => [...ls, ...Array.from({ length: Math.max(0, ROW_COUNT - ls.length) }, blankLine)];

function JournalEntryForm({ entries, onSave, draft, onBack }: {
  entries: JEntry[];
  // True when the save was accepted. A refusal (a closed period, a payroll-owned
  // row) keeps every typed value on screen with the reason, so nothing is lost.
  onSave: (e: { id?: number; key?: string; date: string; ref: string; memo: string; posted: boolean; void?: boolean; lines: JLine[] }) => boolean;
  draft: JEntry | null;
  onBack: () => void;
}) {
  const [date, setDate] = useState(draft?.date ?? '2026-12-05');
  const [ref, setRef] = useState(draft?.ref ?? '');
  const [lines, setLines] = useState<DraftLine[]>(() => padLines(draftLines(draft)));
  const [errors, setErrors] = useState<string[]>([]);
  const [memoMsg, setMemoMsg] = useState('');
  const [, setMemorized] = useMemorized();
  const [rowMenu, setRowMenu] = useState(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const chart = liveChart();

  const totals = useMemo(() => {
    let d = 0, c = 0;
    for (const l of lines) { d += toCents(Number(l.debit) || 0); c += toCents(Number(l.credit) || 0); }
    return { d, c, diff: d - c };
  }, [lines]);

  function setLine(i: number, patch: Partial<DraftLine>) {
    setLines(ls => {
      const next = ls.map((l, j) => (j === i ? { ...l, ...patch } : l));
      const merged = next[i];
      if (i === ls.length - 1 && (merged.account || merged.desc || merged.debit || merged.credit)) next.push(blankLine());
      return next;
    });
  }

  function blank() {
    setRef(''); setLines(padLines([])); setErrors([]);
  }

  function collect() {
    const errs: string[] = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errs.push('Date must be a complete date.');
    const parsed: JLine[] = [];
    lines.forEach((l, i) => {
      const used = l.account || l.desc || l.debit || l.credit;
      if (!used) return;
      const d = l.debit === '' ? 0 : Number(l.debit);
      const c = l.credit === '' ? 0 : Number(l.credit);
      if (!l.account) errs.push(`Line ${i + 1}: account is required.`);
      if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0) errs.push(`Line ${i + 1}: amounts must be zero or more.`);
      else if (d > 0 && c > 0) errs.push(`Line ${i + 1}: enter a debit or a credit, not both.`);
      else if (d === 0 && c === 0) errs.push(`Line ${i + 1}: enter a debit or a credit amount.`);
      else parsed.push({ account: l.account, desc: l.desc || 'Journal entry', debit: d, credit: c });
    });
    if (parsed.length < 2) errs.push('An entry needs at least two distribution lines.');
    const td = parsed.reduce((a, l) => a + toCents(l.debit), 0), tc = parsed.reduce((a, l) => a + toCents(l.credit), 0);
    if (parsed.length >= 2 && td !== tc) errs.push(`Out of balance by ${fromCents(td - tc).toFixed(2)}. Save needs out-of-balance of zero.`);
    if (td === 0) errs.push('Total must be more than zero.');
    return { errs, parsed };
  }
  function save() {
    const { errs, parsed } = collect();
    setErrors(errs);
    if (errs.length) return;
    const accepted = onSave({ id: draft?.id, key: draft?.key, date, ref: ref || nextJournalRef(entries), memo: parsed[0].desc, posted: draft?.posted ?? true, void: draft?.void, lines: parsed });
    // A refused save leaves the form exactly as typed; the shell shows the reason,
    // so clearing it would throw the entry away.
    if (accepted === false) return;
    blank(); setMemoMsg('');
  }
  function memorize() {
    const { errs, parsed } = collect();
    if (errs.length) { setErrors(errs); return; }
    const name = window.prompt('Name this memorized journal', 'Monthly journal');
    if (!name?.trim()) return;
    // A template holds no document number (the next free one is taken at each run), and no
    // date either: the form's date only seeds the first scheduled occurrence.
    setMemorized(ls => [...ls, { id: nextDocNo('MEM', ls), name: name.trim(), kind: 'journal', frequency: 'monthly',
      nextDate: advanceDate(date, 'monthly'), body: { memo: parsed[0].desc, lines: parsed } }]);
    setErrors([]); setMemoMsg(`Memorized “${name.trim()}” for ${advanceDate(date, 'monthly')}. Template only; nothing posted.`);
  }

  return (
    <section style={S.win} aria-label="General Journal Entry">
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>General Journal Entry</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={S.tbBtn} aria-label="Maximize" >▢</button>
        <button data-window="close" style={S.tbBtn} aria-label="Close" >✕</button>
      </div>
      <div style={S.bar} role="toolbar" aria-label="General Journal Entry toolbar">
        <TBtn icon="✕" label="Close" onClick={onBack} title="Close the entry form and return to the General Journal List" />
        <TBtn icon="✚" label="New" onClick={blank} title="Start a blank entry" />
        <TBtn icon="▤" label="List" onClick={onBack} title="Return to the General Journal List" />
        <TBtn icon="💾" label="Save" onClick={save} title="Check the entry and append it to this session's list" />
        <TBtn icon="▤" label="Memorize" onClick={memorize} title="Save this balanced entry as a template; nothing is posted" />
        <div className="menu-wrap">
          <TBtn icon="⊞" label="Row" caret onClick={() => setRowMenu(v => !v)} title="Insert or remove a journal row" />
          {rowMenu && (
            <ul className="menu" role="menu">
              <li role="none"><button role="menuitem" className="menu-item" onClick={() => { setLines(ls => [...ls, blankLine()]); setRowMenu(false); }}>Insert Row</button></li>
              <li role="none"><button role="menuitem" className="menu-item" onClick={() => { setLines(ls => (ls.length > 2 ? ls.slice(0, -1) : ls)); setRowMenu(false); }} title="Removes the last row; the grid keeps at least two rows">Delete Last Row</button></li>
            </ul>
          )}
        </div>
        <TBtn icon="▥" label="Reports" disabled title="Open Reports & Forms › General Ledger for journal reports" />
        <TBtn icon="?" label="Help" onClick={() => openHelp('journal-entry')} title="Help: how this window works" />
      </div>
      <div style={S.body}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginBottom: 8 }}>
          <strong style={{ fontSize: 14 }}>Journal Entry</strong>
          <button style={S.tbBtn} disabled aria-label="Previous record" title="Open another entry from the General Journal List">◀</button>
          <button style={S.tbBtn} disabled aria-label="Next record" title="Open another entry from the General Journal List">▶</button>
        </div>
        {errors.length > 0 && <div className="alert" role="alert"><ul>{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
        {memoMsg && <p className="ok" role="status">{memoMsg}</p>}
        <div style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span>Date:</span>
            <span style={{ display: 'inline-flex', alignItems: 'center' }}>
              <input id="journal-entry-date" name="date" ref={dateRef} type="date" value={date} onChange={e => setDate(e.target.value)} min="2026-01-01" max="2026-12-31"
                style={{ ...S.inp, width: 108 }} aria-label="Entry date" />
              <button type="button" style={S.dpBtn} onClick={() => dateRef.current?.showPicker?.()} title="Pick a date from the calendar" aria-label="Calendar">▦</button>
            </span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <input id="journal-reverse-new" name="reverse" type="checkbox" disabled title="Reversing a transaction is not available yet." /> Reverse Transaction
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
            Reference: <input id="journal-entry-ref" name="ref" value={ref} onChange={e => setRef(e.target.value)} placeholder={nextJournalRef(entries)} style={{ ...S.inp, width: 150 }} aria-label="Reference" />
          </label>
        </div>
        <table className="grid compact" aria-label="Journal entry lines">
          <thead>
            <tr>
              <th scope="col" style={{ width: '26%' }}><span aria-hidden="true">*</span> Account
                <span style={{ fontWeight: 400, fontSize: 11, color: '#5c6b58' }}> ▾</span></th>
              <th scope="col">Description</th>
              <th scope="col" style={{ width: 110, textAlign: 'right' }}>Debit</th>
              <th scope="col" style={{ width: 110, textAlign: 'right' }}>Credit</th>
              <th scope="col" style={{ width: 150 }}>Job</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td><select id={`journal-line-${i + 1}-account`} name={`journal-line-${i + 1}-account`} value={l.account} onChange={e => setLine(i, { account: e.target.value })} aria-label={`Line ${i + 1} account`}
                  title="Look up an account" style={{ width: '100%', maxWidth: 250 }}>
                  <option value="">—</option>
                  {chart.map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
                </select></td>
                <td><input id={`journal-line-${i + 1}-description`} name={`journal-line-${i + 1}-description`} value={l.desc} onChange={e => setLine(i, { desc: e.target.value })} aria-label={`Line ${i + 1} description`} style={{ width: '100%' }} /></td>
                <td><input id={`journal-line-${i + 1}-debit`} name={`journal-line-${i + 1}-debit`} className="num" type="number" min="0" step="0.01" value={l.debit} onChange={e => setLine(i, { debit: e.target.value })} aria-label={`Line ${i + 1} debit`} style={{ width: '100%' }} /></td>
                <td><input id={`journal-line-${i + 1}-credit`} name={`journal-line-${i + 1}-credit`} className="num" type="number" min="0" step="0.01" value={l.credit} onChange={e => setLine(i, { credit: e.target.value })} aria-label={`Line ${i + 1} credit`} style={{ width: '100%' }} /></td>
                <td><select id={`journal-line-${i + 1}-job`} name={`journal-line-${i + 1}-job`} disabled value="" onChange={() => undefined} aria-label={`Line ${i + 1} job`} style={{ width: '100%' }}
                  title="Jobs on journal lines are not available yet."><option value="">—</option></select></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6, lineHeight: '18px' }}>
          <span style={{ width: 110, textAlign: 'right' }}>Totals:</span>
          <span style={{ width: 110, textAlign: 'right', fontWeight: 700 }}>{fromCents(totals.d).toFixed(2)}</span>
          <span style={{ width: 110, textAlign: 'right', fontWeight: 700 }}>{fromCents(totals.c).toFixed(2)}</span>
          <span style={{ width: 150 }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', lineHeight: '18px' }}>
          <span style={{ width: 110, textAlign: 'right' }}>Out of Balance:</span>
          <span style={{ width: 110, textAlign: 'right', fontWeight: 700, color: totals.diff !== 0 ? '#b00020' : undefined }}>{fromCents(totals.diff).toFixed(2)}</span>
          <span style={{ width: 110 }} />
          <span style={{ width: 150 }} />
        </div>
      </div>
      <div style={S.foot}>Journal entries are saved with a saved company{draft ? '; saving updates this entry in place' : ''}.</div>
    </section>
  );
}

export function JournalScreen({ entries, onSave, onTogglePost, onClose, initialRef }: {
  entries: JEntry[];
  // True when the save was accepted. A refusal (a closed period, a payroll-owned
  // row) keeps every typed value on screen with the reason, so nothing is lost.
  onSave: (e: { id?: number; key?: string; date: string; ref: string; memo: string; posted: boolean; void?: boolean; lines: JLine[] }) => boolean;
  onTogglePost: (id: number) => void;
  onClose?: () => void;
  initialRef?: string;
}) {
  const [open, setOpen] = useState<{ draft: JEntry | null } | null>(null);
  return open
    ? <JournalEntryForm entries={entries} onSave={onSave} draft={open.draft} onBack={() => setOpen(null)} />
    : <JournalList entries={entries} onNew={() => setOpen({ draft: null })} onOpen={e => setOpen({ draft: e })} onClose={onClose} initialRef={initialRef} />;
}

/* ---------- reports selector (rf2/rf3) + viewer (rf5) with options (rf4) ---------- */

/* p-49 and p-92 Forms tab. Type names and the separator are the captured list;
   form names are captured where a capture showed them, otherwise the type is empty
   rather than invented. Descriptions are the captured wording where seen. */
const FORM_TYPES = [
  'Invoices and Packing Slips', 'Checks', 'Payroll Checks', '-----',
  'Credit Memos', 'Customer Labels and Letters', 'Customer Statements',
  'Employee Labels and Letters', 'Purchase Orders', 'Receipts and Deposits',
  'Sales Orders and Quotes', 'Tax Forms', 'Vendor Labels and Letters',
];
const FORM_CATALOG: Record<string, { name: string; desc: string }[]> = {
  'Invoices and Packing Slips': [
    { name: 'Inv w/Freight & B/O Preprinted', desc: 'Preprinted invoice form showing quantity and back-order information.' },
    { name: 'Invoice', desc: 'Use with plain paper.' },
    { name: 'Invoice Continuous', desc: 'Continuous-feed invoice on plain paper.' },
    { name: 'Invoice w/ Freight', desc: 'Invoice form with a freight line.' },
    { name: 'Invoice w/ Freight & Backorder', desc: 'Invoice form with freight and back-order lines.' },
    { name: 'Invoice w/ Ship To & Freight', desc: 'Invoice form with a separate ship-to block and a freight line.' },
    { name: 'Invoice w/ Ship To Preprinted', desc: 'Preprinted invoice form with a separate ship-to block.' },
    { name: 'Invoice w/Freight Continuous', desc: 'Continuous-feed invoice with a freight line.' },
    { name: 'Negative Invoice', desc: 'Invoice form for a credit or return.' },
    { name: 'Negative Invoice Continuous', desc: 'Continuous-feed invoice for a credit or return.' },
    { name: 'Packing Slip', desc: 'Packing slip listing the items shipped.' },
    { name: 'Service Invoice', desc: 'Invoice form for service work.' },
    { name: 'Service Invoice - Professional', desc: 'Service invoice laid out for professional services.' },
    { name: 'Service Invoice Preprinted', desc: 'Preprinted service invoice form.' },
    { name: 'Service Invoice w/ Item Detail', desc: 'Service invoice with item detail lines.' },
  ],
  // No capture has shown these types' form lists, so they stay empty on purpose.
  'Checks': [],
  'Payroll Checks': [],
  'Customer Labels and Letters': [],
  'Credit Memos': [
    { name: 'Credit Memo', desc: 'Use with plain paper.' },
    { name: 'Credit Memo Continuous', desc: 'Use with continuous-feed paper.' },
  ],
  'Customer Statements': [
    { name: 'Customer Statements 1 x 10', desc: 'Statement of account printed on 1 x 10 label stock.' },
    { name: 'Customer Statements 3 x 10', desc: 'Three statements per page on 3 x 10 label stock.' },
    { name: 'Customer Statements Continuous', desc: 'Continuous-feed statement of account.' },
  ],
  'Employee Labels and Letters': [
    { name: 'Employee Labels 1 x 10', desc: 'Employee mailing labels, 1 x 10 sheet.' },
    { name: 'Employee Labels 3 x 10', desc: 'Employee mailing labels, 3 x 10 sheet.' },
    { name: 'Employment Letter', desc: 'Letter confirming job title and dates of employment.' },
    { name: 'Pay Rate Change Letter', desc: 'Letter telling an employee of a pay rate change.' },
  ],
  'Purchase Orders': [
    { name: 'Purchase Order - Laser', desc: 'Purchase order on plain laser paper.' },
    { name: 'Purchase Order - Preprinted', desc: 'Purchase order on preprinted form stock.' },
    { name: 'Purchase Order - Continuous', desc: 'Continuous-feed purchase order.' },
  ],
  'Receipts and Deposits': [
    { name: 'Cash Receipts - Laser', desc: 'Customer payment receipt on plain laser paper.' },
    { name: 'Deposit Slip - Laser', desc: 'Bank deposit slip on plain laser paper.' },
    { name: 'Deposit Slip - Preprinted', desc: 'Bank deposit slip on preprinted form stock.' },
  ],
  'Sales Orders': [
    { name: 'Sales Order - Laser', desc: 'Customer sales order on plain laser paper.' },
    { name: 'Packing Slip - Laser', desc: 'Packing slip for a shipment on plain laser paper.' },
    { name: 'Picking Ticket - Laser', desc: 'Warehouse picking ticket on plain laser paper.' },
  ],
  'Sales Orders and Quotes': [
    { name: 'Quote - Laser', desc: 'Customer quote on plain laser paper.' },
  ],
  'Tax Forms': [
    { name: '1099-NEC Copy B', desc: 'Recipient copy of the annual 1099-NEC.' },
    { name: 'W-2 Copy B', desc: 'Employee copy of the annual W-2.' },
  ],
  'Vendor Labels and Letters': [
    { name: 'Disputed Charge', desc: 'Letter to vendor disputing a charge.' },
    { name: 'Request Credit Increase', desc: 'Letter asking a vendor for a higher credit limit.' },
    { name: 'Vendor Labels 1 x 10', desc: 'Vendor mailing labels, 1 x 10 sheet.' },
    { name: 'Vendor Labels 3 x 10', desc: 'Vendor mailing labels, 3 x 10 sheet.' },
    { name: 'Vendor Labels Continuous', desc: 'Continuous-feed vendor mailing labels.' },
  ],
};

function FormsPicker() {
  const [formType, setFormType] = useState('Vendor Labels and Letters');
  const [formName, setFormName] = useState('Disputed Charge');
  const forms = FORM_CATALOG[formType] ?? [];
  const form = forms.find(f => f.name === formName) ?? forms[0];
  const item = (sel: boolean): React.CSSProperties => ({
    display: 'block', width: '100%', textAlign: 'left', border: 0, padding: '2px 5px', font: 'inherit',
    background: sel ? '#2c4632' : 'transparent', color: sel ? '#fff' : '#1c2733', cursor: 'pointer',
  });
  const listBox: React.CSSProperties = { listStyle: 'none', margin: '4px 0 0', padding: 0, border: '1px solid #9aa59a', background: '#fff', overflow: 'auto' };
  // p-92: the Form Types list keeps its own scrollbar so Forms and the print buttons stay in view.
  const typeBox: React.CSSProperties = { ...listBox, maxHeight: 120, overflowY: 'auto' };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '320px minmax(0,1fr)', gap: 14, alignItems: 'start' }}>
      <div style={{ border: '1px solid #b9c6b4', background: '#fbf9f3', padding: '10px 12px 12px', minWidth: 0 }}>
        <div style={{ fontWeight: 700 }}>Form Types:</div>
        <ul aria-label="Form types" style={typeBox}>
          {FORM_TYPES.map(t => t === '-----'
            ? <li key={t} aria-hidden="true" style={{ borderTop: '1px solid #9aa59a', margin: '3px 4px' }} />
            : <li key={t}><button style={item(t === formType)} aria-current={t === formType ? 'true' : undefined}
              onClick={() => { setFormType(t); setFormName(FORM_CATALOG[t]?.[0]?.name ?? ''); }}>{t}</button></li>
          )}
        </ul>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 14 }}>
          <span style={{ fontWeight: 700 }}>Forms:</span>
          <button type="button" disabled title="Letter template editor is not available yet."
            style={{ border: 0, background: 'none', padding: 0, font: 'inherit', color: '#5c6b58', textDecoration: 'underline', cursor: 'default' }}>
            New Letter Template
          </button>
        </div>
        <ul aria-label="Forms" style={{ ...listBox, minHeight: 210 }}>
          {forms.length === 0 && <li style={{ padding: '4px 6px', color: '#7a7666' }}>No forms captured for this type.</li>}
          {forms.map(f => (
            <li key={f.name}><button style={item(f.name === form?.name)} onClick={() => setFormName(f.name)}
              aria-current={f.name === form?.name ? 'true' : undefined}><span aria-hidden="true">▤</span> {f.name}</button></li>
          ))}
        </ul>
      </div>
      <div style={{ border: '1px solid #b9c6b4', background: '#fff', padding: '10px 12px 12px', minWidth: 0 }}>
        <label htmlFor="form-description" style={{ fontWeight: 700 }}>Description:</label>
        <textarea id="form-description" readOnly rows={2} value={form?.desc ?? ''}
          style={{ display: 'block', width: '100%', height: 58, marginTop: 4, resize: 'none', border: '1px solid #9aa59a', background: '#fff', padding: '4px 6px', font: 'inherit', color: '#1c2733', boxSizing: 'border-box' }} />
        <div style={{ marginTop: 6 }}>
          <span style={{ color: '#2c4632', textDecoration: 'underline', cursor: 'default' }}
            title="Ordering checks and forms is not available yet.">Order Fig Tree Checks and Forms;</span>
        </div>
        <div style={{ display: 'grid', placeItems: 'center', minHeight: 300, marginTop: 14, border: '1px solid #9aa59a', background: '#fff', padding: 24, textAlign: 'center' }}>
          <div style={{ width: 'min(360px, 100%)', border: '1px solid #9aa59a', background: '#fffdf6', padding: '20px 16px' }}>
            <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: 3, color: '#c0504d' }}>SAMPLE</div>
            <div style={{ marginTop: 8, fontWeight: 700 }}>Use with plain paper.</div>
            <p className="muted" style={{ margin: '6px 0 0' }}>This form template is not available yet.</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 10 }}>
          <button className="btn sm" disabled title="Preview and Print: form templates are not available yet.">Preview and Print</button>
          <button className="btn sm" disabled title="Customize: form layouts are not editable yet.">Customize</button>
        </div>
      </div>
    </div>
  );
}

export function ReportSelector({ initialQuery, selGroup, onGroup, selReport, onReport, onDisplay, onClose }: {
  initialQuery: string; selGroup: string; onGroup: (g: string) => void;
  selReport: string; onReport: (r: string) => void; onDisplay: () => void; onClose?: () => void;
}) {
  const [q, setQ] = useState(initialQuery);
  const [tab, setTab] = useState<'Reports' | 'Forms'>('Reports');
  const groups: string[] = REPORT_GROUPS.map(g => g.name);
  const group = REPORT_GROUPS.find(g => g.name === selGroup) ?? REPORT_GROUPS[0];
  const shown = group.reports.filter(r => !q || `${r.name} ${r.desc}`.toLowerCase().includes(q.toLowerCase()));
  // p-92: inert menu strip in the selector window; explanations match the report window menus.
  const formMenus: [string, string][] = [
    ['File', 'Window menus belong to the reference desktop; the toolbar below carries the actions.'],
    ['Edit', 'Find is the toolbar box in the Reports view; the Forms view does not filter.'],
    ['Go To', 'Windows are workspace tabs here; use the tabs to move.'],
    ['Window', 'Tiling belongs to the reference desktop; workspace tabs replace it.'],
  ];
  return (
    <div>
      {tab === 'Forms' ? (
        <div style={{ border: '1px solid var(--line)', borderRadius: 14, overflow: 'hidden', background: 'var(--surface)', marginBottom: 14, boxShadow: 'var(--shadow-sm)' }}>
          <div style={S.title}>
            <strong style={{ fontSize: 13.5 }}>Select a Report or Form</strong>
            <span style={{ flex: 1 }} />
            <button className="btn sm" disabled title="Use the workspace tab to minimise" aria-label="Minimise selector window" style={S.tbBtn}>–</button>
            <button className="btn sm" disabled title="Use the workspace tab to maximise" aria-label="Maximise selector window" style={S.tbBtn}>□</button>
            <button className="btn sm" disabled={!onClose} onClick={onClose} title={onClose ? 'Close the selector window' : 'This window has no parent to close back to'} aria-label="Close selector window" style={S.tbBtn}>✕</button>
          </div>
          <div role="menubar" aria-label="Selector window menus" style={S.menu}>
            {formMenus.map(([label, why]) => (
              <span key={label} role="menuitem" aria-disabled="true" title={why}
                style={{ padding: '2px 8px', fontSize: 12, color: 'var(--ink-soft)', cursor: 'default' }}>{label}</span>
            ))}
            <button type="button" role="menuitem" className="link" onClick={() => openHelp('forms-selector')} title="Help: how this window works"
              style={{ padding: '2px 8px', fontSize: 12 }}>Help</button>
          </div>
        </div>
      ) : (
        <div className="page-heading"><div className="eyebrow">Reports &amp; Forms</div><h1>Select a Report or Form</h1><p>Choose a category on the left and a report on the right to view or export.</p></div>
      )}
      {tab === 'Forms' ? (
        <div className="rtoolbar" role="toolbar" aria-label="Form selector actions">
          <button className="btn" disabled={!onClose} onClick={onClose}
            title={onClose ? 'Close the selector window' : 'This window has no parent to close back to'}>Close</button>
          <button className="btn" disabled title="Deleting form templates is not available yet.">Delete</button>
          <button className="btn" disabled title="Copying form templates is not available yet.">Copy</button>
          <button className="btn" onClick={() => openHelp('forms-selector')} title="Help: how this window works">Help</button>
        </div>
      ) : (
      <div className="rtoolbar" role="toolbar" aria-label="Report selector actions">
        {onClose && <button className="btn" onClick={onClose}>Close</button>}
        <button className="btn" disabled title="Not available yet.">Delete</button>
        <button className="btn" disabled title="Not available yet.">Group</button>
        <button className="btn" disabled={!selReport} onClick={onDisplay}>Display</button>
        <button className="btn" disabled title="Not available yet.">Options</button>
        <button className="btn" disabled title="Not available yet.">Columns</button>
        <button className="btn" disabled title="Not available yet.">Fonts</button>
        <span className="spacer" />
        <FindBox find={q} onFind={setQ} />
      </div>
      )}
      <div className="tabs" role="tablist" aria-label="Report or form">
        {(['Reports', 'Forms'] as const).map(t => (
          <button key={t} role="tab" aria-selected={t === tab} className={t === tab ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {tab === 'Forms' ? (
        <FormsPicker />
      ) : (
        <div className="sel">
          <ul className="sel-groups" aria-label="Report categories">
            {groups.map(g => <li key={g}><button className={g === group.name ? 'sel-item active' : 'sel-item'} onClick={() => onGroup(g)} aria-current={g === group.name ? 'true' : undefined}><span aria-hidden="true">▤</span> {g}</button></li>)}
          </ul>
          <div className="sel-list">
            <h2 className="h2">{group.name}: {group.blurb}</h2>
            {shown.map(r => (
              <button key={r.name} className={r.name === selReport ? 'sel-report active' : 'sel-report'} onClick={() => { onReport(r.name); }} onDoubleClick={onDisplay}>
                <span className="sel-report-name">{r.name}</span><span className="sel-report-desc">{r.desc}</span>
              </button>
            ))}
            {shown.length === 0 && <p className="muted">No reports match.</p>}
          </div>
        </div>
      )}
      {tab === 'Reports' && (
        <>
          <p className="muted">Print and CSV export are available. Fonts and Styles are not available yet.</p>
          <div className="row-end">
            <button className="btn primary" disabled={!selReport} onClick={onDisplay}>OK</button>
            <button className="btn" disabled={!onClose} onClick={onClose}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}

type FlatRow = { cells: (string | number)[]; numIdx: number[]; acct?: string; party?: { id: string; kind: 'Customer' | 'Vendor' }; refText?: string; accountText?: string };

type FinCol = { cur: number; ytd: number };
type FinSection = FinCol & { lines: (FinCol & { desc: string })[] };

// p-90: amount columns are right aligned; totals sit on a single rule. Labels print at regular weight.
const FIN_NUM = { textAlign: 'right' as const, padding: '2px 20px 2px 0', whiteSpace: 'nowrap' as const };
const FIN_RULE = { ...FIN_NUM, borderBottom: '1px solid #000' };
const FIN_PCT = { ...FIN_NUM, padding: '2px 28px 2px 0' };
const FIN_PCT_LABEL = 'Percentage of total revenue for the column; blank when the column has no revenue.';
// p-91: account amounts keep a plain rule; totals are ruled the same way.
const FIN_RULE_PLAIN = { ...FIN_NUM, borderBottom: '1px solid #000' };
// p-91 prints balances with thousands separators.
const FIN_MONEY = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type BsGroup = { label: string; lines: { desc: string; amt: number }[]; total: number };
type BsData = { assets: BsGroup[]; totalAssets: number; liabs: BsGroup[]; totalLiabs: number; capital: BsGroup; totalLiabCapital: number };

/** A report's as-of date is a cut-off: a document dated after it has not happened yet,
 *  and a receipt, payment or credit dated after it has not yet lowered a balance.
 *  A credit applied on an invoice or bill carries no date of its own, so it follows
 *  the date of its credit memo. */
export const agingDocsAsOf = (docs: SalesPurchDocs, asOf: string): SalesPurchDocs => {
  const applied = (credits: AppliedCredit[] | undefined, memos: { id: string; date: string }[]) => {
    const memoDate = new Map(memos.map(m => [m.id, m.date]));
    return credits?.filter(c => (memoDate.get(c.id) ?? asOf) <= asOf);
  };
  const upto = <T extends { date: string }>(list: T[]) => list.filter(d => d.date <= asOf);
  return {
    ...docs,
    invoices: upto(docs.invoices).map(i => ({ ...i, credits: applied(i.credits, docs.credits) })),
    receipts: upto(docs.receipts),
    credits: upto(docs.credits),
    bills: upto(docs.bills).map(b => ({ ...b, credits: applied(b.credits, docs.vendorCredits) })),
    payments: upto(docs.payments),
    vendorCredits: upto(docs.vendorCredits),
  };
};

export type ReportViewProps = {
  group: string; report: ReportDef; entries: JEntry[]; onClose: () => void;
  onDrill?: (group: string, report: string, preset: ReportPreset) => void;
  preset?: ReportPreset;
};

export function ReportView({ group, report, entries, onClose, onDrill, preset }: ReportViewProps) {
  const latest = maxDate(entries);
  const [optsOpen, setOptsOpen] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [find, setFind] = useState(preset?.find ?? '');
  const [asOf, setAsOf] = useState(latest);
  // The reporter's range follows the open company's own period list, so a saved
  // company opens on its current period instead of the sample's December 2026.
  const currentPeriodRow = currentPeriod();
  const firstPeriodStart = PERIODS[0]?.start ?? currentPeriodRow.start;
  const lastPeriodEnd = PERIODS[PERIODS.length - 1]?.end ?? currentPeriodRow.end;
  const [from, setFrom] = useState(currentPeriodRow.start);
  const [to, setTo] = useState(currentPeriodRow.end);
  const [ref, setRef] = useState(preset?.ref ?? '');
  const [posted, setPosted] = useState<PostFilter>('all');
  const [sort, setSort] = useState<string>('id');
  const [summary, setSummary] = useState(false);
  const [zero, setZero] = useState(false);
  const [account, setAccount] = useState(preset?.account ?? 'ALL');
  const [partySel, setPartySel] = useState<string | null>(null);
  const custDet = useMemo(() => new Map(CUSTOMER_DETAILS.map(d => [d.id, d])), []);
  const vendDet = useMemo(() => new Map(VENDOR_DETAILS.map(d => [d.id, d])), []);

  const kind = report.run ?? null;
  // Documents come from the saved company's own Records, never the seed arrays.
  const docs = salesPurchDocs();
  // Read the open company's chart at render time; a useMemo here pinned the seed.
  const chart = liveChart();
  const accDesc = new Map(chart.map(a => [a.id, a.desc]));

  const filtered = useMemo(() => reportEntries(entries).filter(e =>
    e.date >= from && e.date <= to &&
    (!ref || (e.ref + e.memo).toLowerCase().includes(ref.toLowerCase())) &&
    (posted === 'all' || (posted === 'posted') === e.posted) &&
    (account === 'ALL' || e.lines.some(l => l.account === account))), [entries, from, to, ref, posted, account]);

  function bal(asOfDate: string): Map<string, number> {
    const all = balances(entries, asOfDate, false);
    if (posted === 'all') return all;
    const post = balances(entries, asOfDate, true);
    if (posted === 'posted') return post;
    const out = new Map<string, number>();
    for (const [k, v] of all) { const d = v - (post.get(k) ?? 0); if (d) out.set(k, d); }
    return out;
  }

  // Build one table per kind: headers, rows, totals row, CSV text, criteria line.
  let headers: string[] = [];
  let rows: FlatRow[] = [];
  let groupHeads: { at: number; label: string }[] = [];
  let totalRow: (string | number)[] | null = null;
  let csv = '';
  let criteria = '';
  let notice = '';
  let fin: { rev: FinSection; cos: FinSection; exp: FinSection; gross: FinCol; net: FinCol } | null = null;
  let bs: BsData | null = null;

  if (!kind) {
    criteria = 'This report body is not available yet.';
    const scope = posted === 'posted' ? 'Posted only.' : posted === 'unposted' ? 'Unposted only.' : 'Posted and unposted.';
    const sortTxt = sort === 'desc' ? 'Description' : sort === 'id' ? 'ID' : sort;
    criteria += ` Filter: ${scope} Sort by ${sortTxt}.`;
  } else if (kind === 'chart') {
    const b = bal(asOf);
    let list = chart.filter(a => zero || (b.get(a.id) ?? 0) !== 0);
    list = [...list].sort((x, y) => sort === 'desc' ? x.desc.localeCompare(y.desc) : x.id.localeCompare(y.id));
    headers = ['Account ID', 'Account Description', 'Account Type', 'Balance'];
    rows = list.map(a => ({ cells: [a.id, a.desc, a.type, (b.get(a.id) ?? 0).toFixed(2)], numIdx: [3], acct: a.id }));
    csv = chartCsv(b);
    criteria = `As of ${fmtDate(asOf)}. Report order is by ${sort === 'desc' ? 'Description' : 'ID'}. ${zero ? 'Zero balances included.' : 'Zero balances excluded.'} ${posted === 'all' ? 'Posted and unposted.' : posted + '.'}`;
  } else if (kind === 'journal') {
    const lines: { d: string; ref: string; acct: string; desc: string; debit: number; credit: number; posted: boolean }[] = [];
    for (const e of filtered) for (const l of e.lines) lines.push({ d: e.date, ref: e.ref, acct: l.account, desc: l.desc, debit: l.debit, credit: l.credit, posted: e.posted });
    lines.sort((x, y) => sort === 'ref' ? x.ref.localeCompare(y.ref) || x.d.localeCompare(y.d)
      : sort === 'account' ? x.acct.localeCompare(y.acct) || x.d.localeCompare(y.d) : x.d.localeCompare(y.d) || x.ref.localeCompare(y.ref));
    if (summary) {
      const by = new Map<string, { debit: number; credit: number }>();
      for (const l of lines) { const t = by.get(l.acct) ?? { debit: 0, credit: 0 }; t.debit += l.debit; t.credit += l.credit; by.set(l.acct, t); }
      headers = ['G/L Account', 'Description', 'Debit', 'Credit'];
      rows = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([a, t]) => ({ cells: [a, accDesc.get(a) ?? '', t.debit.toFixed(2), t.credit.toFixed(2)], numIdx: [2, 3], acct: a }));
    } else {
      headers = ['Date', 'Reference', 'G/L Account', 'Description', 'Debit', 'Credit', 'Posted'];
      rows = lines.map(l => ({ cells: [fmtDate(l.d), l.ref, l.acct, l.desc, fmtCell(l.debit), fmtCell(l.credit), l.posted ? 'Yes' : 'No'], numIdx: [4, 5], acct: l.acct, accountText: l.acct, refText: l.ref }));
    }
    const td = lines.reduce((a, l) => a + l.debit, 0), tc = lines.reduce((a, l) => a + l.credit, 0);
    totalRow = summary ? ['TOTAL', '', td.toFixed(2), tc.toFixed(2)] : ['TOTAL', '', '', '', td.toFixed(2), tc.toFixed(2), ''];
    csv = journalCsv(filtered);
    criteria = `Date range ${fmtDate(from)}–${fmtDate(to)}. Reference contains “${ref || '—'}”. ${posted === 'all' ? 'Posted and unposted.' : posted + '.'} ${account === 'ALL' ? 'All accounts.' : 'Account ' + account + '.'} Sort by ${sort}. ${summary ? 'Summary.' : 'Detail.'} Void rows excluded.`;
  } else if (kind === 'ledger') {
    headers = ['Date', 'Reference', 'Description', 'Debit', 'Credit'];
    const ids = (account === 'ALL' ? chart.map(a => a.id) : [account])
      .sort((x, y) => sort === 'desc' ? (accDesc.get(x) ?? '').localeCompare(accDesc.get(y) ?? '') : x.localeCompare(y));
    const at: { at: number; label: string }[] = [];
    const out: FlatRow[] = [];
    let n = 0;
    for (const id of ids) {
      const ls: { d: string; ref: string; desc: string; debit: number; credit: number }[] = [];
      for (const e of filtered) for (const l of e.lines) if (l.account === id) ls.push({ d: e.date, ref: e.ref, desc: l.desc, debit: l.debit, credit: l.credit });
      if (!ls.length) continue;
      ls.sort((a, b) => a.d.localeCompare(b.d) || a.ref.localeCompare(b.ref));
      at.push({ at: n, label: `${id} — ${accDesc.get(id) ?? ''}` });
      let sd = 0, sc = 0;
      for (const l of ls) { sd += l.debit; sc += l.credit; out.push({ cells: [fmtDate(l.d), l.ref, l.desc, fmtCell(l.debit), fmtCell(l.credit)], numIdx: [3, 4], refText: l.ref, accountText: id }); n++; }
      out.push({ cells: [`Subtotal ${id}`, '', '', sd.toFixed(2), sc.toFixed(2)], numIdx: [3, 4] }); n++;
    }
    rows = out;
    groupHeads = at;
    csv = journalCsv(filtered);
    criteria = `Date range ${fmtDate(from)}–${fmtDate(to)}. ${account === 'ALL' ? 'All accounts.' : 'Account ' + account + '.'} ${posted === 'all' ? 'Posted and unposted.' : posted + '.'} Void rows excluded.`;
  } else if (kind === 'trial') {
    const b = bal(asOf);
    let list: TrialRow[] = chart.filter(a => zero || (b.get(a.id) ?? 0) !== 0)
      .map(a => { const v = b.get(a.id) ?? 0; return { id: a.id, desc: a.desc, debit: v > 0 ? v : 0, credit: v < 0 ? -v : 0 }; });
    list = list.sort((x, y) => sort === 'desc' ? x.desc.localeCompare(y.desc) : x.id.localeCompare(y.id));
    const td = list.reduce((a, r) => a + r.debit, 0), tc = list.reduce((a, r) => a + r.credit, 0);
    headers = ['Account ID', 'Account Description', 'Debit Amt', 'Credit Amt'];
    rows = list.map(r => ({ cells: [r.id, r.desc, fmtCell(r.debit), fmtCell(r.credit)], numIdx: [2, 3], acct: r.id }));
    const totals = trialTotals(list);
    totalRow = ['TOTAL', '', fromCents(totals.debitCents).toFixed(2), fromCents(totals.creditCents).toFixed(2)];
    csv = trialCsv(list, fromCents(totals.debitCents), fromCents(totals.creditCents));
    criteria = `As of ${fmtDate(asOf)}. Report order is by ${sort === 'desc' ? 'Description' : 'ID'}. ${zero ? 'Zero balances included.' : 'Zero balances excluded.'} ${posted === 'all' ? 'Posted and unposted.' : posted + '.'}`;
  } else if (kind === 'fixed-assets') {
    const list = sessionValue<FixedAsset[]>('fixedAssets', FIXED_ASSETS).filter(a => !a.inactive && !a.disposed);
    headers = ['Asset ID', 'Description', 'Class', 'Date Acquired', 'Cost', 'Accumulated', 'Net Book Value'];
    rows = list.map(a => ({ cells: [a.id, a.description, a.cls || '—', fmtDate(a.dateAcquired), fmtCell(a.cost), fmtCell(a.accumulated), fmtCell(a.cost - a.accumulated)], numIdx: [4, 5, 6] }));
    const tc = list.reduce((n, a) => n + a.cost, 0), ta = list.reduce((n, a) => n + a.accumulated, 0);
    totalRow = ['TOTAL', '', '', '', tc.toFixed(2), ta.toFixed(2), (tc - ta).toFixed(2)];
    csv = 'Asset ID,Description,Class,Date Acquired,Cost,Accumulated,Net Book Value\n' + list.map(a => [a.id, a.description, a.cls, a.dateAcquired, a.cost.toFixed(2), a.accumulated.toFixed(2), (a.cost - a.accumulated).toFixed(2)].join(',')).join('\n') + '\n';
    criteria = `Active fixed assets. Cost, accumulated depreciation and net book value as recorded on Maintain Fixed Assets. ${posted === 'all' ? 'Posted and unposted.' : posted + '.'}`;
  } else if (kind === 'items') {
    const rq = ref.toLowerCase();
    let ilist = ITEMS.filter(i => !rq || `${i.id} ${i.desc} ${i.cls}`.toLowerCase().includes(rq));
    ilist = [...ilist].sort((a, b) => sort === 'desc' ? a.desc.localeCompare(b.desc) : a.id.localeCompare(b.id));
    headers = ['Item ID', 'Description', 'Class', 'Price', 'On Hand'];
    rows = ilist.map(i => ({ cells: [i.id, i.desc, i.cls, i.price.toFixed(2), String(i.onHand)], numIdx: [3, 4] }));
    csv = itemCsv(ilist);
    criteria = `Item master records. ${ref ? `Reference contains “${ref}”. ` : ''}Sort by ${sort === 'desc' ? 'Description' : 'ID'}. ${posted === 'all' ? 'Posted and unposted.' : posted + '.'}`;
  } else if (kind === 'employees') {
    const rq = ref.toLowerCase();
    let elist = EMPLOYEES.filter(e => !rq || `${e.id} ${e.name} ${e.payMethod}`.toLowerCase().includes(rq));
    elist = [...elist].sort((a, b) => sort === 'desc' ? a.name.localeCompare(b.name) : a.id.localeCompare(b.id));
    headers = ['Employee ID', 'Name', 'Pay Method', 'Frequency', 'Rate'];
    rows = elist.map(e => ({ cells: [e.id, e.name, e.payMethod, e.frequency, String(e.rate)], numIdx: [4] }));
    csv = employeeCsv(elist);
    criteria = `Employee master records. ${ref ? `Reference contains “${ref}”. ` : ''}Sort by ${sort === 'desc' ? 'Name' : 'ID'}. ${posted === 'all' ? 'Posted and unposted.' : posted + '.'}`;
  } else if (kind === 'payroll-checks' || kind === 'payroll-earnings' || kind === 'payroll-tax') {
    const rq = ref.toLowerCase();
    const inRange = (d: string) => d >= from && d <= to;
    // The register and these reports read one list, so a recorded check appears and a
    // void applied on any screen shows here.
    const checkSource = sessionValue<PayCheck[]>('payChecks', PAY_CHECKS);
    if (kind === 'payroll-tax') {
      let list = PAYROLL_TAX_ROWS.filter(t => inRange('2026-12-05') && (!rq || `${t.id} ${t.name} ${t.quarter}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? a.quarter.localeCompare(b.quarter) || a.id.localeCompare(b.id) : a.id.localeCompare(b.id) || a.quarter.localeCompare(b.quarter));
      headers = ['Quarter', 'Employee ID', 'Employee Name', 'Gross', 'Withholding', 'FICA (stub)'];
      rows = list.map(t => ({ cells: [t.quarter, t.id, t.name, t.gross.toFixed(2), t.withholding.toFixed(2), t.fica.toFixed(2)], numIdx: [3, 4, 5] }));
      const tg = list.reduce((a, t) => a + t.gross, 0), tw = list.reduce((a, t) => a + t.withholding, 0), tf = list.reduce((a, t) => a + t.fica, 0);
      totalRow = ['TOTAL', '', '', tg.toFixed(2), tw.toFixed(2), tf.toFixed(2)];
      csv = payrollTaxCsv(list);
      criteria = `Liability amounts; no tax tables. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    } else if (kind === 'payroll-earnings') {
      let list = checkSource.filter(c => !c.void && inRange(c.date) && (!rq || `${c.id} ${c.name} ${c.checkNo ?? ''}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? (a.checkNo ?? '').localeCompare(b.checkNo ?? '') : a.date.localeCompare(b.date) || (a.checkNo ?? '').localeCompare(b.checkNo ?? ''));
      headers = ['Check Date', 'Pay Period End', 'Employee ID', 'Employee Name', 'Gross', 'Deductions', 'Net'];
      rows = list.map(c => ({ cells: [fmtDate(c.date), fmtDate(c.payEnd ?? c.date), c.id, c.name, c.gross.toFixed(2), (c.deductions ?? c.gross - c.net).toFixed(2), c.net.toFixed(2)], numIdx: [4, 5, 6] }));
      const tg = list.reduce((a, c) => a + c.gross, 0), td = list.reduce((a, c) => a + (c.deductions ?? c.gross - c.net), 0), tn = list.reduce((a, c) => a + c.net, 0);
      totalRow = ['TOTAL', '', '', '', tg.toFixed(2), td.toFixed(2), tn.toFixed(2)];
      csv = payrollEarningsCsv(list);
      criteria = `Paychecks recorded this session, voids excluded. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    } else {
      let list = checkSource.filter(c => inRange(c.date) && (!rq || `${c.id} ${c.name} ${c.checkNo ?? ''}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? (a.checkNo ?? '').localeCompare(b.checkNo ?? '') : a.date.localeCompare(b.date) || (a.checkNo ?? '').localeCompare(b.checkNo ?? ''));
      headers = ['Check Date', 'Check No', 'Employee ID', 'Employee Name', 'Gross', 'Deductions', 'Net', 'Status'];
      rows = list.map(c => ({ cells: [fmtDate(c.date), c.checkNo ?? '—', c.id, c.name, c.gross.toFixed(2), (c.deductions ?? c.gross - c.net).toFixed(2), c.net.toFixed(2), c.void ? 'Void' : 'Outstanding'], numIdx: [4, 5, 6] }));
      const live = list.filter(c => !c.void);
      const tg = live.reduce((a, c) => a + c.gross, 0), tn = live.reduce((a, c) => a + c.net, 0);
      totalRow = ['TOTAL (voids excluded)', '', '', '', tg.toFixed(2), '', tn.toFixed(2), ''];
      csv = payCheckCsv(list);
      criteria = `Paychecks recorded this session, including voids. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    }
  } else if (kind === 'sales-tax') {
    const collected = new Map<string, number>();
    for (const e of filtered) for (const l of e.lines) {
      const agency = TAX_AGENCIES.find(a => l.desc.startsWith(`${a.name},`));
      if (agency) collected.set(agency.id, (collected.get(agency.id) ?? 0) + l.credit - l.debit);
    }
    let list = TAX_AGENCIES.filter(a => zero || Math.abs(collected.get(a.id) ?? 0) > 0.004);
    list = [...list].sort((a, b) => sort === 'desc' ? a.name.localeCompare(b.name) : a.id.localeCompare(b.id));
    headers = ['Sales Tax Agency', 'Agency ID', 'Account', 'Rate', 'Tax Collected'];
    rows = list.map(a => ({ cells: [a.name, a.id, `${a.account} ${accDesc.get(a.account) ?? ''}`.trim(), `${a.rate.toFixed(3)}%`, (collected.get(a.id) ?? 0).toFixed(2)], numIdx: [3, 4], accountText: a.account }));
    const total = list.reduce((n, a) => n + (collected.get(a.id) ?? 0), 0);
    totalRow = ['TOTAL', '', '', '', total.toFixed(2)];
    csv = 'Sales Tax Agency,Agency ID,Account,Rate,Tax Collected\n' + list.map(a => [a.name, a.id, a.account, a.rate.toFixed(3), (collected.get(a.id) ?? 0).toFixed(2)].join(',')).join('\n') + '\n';
    criteria = `Date range ${fmtDate(from)}–${fmtDate(to)}. Tax posted to agency payable accounts, ${posted === 'all' ? 'posted and unposted' : posted}. ${zero ? 'Zero agencies included.' : 'Zero agencies excluded.'}`;
  } else if (kind === 'jobs') {
    const rq = ref.toLowerCase();
    let jlist = JOBS.filter(j => !rq || `${j.id} ${j.desc} ${j.customer} ${j.status}`.toLowerCase().includes(rq));
    jlist = [...jlist].sort((a, b) => sort === 'desc' ? a.desc.localeCompare(b.desc) : a.id.localeCompare(b.id));
    headers = ['Job ID', 'Description', 'Customer', 'Status', 'Estimate', 'Actual'];
    rows = jlist.map(j => ({ cells: [j.id, j.desc, j.customer || '—', j.status, j.estimate.toFixed(2), j.actual.toFixed(2)], numIdx: [4, 5] }));
    csv = jobCsv(jlist);
    criteria = `Job records. Estimate versus actual uses sample data. ${ref ? `Reference contains “${ref}”. ` : ''}Sort by ${sort === 'desc' ? 'Description' : 'ID'}. ${posted === 'all' ? 'Posted and unposted.' : posted + '.'}`;
  } else if (kind === 'stock-status') {
    const rq = ref.toLowerCase();
    let ilist = ITEMS.filter(i => !i.inactive && (!rq || `${i.id} ${i.desc} ${i.cls}`.toLowerCase().includes(rq)));
    ilist = [...ilist].sort((a, b) => sort === 'desc' ? a.desc.localeCompare(b.desc) : a.id.localeCompare(b.id));
    headers = ['Item ID', 'Description', 'On Hand', 'Reorder', 'Status'];
    rows = ilist.map(i => ({ cells: [i.id, i.desc, String(i.onHand), String(i.reorder), stockStatus(i)], numIdx: [2, 3] }));
    csv = stockStatusCsv(ilist);
    criteria = `Quantity on hand against the reorder level, from this company's item records. ${ref ? `Reference contains “${ref}”. ` : ''}Sort by ${sort === 'desc' ? 'Description' : 'ID'}.`;
  } else if (kind === 'inventory-valuation') {
    const rq = ref.toLowerCase();
    let ilist = ITEMS.filter(i => !i.inactive && i.onHand > 0 && (!rq || `${i.id} ${i.desc} ${i.cls}`.toLowerCase().includes(rq)));
    ilist = [...ilist].sort((a, b) => sort === 'desc' ? a.desc.localeCompare(b.desc) : a.id.localeCompare(b.id));
    headers = ['Item ID', 'Description', 'Class', 'On Hand', 'Unit Cost', 'Value'];
    rows = ilist.map(i => ({ cells: [i.id, i.desc, i.cls || '—', String(i.onHand), i.cost.toFixed(2), itemValue(i).toFixed(2)], numIdx: [3, 4, 5] }));
    totalRow = ['TOTAL', '', '', '', '', fromCents(ilist.reduce((n, i) => n + toCents(itemValue(i)), 0)).toFixed(2)];
    csv = inventoryValuationCsv(ilist);
    criteria = `On-hand quantity times unit cost, from this company's item records. Items with no stock are left out. ${ref ? `Reference contains “${ref}”. ` : ''}Sort by ${sort === 'desc' ? 'Description' : 'ID'}.`;
  } else if (kind === 'job-cost' || kind === 'time-tickets') {
    const rq = ref.toLowerCase();
    // Jobs and time tickets have no company record section yet, so a saved company
    // has none to read. Say so rather than showing another list's sample rows.
    const saved = SEEDED && JOBS.length === 0 && TIME_TICKETS.length === 0;
    if (kind === 'job-cost') {
      headers = ['Job', 'Description', 'Estimate', 'Actual', 'Ticket Hours', 'Ticket Value', 'Total Cost', 'Variance'];
      if (saved) {
        notice = 'Job cost is not available yet: jobs and job phases are not saved with a company, so there is no company data to report. Nothing is shown rather than sample amounts.';
        criteria = notice;
      } else {
        let list = jobCostRows(JOBS, TIME_TICKETS, EMPLOYEES).filter(r => !rq || `${r.job} ${r.desc}`.toLowerCase().includes(rq));
        list = [...list].sort((a, b) => sort === 'ref' ? a.job.localeCompare(b.job) : a.desc.localeCompare(b.desc) || a.job.localeCompare(b.job));
        rows = list.map(r => ({ cells: [r.job, r.desc, r.estimate.toFixed(2), r.actual.toFixed(2), String(r.ticketHours), r.ticketValue.toFixed(2), (r.actual + r.ticketValue).toFixed(2), (r.estimate - r.actual - r.ticketValue).toFixed(2)], numIdx: [2, 3, 4, 5, 6, 7] }));
        csv = jobCostCsv(list);
        criteria = `Job estimate and actual cost, plus ticket hours valued at the employee rate. ${ref ? `Reference contains “${ref}”. ` : ''}Sort by ${sort === 'ref' ? 'Job' : 'Description'}.`;
      }
    } else {
      headers = ['Ticket ID', 'Date', 'Employee', 'Job', 'Hours', 'Description'];
      if (saved) {
        notice = 'Time and expense is not available yet: time tickets are not saved with a company, so there is no company data to report. Nothing is shown rather than sample amounts.';
        criteria = notice;
      } else {
        const inRange = (d: string) => d >= from && d <= to;
        let list = TIME_TICKETS.filter(t => inRange(t.date) && (!rq || `${t.id} ${t.employee} ${t.job} ${t.desc}`.toLowerCase().includes(rq)));
        list = [...list].sort((a, b) => sort === 'ref' ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
        rows = list.map(t => ({ cells: [t.id, fmtDate(t.date), t.employee, t.job, String(t.hours), t.desc], numIdx: [4] }));
        const hours = list.reduce((n, t) => n + t.hours, 0);
        totalRow = ['TOTAL', '', '', '', String(hours), ''];
        csv = timeTicketCsv(list);
        criteria = `Time tickets by employee and job. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
      }
    }
  } else if (kind === 'periods') {
    headers = ['Period', 'Start', 'End', 'Status'];
    rows = PERIODS.map(p => ({ cells: [String(p.n), fmtDate(p.start), fmtDate(p.end), p.status], numIdx: [0] }));
    csv = periodCsv(PERIODS);
    criteria = `${COMPANY_INFO.name}. Fiscal year ${COMPANY_INFO.fiscalYear}. Method: ${COMPANY_INFO.method}.`;
  } else if (kind === 'company-info') {
    headers = ['Field', 'Value'];
    rows = [
      { cells: ['Company name', COMPANY_INFO.name], numIdx: [] },
      { cells: ['Address', COMPANY_INFO.address], numIdx: [] },
      { cells: ['Phone', COMPANY_INFO.phone], numIdx: [] },
      { cells: ['Fiscal year', COMPANY_INFO.fiscalYear], numIdx: [] },
      { cells: ['Accounting method', COMPANY_INFO.method], numIdx: [] },
      { cells: ['Posting method', COMPANY_INFO.posting], numIdx: [] },
    ];
    csv = companyInfoCsv();
    criteria = `${COMPANY_INFO.name}. Saved company setup values, including edits made on Maintain Company Information.`;
  } else if (kind === 'users') {
    const uq = ref.toLowerCase();
    let ulist = DEMO_USERS.filter(u => !uq || `${u.id} ${u.name} ${u.role}`.toLowerCase().includes(uq));
    ulist = [...ulist].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : a.id.localeCompare(b.id));
    headers = ['User ID', 'Name', 'Role'];
    rows = ulist.map(u => ({ cells: [u.id, u.name, u.role], numIdx: [] }));
    csv = userCsv(ulist);
    criteria = `User list. Session role changes are not reflected here. ${ref ? `Reference contains \u201c${ref}\u201d. ` : ''}Sort by ${sort === 'name' ? 'Name' : 'ID'}. Date range and posted status do not apply to user lists.`;
  } else if (kind === 'sales-journal' || kind === 'cash-receipts' || kind === 'purchase-journal' || kind === 'cash-disbursements' || kind === 'invoice-register' || kind === 'quote-register') {
    const rq = ref.toLowerCase();
    const inRange = (d: string) => d >= from && d <= to;
    if (kind === 'sales-journal') {
      let list = docs.invoices.filter(i => inRange(i.date) && (!rq || `${i.id} ${i.customer}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      headers = ['Date', 'Invoice No', 'Customer', 'Debit', 'Credit'];
      rows = list.map(i => ({ cells: [fmtDate(i.date), i.id, i.customer, invoiceTotal(i).toFixed(2), invoiceTotal(i).toFixed(2)], numIdx: [3, 4], refText: i.id }));
      const t = list.reduce((a, i) => a + invoiceTotal(i), 0);
      totalRow = ['TOTAL', '', '', t.toFixed(2), t.toFixed(2)];
      csv = salesJournalCsv(list);
      criteria = `Sales invoices. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    } else if (kind === 'cash-receipts') {
      let list = docs.receipts.filter(r => inRange(r.date) && (!rq || `${r.id} ${r.customer} ${r.invoice}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      headers = ['Date', 'Reference', 'Customer', 'Invoice', 'Debit', 'Credit'];
      rows = list.map(r => ({ cells: [fmtDate(r.date), r.id, r.customer, r.invoice, r.amount.toFixed(2), r.amount.toFixed(2)], numIdx: [4, 5], refText: r.invoice }));
      const t = list.reduce((a, r) => a + r.amount, 0);
      totalRow = ['TOTAL', '', '', '', t.toFixed(2), t.toFixed(2)];
      csv = cashReceiptsCsv(list);
      criteria = `Receipts. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    } else if (kind === 'purchase-journal') {
      let list = docs.bills.filter(b => inRange(b.date) && (!rq || `${b.id} ${b.vendor} ${b.invoiceNo}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      headers = ['Date', 'Reference', 'Vendor Invoice', 'Vendor', 'Debit', 'Credit'];
      rows = list.map(b => ({ cells: [fmtDate(b.date), b.id, b.invoiceNo, b.vendor, b.amount.toFixed(2), b.amount.toFixed(2)], numIdx: [4, 5], refText: b.id }));
      const t = list.reduce((a, b) => a + b.amount, 0);
      totalRow = ['TOTAL', '', '', '', t.toFixed(2), t.toFixed(2)];
      csv = purchaseJournalCsv(list);
      criteria = `Vendor bills. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    } else if (kind === 'cash-disbursements') {
      let list = docs.payments.filter(p => inRange(p.date) && (!rq || `${p.id} ${p.vendor} ${p.bill}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      headers = ['Date', 'Reference', 'Bill', 'Vendor', 'Debit', 'Credit'];
      rows = list.map(p => ({ cells: [fmtDate(p.date), p.id, p.bill, p.vendor, p.amount.toFixed(2), p.amount.toFixed(2)], numIdx: [4, 5], refText: p.bill }));
      const t = list.reduce((a, p) => a + p.amount, 0);
      totalRow = ['TOTAL', '', '', '', t.toFixed(2), t.toFixed(2)];
      csv = cashDisbursementsCsv(list);
      criteria = `Vendor payments. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    } else if (kind === 'invoice-register') {
      let list = docs.invoices.filter(i => inRange(i.date) && (!rq || `${i.id} ${i.customer} ${i.quote} ${i.order ?? ''}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      headers = ['Invoice ID', 'Customer', 'Date', 'From', 'Total', 'Balance'];
      rows = list.map(i => ({ cells: [i.id, i.customer, fmtDate(i.date), docSource(i), invoiceTotal(i).toFixed(2), invoiceBalance(i, docs.receipts).toFixed(2)], numIdx: [4, 5], refText: i.id }));
      const t = list.reduce((a, i) => a + invoiceTotal(i), 0);
      const b = list.reduce((a, i) => a + invoiceBalance(i, docs.receipts), 0);
      totalRow = ['TOTAL', '', '', '', t.toFixed(2), b.toFixed(2)];
      csv = invoiceRegisterCsv(list, docs.receipts);
      criteria = `Invoice register. Balances use this company's receipts. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    } else {
      let list = docs.quotes.filter(qq => qq.date >= from && qq.date <= to && (!rq || `${qq.id} ${qq.customer}`.toLowerCase().includes(rq)));
      list = [...list].sort((a, b) => sort === 'ref' ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      headers = ['Quote ID', 'Customer', 'Date', 'Good Thru', 'Status', 'Amount'];
      rows = list.map(qq => ({ cells: [qq.id, qq.customer, fmtDate(qq.date), fmtDate(qq.goodThru), qq.status, docTotal(qq.lines).toFixed(2)], numIdx: [5], refText: qq.id }));
      const t = list.reduce((a, qq) => a + docTotal(qq.lines), 0);
      totalRow = ['TOTAL', '', '', '', '', t.toFixed(2)];
      csv = quoteRegisterCsv(list);
      criteria = `Quote register. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
    }
  } else if (kind === 'customer-ledger' || kind === 'vendor-ledger') {
    const rq = ref.toLowerCase();
    let lrows: LedgerRow[] = kind === 'customer-ledger' ? customerLedgerRows(docs) : vendorLedgerRows(docs);
    lrows = lrows.filter(r => r.date >= from && r.date <= to && (!rq || `${r.party} ${r.ref} ${r.applied}`.toLowerCase().includes(rq)));
    lrows.sort((a, b) => sort === 'ref' ? a.ref.localeCompare(b.ref) : a.party.localeCompare(b.party) || a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
    const who = kind === 'customer-ledger' ? 'Customer' : 'Vendor';
    headers = [who, 'Date', 'Type', 'Reference', 'Applied / From', 'Charge', 'Payment', 'Balance'];
    const at: { at: number; label: string }[] = [];
    const out: FlatRow[] = [];
    let lastParty = '';
    lrows.forEach((r, idx) => {
      if (r.party !== lastParty) { at.push({ at: idx, label: `${who} ${r.party}` }); lastParty = r.party; }
      out.push({ cells: [r.party, fmtDate(r.date), r.type, r.ref, r.applied, r.charge.toFixed(2), r.payment.toFixed(2), r.balance.toFixed(2)], numIdx: [5, 6, 7], refText: r.ref });
    });
    rows = out;
    groupHeads = at;
    const tc = lrows.reduce((a, r) => a + toCents(r.charge), 0), tp = lrows.reduce((a, r) => a + toCents(r.payment), 0);
    totalRow = ['TOTAL', '', '', '', '', fromCents(tc).toFixed(2), fromCents(tp).toFixed(2), fromCents(tc - tp).toFixed(2)];
    csv = kind === 'customer-ledger' ? customerLedgerCsv(lrows) : vendorLedgerCsv(lrows);
    criteria = SEEDED && !savedDocsLoaded()
      ? `Imported ${who.toLowerCase()} balances only: invoices and bills are not imported, so no ledger detail exists. Date range ${fmtDate(from)}–${fmtDate(to)}.`
      : `${who.toLowerCase()} ledger from this company's invoices/bills, receipts/payments and credit memos. Date range ${fmtDate(from)}–${fmtDate(to)}.`;
  } else if (kind === 'aged-receivables' || kind === 'aged-payables') {
    // Aging is a point-in-time report: only documents dated on or before the as-of
    // date are open, so the total ties to the A/R or A/P control balance on that date.
    const asOfDocs = agingDocsAsOf(docs, asOf);
    const aged = kind === 'aged-receivables' ? agedReceivables(asOfDocs, asOf) : agedPayables(asOfDocs, asOf);
    const arq = ref.toLowerCase();
    let alist = aged.filter(r => !arq || `${r.party} ${r.ref}`.toLowerCase().includes(arq));
    alist = [...alist].sort((a, b) => sort === 'ref' ? a.ref.localeCompare(b.ref) : a.party.localeCompare(b.party) || a.due.localeCompare(b.due));
    const awho = kind === 'aged-receivables' ? 'Customer' : 'Vendor';
    headers = [awho, 'Reference', 'Date', 'Due', 'Balance', 'Current', '1–30', '31–60', '61+'];
    rows = alist.map(r => ({ cells: [r.party, r.ref, fmtDate(r.date), fmtDate(r.due), r.balance.toFixed(2), r.cur.toFixed(2), r.d30.toFixed(2), r.d60.toFixed(2), r.d90.toFixed(2)], numIdx: [4, 5, 6, 7, 8], refText: r.ref }));
    const asum = (f: (r: (typeof alist)[number]) => number) => fromCents(alist.reduce((a, r) => a + toCents(f(r)), 0));
    totalRow = ['TOTAL', '', '', '', asum(r => r.balance).toFixed(2), asum(r => r.cur).toFixed(2), asum(r => r.d30).toFixed(2), asum(r => r.d60).toFixed(2), asum(r => r.d90).toFixed(2)];
    csv = agingCsv(alist, awho);
    criteria = SEEDED && !savedDocsLoaded()
      ? `As of ${fmtDate(asOf)}. Imported ${awho.toLowerCase()} balances shown as one balance-forward line each; invoices and bills are not imported, so no ageing split is claimed. Sort by ${sort === 'ref' ? 'Reference' : awho}.`
      : `Aging, net-30 due dates, as of ${fmtDate(asOf)}: only documents dated on or before the as-of date, so the total ties to the same-date ${awho === 'Customer' ? 'A/R' : 'A/P'} control balance. This company's open invoices/bills after receipts/payments and credit memos. Sort by ${sort === 'ref' ? 'Reference' : awho + ' / Due'}.`;
  } else if (kind === 'audit-trail') {
    const aq = ref.toLowerCase();
    const alist = auditTrailRows(filtered).filter(r => !aq || `${r.trxId} ${r.trxRef}`.toLowerCase().includes(aq));
    headers = ['Date', 'Time', 'User Name', 'Action', 'Window Name', 'Transaction ID', 'Transaction Reference', 'Amount'];
    rows = alist.map(r => ({ cells: [fmtDate(r.date), r.time, r.user, r.action, r.window, r.trxId, r.trxRef, r.amount.toFixed(2)], numIdx: [7] }));
    csv = auditTrailCsv(alist);
    criteria = `1) All Actions. Date range ${fmtDate(from)}–${fmtDate(to)}. ${ref ? `Transaction contains \u201c${ref}\u201d. ` : ''}Journal activity; maintenance-item changes are not tracked.`;
  } else if (kind === 'income-statement') {
    // p-90: Current Month and Year to Date columns, amounts straight from the journal.
    const last = currentPeriod();
    const fyStart = `${last.start.slice(0, 4)}-01-01`;
    // Opening balances from a supplied export count from the fiscal year start.
    const net = (id: string, start: string, end: string) => {
      let v = OPENING_BALANCES.get(id) ?? 0;
      for (const e of entries) if (e.date >= start && e.date <= end) for (const l of e.lines) if (l.account === id) v += l.debit - l.credit;
      return v;
    };
    const section = (types: string[], sign: 1 | -1): FinSection => {
      const lines = chart.filter(a => types.includes(a.type))
        .map(a => ({ desc: a.desc, cur: sign * net(a.id, last.start, last.end), ytd: sign * net(a.id, fyStart, last.end) }));
      return { lines, cur: lines.reduce((s, l) => s + l.cur, 0), ytd: lines.reduce((s, l) => s + l.ytd, 0) };
    };
    const rev = section(['Income', 'Other Income'], -1);
    const cos = section(['Cost of Sales'], 1);
    const exp = section(['Expense', 'Other Expense'], 1);
    const gross = { cur: rev.cur - cos.cur, ytd: rev.ytd - cos.ytd };
    fin = { rev, cos, exp, gross, net: { cur: gross.cur - exp.cur, ytd: gross.ytd - exp.ytd } };
    const unclassified = chart.filter(a => a.type === 'Unclassified' && net(a.id, last.start, last.end) !== 0).length;
    criteria = (SEEDED
      ? 'Income Statement. Imported balances where the export supplied them; accounts absent when the chart has none.'
      : 'Income Statement. Journal entries; accounts absent when the chart has none.')
      + (unclassified ? ` ${unclassified} unclassified account${unclassified === 1 ? '' : 's'} with a balance are not shown; classify them in Maintain Chart to include them.` : '');
  } else if (kind === 'balance-sheet') {
    // p-91: assets, liabilities and capital as of the fiscal year end, straight from the journal.
    const bsEnd = fiscalYearEnd();
    const balOf = (id: string) => {
      let v = OPENING_BALANCES.get(id) ?? 0;
      for (const e of entries) if (e.date <= bsEnd) for (const l of e.lines) if (l.account === id) v += l.debit - l.credit;
      return v;
    };
    const bsGroup = (label: string, types: string[], sign: 1 | -1): BsGroup => {
      const lines = chart.filter(a => types.includes(a.type))
        .map(a => ({ desc: a.desc, amt: sign * balOf(a.id) })).filter(l => l.amt !== 0);
      return { label, lines, total: lines.reduce((s, l) => s + l.amt, 0) };
    };
    const assets = [
      bsGroup('Current Assets', ['Cash', 'Accounts Receivable', 'Inventory', 'Other Current Assets'], 1),
      bsGroup('Property and Equipment', ['Fixed Assets', 'Accumulated Depreciation'], 1),
      bsGroup('Other Assets', ['Other Assets'], 1),
    ];
    const liabs = [
      bsGroup('Current Liabilities', ['Accounts Payable', 'Other Current Liabilities', 'Payroll Liabilities', 'Sales Tax Payable'], -1),
      bsGroup('Long-Term Liabilities', ['Long Term Liabilities'], -1),
    ];
    const capital = bsGroup('Capital', ['Equity', 'Equity-does not close', 'Equity-gets closed'], -1);
    // Profit not yet closed to equity belongs in capital; otherwise an ordinary
    // profitable period makes the statement fail to balance.
    const earnings = chart.reduce((n, a) => {
      const sign = ['Income', 'Other Income', 'Expense', 'Other Expense', 'Cost of Sales'].includes(a.type) ? -1 : 0;
      return sign ? n + sign * balOf(a.id) : n;
    }, 0);
    if (Math.abs(earnings) >= 0.005) {
      capital.lines.push({ desc: 'Current Earnings', amt: earnings });
      capital.total += earnings;
    }
    const totalAssets = assets.reduce((s, g) => s + g.total, 0);
    const totalLiabs = liabs.reduce((s, g) => s + g.total, 0);
    bs = { assets, totalAssets, liabs, totalLiabs, capital, totalLiabCapital: totalLiabs + capital.total };
    const unclassified = chart.filter(a => a.type === 'Unclassified' && balOf(a.id) !== 0).length;
    criteria = (SEEDED
      ? 'Balance Sheet. Imported balances where the export supplied them; accounts absent when the chart has none.'
      : 'Balance Sheet. Journal entries; accounts absent when the chart has none.')
      + (unclassified ? ` ${unclassified} unclassified account${unclassified === 1 ? '' : 's'} with a balance are not shown; classify them in Maintain Chart to include them.` : '');
  } else {
    type P = { id: string; name: string; phone: string; bal: number };
    const pkind: 'Customer' | 'Vendor' = kind === 'customers' ? 'Customer' : 'Vendor';
    const rq = ref.toLowerCase();
    let plist: P[] = (kind === 'customers' ? CUSTOMERS : VENDORS).map(p => ({ id: p.id, name: p.name, phone: p.phone, bal: p.balance }));
    if (rq) plist = plist.filter(p => `${p.id} ${p.name} ${p.phone}`.toLowerCase().includes(rq));
    plist = [...plist].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : a.id.localeCompare(b.id));
    headers = [`${pkind} ID`, 'Name', 'Phone', 'Balance'];
    rows = plist.map(p => ({ cells: [p.id, p.name, p.phone, p.bal.toFixed(2)], numIdx: [3], party: { id: p.id, kind: pkind } }));
    csv = partyCsv(pkind, kind === 'customers' ? CUSTOMERS : VENDORS);
    criteria = SEEDED
      ? `${pkind} master records. Imported names and balances where the export supplied them. ${ref ? `Reference contains “${ref}”. ` : ''}Sort by ${sort === 'name' ? 'Name' : 'ID'}. Date range and posted status do not apply to master lists.`
      : `${pkind} master records. Names and balances. ${ref ? `Reference contains “${ref}”. ` : ''}Sort by ${sort === 'name' ? 'Name' : 'ID'}. Date range and posted status do not apply to master lists.`;
  }

  const q = find.toLowerCase();
  const shown = rows.map((r, i) => ({ r, i })).filter(({ r }) => !q || r.cells.join(' ').toLowerCase().includes(q));
  const gh = new Set(groupHeads.map(g => g.at));
  const glabel = new Map(groupHeads.map(g => [g.at, g.label]));
function DrillButton({ label, onDrill }: { label: string; onDrill: () => void }) {
  return <button className="link" title="Drill to detail" onClick={onDrill}>{label}</button>;
}

function PartyDetail({ kind, id, det, onClose }: { kind: 'Customer' | 'Vendor'; id: string; det?: { contact: string; address: string; terms: string; credit: number }; onClose: () => void }) {
  return (
    <div>
      <strong>{kind} {id}</strong>
      <ul>
        <li>Contact: {det?.contact ?? '—'}</li>
        <li>Address: {det?.address ?? '—'}</li>
        <li>Terms: {det?.terms ?? '—'}</li>
        <li>Credit limit: {(det?.credit ?? 0).toFixed(2)}</li>
      </ul>
      <p className="muted">Contact details are shown above.</p>
      <button className="btn sm" onClick={onClose}>Close detail</button>
    </div>
  );
}

function DrillCell({ row, kind, onDrill }: { row: FlatRow; kind: string; onDrill: (group: string, report: string, preset: ReportPreset) => void }) {
  const label = String(row.cells[0]);
  if (row.party) {
    const pname = kind === 'customers' ? 'Customer List' : 'Vendor List';
    const pgroup = kind === 'customers' ? 'Accounts Receivable' : 'Accounts Payable';
    return <DrillButton label={label} onDrill={() => onDrill(pgroup, pname, { find: row.party!.id })} />;
  }
  if (row.acct) {
    if (kind === 'chart') return <DrillButton label={label} onDrill={() => onDrill('General Ledger', 'General Ledger', { account: row.acct })} />;
    if (kind === 'trial') return <DrillButton label={label} onDrill={() => onDrill('General Ledger', 'General Ledger', { account: row.acct })} />;
    if (kind === 'journal' && !row.refText) return <DrillButton label={label} onDrill={() => onDrill('General Ledger', 'General Ledger', { account: row.acct })} />;
  }
  if (row.refText) return <DrillButton label={label} onDrill={() => onDrill('General Ledger', 'General Journal', { ref: row.refText })} />;
  if (row.accountText) return <DrillButton label={label} onDrill={() => onDrill('General Ledger', 'General Ledger', { account: row.accountText })} />;
  return <>{label}</>;
}

  const slug = report.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
  const exportCsv = () => download(`${slug}.csv`, csv);
  const bsMode = kind === 'balance-sheet';
  const finMode = kind === 'income-statement' || bsMode;
  // p-90/p-91 window captions use a hyphen after the <Standard> prefix.
  const windowTitle = bsMode ? '<Standard> - Balance Sheet' : kind === 'income-statement' ? '<Standard> - Income Stmt' : report.name;
  // p-90 prints a percentage-of-revenue figure beside each amount; blank without revenue.
  const finPct = (v: number, base: number) => base === 0 ? '' : (v / base * 100).toFixed(2);
  // p-90 prints the fiscal year as "For the Twelve Months Ending December 31, 2026".
  const fyEnd = fiscalYearEnd();
  const monthEnd = new Date(`${fyEnd}T00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  // Period line as the displayed report prints it (p-48): "For the Period From … to …" or "As of …".
  const asOfKinds = kind === 'chart' || kind === 'trial' || kind === 'aged-receivables' || kind === 'aged-payables';
  const rangeKinds = kind === 'journal' || kind === 'ledger' || kind === 'sales-journal' || kind === 'cash-receipts'
    || kind === 'purchase-journal' || kind === 'cash-disbursements' || kind === 'invoice-register' || kind === 'quote-register'
    || kind === 'customer-ledger' || kind === 'vendor-ledger' || kind === 'payroll-checks' || kind === 'payroll-earnings'
    || kind === 'payroll-tax' || kind === 'audit-trail';
  const periodLine = bsMode
    ? monthEnd
    : finMode
    ? `For the Twelve Months Ending ${monthEnd}`
    : !asOfKinds && rangeKinds
    ? `For the Period From ${periodLabel(from)} to ${periodLabel(to)}`
    : `As of ${periodLabel(asOf)}`;
  const menus: { label: string; items: { label: string; run?: () => void; why?: string }[] }[] = [
    { label: 'File', items: [
      { label: 'Print…', run: () => window.print() },
      { label: 'Export CSV', run: kind ? exportCsv : undefined, why: kind ? undefined : 'This report has no body yet.' },
      { label: 'Close', run: onClose },
    ] },
    { label: 'Edit', items: [{ label: 'Find', why: 'Find is the toolbar box; it filters the rows on screen.' }] },
    { label: 'Go To', items: [{ label: 'Next window', why: 'Windows are workspace tabs here; use the tabs to move.' }] },
    { label: 'Window', items: [{ label: 'Tile', why: 'Tiling belongs to the reference desktop; workspace tabs replace it.' }] },
    { label: 'Help', items: [{ label: 'Help topics', run: () => openHelp('report-window') }] },
  ];

  return (
    <div>
      <div className="rtoolbar report-window" style={{ display: 'block', margin: '0 0 14px', border: '1px solid var(--line)', borderRadius: 14, overflow: 'hidden', background: 'var(--surface)', boxShadow: 'var(--shadow-sm)' }}
        onKeyDown={e => { if (e.key === 'Escape') setMenu(null); }} title={report.desc}>
        <div style={S.title}>
          <strong style={{ fontSize: 13.5 }}>{windowTitle}</strong>
          <span style={{ flex: 1 }} />
          <button className="btn sm" disabled title="Use the workspace tab to minimise" aria-label="Minimise report window" style={S.tbBtn}>–</button>
          <button className="btn sm" disabled title="Use the workspace tab to maximise" aria-label="Maximise report window" style={S.tbBtn}>□</button>
          <button className="btn sm" onClick={onClose} title="Close this report window" aria-label="Close report window" style={S.tbBtn}>✕</button>
        </div>
        <div role="menubar" aria-label="Report window menus" style={{ display: 'flex', gap: 4, padding: '4px 10px', borderBottom: '1px solid var(--line)', background: 'var(--surface-quiet)' }}>
          {menus.map(m => (
            <div key={m.label} style={{ position: 'relative' }}>
              <button role="menuitem" aria-haspopup="menu" aria-expanded={menu === m.label} className="link"
                style={{ padding: '3px 9px', borderRadius: 6, background: menu === m.label ? 'var(--green-soft)' : 'transparent', border: 0, cursor: 'pointer', fontSize: 12 }}
                onClick={() => setMenu(menu === m.label ? null : m.label)}>{m.label}</button>
              {menu === m.label && (
                <div role="menu" aria-label={`${m.label} menu`} style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, minWidth: 196, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 9, boxShadow: 'var(--shadow-md)', padding: 4 }}>
                  {m.items.map(it => (
                    <button key={it.label} role="menuitem" className="link" disabled={!it.run} title={it.why ?? it.label}
                      onClick={() => { setMenu(null); it.run?.(); }}
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '5px 9px', borderRadius: 6, border: 0, background: 'transparent', cursor: it.run ? 'pointer' : 'default', opacity: it.run ? 1 : 0.55, fontSize: 12 }}>{it.label}</button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="rtoolbar" role="toolbar" aria-label="Report actions" style={{ margin: 0, padding: '8px 12px', gap: 6, borderBottom: '1px solid var(--line)', background: '#fcfaf4' }}>
          <button className="btn sm" onClick={onClose}>Close</button>
          <button className="btn sm" disabled title="Saving report layouts is not available yet.">Save</button>
          <button className="btn sm" disabled={finMode} onClick={() => window.print()} title={finMode ? 'Printing this window is not available yet.' : 'Opens the browser print dialog'}>Print</button>
          <button className="btn sm" disabled={finMode || !kind} onClick={() => setOptsOpen(true)} title={finMode ? 'Options are fixed to the captured layout' : kind ? 'Report options and filters' : 'This report has no options yet'}>Options</button>
          {!finMode && <button className="btn sm" disabled title="Columns are fixed; the Columns dialog is not available yet.">Columns</button>}
          {!finMode && <button className="btn sm" disabled title="The Fonts dialog is not available yet.">Fonts</button>}
          <button className="btn sm" disabled title="Report setup is not available yet.">Setup</button>
          <button className="btn sm" disabled title="Hide collapses the report toolbar in the reference; there is nothing to hide here">Hide</button>
          <button className="btn sm" disabled={finMode || !kind} onClick={exportCsv} title={finMode ? 'No CSV shape is defined for the captured income statement; nothing is written' : kind ? 'Writes a CSV file that Excel opens' : 'This report has no body to export'}>Excel</button>
          <button className="btn sm" disabled={finMode || !kind} onClick={() => window.print()} title={finMode ? 'PDF output is not available for this window yet.' : kind ? 'Opens the browser print dialog; choose Save as PDF to write a file' : 'Nothing to write to PDF for this report'}>PDF</button>
          {finMode && <button className="btn sm" disabled title="Report print preview is not available yet.">Preview</button>}
          {finMode && <button className="btn sm" disabled title="Report design is not available yet.">Design</button>}
          {finMode ? <button className="btn sm" disabled title="Find is not available for this statement yet.">Find</button> : <FindBox find={find} onFind={setFind} />}
          <button className="btn sm" onClick={() => openHelp('report-window')} title="Help: how this window works">Help</button>
        </div>
        {!finMode && (
          <div aria-hidden="true" style={{ display: 'flex', background: 'var(--surface-quiet)', borderBottom: '1px solid var(--line)', color: 'var(--muted)', fontSize: 10, lineHeight: '18px' }}>
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} style={{ flex: 1, position: 'relative', borderLeft: '1px solid var(--line)', paddingLeft: 6 }}>{i + 1}</div>
            ))}
          </div>
        )}
        <div style={{ padding: '10px 12px 0', textAlign: 'center', background: '#fff' }}>
          <div style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase' }}>{COMPANY_INFO.name}</div>
          <div style={{ fontSize: 13, fontWeight: 700 }}>{bsMode ? 'Balance Sheet' : finMode ? 'Income Statement' : report.name}</div>
          <div style={{ fontSize: 12 }}>{periodLine}</div>
        </div>
        {!finMode && (
          <div style={{ padding: '0 12px' }}>
            <p style={{ fontSize: 12, margin: '8px 0' }}>Filter Criteria includes: {criteria}</p>
          </div>
        )}
      {!kind ? (
        <div className="placeholder" style={{ margin: '0 12px 0' }}><p>This report body is not available yet.</p>
          <p className="muted">Active filters: {criteria}</p></div>
      ) : bsMode && bs ? (
        <div style={{ padding: '0 12px 14px', background: '#fff' }}>
          <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', font: '12px Tahoma, Verdana, sans-serif' }}>
            <colgroup><col style={{ width: 240 }} /><col style={{ width: 160 }} /><col style={{ width: 120 }} /><col /></colgroup>
            <tbody>
              <tr><td colSpan={3} style={{ textAlign: 'center', paddingTop: 12 }}>ASSETS</td></tr>
              {bs.assets.map(g => (
                <Fragment key={g.label}>
                  <tr><td colSpan={3} style={{ paddingTop: 10 }}>{g.label}</td></tr>
                  {g.lines.map(l => (
                    <tr key={l.desc}>
                      <td style={{ padding: '2px 0' }}>{l.desc}</td>
                      <td style={FIN_RULE_PLAIN}>$ {FIN_MONEY(l.amt)}</td>
                      <td />
                    </tr>
                  ))}
                  {g.lines.length === 0 && <tr><td /><td style={FIN_RULE_PLAIN} /><td /></tr>}
                  <tr>
                    <td style={{ padding: '2px 0' }}>Total {g.label}</td>
                    <td />
                    <td style={FIN_RULE}>{FIN_MONEY(g.total)}</td>
                  </tr>
                </Fragment>
              ))}
              <tr>
                <td style={{ padding: '2px 0' }}>Total Assets</td>
                <td />
                <td style={FIN_RULE}>$ {FIN_MONEY(bs.totalAssets)}</td>
              </tr>
              <tr><td colSpan={3} style={{ textAlign: 'center', paddingTop: 24 }}>LIABILITIES AND CAPITAL</td></tr>
              {bs.liabs.map(g => (
                <Fragment key={g.label}>
                  <tr><td colSpan={3} style={{ paddingTop: 10 }}>{g.label}</td></tr>
                  {g.lines.map(l => (
                    <tr key={l.desc}>
                      <td style={{ padding: '2px 0' }}>{l.desc}</td>
                      <td style={FIN_RULE_PLAIN}>$ {FIN_MONEY(l.amt)}</td>
                      <td />
                    </tr>
                  ))}
                  {g.lines.length === 0 && <tr><td /><td style={FIN_RULE_PLAIN} /><td /></tr>}
                  <tr>
                    <td style={{ padding: '2px 0' }}>Total {g.label}</td>
                    <td />
                    <td style={FIN_RULE}>{FIN_MONEY(g.total)}</td>
                  </tr>
                </Fragment>
              ))}
              <tr>
                <td style={{ padding: '2px 0' }}>Total Liabilities</td>
                <td />
                <td style={FIN_RULE}>{FIN_MONEY(bs.totalLiabs)}</td>
              </tr>
              <tr><td colSpan={3} style={{ paddingTop: 10 }}>{bs.capital.label}</td></tr>
              {bs.capital.lines.map(l => (
                <tr key={l.desc}>
                  <td style={{ padding: '2px 0' }}>{l.desc}</td>
                  <td style={FIN_RULE_PLAIN}>$ {FIN_MONEY(l.amt)}</td>
                  <td />
                </tr>
              ))}
              {bs.capital.lines.length === 0 && <tr><td /><td style={FIN_RULE_PLAIN} /><td /></tr>}
              <tr>
                <td style={{ padding: '2px 0' }}>Total Capital</td>
                <td />
                <td style={FIN_RULE}>{FIN_MONEY(bs.capital.total)}</td>
              </tr>
              <tr>
                <td style={{ padding: '2px 0' }}>Total Liabilities and Capital</td>
                <td />
                <td style={FIN_RULE}>$ {FIN_MONEY(bs.totalLiabCapital)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : finMode && fin ? (
        <div style={{ padding: '0 12px 14px', background: '#fff' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', font: '12px Tahoma, Verdana, sans-serif' }}>
            <thead>
              <tr>
                <th />
                <th scope="colgroup" colSpan={2} style={{ textAlign: 'center', fontWeight: 400, paddingBottom: 8 }}>Current Month</th>
                <th scope="colgroup" colSpan={2} style={{ textAlign: 'center', fontWeight: 400, paddingBottom: 8 }}>Year to Date</th>
              </tr>
            </thead>
            <tbody>
              <tr><td colSpan={5} style={{ paddingTop: 8 }}>Revenues</td></tr>
              {fin.rev.lines.map(l => (
                <tr key={l.desc}>
                  <td style={{ padding: '2px 0' }}>{l.desc}</td>
                  <td style={FIN_NUM}>{l.cur.toFixed(2)}</td>
                  <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(l.cur, fin.rev.cur)}</td>
                  <td style={FIN_NUM}>{l.ytd.toFixed(2)}</td>
                  <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(l.ytd, fin.rev.ytd)}</td>
                </tr>
              ))}
              <tr>
                <td style={{ padding: '2px 0' }}>Total Revenues</td>
                <td style={FIN_RULE}>{fin.rev.cur.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.rev.cur, fin.rev.cur)}</td>
                <td style={FIN_RULE}>{fin.rev.ytd.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.rev.ytd, fin.rev.ytd)}</td>
              </tr>
              <tr><td colSpan={5} style={{ paddingTop: 8 }}>Cost of Sales</td></tr>
              {fin.cos.lines.map(l => (
                <tr key={l.desc}>
                  <td style={{ padding: '2px 0' }}>{l.desc}</td>
                  <td style={FIN_NUM}>{l.cur.toFixed(2)}</td>
                  <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(l.cur, fin.rev.cur)}</td>
                  <td style={FIN_NUM}>{l.ytd.toFixed(2)}</td>
                  <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(l.ytd, fin.rev.ytd)}</td>
                </tr>
              ))}
              <tr>
                <td style={{ padding: '2px 0' }}>Total Cost of Sales</td>
                <td style={FIN_RULE}>{fin.cos.cur.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.cos.cur, fin.rev.cur)}</td>
                <td style={FIN_RULE}>{fin.cos.ytd.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.cos.ytd, fin.rev.ytd)}</td>
              </tr>
              <tr>
                <td style={{ padding: '2px 0' }}>Gross Profit</td>
                <td style={FIN_RULE}>{fin.gross.cur.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.gross.cur, fin.rev.cur)}</td>
                <td style={FIN_RULE}>{fin.gross.ytd.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.gross.ytd, fin.rev.ytd)}</td>
              </tr>
              <tr><td colSpan={5} style={{ paddingTop: 8 }}>Expenses</td></tr>
              {fin.exp.lines.map(l => (
                <tr key={l.desc}>
                  <td style={{ padding: '2px 0' }}>{l.desc}</td>
                  <td style={FIN_NUM}>{l.cur.toFixed(2)}</td>
                  <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(l.cur, fin.rev.cur)}</td>
                  <td style={FIN_NUM}>{l.ytd.toFixed(2)}</td>
                  <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(l.ytd, fin.rev.ytd)}</td>
                </tr>
              ))}
              <tr>
                <td style={{ padding: '2px 0' }}>Total Expenses</td>
                <td style={FIN_RULE}>{fin.exp.cur.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.exp.cur, fin.rev.cur)}</td>
                <td style={FIN_RULE}>{fin.exp.ytd.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.exp.ytd, fin.rev.ytd)}</td>
              </tr>
              <tr>
                <td style={{ padding: '2px 0' }}>Net Income</td>
                <td style={FIN_RULE}>$ {fin.net.cur.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.net.cur, fin.rev.cur)}</td>
                <td style={FIN_RULE}>$ {fin.net.ytd.toFixed(2)}</td>
                <td style={FIN_PCT} title={FIN_PCT_LABEL}>{finPct(fin.net.ytd, fin.rev.ytd)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <table className="grid">
          <thead><tr>{headers.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {shown.map(({ r, i }) => (
              <Fragment key={i}>
                {gh.has(i) && <tr className="group-row"><td colSpan={headers.length}>{glabel.get(i)}</td></tr>}
                <tr>
                  {r.cells.map((c, j) => {
                    const isId = j === 0 && (r.acct || r.party || r.accountText || r.refText);
                    return (
                      <td key={j} className={r.numIdx.includes(j) ? 'num' : undefined}>
                        {isId && onDrill ? <DrillCell row={r} kind={kind} onDrill={onDrill} /> : c}
                      </td>
                    );
                  })}
                </tr>
                {r.party && partySel === `${r.party.kind}:${r.party.id}` && (
                  <tr className="sub-row"><td colSpan={headers.length}>
                    <PartyDetail kind={r.party.kind} id={r.party.id} det={r.party.kind === 'Customer' ? custDet.get(r.party.id) : vendDet.get(r.party.id)} onClose={() => setPartySel(null)} />
                  </td></tr>
                )}
                {r.party && (
                  <tr className="sub-row"><td colSpan={headers.length}>
                    <button className="link" onClick={() => setPartySel(partySel === `${r.party!.kind}:${r.party!.id}` ? null : `${r.party!.kind}:${r.party!.id}`)} aria-expanded={partySel === `${r.party.kind}:${r.party.id}`}>Detail</button>
                  </td></tr>
                )}
              </Fragment>
            ))}
            {shown.length === 0 && <tr><td colSpan={headers.length}>{notice || (kind === 'journal' || kind === 'ledger' || kind === 'trial' ? 'No transactions match the current filters.' : 'No records match the current filters.')}</td></tr>}
            {totalRow && <tr className="total-row">{totalRow.map((c, j) => <td key={j} className="num">{c}</td>)}</tr>}
          </tbody>
        </table>
      )}
        <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', padding: '8px 14px', fontSize: 11.5, color: 'var(--muted)', display: 'flex', justifyContent: 'space-between', gap: 12, background: 'var(--surface-quiet)' }}>
          <span>{!SEEDED ? 'Demo data. No company records were read.' : savedDocsLoaded() ? 'Saved company records. Figures come from this company’s own documents and journal.' : 'Local company loaded from a backup copy. Figures follow the supplied export.'}</span>
          <span>{report.name} · Page 1</span>
        </div>
      </div>
      {optsOpen && kind && (
        <div className="overlay" onKeyDown={e => { if (e.key === 'Escape') setOptsOpen(false); }}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="opt-title">
            <div className="dialog-title" id="opt-title">{report.name} — Options<button className="x" onClick={() => setOptsOpen(false)} aria-label="Close options">✕</button></div>
            <div className="form">
              {(kind === 'trial' || kind === 'chart' || kind === 'aged-receivables' || kind === 'aged-payables') && (
                <label className="fld"><span>As of date</span><input id="report-as-of" name="asOf" type="date" value={asOf} min={firstPeriodStart} max={lastPeriodEnd} onChange={e => setAsOf(e.target.value)} /></label>
              )}
              {(kind === 'journal' || kind === 'ledger' || kind === 'sales-journal' || kind === 'cash-receipts' || kind === 'purchase-journal' || kind === 'cash-disbursements' || kind === 'customer-ledger' || kind === 'vendor-ledger' || kind === 'invoice-register' || kind === 'quote-register' || kind === 'payroll-checks' || kind === 'payroll-earnings' || kind === 'payroll-tax' || kind === 'time-tickets' || kind === 'aged-receivables' || kind === 'aged-payables' || kind === 'audit-trail') && (
                <>
                  <label className="fld"><span>From date</span><input id="report-from" name="from" type="date" value={from} min={firstPeriodStart} max={lastPeriodEnd} onChange={e => setFrom(e.target.value)} /></label>
                  <label className="fld"><span>To date</span><input id="report-to" name="to" type="date" value={to} min={firstPeriodStart} max={lastPeriodEnd} onChange={e => setTo(e.target.value)} /></label>
                </>
              )}
              {kind !== 'customers' && kind !== 'vendors' && kind !== 'sales-journal' && kind !== 'cash-receipts' && kind !== 'purchase-journal' && kind !== 'cash-disbursements' && kind !== 'customer-ledger' && kind !== 'vendor-ledger' && kind !== 'invoice-register' && kind !== 'quote-register' && kind !== 'aged-receivables' && kind !== 'aged-payables' && (
                <label className="fld"><span>Posted status</span>
                  <select id="report-posted" name="posted" value={posted} onChange={e => setPosted(e.target.value as PostFilter)}>
                    <option value="all">All</option><option value="posted">Posted</option><option value="unposted">Unposted</option>
                  </select>
                </label>
              )}
              {kind === 'ledger' ? (
                <label className="fld"><span>Account</span>
                  <select id="report-account-ledger" name="account" value={account} onChange={e => setAccount(e.target.value)}>
                    <option value="ALL">All accounts</option>
                    {chart.map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
                  </select>
                </label>
              ) : kind === 'journal' ? (
                <label className="fld"><span>Account (filters detail lines)</span>
                  <select id="report-account-journal" name="account" value={account} onChange={e => setAccount(e.target.value)}>
                    <option value="ALL">All accounts</option>
                    {chart.map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
                  </select>
                </label>
              ) : null}
              {kind === 'journal' || kind === 'ledger' || kind === 'customers' || kind === 'vendors' || kind === 'items' || kind === 'employees' || kind === 'jobs' || kind === 'inventory-valuation' || kind === 'stock-status' || kind === 'job-cost' || kind === 'time-tickets' || kind === 'sales-journal' || kind === 'cash-receipts' || kind === 'purchase-journal' || kind === 'cash-disbursements' || kind === 'customer-ledger' || kind === 'vendor-ledger' || kind === 'invoice-register' || kind === 'quote-register' || kind === 'payroll-checks' || kind === 'payroll-earnings' || kind === 'payroll-tax' || kind === 'aged-receivables' || kind === 'aged-payables' || kind === 'users' ? (
                <label className="fld"><span>Reference / search contains</span><input id="report-ref" name="ref" value={ref} onChange={e => setRef(e.target.value)} placeholder="—" /></label>
              ) : null}
              {(kind === 'chart' || kind === 'trial' || kind === 'ledger' || kind === 'journal' || kind === 'items' || kind === 'inventory-valuation' || kind === 'stock-status' || kind === 'employees' || kind === 'jobs' || kind === 'job-cost' || kind === 'time-tickets' || kind === 'customers' || kind === 'vendors' || kind === 'users' || kind === 'sales-journal' || kind === 'cash-receipts' || kind === 'purchase-journal' || kind === 'cash-disbursements' || kind === 'customer-ledger' || kind === 'vendor-ledger' || kind === 'invoice-register' || kind === 'quote-register' || kind === 'payroll-checks' || kind === 'payroll-earnings' || kind === 'payroll-tax' || kind === 'aged-receivables' || kind === 'aged-payables') && (
                <label className="fld"><span>Sort by</span>
                  <select id="report-sort" name="sort" value={sort} onChange={e => setSort(e.target.value)}>
                    {kind === 'journal' || kind === 'sales-journal' || kind === 'cash-receipts' || kind === 'purchase-journal' || kind === 'cash-disbursements' || kind === 'customer-ledger' || kind === 'vendor-ledger' || kind === 'invoice-register' || kind === 'quote-register' || kind === 'payroll-checks' || kind === 'payroll-earnings' || kind === 'payroll-tax' || kind === 'time-tickets' || kind === 'aged-receivables' || kind === 'aged-payables' ? (
                      <>
                      <option value="date">Date</option><option value="ref">Reference</option>
                      </>
                    ) : kind === 'employees' ? (
                      <>
                      <option value="id">Employee ID</option><option value="desc">Name</option>
                      </>
                    ) : kind === 'customers' || kind === 'vendors' || kind === 'users' ? (
                      <>
                      <option value="id">ID</option><option value="name">Name</option>
                      </>
                    ) : (
                      <>
                      <option value="id">Account ID</option><option value="desc">Description</option>
                      </>
                    )}
                  </select>
                </label>
              )}
              {kind === 'journal' && <label className="check"><input id="report-summary" name="summary" type="checkbox" checked={summary} onChange={e => setSummary(e.target.checked)} /> Summary totals by account</label>}
              {(kind === 'chart' || kind === 'trial') && <label className="check"><input id="report-zero" name="zero" type="checkbox" checked={zero} onChange={e => setZero(e.target.checked)} /> Include zero-balance accounts</label>}
            </div>
            <p className="muted">Filters apply immediately. Column layout, fonts and saved customizations are not available yet.</p>
            <div className="row-end"><button className="btn primary" onClick={() => setOptsOpen(false)} autoFocus>Close</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

export function Placeholder({ title, desc }: { title: string; desc: string }) {
  return (
    <div>
      <div className="page-heading"><div className="eyebrow">Module</div><h1>{title}</h1><p>{desc}</p></div>
      <div className="placeholder"><p>This form is not available yet.</p></div>
    </div>
  );
}

export function AboutPanel() {
  return <div>
    <div className="page-heading"><div className="eyebrow">Help</div><h1>About Fig Tree</h1><p>Accounting tools for your company.</p></div>
    <div className="entry-card">
      <p>Signed-in companies are saved to your account. Sample mode keeps books locally in your browser without saving to the server.</p>
      <p>Use Tab to move, Enter to activate, and Escape to close dialogs and menus.</p>
    </div>
  </div>;
}

/* ---------- inventory: list + maintain (i1/i2 layout: list left, form tabs right) ---------- */
