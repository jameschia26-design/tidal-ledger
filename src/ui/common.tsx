import { Fragment, useMemo, useState } from 'react';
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
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="Fig Tree">
      <path className="mark-leaf" d="M24 6c9 0 15 6 15 13 0 8-7 12-15 12S9 27 9 19C9 12 15 6 24 6Z" />
      <path d="M24 6c0 9 0 17 0 25" stroke="#f4f1e8" strokeWidth="1.4" fill="none" opacity=".65" />
      <path d="M16 12c4 3 6 7 6 12M32 12c-4 3-6 7-6 12" stroke="#f4f1e8" strokeWidth="1.1" fill="none" opacity=".45" />
      <path d="M24 30v6" stroke="#5d4433" strokeWidth="2.4" strokeLinecap="round" />
      <path className="mark-fruit" d="M24 33c-4-2-7-1-8 2 4 2 7 1 8-2Z" />
    </svg>
  );
}

// Wordmark keeps the stacked brand/edition lockup the reference startup uses.
export function Wordmark() {
  return <div className="wordmark"><strong>fig</strong><small>TREE</small></div>;
}

export function StartupScreen({ onOpen, onSample }: { onOpen: () => void; onSample: () => void }) {
  return (
    <div className="startup">
      <div className="startup-card">
        <div className="startup-banner"><BrandMark /><Wordmark /><span className="startup-edition">ACCOUNTING</span></div>
        <button className="startup-btn" onClick={onOpen} autoFocus><span aria-hidden="true">▦</span>Open an existing company</button>
        <button className="startup-btn" disabled title="Not in scope in this preview"><BrandMark size={16} />Create a new company</button>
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

export function OpenDialog({ onClose, onPick }: { onClose: () => void; onPick: (name: string) => void }) {
  const [sel, setSel] = useState(SAMPLE);
  return (
    <div className="overlay" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="open-title">
        <div className="dialog-title" id="open-title"><span aria-hidden="true">▦</span>Open an Existing Company<button className="x" onClick={onClose} aria-label="Close">✕</button></div>
        <p><strong>Select a recently opened company from the list or browse to open another existing company.</strong></p>
        <label className="fld"><span>Company</span>
          <select value={sel} onChange={e => setSel(e.target.value)}>
            <option>{SAMPLE}</option>
          </select>
        </label>
        <p className="muted">There are no other recently opened companies. Browsing the file system is not in scope in this preview.</p>
        <div className="row-end">
          <button className="btn primary" onClick={() => onPick(sel)} autoFocus>OK</button>
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn" disabled title="Not in scope in this preview">Browse…</button>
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

