import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import { canDeleteCompany, listCompanies, listDeletedCompanies, restoreCompany } from '../company';
import type { DeletedCompany, SavedCompany } from '../company';
import {
  ASSEMBLY_COMPONENTS, BANK_TXNS, COMPANY_INFO, COST_CODES, CUSTOMER_DETAILS, CUSTOMERS, DEMO_USERS, EMPLOYEES,
  GOODS_RECEIPTS, INVOICES, ITEM_CLASSES, ITEMS, JOB_PHASES, JOBS, PAYROLL_TAX_ROWS, PAY_CHECKS, PERIODS, PURCHASE_ORDERS, QUOTES,
  RECEIPTS, REPORT_GROUPS, SALES_ORDERS, TIME_TICKETS, USER_ROLES, VENDOR_BILLS, VENDOR_DETAILS, VENDOR_PAYMENTS, VENDORS,
  addDays, agedPayables, agedReceivables, agingCsv, adjustmentCsv, balances, bankTxnCsv, billBalance, billListCsv, buildCsv, buildDemoBackup, cashDisbursementsCsv, cashReceiptsCsv, chartCsv,
  costCodeCsv, customerLedgerCsv, customerLedgerRows, depositSlipCsv, docSource, docTotal, download, employeeCsv, fmtCell, fmtDate,
  companyInfoCsv, goodsReceiptListCsv, inventoryValuationCsv, invoiceBalance, invoiceRegisterCsv, invoiceTotal, itemCsv, itemValue, jobCostCsv,
  jobCostRows, jobCsv, journalCsv, maxDate, parseDemoBackup, partyCsv, payCheckCsv, paymentListCsv, payrollEarningsCsv, payrollTaxCsv,
  periodCsv, phaseCsv, poListCsv, purchaseJournalCsv, quoteRegisterCsv, receiptListCsv, salesJournalCsv, salesOrderListCsv,
  serialCsv, stockStatus, stockStatusCsv, systemDate, timeTicketCsv, trialCsv, userCsv, vendorLedgerCsv, vendorLedgerRows,
} from '../demo';
import type { AssemblyBuild, BankTxn, CostCode, DemoBackup, DemoCompany, DemoRole, DemoUser, DepositSlip, DocLine, Employee, GoodsReceipt, Invoice, Item, JEntry, JLine, Job, JobPhase, LedgerRow, Party, PayCheck, PayrollTaxRow, Period, PurchaseOrder, Quote, Receipt, ReportDef, ReportPreset, SalesOrder, SalesPurchDocs, SerialEntry, StockAdjustment, TimeTicket, TrialRow, VendorBill, VendorPayment } from '../demo';
import { FolderIcon, NavIcon, PlusDocIcon, TileIcon } from './icons';
import { SAMPLE_CHOICE, companyLabel, openCompanyChoice } from '../company-label';
import { readLastCompany } from '../last-company';

export type PostFilter = 'all' | 'posted' | 'unposted';

/* ---------- Brand Identity & Heroes ---------- */

/** Unified Fig Tree crest used across favicon, top bar, auth, and heroes. */
export function BrandMark({ size = 34, framed = false }: { size?: number; framed?: boolean }) {
  return (
    <svg className={framed ? 'brand-mark framed' : 'brand-mark'} width={size} height={size} viewBox="0 0 64 64" fill="none" role="img" aria-label="Fig Tree">
      <rect className="mark-bg" width="64" height="64" rx="16" />
      <rect className="mark-ring" x="2" y="2" width="60" height="60" rx="14" strokeWidth="1.5" />
      <path className="mark-canopy-outer" d="M32 13C22.5 13 15 19.8 15 28.4C15 35.8 20.6 41.2 27.6 42.3C28.8 39.2 30.2 37.3 32 37.3C33.8 37.3 35.2 39.2 36.4 42.3C43.4 41.2 49 35.8 49 28.4C49 19.8 41.5 13 32 13Z" />
      <path className="mark-canopy-inner" d="M32 17.5C25.5 17.5 20.5 22.1 20.5 28C20.5 32.3 23.4 35.7 27.5 37.1C28.8 34.4 30.3 33 32 33C33.7 33 35.2 34.4 36.5 37.1C40.6 35.7 43.5 32.3 43.5 28C43.5 22.1 38.5 17.5 32 17.5Z" />
      <path className="mark-trunk" d="M32 25V50" strokeWidth="3.2" strokeLinecap="round" />
      <path className="mark-trunk" d="M32 33L24.5 26.5M32 31L39.5 25" strokeWidth="2.4" strokeLinecap="round" />
      <circle className="mark-fruit-plum" cx="22.5" cy="30.5" r="3.4" />
      <circle className="mark-fruit-gold" cx="41" cy="27.5" r="3" />
    </svg>
  );
}

/** Consistent Title Case brand lockup across Sign-In, Startup, and App Chrome. */
export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? 'wordmark compact' : 'wordmark'}>
      <span className="wordmark-title">Fig Tree</span>
      {!compact && <span className="wordmark-sub">Accounting Suite</span>}
    </span>
  );
}

/** Architectural botanical & ledger illustration for dashboard and sign-in heroes. */
export function HeroArtwork({ variant = 'dashboard' }: { variant?: 'dashboard' | 'auth' }) {
  return (
    <svg className={`hero-svg hero-svg-${variant}`} viewBox="0 0 320 220" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="ft-card-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgba(255,253,248,0.16)" />
          <stop offset="100%" stopColor="rgba(255,253,248,0.04)" />
        </linearGradient>
        <linearGradient id="ft-gold-grad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#d6a954" />
          <stop offset="100%" stopColor="#e8cb8b" />
        </linearGradient>
      </defs>
      {/* Ambient architectural rings */}
      <circle cx="220" cy="110" r="88" stroke="rgba(207,227,206,0.14)" strokeWidth="1" strokeDasharray="4 6" />
      <circle cx="220" cy="110" r="62" stroke="rgba(207,227,206,0.22)" strokeWidth="1" />
      {/* Botanical silhouette */}
      <path d="M220 42C190 42 167 63.5 167 90C167 112 183 128 205 131C209 122 214 117 220 117C226 117 231 122 235 131C257 128 273 112 273 90C273 63.5 250 42 220 42Z" fill="rgba(207,227,206,0.18)" />
      <path d="M220 54C198 54 181 70 181 89C181 104 192 115 207 119C211 111 215 107 220 107C225 107 229 111 233 119C248 115 259 104 259 89C259 70 242 54 220 54Z" fill="rgba(116,165,122,0.28)" />
      <path d="M220 75V152" stroke="#DCEAD9" strokeWidth="4" strokeLinecap="round" />
      <path d="M220 101L197 82M220 96L243 79" stroke="#DCEAD9" strokeWidth="3" strokeLinecap="round" />
      <circle cx="191" cy="95" r="5.5" fill="#B25E7F" />
      <circle cx="247" cy="86" r="5" fill="#D6A954" />
      {/* Floating ledger precision card */}
      <rect x="22" y="34" width="166" height="114" rx="14" fill="url(#ft-card-grad)" stroke="rgba(255,253,248,0.22)" />
      <rect x="38" y="52" width="54" height="7" rx="3.5" fill="rgba(220,234,217,0.55)" />
      <rect x="38" y="66" width="96" height="12" rx="4" fill="rgba(255,253,248,0.88)" />
      <line x1="38" y1="92" x2="172" y2="92" stroke="rgba(255,253,248,0.16)" />
      {/* Mini balance bars */}
      <rect x="38" y="108" width="18" height="24" rx="4" fill="rgba(207,227,206,0.35)" />
      <rect x="64" y="100" width="18" height="32" rx="4" fill="rgba(207,227,206,0.55)" />
      <rect x="90" y="96" width="18" height="36" rx="4" fill="url(#ft-gold-grad)" />
      <rect x="116" y="104" width="18" height="28" rx="4" fill="rgba(207,227,206,0.45)" />
      <rect x="142" y="88" width="18" height="44" rx="4" fill="#82B88B" />
      {/* Foreground pill */}
      <rect x="74" y="158" width="168" height="34" rx="17" fill="#FAF7EE" fillOpacity="0.95" />
      <circle cx="94" cy="175" r="6" fill="#2D5A3B" />
      <rect x="108" y="171" width="114" height="8" rx="4" fill="#2C4632" fillOpacity="0.28" />
    </svg>
  );
}

export function StartupScreen({ onOpen, onSample, onCreate }: { onOpen: () => void; onSample: () => void; onCreate: () => void }) {
  return (
    <div className="startup">
      <div className="startup-shell">
        <section className="startup-hero">
          <div className="startup-hero-copy">
            <div className="startup-brand-lockup">
              <BrandMark size={48} framed />
              <Wordmark />
            </div>
            <h1>Calm, structured accounting for your business.</h1>
            <p>Manage ledgers, receivables, payables, payroll, inventory, and financial reporting from one unified workspace.</p>
          </div>
          <div className="startup-hero-art">
            <HeroArtwork variant="dashboard" />
          </div>
        </section>

        <section className="startup-card" aria-label="Company actions">
          <div className="startup-actions">
            <button className="startup-btn primary-tile" onClick={onOpen} autoFocus>
              <span className="startup-btn-icon" aria-hidden="true"><FolderIcon size={20} /></span>
              <span className="startup-btn-text">
                <strong>Open an existing company</strong>
                <small>Resume a saved company or explore sample books</small>
              </span>
              <span className="startup-btn-arrow" aria-hidden="true">→</span>
            </button>
            <button className="startup-btn" onClick={onCreate}>
              <span className="startup-btn-icon" aria-hidden="true"><PlusDocIcon size={20} /></span>
              <span className="startup-btn-text">
                <strong>Create a new company</strong>
                <small>Configure fiscal year, accounting basis, and chart</small>
              </span>
              <span className="startup-btn-arrow" aria-hidden="true">→</span>
            </button>
          </div>

          <div className="startup-other">
            <p>Other Tasks:</p>
            <div className="startup-other-links">
              <button className="link startup-sample-link" onClick={onSample}>▸ Explore a sample company</button>
              <span className="muted">▸ Convert from another accounting program (unavailable)</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export const SAMPLE = 'Synthetic Demo Co. — Dec 2026 (synthetic data only)';

export type OpenListsSink = {
  saved: (rows: SavedCompany[]) => void;
  deleted: (rows: DeletedCompany[]) => void;
  savedError: (message: string) => void;
  deletedError: (message: string) => void;
};

// Loads the active and recently deleted lists independently: a failure in one
// never hides the other. Returns a cancel function; done runs once both settle.
export function loadOpenLists(binding: string, sink: OpenListsSink, done?: () => void): () => void {
  let live = true;
  let pending = 2;
  const settle = () => { if (--pending === 0 && live) done?.(); };
  listCompanies(binding).then(
    rows => { if (live) sink.saved(rows); },
    err => { if (live) sink.savedError(err instanceof Error ? err.message : 'Saved companies could not be loaded.'); },
  ).finally(settle);
  listDeletedCompanies(binding).then(
    rows => { if (live) sink.deleted(rows); },
    err => { if (live) sink.deletedError(err instanceof Error ? err.message : 'Recently deleted companies could not be loaded.'); },
  ).finally(settle);
  return () => { live = false; };
}

export function OpenDialog({ onClose, onPick, onPickSaved, binding, email, memberships }: {
  onClose: () => void;
  onPick: (name: string) => void;
  onPickSaved?: (id: string, tenantId?: string) => void;
  binding?: string;
  email?: string;
  memberships?: { tenant: string; role: string }[];
}) {
  const [sel, setSel] = useState(SAMPLE_CHOICE);
  const [saved, setSaved] = useState<SavedCompany[]>([]);
  const [deleted, setDeleted] = useState<DeletedCompany[]>([]);
  const [loading, setLoading] = useState(Boolean(binding));
  const [error, setError] = useState('');
  const [deletedError, setDeletedError] = useState('');
  const [busy, setBusy] = useState(false);
  const lastId = email ? readLastCompany(email) : null;
  const showWorkspace = (memberships?.length ?? 0) > 1;
  const sink: OpenListsSink = {
    saved: rows => {
      setSaved(rows); setLoading(false);
      // Keep a restored company selected; otherwise preselect the remembered
      // company, then the most recently updated one, then the sample.
      setSel(current => (current.startsWith('saved:') && rows.some(c => `saved:${c.id}` === current)
        ? current : openCompanyChoice(rows, lastId)));
    },
    deleted: setDeleted,
    savedError: message => { setError(message); setLoading(false); },
    deletedError: setDeletedError,
  };
  useEffect(() => {
    if (!binding) return;
    setLoading(true); setError(''); setDeletedError('');
    return loadOpenLists(binding, sink);
  }, [binding]);
  const restore = async (id: string) => {
    if (!binding || busy) return;
    setBusy(true); setError(''); setDeletedError('');
    try {
      await restoreCompany(binding, id);
      setSel(`saved:${id}`);
      setLoading(true);
      // Reload both lists the same independent way, so a deleted-list failure
      // cannot hide the company that was just restored.
      loadOpenLists(binding, sink, () => setBusy(false));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The company could not be restored.');
      setBusy(false);
    }
  };
  const open = () => {
    if (sel.startsWith('saved:')) {
      const id = sel.slice(6);
      if (!id || !onPickSaved) { setError('That company cannot be opened.'); return; }
      const picked = saved.find(c => c.id === id);
      setBusy(true); onPickSaved(id, picked?.tenantId);
    } else onPick(SAMPLE);
  };
  return (
    <div className="overlay" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="open-title">
        <div className="dialog-title" id="open-title"><span aria-hidden="true"><FolderIcon size={15} /></span>Open an Existing Company<button className="x" onClick={onClose} aria-label="Close">✕</button></div>
        <p><strong>Select a recently opened company from the list or choose another saved company.</strong></p>
        <label className="fld"><span>Company</span>
          <select value={sel} onChange={e => setSel(e.target.value)} disabled={busy || loading}>
            {saved.length > 0 && <optgroup label="Saved companies">
              {saved.map(c => <option key={c.id} value={`saved:${c.id}`}>{companyLabel(c, showWorkspace ? c.tenantId : undefined)}{c.id === lastId ? ' — last opened' : ''}</option>)}
            </optgroup>}
            <optgroup label="Sample"><option value={SAMPLE_CHOICE}>{SAMPLE}</option></optgroup>
          </select>
          {(() => {
            const picked = saved.find(c => `saved:${c.id}` === sel);
            return picked ? <span className="muted">{picked.entries} journal {picked.entries === 1 ? 'entry' : 'entries'} in this company</span> : null;
          })()}
        </label>
        {binding && deleted.length > 0 && <div className="entry-card">
          <p><strong>Recently deleted</strong> — restorable for 30 days.</p>
          <ul>{deleted.map(c => {
            const allowed = canDeleteCompany(memberships, c.tenantId);
            return <li key={c.id}>{companyLabel(c, showWorkspace ? c.tenantId : undefined)} <span className="muted">deleted {c.deletedAt?.slice(0, 10) ?? ''}</span> {allowed
              ? <button type="button" className="link" onClick={() => void restore(c.id)} disabled={busy}>Restore</button>
              : <span className="muted">Only a workspace admin can restore this company.</span>}</li>;
          })}</ul>
        </div>}
        {loading && <p className="muted">Loading saved companies…</p>}
        {error && <p role="alert">{error}</p>}
        {deletedError && <p role="alert">Recently deleted companies could not be loaded. {deletedError}</p>}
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

/* ---------- Module Home Hero + Task Grid ---------- */

export type Tile = { label: string; sub?: string; icon?: string; onGo: () => void; row?: number };
export type Tab = { label: string; tiles: Tile[] };

export function ModuleHome({ title, intro, tabs, children }: {
  title: string; intro: string; tabs: Tab[]; children?: React.ReactNode; secondary?: string[];
}) {
  const [tab, setTab] = useState(0);
  const [hidden, setHidden] = useState(false);
  const livePeriod = PERIODS.find(p => p.status === 'Current') ?? PERIODS[PERIODS.length - 1];
  const active = tabs[Math.min(tab, tabs.length - 1)];
  const rows = new Map<number, Tile[]>();
  active.tiles.forEach(t => { const r = t.row ?? 0; rows.set(r, [...(rows.get(r) ?? []), t]); });
  return (
    <div className="module-shell">
      <section className="module-hero">
        <div className="module-hero-icon" aria-hidden="true"><NavIcon id={title} size={24} /></div>
        <div className="module-hero-copy">
          <div className="eyebrow">Module Workspace</div>
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>
        <div className="module-hero-meta">
          <span className="meta-pill">System Date: {systemDate()}</span>
          <span className="meta-pill">Period {livePeriod.n} · {fmtDate(livePeriod.start)}</span>
        </div>
      </section>

      <div className="watabs" role="tablist" aria-label={`${title} views`}>
        {tabs.map((t, i) => (
          <button key={t.label} role="tab" aria-selected={i === tab} className={i === tab ? 'watab active' : 'watab'} onClick={() => setTab(i)}>{t.label}</button>
        ))}
      </div>
      <div className="modbanner">
        <button className="btn sm" onClick={() => setHidden(h => !h)}>{hidden ? 'Show Tasks' : 'Hide Tasks'}</button>
        <span className="modbanner-btn">↻ Refresh</span>
        <span className="muted">{intro}</span>
      </div>
      {children}
      {!hidden && <div className="taskmap">
        {[...rows.entries()].sort((a, b) => a[0] - b[0]).map(([r, tiles]) => (
          <div className="taskrow" key={r}>
            {tiles.map(t => (
              <button key={t.label} className="tile" onClick={t.onGo}>
                <span className="tile-icon" aria-hidden="true"><TileIcon label={t.label} size={18} /></span>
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
  // Several lists can be mounted together, so the id comes from useId rather than a constant.
  const id = useId();
  return (
    <label className="find" htmlFor={id}>Find <input id={id} name="find" value={find} onChange={e => onFind(e.target.value)} placeholder="Type to filter…" /></label>
  );
}
