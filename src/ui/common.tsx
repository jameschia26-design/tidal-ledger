import { Fragment, useEffect, useMemo, useState } from 'react';
import { listCompanies } from '../company';
import type { SavedCompany } from '../company';
import {
  ACCOUNTS, ASSEMBLY_COMPONENTS, BANK_TXNS, COMPANY_INFO, COST_CODES, CUSTOMER_DETAILS, CUSTOMERS, DEMO_USERS, EMPLOYEES,
  GOODS_RECEIPTS, INVOICES, ITEM_CLASSES, ITEMS, JOB_PHASES, JOBS, PAYROLL_TAX_ROWS, PAY_CHECKS, PERIODS, PURCHASE_ORDERS, QUOTES,
  RECEIPTS, REPORT_GROUPS, SALES_ORDERS, TIME_TICKETS, USER_ROLES, VENDOR_BILLS, VENDOR_DETAILS, VENDOR_PAYMENTS, VENDORS,
  addDays, agedPayables, agedReceivables, agingCsv, adjustmentCsv, balances, bankTxnCsv, billBalance, billListCsv, buildCsv, buildDemoBackup, cashDisbursementsCsv, cashReceiptsCsv, chartCsv,
  costCodeCsv, customerLedgerCsv, customerLedgerRows, depositSlipCsv, docSource, docTotal, download, employeeCsv, fmtCell, fmtDate,
  companyInfoCsv, goodsReceiptListCsv, inventoryValuationCsv, invoiceBalance, invoiceRegisterCsv, invoiceTotal, itemCsv, itemValue, jobCostCsv,
  jobCostRows, jobCsv, journalCsv, maxDate, parseDemoBackup, partyCsv, payCheckCsv, paymentListCsv, payrollEarningsCsv, payrollTaxCsv,
  periodCsv, phaseCsv, poListCsv, purchaseJournalCsv, quoteRegisterCsv, receiptListCsv, salesJournalCsv, salesOrderListCsv,
  serialCsv, stockStatus, stockStatusCsv, timeTicketCsv, trialCsv, userCsv, vendorLedgerCsv, vendorLedgerRows,
} from '../demo';
import type { AssemblyBuild, BankTxn, CostCode, DemoBackup, DemoCompany, DemoRole, DemoUser, DepositSlip, DocLine, Employee, GoodsReceipt, Invoice, Item, JEntry, JLine, Job, JobPhase, LedgerRow, Party, PayCheck, PayrollTaxRow, Period, PurchaseOrder, Quote, Receipt, ReportDef, ReportPreset, SalesOrder, SalesPurchDocs, SerialEntry, StockAdjustment, TimeTicket, TrialRow, VendorBill, VendorPayment } from '../demo';

export type PostFilter = 'all' | 'posted' | 'unposted';


/* ---------- startup (c1) + open dialog (c2) ---------- */

// Startup mirrors c1: brand banner, two primary buttons, then "Other Tasks" actions.
// Fig Tree mark: one fig leaf over a rounded fruit, drawn inline so it needs no asset pipeline.
export function BrandMark({ size = 34 }: { size?: number }) {
  // A fig tree: branching trunk, three leaf clusters, three ripe figs.
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Fig Tree">
      <path d="M30 58c0-10 0-18-1-25" stroke="#6b4a34" strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M29 38c-5-4-9-5-13-5M30 33c5-4 8-5 12-5M29 45c-4-3-7-4-10-4" stroke="#6b4a34" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <g className="mark-leaf">
        <path d="M20 15c5-3 9-2 12 2-3 4-8 5-12 2-2-1-2-3 0-4Z" />
        <path d="M33 10c5-2 9 0 11 5-4 3-9 3-12-1-1-1-1-3 1-4Z" />
        <path d="M12 24c4-3 9-2 11 2-3 4-8 5-12 2-2-1-2-3 1-4Z" />
        <path d="M34 21c4-3 9-2 11 2-3 4-8 5-12 2-2-1-2-3 1-4Z" />
        <path d="M22 28c4-3 9-2 11 2-3 4-8 5-12 2-2-1-2-3 1-4Z" />
      </g>
      <g className="mark-fruit">
        <path d="M19 23c3 0 5 2 5 5s-2 5-5 5-5-2-5-5 2-5 5-5Z" />
        <path d="M42 18c3 0 5 2 5 5s-2 5-5 5-5-2-5-5 2-5 5-5Z" />
        <path d="M35 38c3 0 5 2 5 5s-2 5-5 5-5-2-5-5 2-5 5-5Z" />
      </g>
    </svg>
  );
}

// Wordmark keeps the stacked brand/edition lockup the reference startup uses.
export function Wordmark() {
  return <div className="wordmark"><strong>fig</strong><small>TREE</small></div>;
}

export function StartupScreen({ onOpen, onSample, onCreate }: { onOpen: () => void; onSample: () => void; onCreate: () => void }) {
  return (
    <div className="startup">
      <div className="startup-card">
        <div className="startup-banner"><BrandMark /><Wordmark /><span className="startup-edition">ACCOUNTING</span></div>
        <button className="startup-btn" onClick={onOpen} autoFocus><span aria-hidden="true">▦</span>Open an existing company</button>
        <button className="startup-btn" onClick={onCreate}><BrandMark size={16} />Create a new company</button>
        <div className="startup-other">
          <p>Other Tasks:</p>
          <button className="link" onClick={onSample}>▸ Explore a sample company</button>
          <span className="muted">▸ Convert from another accounting program (not in scope in this preview)</span>
        </div>
      </div>
    </div>
  );
}

export const SAMPLE = 'Synthetic Demo Co. — Dec 2026 (synthetic data only)';

export function OpenDialog({ onClose, onPick, onPickSaved, binding }: {
  onClose: () => void;
  onPick: (name: string) => void;
  onPickSaved?: (id: string) => void;
  binding?: string;
}) {
  const [sel, setSel] = useState(SAMPLE);
  const [saved, setSaved] = useState<SavedCompany[]>([]);
  const [loading, setLoading] = useState(Boolean(binding));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!binding) return;
    let live = true;
    listCompanies(binding)
      .then(rows => { if (live) setSaved(rows); })
      .catch(err => { if (live) setError(err instanceof Error ? err.message : 'Saved companies could not be loaded.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [binding]);
  const open = () => {
    if (sel.startsWith('saved:')) {
      const id = sel.slice(6);
      if (!id || !onPickSaved) { setError('That company cannot be opened.'); return; }
      setBusy(true); onPickSaved(id);
    } else onPick(SAMPLE);
  };
  return (
    <div className="overlay" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="open-title">
        <div className="dialog-title" id="open-title"><span aria-hidden="true">▦</span>Open an Existing Company<button className="x" onClick={onClose} aria-label="Close">✕</button></div>
        <p><strong>Select a recently opened company from the list or browse to open another existing company.</strong></p>
        <label className="fld"><span>Company</span>
          <select value={sel} onChange={e => setSel(e.target.value)} disabled={busy}>
            <option value={SAMPLE}>{SAMPLE}</option>
            {saved.map(c => <option key={c.id} value={`saved:${c.id}`}>{c.name}</option>)}
          </select>
          {/* The entry count is metadata about the company, not part of its name. */}
          {(() => {
            const picked = saved.find(c => `saved:${c.id}` === sel);
            return picked ? <span className="muted">{picked.entries} journal {picked.entries === 1 ? 'entry' : 'entries'} in this company</span> : null;
          })()}
        </label>
        {loading && <p className="muted">Loading saved companies…</p>}
        {error && <p role="alert">{error}</p>}
        {binding && !loading && !error && saved.length === 0 && <p className="muted">No companies have been saved to this account yet. Import a backup or create a new company.</p>}
        {!binding && <p className="muted">Sign in to see companies saved to your account.</p>}
        <div className="row-end">
          <button className="btn primary" onClick={open} autoFocus disabled={busy || loading}>OK</button>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- module home with task tiles (cw2) ---------- */

export type Tile = { label: string; sub?: string; icon?: string; onGo: () => void; row?: number };
export type Tab = { label: string; tiles: Tile[] };

// Module home mirrors cw2: work-area tab strip, status banner, then the task flow map.
export function ModuleHome({ title, intro, tabs, children }: {
  title: string; intro: string; tabs: Tab[]; children?: React.ReactNode; secondary?: string[];
}) {
  const [tab, setTab] = useState(0);
  const [hidden, setHidden] = useState(false);
  const active = tabs[Math.min(tab, tabs.length - 1)];
  const rows = new Map<number, Tile[]>();
  active.tiles.forEach(t => { const r = t.row ?? 0; rows.set(r, [...(rows.get(r) ?? []), t]); });
  return (
    <div>
      <div className="watabs" role="tablist" aria-label={`${title} views`}>
        {tabs.map((t, i) => (
          <button key={t.label} role="tab" aria-selected={i === tab} className={i === tab ? 'watab active' : 'watab'} onClick={() => setTab(i)}>{t.label}</button>
        ))}
      </div>
      <div className="modbanner">
        <button className="btn sm" onClick={() => setHidden(h => !h)}>{hidden ? 'Show' : 'Hide'}</button>
        <span className="modbanner-btn">← Refresh</span>
        <span>System Date: 12/05/26</span>
        <span>Period 12 — 12/01/26–12/31/26</span>
        <span className="muted">ⓘ {intro}</span>
      </div>
      {children}
      {!hidden && <div className="taskmap">
        {[...rows.entries()].sort((a, b) => a[0] - b[0]).map(([r, tiles]) => (
          <div className="taskrow" key={r}>
            {tiles.map(t => (
              <button key={t.label} className="tile" onClick={t.onGo}>
                <span className="tile-icon" aria-hidden="true">{t.icon ?? '▦'}</span>
                <span className="tile-label">{t.label}</span>
                {t.sub && <span className="tile-sub">{t.sub}</span>}
                <span className="tile-arrow" aria-hidden="true">▾</span>
              </button>
            ))}
          </div>
        ))}
      </div>}
    </div>
  );
}

/* ---------- lists ---------- */

export function FindBox({ find, onFind }: { find: string; onFind: (v: string) => void }) {
  return (
    <label className="find">Find <input value={find} onChange={e => onFind(e.target.value)} placeholder="Type to filter…" /></label>
  );
}

