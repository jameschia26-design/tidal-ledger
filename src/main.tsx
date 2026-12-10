import { Fragment, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import Inspector from './Inspector';
import SignIn from './SignIn';
import * as auth from './auth';
import { sessionChecks } from './session-check';
import { CUSTOMERS, EMPLOYEES, INVENTORY_RECORD_KEYS, ITEMS, PERIODS, VENDORS, REPORT_GROUPS, SALES_TAXES, TAX_AGENCIES, applyCompanyPeriods, applyPayVoid, applySeed, balances, chartAccountsForSave, createBlankCompany, deleteChartAccount, documentEntry, fiscalSetup, inventoryRecordRows, liveChart, loadInventoryRecords, migrateLegacyPayVoids, onJournalAccountRename, onJournalRefRename, partyRowsForSave, periodProblem, restoreSyntheticCompany, saveChartAccount, seedEntries, setCompanyInfo, setEmployeeRecords, setItemRecords, setParties, setTaxRecords, togglePosted, isPayrollRow, PAYROLL_OWNED } from './demo';
import type { JEntry, JLine, LocalSeed, PayCheck, PostResult, ReportDef, ReportPreset } from './demo';
import { BrandMark, HeroArtwork, ModuleHome, OpenDialog, StartupScreen, Wordmark } from './ui/common';
import { NavIcon, TipIcon } from './ui/icons';
import { FORM_GROUPS } from './forms-meta';
import { companyKind } from './company-kind';
import { withAssetKeys, withEntryKeys, reattributeDepKeys, holdSharedHistory, newEntryKey } from './asset-keys';
import { DEFAULTS_KEY, demoDefaults, emptyDefaults, mergeDefaults } from './defaults';
import { NewCompanyDialog } from './NewCompany';
import { DeleteCompanyDialog } from './DeleteCompany';
import { ImportCompanyDialog } from './ImportCompany';
import { companyFileSizeError, createCompany as saveCompany, getCompany, listCompanies, parseCompanyFile, recordsEditIsEmpty, restoreTarget, saveRecords, saveRefusal, tooLargeMessage } from './company';
import type { CompanyDefaults, CompanyDoc, CompanyEntry, CompanyFixedAsset, CompanyInfo, CompanyMemorized, CompanyPayCheck, CompanyPayrollTax, RecordsEdit } from './company';
import { createSaveQueue } from './save-queue';
import type { SaveOutcome, SaveQueue, SaveStatus } from './save-queue';
import { PERSISTED_KEYS, clearSessionState, notifyRecordsChanged, onRecordsChanged, sessionSnapshot, sessionValue, setBeforeClear, setPersisting, setSessionValue } from './session';
import { readPtb } from './ptb';
import { HelpHost } from './ui/HelpDialog';
import { openHelp } from './ui/help';
import { mostRecent, readLastCompany, readStartWithLast, startupCompany, writeLastCompany, writeStartWithLast } from './last-company';
import { RECORD_KEYS, advanceBaseline, diffEdit, docToEdit, mergeCompanyEdit } from './reconcile';
import type { MergeConflict } from './reconcile';
import { canSwitchCompany, readSaveAck, writeSaveAck } from './save-lifecycle';

// Screens load on demand so the startup path stays small. Each module is fetched once,
// and the single <Suspense> around the work area shows the fallback while it arrives.
const PrintHost = lazy(() => import('./modules/forms').then(m => ({ default: m.PrintHost })));
const AboutPanel = lazy(() => import('./modules/gl').then(m => ({ default: m.AboutPanel })));
const ChartList = lazy(() => import('./modules/gl').then(m => ({ default: m.ChartList })));
const JournalScreen = lazy(() => import('./modules/gl').then(m => ({ default: m.JournalScreen })));
const ReportSelector = lazy(() => import('./modules/gl').then(m => ({ default: m.ReportSelector })));
const ReportView = lazy(() => import('./modules/gl').then(m => ({ default: m.ReportView })));
const CustomerWorkspace = lazy(() => import('./modules/ar').then(m => ({ default: m.CustomerWorkspace })));
const VendorWorkspace = lazy(() => import('./modules/ar').then(m => ({ default: m.VendorWorkspace })));
const CustomerDefaultsDialog = lazy(() => import('./modules/ar').then(m => ({ default: m.CustomerDefaultsDialog })));
const CompanyWorkspace = lazy(() => import('./modules/company').then(m => ({ default: m.CompanyWorkspace })));
const SalesWorkspace = lazy(() => import('./modules/sales').then(m => ({ default: m.SalesWorkspace })));
const PurchaseWorkspace = lazy(() => import('./modules/purchases').then(m => ({ default: m.PurchaseWorkspace })));
const ItemWorkspace = lazy(() => import('./modules/inventory').then(m => ({ default: m.ItemWorkspace })));
const JobWorkspace = lazy(() => import('./modules/jobs').then(m => ({ default: m.JobWorkspace })));
const EmployeeWorkspace = lazy(() => import('./modules/payroll').then(m => ({ default: m.EmployeeWorkspace })));
const ReconcileWorkspace = lazy(() => import('./modules/banking').then(m => ({ default: m.ReconcileWorkspace })));
const ActionItems = lazy(() => import('./modules/action-items').then(m => ({ default: m.ActionItems })));
const FormsWindow = lazy(() => import('./modules/forms').then(m => ({ default: m.FormsWindow })));
const PayrollSetupWizard = lazy(() => import('./modules/payroll-setup').then(m => ({ default: m.PayrollSetupWizard })));
const ChangeAccountingPeriod = lazy(() => import('./modules/change-period').then(m => ({ default: m.ChangeAccountingPeriod })));
const BudgetsWindow = lazy(() => import('./modules/budgets').then(m => ({ default: m.BudgetsWindow })));
const SalesTaxWizard = lazy(() => import('./modules/sales-taxes').then(m => ({ default: m.SalesTaxWizard })));
const FinanceChargeDialog = lazy(() => import('./modules/finance-dialogs').then(m => ({ default: m.FinanceChargeDialog })));
const VoidExistingChecks = lazy(() => import('./modules/finance-dialogs').then(m => ({ default: m.VoidExistingChecks })));
const WeeklyTimesheetWindow = lazy(() => import('./modules/timesheet').then(m => ({ default: m.WeeklyTimesheetWindow })));
const SelectForPurchaseOrders = lazy(() => import('./modules/po-filter').then(m => ({ default: m.SelectForPurchaseOrders })));
const CashFlowManager = lazy(() => import('./modules/cash-flow').then(m => ({ default: m.CashFlowManager })));
const MemorizedList = lazy(() => import('./modules/memorized').then(m => ({ default: m.MemorizedList })));
const FixedAssets = lazy(() => import('./modules/fixed-assets').then(m => ({ default: m.FixedAssets })));
const VendorDefaultsDialog = lazy(() => import('./modules/defaults').then(m => ({ default: m.VendorDefaultsDialog })));
const EmployeeDefaultsDialog = lazy(() => import('./modules/defaults').then(m => ({ default: m.EmployeeDefaultsDialog })));
const InventoryDefaultsDialog = lazy(() => import('./modules/defaults').then(m => ({ default: m.InventoryDefaultsDialog })));
const JobDefaultsDialog = lazy(() => import('./modules/defaults').then(m => ({ default: m.JobDefaultsDialog })));
const StatementDefaultsDialog = lazy(() => import('./modules/defaults').then(m => ({ default: m.StatementDefaultsDialog })));
const GLDefaultsDialog = lazy(() => import('./modules/defaults').then(m => ({ default: m.GLDefaultsDialog })));

type MenuItem = { label: string; hint?: string; go?: () => void; sub?: MenuItem[]; sep?: boolean };
const MENUS: { label: string; items: MenuItem[] }[] = [];

function safeSessionStorage(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableValue).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).filter(key => obj[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${stableValue(obj[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function sameEdit(a: unknown, b: unknown): boolean {
  return stableValue(a) === stableValue(b);
}

function conflictMessage(conflicts: MergeConflict[]): string {
  const where = conflicts.slice(0, 3).map(c => `${c.section}${c.id ? ` ${c.id}` : ''}${c.field ? ` → ${c.field}` : ''} (${c.reason})`).join('; ');
  return `This company changed elsewhere and on this screen. Nothing was overwritten and nothing was sent. Conflicting: ${where}. Your version is still on screen; compare it with the saved company, then Retry to merge them with the saved version.`;
}

type View =
  | { name: 'business' }
  | { name: 'customers-home' } | { name: 'customers' } | { name: 'sales'; tab?: string } | { name: 'vendors-home' } | { name: 'vendors' } | { name: 'purchases'; tab?: string }
  | { name: 'inventory' } | { name: 'items'; tab?: string } | { name: 'jobs'; tab?: string }
  | { name: 'payroll'; tab?: string } | { name: 'banking'; tab?: string } | { name: 'company'; tab?: string }
  | { name: 'chart' } | { name: 'journal'; ref?: string }
  | { name: 'customer-defaults' } | { name: 'vendor-defaults' } | { name: 'employee-defaults' } | { name: 'item-defaults' }
  | { name: 'job-defaults' } | { name: 'statement-defaults' } | { name: 'gl-defaults' }
  | { name: 'memorized' } | { name: 'fixed-assets' }
  | { name: 'action-items' } | { name: 'payroll-setup' } | { name: 'change-period' }
  | { name: 'budgets' } | { name: 'sales-taxes'; action?: 'view' | 'edit' | 'delete' }
  | { name: 'finance-charge' } | { name: 'void-checks' } | { name: 'timesheet' } | { name: 'po-filter' } | { name: 'cash-flow' }
  | { name: 'selector'; group: string; report: string }
  | { name: 'forms'; group: string }
  | { name: 'report'; group: string; report: string; preset?: ReportPreset }
  | { name: 'inspector' } | { name: 'about' } | { name: 'settings' };

const NAV: { id: string; label: string; icon: string; views: View['name'][] }[] = [
  { id: 'Business Status', label: 'Business Status', icon: '▦', views: ['business'] },
  { id: 'Customers & Sales', label: 'Customers & Sales', icon: '☺', views: ['customers-home', 'customers', 'sales'] },
  { id: 'Vendors & Purchases', label: 'Vendors & Purchases', icon: '◇', views: ['vendors-home', 'vendors', 'purchases'] },
  { id: 'Inventory & Services', label: 'Inventory & Services', icon: '▤', views: ['inventory', 'items', 'jobs'] },
  { id: 'Employees & Payroll', label: 'Employees & Payroll', icon: '☷', views: ['payroll'] },
  { id: 'Banking', label: 'Banking', icon: '▭', views: ['banking'] },
  { id: 'Company', label: 'Company', icon: '▥', views: ['company'] },
];

const SHORTCUTS: { label: string; view: View }[] = [
  { label: 'Customers', view: { name: 'customers' } },
  { label: 'Sales Invoice', view: { name: 'sales' } },
  { label: 'Receive Money From Customer', view: { name: 'sales', tab: 'Receive Money' } },
  { label: 'Bills - Pay Bill', view: { name: 'purchases' } },
  { label: 'Customer List', view: { name: 'customers' } },
  { label: 'Vendor List', view: { name: 'vendors' } },
  { label: 'Find Transactions', view: { name: 'journal' } },
  { label: 'General Journal Entry', view: { name: 'journal' } },
];

// Pending invitations for the live session. Acceptance rotates the session, so the
// card re-reads it and hands the new binding back instead of trusting the old one.
// The server exposes only admin/member roles; no richer role list is invented here.
function InvitationsCard({ user, onRotated }: { user: auth.SessionUser; onRotated: (next: auth.SessionUser) => void }) {
  const [items, setItems] = useState<auth.PendingInvitation[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const admins = user.memberships.filter(m => m.role === 'admin');
  const [tenant, setTenant] = useState(admins[0]?.tenant ?? '');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  useEffect(() => {
    let live = true;
    auth.pendingInvitations().then(list => { if (live) setItems(list); }).catch(() => { if (live) { setItems([]); setMessage('Invitations could not be loaded. Check the session and try again.'); } });
    return () => { live = false; };
  }, [user.sessionBinding]);
  async function accept(id: string) {
    setBusy(true); setMessage('');
    try {
      const next = await auth.acceptInvitation(id, user.sessionBinding);
      onRotated(next);
      setItems(await auth.pendingInvitations());
      setMessage('Invitation accepted. The session was renewed for the new workspace.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Invitation could not be accepted. Please try again.');
    } finally { setBusy(false); }
  }
  async function invite() {
    setBusy(true); setMessage('');
    try {
      await auth.inviteMember(tenant, email.trim(), role, user.sessionBinding);
      setEmail('');
      setMessage(`Invitation sent to ${email.trim()} for workspace ${tenant.slice(0, 8)}. Once accepted, it gives access to that workspace's companies.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Invitation could not be sent. Please try again.');
    } finally { setBusy(false); }
  }
  return <div className="entry-card">
    <h2 className="h2">Workspace access</h2>
    <p>Roles are <strong>admin</strong> and <strong>member</strong>. Accepting an invitation gives access to the workspace's companies. Admins can invite people, change roles, remove people and delete companies; members can open and edit the companies.</p>
    {user.memberships.length === 0 ? <p>No workspace membership yet. Accept an invitation below.</p> :
      <ul>{user.memberships.map(m => <li key={m.tenant}>Workspace {m.tenant.slice(0, 8)} — {m.role}</li>)}</ul>}
    {admins.length > 0 && <form onSubmit={e => { e.preventDefault(); void invite(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', margin: '12px 0' }}>
      <label className="fld"><span>Workspace</span><select value={tenant} onChange={e => setTenant(e.target.value)}>{admins.map(m => <option key={m.tenant} value={m.tenant}>{m.tenant.slice(0, 8)}</option>)}</select></label>
      <label className="fld"><span>Email</span><input type="email" required value={email} onChange={e => setEmail(e.target.value)} maxLength={254} /></label>
      <label className="fld"><span>Role</span><select value={role} onChange={e => setRole(e.target.value as 'member' | 'admin')}><option value="member">member</option><option value="admin">admin</option></select></label>
      <button className="btn primary" type="submit" disabled={busy || !email.trim()}>Invite</button>
    </form>}
    <h2 className="h2">Invitations for you</h2>
    {items === null ? <p>Checking for invitations…</p>
      : items.length === 0 ? <p>No pending invitations for this account.</p>
      : <ul>{items.map(item => <li key={item.id}>{item.role || 'Workspace'} invitation <button className="btn sm" disabled={busy} onClick={() => void accept(item.id)}>Accept</button></li>)}</ul>}
    {message && <p role="status">{message}</p>}
  </div>;
}

function App() {
  const [identity, setIdentity] = useState<'checking' | 'signed-out' | 'demo' | auth.SessionUser>('checking');
  const [authMessage, setAuthMessage] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [company, setCompany] = useState<string | null>(null);
  // The saved company behind the open company, when it came from the server. No id
  // means sample/unsaved: Company Information then stays session-only.
  const [companyId, setCompanyId] = useState<string | null>(null);
  // The workspace that owns the open saved company; the Users screen reads its members.
  const [companyTenant, setCompanyTenant] = useState<string | null>(null);
  const [openDlg, setOpenDlg] = useState(false);
  const [newCompany, setNewCompany] = useState(false);
  const [deleteDlg, setDeleteDlg] = useState(false);
  const [importMsg, setImportMsg] = useState('');
  // Success reads as information; only failures use the error palette (card 217).
  const [importErr, setImportErr] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  // Set before the autosave debounce, so a download opened in the gap cannot miss an edit.
  const [editsPending, setEditsPending] = useState(false);
  // Unload handlers run outside React, so the same dirty flag also lives in a ref.
  const editsPendingRef = useRef(false);
  const markEditsPending = (pending: boolean) => { editsPendingRef.current = pending; setEditsPending(pending); };
  // Success is a one-time notice; failures stay until the next action replaces them.
  useEffect(() => {
    if (!importMsg || importErr) return;
    const timer = setTimeout(() => setImportMsg(''), 5000);
    return () => clearTimeout(timer);
  }, [importMsg, importErr]);
  const [pendingImport, setPendingImport] = useState<{ doc: CompanyDoc; suggestedName: string; title?: string; createOnly?: boolean } | null>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  // Which menu item opened the file picker: Import Backup or Restore. Restore relabels the dialog.
  const backupMode = useRef<'import' | 'restore'>('import');
  // Saved companies on the account, read when File opens; null while unknown.
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [coach, setCoach] = useState(true);
  const [seed, setSeed] = useState<{ company: string; balances?: string; employees?: boolean; items?: boolean; entries?: number } | null>(null);
  const [seedVersion, setSeedVersion] = useState(0);
  const [periodVersion, setPeriodVersion] = useState(0);
  const [view, setView] = useState<View>({ name: 'business' });
  const [entries, setEntries] = useState<JEntry[]>(() => seedEntries());
  const [menu, setMenu] = useState<string | null>(null);
  const menubar = useRef<HTMLDivElement>(null);
  const identityRef = useRef(identity);
  const checks = useRef<ReturnType<typeof sessionChecks> | null>(null);
  const operation = useRef(false);

  // Local seed: a gitignored public/seed.local.json, written by seed_import.py from a
  // backup copy. Absent in any published build, so the synthetic fixtures stay the default.
  useEffect(() => {
    if (identity !== 'demo' || seed) return;
    // Seed is opt-in (?seed=1) so a stray local seed file can never quietly replace the synthetic demo.
    if (!new URLSearchParams(window.location.search).has('seed')) return;
    let live = true;
    fetch('seed.local.json', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((data: LocalSeed | null) => {
        if (!live || !data || !Array.isArray(data.accounts) || data.accounts.length === 0) return;
        applySeed(data);
        // Imported transactions replace the synthetic journal; without an import the
        // synthetic journal would double the seeded balances on every report.
        setEntries((data.entries ?? []).map((e, i) => ({
          id: i + 1, date: e.date, ref: e.ref ?? '', memo: e.memo ?? '', posted: true,
          lines: e.lines.map(l => ({ account: l.account, desc: l.desc, debit: l.debit ?? 0, credit: l.credit ?? 0 })),
        })));
        setSeed({ company: data.company, balances: data.balances,
          employees: (data.employees?.length ?? 0) > 0, items: (data.items?.length ?? 0) > 0,
          entries: data.entries?.length ?? 0 });
        setSeedVersion(v => v + 1);
      })
      .catch(() => { /* no local seed: synthetic fixtures stand */ });
    return () => { live = false; };
  }, [identity, seed]);

  const go = (v: View) => { setView(v); setMenu(null); };
  // Signed-in saved companies write every edit back to the server. Sample and demo
  // companies have no saved id and stay session-only.
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryDelay = useRef(1000);
  const saveTarget = useRef<{ id: string; binding: string } | null>(null);
  // The saved revision this screen was built from. The server refuses a save from
  // an older one, so a second tab can never undo another tab's work.
  const docRev = useRef(0);
  // What the server held when this screen last applied a company. A merge needs it
  // to tell an edit from an unchanged row; it is captured after the document renders.
  const baselineRef = useRef<RecordsEdit | null>(null);
  const baselinePending = useRef(false);
  // Counts edits so a save acknowledgement cannot clear a newer edit.
  const editSeqRef = useRef(0);
  const resolvingRef = useRef(false);
  const applyingRemoteRef = useRef(false);
  const companyRef = useRef(company);
  companyRef.current = company;
  const saveStatusRef = useRef<SaveStatus>('idle');
  saveStatusRef.current = saveStatus;
  const buildEdit = (): RecordsEdit => {
    const snap = sessionSnapshot();
    const records: Record<string, unknown[]> = inventoryRecordRows();
    for (const key of RECORD_KEYS) if (Array.isArray(snap[key])) records[key] = snap[key] as unknown[];
    return {
      rev: docRev.current,
      // Only a confirmed fiscal setup is saved: an old company keeps its stored
      // setup (nil leaves it alone) until the user accepts the derived one.
      periods: fiscalSetup().confirmed ? { fiscalYearStart: fiscalSetup().fiscalYearStart, closedThrough: fiscalSetup().closedThrough } : undefined,
      accounts: chartAccountsForSave(),
      employees: EMPLOYEES.map(e => ({ id: e.id, name: e.name, payMethod: e.payMethod, frequency: e.frequency, rate: e.rate, phone: e.phone, kind: e.kind, commission: e.commission, inactive: e.inactive, address: e.address, taxStatus: e.taxStatus, allowances: e.allowances, dob: e.dob, citizenship: e.citizenship, race: e.race, religion: e.religion, prFullCpf: e.prFullCpf, shgOverride: e.shgOverride })),
      salesTaxes: SALES_TAXES.map(t => ({ ...t, agencies: [...t.agencies] })),
      taxAgencies: TAX_AGENCIES.map(a => ({ ...a })),
      creditMemos: (snap['sales.credits'] ?? []) as never,
      vendorCreditMemos: (snap['purchase.vendorCredits'] ?? []) as never,
      entries: entriesRef.current.map(e => ({ key: e.key, date: e.date, ref: e.ref, memo: e.memo, posted: e.posted, void: e.void, lines: e.lines })),
      records, defaults: sessionValue<CompanyDefaults | undefined>(DEFAULTS_KEY, undefined),
      memorized: (snap['memorized'] ?? []) as CompanyMemorized[],
      fixedAssets: (snap['fixedAssets'] ?? []) as CompanyFixedAsset[],
      payrollTaxes: (snap['payrollTaxes'] ?? []) as CompanyPayrollTax[],
      payChecks: (snap['payChecks'] ?? []) as CompanyPayCheck[],
      customers: partyRowsForSave('customer'),
      vendors: partyRowsForSave('vendor'),
      items: ITEMS.map(i => ({ id: i.id, desc: i.desc, cls: i.cls, price: i.price, cost: i.cost, onHand: i.onHand, reorder: i.reorder, inactive: i.inactive, ...(i.components?.length ? { components: i.components.map(c => ({ item: c.item, qty: c.qty })) } : {}) })),
    };
  };
  const saveQueue = useRef<SaveQueue | null>(null);
  const sendRef = useRef<() => Promise<SaveOutcome>>(async () => 'saved');
  if (!saveQueue.current) saveQueue.current = createSaveQueue(() => sendRef.current());
  const scheduleRetry = (target: { id: string; binding: string }) => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    const wait = retryDelay.current;
    retryDelay.current = Math.min(retryDelay.current * 2, 30000);
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      if (saveTarget.current === target) saveQueue.current?.request();
    }, wait);
  };
  const switchReason = (): string => {
    const check = canSwitchCompany({
      busy: saveQueue.current?.busy() ?? false,
      pending: saveQueue.current?.pending() ?? false,
      editsPending: editsPendingRef.current,
      debounceArmed: !!saveTimer.current,
      retryArmed: !!retryTimer.current,
      status: saveStatusRef.current,
      resolving: resolvingRef.current,
    });
    return check.ok ? '' : check.reason;
  };
  // Closing, signing out or opening another company all leave this one. Refuse while
  // an edit has not reached the server instead of silently clearing its queue.
  const guardSwitch = (): boolean => {
    const reason = switchReason();
    if (!reason) return true;
    setMenu(null);
    setImportErr(true);
    setImportMsg(reason);
    return false;
  };
  const liveEntriesFrom = (list: CompanyEntry[]): JEntry[] => {
    const current = entriesRef.current;
    const byKey = new Map<string, JEntry>();
    for (const entry of current) if (entry.key) byKey.set(entry.key, entry);
    const used = new Set<number>();
    let nextId = current.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
    const identity = (entry: { date: string; ref?: string; memo?: string; lines: JLine[] }) =>
      `${entry.date}|${entry.ref ?? ''}|${entry.memo ?? ''}|${JSON.stringify(entry.lines)}`;
    return list.map(entry => {
      const row = {
        key: entry.key, date: entry.date, ref: entry.ref ?? '', memo: entry.memo ?? '',
        posted: entry.posted !== false, void: entry.void,
        lines: entry.lines.map(line => ({ account: line.account, desc: line.desc, debit: line.debit ?? 0, credit: line.credit ?? 0 })),
      };
      let old = row.key ? byKey.get(row.key) : undefined;
      if (old && used.has(old.id)) old = undefined;
      if (!old) {
        const wanted = identity(row);
        old = current.find(candidate => !used.has(candidate.id) && identity(candidate) === wanted);
      }
      const id = old ? old.id : nextId++;
      used.add(id);
      return { ...row, id };
    });
  };
  // Apply a merged document to the open screen without reloading it or arming
  // another autosave: every setter here reports as a remote application, not an edit.
  const applyRecordsEdit = (edit: RecordsEdit): void => {
    applyingRemoteRef.current = true;
    try {
      if (edit.accounts) {
        const ids = new Set(edit.accounts.map(account => account.id));
        for (const account of liveChart()) if (!ids.has(account.id)) deleteChartAccount(account.id);
        for (const account of edit.accounts) {
          saveChartAccount({ id: account.id, desc: account.desc, type: account.type ?? '', typeCode: account.typeCode ?? '', inactive: account.inactive, balance: account.balance });
        }
      }
      if (edit.employees) setEmployeeRecords(edit.employees.map(employee => ({
        id: employee.id, name: employee.name, payMethod: employee.payMethod ?? 'Hourly', frequency: employee.frequency ?? '',
        rate: employee.rate ?? 0, phone: employee.phone ?? '', kind: employee.kind ?? 'Employee', commission: employee.commission ?? 0,
        inactive: employee.inactive ?? false, address: employee.address, taxStatus: employee.taxStatus, allowances: employee.allowances,
        dob: employee.dob, citizenship: employee.citizenship, race: employee.race, religion: employee.religion,
        prFullCpf: employee.prFullCpf, shgOverride: employee.shgOverride,
      })));
      if (edit.salesTaxes && edit.taxAgencies) {
        setTaxRecords(edit.salesTaxes.map(tax => ({ ...tax, agencies: [...tax.agencies] })), edit.taxAgencies.map(agency => ({ ...agency })));
      }
      if (edit.customers) setParties('customer', edit.customers.map(party => ({ ...party, phone: party.phone ?? '' })));
      if (edit.vendors) setParties('vendor', edit.vendors.map(party => ({ ...party, phone: party.phone ?? '' })));
      if (edit.items) setItemRecords(edit.items.map(item => ({
        id: item.id, desc: item.desc, cls: item.cls ?? '', price: item.price ?? 0, cost: item.cost ?? 0,
        onHand: item.onHand ?? 0, reorder: item.reorder ?? 0, inactive: item.inactive ?? false,
        ...(item.components?.length ? { components: item.components.map(c => ({ item: c.item, qty: c.qty })) } : {}),
      })));
      if (edit.creditMemos) setSessionValue('sales.credits', edit.creditMemos);
      if (edit.vendorCreditMemos) setSessionValue('purchase.vendorCredits', edit.vendorCreditMemos);
      if (edit.defaults) setSessionValue(DEFAULTS_KEY, mergeDefaults(edit.defaults));
      if (edit.memorized) setSessionValue('memorized', edit.memorized);
      if (edit.payrollTaxes) setSessionValue('payrollTaxes', edit.payrollTaxes);
      if (edit.payChecks) setSessionValue('payChecks', edit.payChecks);
      for (const key of RECORD_KEYS) {
        const list = edit.records?.[key];
        if (Array.isArray(list)) setSessionValue(key, list);
      }
      for (const key of INVENTORY_RECORD_KEYS) {
        const list = edit.records?.[key];
        if (Array.isArray(list)) setSessionValue(key, list);
      }
      if (edit.entries) {
        const loaded = liveEntriesFrom(edit.entries);
        const assets = withAssetKeys(edit.fixedAssets ?? sessionValue<CompanyFixedAsset[]>('fixedAssets', []));
        setSessionValue('fixedAssets', holdSharedHistory(assets, loaded));
        setSessionValue('journal.entries', loaded);
        entriesLoaded.current = true;
        setEntries(migrateLegacyPayVoids(reattributeDepKeys(assets, loaded), edit.payChecks ?? sessionValue<CompanyPayCheck[]>('payChecks', [])));
      } else if (edit.fixedAssets) {
        setSessionValue('fixedAssets', withAssetKeys(edit.fixedAssets));
      }
      // Mounted screens read their list once from session storage; remount them so
      // the merged document is what they show, without reloading the company.
      setSeedVersion(v => v + 1);
    } finally {
      applyingRemoteRef.current = false;
    }
  };
  // A period change is shown the moment it is clicked. When the server refuses it
  // (a member may not reopen a period, or the workspace is not this account's),
  // the screen must not keep claiming the period is open: the calendar is rebuilt
  // from the stored company, which is what the server still holds, and the mounted
  // screens are remounted so their list is the rebuilt one.
  const revertPeriods = async (target: { id: string; binding: string }) => {
    try {
      const fresh = await getCompany(target.binding, target.id);
      if (saveTarget.current !== target) return;
      applyCompanyPeriods(fresh.companyInfo, entriesRef.current.map(e => e.date));
      setSeedVersion(v => v + 1);
    } catch {
      // Nothing to revert from; the message already says nothing was saved, and
      // reopening the company shows the stored periods.
    }
  };
  const sendSave = async (): Promise<SaveOutcome> => {
    const target = saveTarget.current;
    if (!target) return 'saved';
    // Only what differs from the last saved document travels; the server keeps
    // the rest of the stored company as it is.
    const edit = diffEdit(baselineRef.current, buildEdit());
    // Nothing differs from what the server holds: a screen that only displayed
    // data must not write. Sending the revision alone would still bump it.
    if (recordsEditIsEmpty(edit)) {
      markEditsPending(false);
      setSaveStatus('saved');
      setImportErr(false);
      return 'saved';
    }
    const seq = editSeqRef.current;
    setSaveStatus('saving');
    try {
      const saved = await saveRecords(target.binding, target.id, edit);
      // A company change abandons the old request; it must not touch the new one.
      if (saveTarget.current !== target) return 'saved';
      docRev.current = typeof saved.rev === 'number' ? saved.rev : docRev.current + 1;
      baselineRef.current = advanceBaseline(baselineRef.current, edit);
      writeSaveAck(safeSessionStorage(), target.binding, target.id, docRev.current, seq);
      retryDelay.current = 1000;
      if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; }
      // A queued request, or an edit still inside the 400 ms debounce, is not saved yet.
      const stillPending = (saveQueue.current?.pending() ?? false) || !!saveTimer.current || !!retryTimer.current;
      markEditsPending(stillPending);
      setSaveStatus(stillPending ? 'saving' : 'saved');
      setImportErr(false);
      setImportMsg(m => (m.startsWith('Changes could not be saved') || m.startsWith('This company was changed') ? '' : m));
      return 'saved';
    } catch (err) {
      if (saveTarget.current !== target) return 'saved';
      // Another tab saved first. Keep this screen's copy; the footer offers Retry,
      // which merges the two versions instead of overwriting either.
      if (err instanceof auth.AuthError && err.status === 409) {
        markEditsPending(true);
        setSaveStatus('conflict');
        setImportErr(true);
        setImportMsg('This company was changed in another tab or on another device. Nothing was overwritten and your changes are still on screen. Choose Retry to merge them with the saved version, or close and reopen to keep the other changes.');
        return 'stop';
      }
      // A journal validation 400 names the entry that is wrong. Retrying the same
      // screen cannot succeed, so stop and keep the edits for the operator to fix.
      const refusal = saveRefusal(err);
      if (refusal) {
        markEditsPending(true); setSaveStatus(refusal.status); setImportErr(true); setImportMsg(refusal.message);
        // Only a save that carried a calendar change can leave the period list
        // claiming something the server did not store.
        if (edit.periods) await revertPeriods(target);
        return 'stop';
      }
      const tooLarge = tooLargeMessage(err);
      if (tooLarge) { markEditsPending(true); setSaveStatus('failed'); setImportErr(true); setImportMsg(tooLarge); return 'stop'; }
      markEditsPending(true);
      setSaveStatus('failed');
      setImportErr(true);
      setImportMsg(`Changes could not be saved: ${err instanceof Error ? err.message : 'unknown error'}. They are still on screen; retrying automatically.`);
      scheduleRetry(target);
      return 'retry';
    }
  };
  sendRef.current = sendSave;
  const flushSave = (keepalive = false) => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    if (!saveTarget.current || saveStatusRef.current === 'conflict') return;
    // A retry backoff is just a scheduled autosave; re-arm it instead of silently
    // dropping one save path's edits. Conflict means the user takes over.
    if (retryTimer.current) {
      clearTimeout(retryTimer.current); retryTimer.current = null;
      if (!keepalive) { saveQueue.current?.request(); return; }
    }
    if (keepalive) { keepaliveRef.current(); return; }
    saveQueue.current?.request();
  };
  const retrySave = async () => {
    const target = saveTarget.current;
    if (!target || resolvingRef.current) return;
    resolvingRef.current = true;
    if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; }
    retryDelay.current = 1000;
    const recordedNote = (ids?: string[]) => (ids?.length ? ` Already recorded, so not added twice: ${ids.join(', ')}.` : '');
    setSaveStatus('saving');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const local = buildEdit();
        const seq = editSeqRef.current;
        let fresh: CompanyDoc;
        try {
          fresh = await getCompany(target.binding, target.id);
        } catch (err) {
          if (saveTarget.current !== target) return;
          markEditsPending(true);
          setSaveStatus('failed'); setImportErr(true);
          setImportMsg(`Could not recheck the saved company: ${err instanceof Error ? err.message : 'unknown error'}. Your changes are still on screen.`);
          return;
        }
        if (saveTarget.current !== target) return;
        const remote = docToEdit(fresh);
        const merged = mergeCompanyEdit(baselineRef.current, local, remote);
        if (!merged.ok) {
          // Another device and this screen changed the same thing. Send nothing,
          // keep the local copy and let the operator compare before trying again.
          markEditsPending(true);
          setSaveStatus('conflict'); setImportErr(true);
          setImportMsg(conflictMessage(merged.conflicts));
          return;
        }
        if (sameEdit(merged.edit, remote)) {
          docRev.current = fresh.rev ?? docRev.current;
          baselineRef.current = structuredClone(merged.edit);
          if (editSeqRef.current !== seq) continue;
          applyRecordsEdit(merged.edit);
          markEditsPending(false);
          setSaveStatus('saved'); setImportErr(false); setImportMsg(recordedNote(merged.notices).trim());
          writeSaveAck(safeSessionStorage(), target.binding, target.id, docRev.current, seq);
          return;
        }
        // The merge result is the whole document, so send only the parts the
        // server does not already hold from that fresh revision. It is built
        // outside the try so a refusal can still see whether it moved the calendar.
        const sendable = { ...diffEdit(remote, merged.edit), rev: fresh.rev ?? docRev.current };
        try {
          const saved = await saveRecords(target.binding, target.id, sendable);
          if (saveTarget.current !== target) return;
          docRev.current = typeof saved.rev === 'number' ? saved.rev : (fresh.rev ?? docRev.current) + 1;
          retryDelay.current = 1000;
          if (editSeqRef.current !== seq) continue;
          applyRecordsEdit(merged.edit);
          baselineRef.current = structuredClone(merged.edit);
          markEditsPending(false);
          setSaveStatus('saved'); setImportErr(false);
          setImportMsg(`Changes merged with the saved version and saved.${recordedNote(merged.notices)}`);
          if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; }
          writeSaveAck(safeSessionStorage(), target.binding, target.id, docRev.current, seq);
          return;
        } catch (err) {
          if (saveTarget.current !== target) return;
          if (err instanceof auth.AuthError && err.status === 409) {
            if (attempt === 2) break;
            continue;
          }
          const refusal = saveRefusal(err);
          const tooLarge = tooLargeMessage(err);
          markEditsPending(true);
          setSaveStatus('failed'); setImportErr(true);
          setImportMsg(refusal?.message || tooLarge || `Changes could not be saved: ${err instanceof Error ? err.message : 'unknown error'}. They are still on screen; retrying automatically.`);
          if (refusal && sendable.periods) await revertPeriods(target);
          if (!refusal && !tooLarge) scheduleRetry(target);
          return;
        }
      }
      markEditsPending(true);
      setSaveStatus('conflict'); setImportErr(true);
      setImportMsg('The saved company kept changing while this page retried, so your changes were not sent. Nothing was overwritten and your changes are still on screen. Retry when your edits have stopped changing.');
    } finally {
      resolvingRef.current = false;
    }
  };
  const flushRef = useRef(flushSave);
  flushRef.current = flushSave;
  const retryRef = useRef(retrySave);
  retryRef.current = retrySave;
  // A final keepalive save at pagehide only when no save is already in flight and
  // the request is under the browser's 64 KiB keepalive budget. The dirty flag covers
  // an edit still inside the debounce, which the save queue does not know about yet.
  const keepaliveRef = useRef<() => void>(() => undefined);
  keepaliveRef.current = () => {
    const target = saveTarget.current;
    if (!target || saveStatusRef.current === 'conflict') return;
    if (saveQueue.current?.busy()) return;
    if (!(editsPendingRef.current || saveQueue.current?.pending() || saveTimer.current || retryTimer.current)) return;
    const edit = diffEdit(baselineRef.current, buildEdit());
    if (recordsEditIsEmpty(edit)) return;
    const seq = editSeqRef.current;
    const body = JSON.stringify(edit);
    if (new Blob([body]).size > 60 * 1024) return;
    void saveRecords(target.binding, target.id, edit, true).then(saved => {
      const rev = typeof saved.rev === 'number' ? saved.rev : docRev.current;
      writeSaveAck(safeSessionStorage(), target.binding, target.id, rev, seq);
    }).catch(() => undefined);
  };
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!saveTarget.current || !(editsPendingRef.current || saveQueue.current?.pending() || saveQueue.current?.busy() || saveTimer.current || retryTimer.current)) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const flush = () => flushSave(true);
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const target = saveTarget.current;
      if (!target) return;
      const ack = readSaveAck(safeSessionStorage(), target.binding, target.id);
      if (!ack) return;
      docRev.current = ack.rev;
      if (ack.editSeq === editSeqRef.current && !(saveQueue.current?.busy() ?? false)) {
        markEditsPending(false);
        setSaveStatus('saved');
      }
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', flush);
    window.addEventListener('pageshow', resume);
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener('pagehide', flush); window.removeEventListener('pageshow', resume); };
  }, []);
  useEffect(() => {
    const live = typeof identity === 'object' && companyId ? { id: companyId, binding: identity.sessionBinding } : null;
    saveTarget.current = live;
    saveQueue.current?.reset();
    if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; }
    retryDelay.current = 1000;
    markEditsPending(false);
    setSaveStatus(live ? 'saved' : 'idle');
    setPersisting(!!live);
    if (!live) { baselineRef.current = null; baselinePending.current = false; editSeqRef.current = 0; }
    if (live) void auth.primeCsrf().catch(() => undefined);
    setBeforeClear(() => flushRef.current(true));
    onRecordsChanged(live ? () => {
      // A merged document is applied through the same setters as a user edit; it is
      // the new baseline, not another edit to send back.
      if (applyingRemoteRef.current) return;
      editSeqRef.current += 1;
      // Synchronous with the edit, before the 400 ms debounce: the download button and
      // the status must both stop claiming the company is saved.
      markEditsPending(true);
      void auth.primeCsrf().catch(() => undefined);
      setSaveStatus(s => (s === 'conflict' ? s : 'saving'));
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => flushRef.current(), 400);
    } : undefined);
    return () => { onRecordsChanged(undefined); setBeforeClear(undefined); };
  }, [identity, companyId]);
  // The journal is app state, not session state, so it reports its own edits.
  // Loading a company sets the journal too; that is not an edit and must not write.
  // A mirror in the session store lets a record screen see a manual row by ref,
  // and lets a PO or receipt rename rewrite that row's ref.
  const entriesLoaded = useRef(true);
  useEffect(() => {
    setSessionValue('journal.entries', entries);
    if (entriesLoaded.current) { entriesLoaded.current = false; return; }
    notifyRecordsChanged();
  }, [entries]);
  // A company document sets its lists through several setters and the journal last,
  // so the baseline is captured after that render, not from the stale entries state.
  useEffect(() => {
    if (!baselinePending.current) return;
    baselinePending.current = false;
    baselineRef.current = structuredClone(buildEdit());
  }, [entries, seedVersion]);
  useEffect(() => {
    onJournalRefRename((from, to) => setEntries(es => es.map(e => (e.ref === from ? { ...e, ref: to } : e))));
    onJournalAccountRename((from, to) => setEntries(es => es.map(e => ({
      ...e, lines: e.lines.map(l => (l.account === from ? { ...l, account: to } : l)),
    }))));
    return () => { onJournalRefRename(undefined); onJournalAccountRename(undefined); };
  }, []);
  const binding = typeof identity === 'object' ? identity.sessionBinding : undefined;
  // Device-local settings are keyed by account email; the demo identity has none.
  const accountEmail = typeof identity === 'object' ? identity.email : '';
  const startLast = accountEmail ? readStartWithLast(accountEmail) : false;
  const applyCompanyDoc = (doc: CompanyDoc, message: string, savedId?: string | null, tenantId?: string) => {
    if (!guardSwitch()) return;
    clearSessionState();
    docRev.current = doc.rev ?? 0;
    editSeqRef.current = 0;
    baselinePending.current = true;
    entriesLoaded.current = true;
    setCompanyId(savedId ?? null);
    setCompanyTenant(savedId ? tenantId ?? null : null);
    applySeed({
      company: doc.company, accounts: doc.accounts, customers: doc.customers, vendors: doc.vendors,
      employees: doc.employees, items: doc.items, entries: doc.entries, balances: doc.balances,
      salesTaxes: doc.salesTaxes, taxAgencies: doc.taxAgencies,
    });
    // Credit memos are session records like invoices; the document is the only
    // place a saved company can carry them, so seed the session store here.
    setSessionValue('sales.credits', doc.creditMemos ?? []);
    setSessionValue('purchase.vendorCredits', doc.vendorCreditMemos ?? []);
    setSessionValue(DEFAULTS_KEY, mergeDefaults(doc.defaults));
    setSessionValue('memorized', doc.memorized ?? []);
    // One stable key per asset row; an older company gets the ID it was posted under.
    const assets = withAssetKeys(doc.fixedAssets ?? []);
    setSessionValue('payrollTaxes', doc.payrollTaxes ?? []);
    setSessionValue('payChecks', doc.payChecks ?? []);
    // Documents, with the credits applied to each invoice and bill, come back as saved.
    for (const key of PERSISTED_KEYS) {
      const list = doc.records?.[key];
      if (!['sales.credits', 'purchase.vendorCredits', 'memorized', 'fixedAssets', 'payrollTaxes', 'payChecks'].includes(key) && Array.isArray(list)) setSessionValue(key, list);
    }
    loadInventoryRecords(doc.records);
    // applySeed resets the live company record; restore what this document carries.
    setCompanyInfo({
      name: doc.company, address: doc.companyInfo?.address ?? '', phone: doc.companyInfo?.phone ?? '', details: doc.companyInfo,
      fiscalYearStart: doc.companyInfo?.fiscalYearStart, closedThrough: doc.companyInfo?.closedThrough,
    });
    const loaded = doc.entries.map((e, i) => ({
      id: i + 1, key: e.key, date: e.date, ref: e.ref ?? '', memo: e.memo ?? '', posted: e.posted !== false, void: e.void,
      lines: e.lines.map(l => ({ account: l.account, desc: l.desc, debit: l.debit ?? 0, credit: l.credit ?? 0 })),
    }));
    // Shared-ID history is held on its rows (see holdSharedHistory), so the register is set after the journal is read.
    setSessionValue('fixedAssets', holdSharedHistory(assets, loaded));
    setEntries(migrateLegacyPayVoids(reattributeDepKeys(assets, loaded), doc.payChecks ?? []));
    // The periods follow this company's saved fiscal year, or its earliest entry
    // when it has none. Nothing is locked while the setup is unconfirmed.
    applyCompanyPeriods(doc.companyInfo, loaded.map(e => e.date));
    const imported = doc.accounts.length + doc.customers.length + doc.vendors.length + doc.entries.length > 0;
    setSeed(imported ? { company: doc.company, balances: doc.balances ?? 'none',
      employees: doc.employees.length > 0, items: doc.items.length > 0, entries: doc.entries.length } : null);
    setCompany(doc.company); setImportErr(false); setImportMsg(message); setOpenDlg(false); setSeedVersion(v => v + 1); go({ name: 'business' });
  };
  const createCompany = (info: { name: string; address: string; phone: string; fiscalYear: string; method: string; posting: string; fiscalYearStart?: string }, tenant?: string) => {
    if (!guardSwitch()) { setNewCompany(false); return; }
    createBlankCompany(info);
    const companyInfo: CompanyInfo = {
      name: info.name, address: info.address, phone: info.phone, city: '', st: '', zip: '', country: '',
      fax: '', website: '', email: '', fedId: '', stateId: '', stateUnempId: '', formOfBusiness: '',
      fiscalYearStart: info.fiscalYearStart, closedThrough: '',
    };
    const blank: CompanyDoc = { company: info.name, companyInfo, accounts: [], customers: [], vendors: [], employees: [], items: [], entries: [], defaults: emptyDefaults() };
    applyCompanyDoc(blank, 'New blank company created.');
    setNewCompany(false);
    if (binding) {
      saveCompany(binding, blank, tenant)
        .then(saved => { setCompanyId(saved.id); setCompanyTenant(saved.tenantId ?? tenant ?? null); docRev.current = saved.rev ?? 0; setImportErr(false); setImportMsg(`Company “${info.name}” was saved to your account.`); })
        .catch(err => { setImportErr(true); setImportMsg(`Company opened but could not be saved: ${err instanceof Error ? err.message : 'unknown error'}`); });
    }
  };
  const importBackup = async (file: File, mode: 'import' | 'restore') => {
    setImportErr(false); setImportMsg('Reading backup…');
    try {
      let doc: CompanyDoc;
      let suggestedName: string;
      let note = '';
      let createOnly = false;
      if (/\.json$/i.test(file.name)) {
        const sizeError = companyFileSizeError(file.size);
        if (sizeError) throw new Error(sizeError);
        let raw: unknown;
        try { raw = JSON.parse(await file.text()); }
        catch { throw new Error('That file is not a Fig Tree company file. Choose a file downloaded with Download company file.'); }
        const parsed = parseCompanyFile(raw);
        if (!parsed.ok) throw new Error(parsed.error);
        const target = restoreTarget(parsed.doc.company, mode);
        // An older company file can carry keyless entries; key them before the first
        // save so that save stores identities a later patch can upsert.
        doc = { ...parsed.doc, entries: withEntryKeys(parsed.doc.entries) };
        suggestedName = target.name;
        createOnly = target.createOnly;
        note = createOnly ? 'Company file read. Restore creates a new company and never overwrites a saved one.' : 'Company file read. Choose where to save it.';
      } else {
        const data = await readPtb(file);
        const baseName = file.name.replace(/\.ptb$/i, '').replace(/_/g, ' ').trim() || 'Imported company';
        const target = restoreTarget(baseName, mode);
        suggestedName = target.name;
        createOnly = target.createOnly;
        doc = {
          company: suggestedName,
          accounts: data.accounts.map(a => ({ id: a.id, desc: a.desc, type: a.type, typeCode: a.typeCode })),
          customers: data.customers.map(c => ({ id: c.id, name: c.name, balance: 0 })),
          vendors: data.vendors.map(v => ({ id: v.id, name: v.name, balance: 0 })),
          employees: [], items: [],
          entries: withEntryKeys(data.entries.map(e => ({
            key: e.key, date: e.date, ref: e.ref ?? '', memo: e.memo ?? '', posted: true,
            lines: e.lines.map(l => ({ account: l.account, desc: l.desc, debit: l.debit, credit: l.credit })),
          }))),
          balances: 'none',
        };
        note = createOnly ? 'Backup read. Restore creates a new company and never overwrites a saved one.' : data.note;
      }
      setPendingImport({ doc, suggestedName, title: mode === 'restore' ? 'Restore from backup' : undefined, createOnly });
      setImportErr(false); setImportMsg(note);
    } catch (err) {
      setImportErr(true); setImportMsg(err instanceof Error ? err.message : 'That backup could not be read.');
    }
  };
  // The binding is passed in: sign-in runs from a session check whose closures predate the current binding.
  const loadSaved = async (b: string, id: string, tenantId?: string) => {
    if (!guardSwitch()) { setOpenDlg(false); return; }
    setImportErr(false); setImportMsg('Opening saved company…');
    try {
      const doc = await getCompany(b, id);
      if (typeof identityRef.current !== 'object' || identityRef.current.sessionBinding !== b) return;
      applyCompanyDoc(doc, `Opened “${doc.company}” from your saved companies.`, id, tenantId);
    } catch (err) {
      setOpenDlg(false);
      setImportErr(true); setImportMsg(err instanceof Error ? err.message : 'That company could not be opened.');
    }
  };
  const openSavedCompany = (id: string, tenantId?: string) => {
    if (!binding) { setImportErr(false); setImportMsg('Sign in to open saved companies.'); return; }
    void loadSaved(binding, id, tenantId);
  };
  // Card 282: Company > Refresh reloads the saved copy. A pending edit is flushed
  // first so the reload cannot discard it; a conflict or failed save refuses.
  const refreshSavedCompany = async (): Promise<{ ok: boolean; message: string }> => {
    const target = saveTarget.current;
    // The save queue changes the ref outside this closure, so read through a
    // function; a narrowed field would make the later conflict checks unreachable.
    const status = (): SaveStatus => saveStatusRef.current;
    if (!target) return { ok: false, message: 'Refresh is only available for a saved company.' };
    if (status() === 'conflict') {
      return { ok: false, message: 'This company was changed elsewhere. Choose Retry to resolve the conflict before refreshing.' };
    }
    if (editsPendingRef.current || saveQueue.current?.busy() || saveQueue.current?.pending() || saveTimer.current || retryTimer.current) {
      flushRef.current();
      const started = Date.now();
      while ((saveQueue.current?.busy() || saveQueue.current?.pending() || editsPendingRef.current)
        && status() !== 'failed' && status() !== 'conflict' && Date.now() - started < 10000) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    if (status() === 'conflict') {
      return { ok: false, message: 'This company was changed elsewhere. Choose Retry to resolve the conflict before refreshing.' };
    }
    if (status() === 'failed' || editsPendingRef.current || saveQueue.current?.busy() || saveQueue.current?.pending()) {
      return { ok: false, message: 'Your changes have not been saved, so refreshing would discard them. Retry saving first.' };
    }
    try {
      const doc = await getCompany(target.binding, target.id);
      if (saveTarget.current !== target) return { ok: false, message: 'The open company changed while refreshing. Nothing was reloaded.' };
      applyCompanyDoc(doc, `Reloaded “${doc.company}” from your saved company.`, target.id, companyTenant ?? undefined);
      return { ok: true, message: 'Reloaded from the saved company.' };
    } catch (err) {
      return { ok: false, message: `Could not reload the saved company: ${err instanceof Error ? err.message : 'unknown error'}. Nothing on screen changed.` };
    }
  };
  // File > Open Previous Company: the most recently updated saved company on the account.
  const openPrevious = async (b: string) => {
    setImportErr(false); setImportMsg('Opening saved company…');
    try {
      const latest = mostRecent(await listCompanies(b));
      if (!latest) { setImportMsg('No saved companies'); return; }
      await loadSaved(b, latest.id, latest.tenantId);
    } catch (err) {
      setImportErr(true); setImportMsg(err instanceof Error ? err.message : 'Saved companies could not be loaded.');
    }
  };
  // Options > Start with Last Opened Company: runs at sign-in when the device setting is on.
  const startWithLast = async (user: auth.SessionUser) => {
    const lastId = readLastCompany(user.email);
    if (!lastId) return;
    try {
      const hit = startupCompany(await listCompanies(user.sessionBinding), lastId);
      const current = identityRef.current;
      if (typeof current !== 'object' || current.sessionBinding !== user.sessionBinding) return;
      if (!hit) {
        writeLastCompany(user.email, null);
        setImportErr(false); setImportMsg('The last opened company is no longer saved. Choose one from File > Open an Existing Company.');
        return;
      }
      await loadSaved(user.sessionBinding, hit.id, hit.tenantId);
    } catch (err) {
      setImportErr(true); setImportMsg(err instanceof Error ? err.message : 'Saved companies could not be loaded.');
    }
  };
  const companyDeleted = (id: string, name: string) => {
    setDeleteDlg(false);
    if (companyId === id) {
      if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
      saveTarget.current = null;
      clearSessionState(); setCompany(null); setCompanyId(null); setSeed(null); setEntries(seedEntries()); go({ name: 'business' });
    }
    setImportErr(false); setImportMsg(`Company “${name}” and its entries were deleted.`);
  };
  // A removed workspace member keeps a stale browser session; send them to the start screen
  // with the reason instead of leaving a half-open company behind.
  const loseAccess = (message: string) => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    saveTarget.current = null;
    clearSessionState(); setCompany(null); setCompanyId(null); setCompanyTenant(null); setSeed(null); setEntries(seedEntries()); setSavedCount(null);
    setImportErr(true); setImportMsg(message); go({ name: 'business' });
  };
  const changeIdentity = (next: typeof identity) => {
    const prev = identityRef.current;
    const key = (v: typeof identity) => typeof v === 'object' ? `user:${v.sessionBinding}` : v;
    const switched = key(prev) !== key(next);
    if (switched && companyRef.current && !guardSwitch()) return;
    if (switched) {
      clearSessionState(); setCompany(null); setCompanyId(null); setCompanyTenant(null); setOpenDlg(false); setEntries(seedEntries()); setSavedCount(null); go({ name: 'business' });
    }
    identityRef.current = next;
    setIdentity(next);
    // Auto-open only on sign-in: from checking, signed-out or demo, or as a different account. Invitation acceptance rotates the binding for the same account and does not count.
    const signedInNow = typeof next === 'object' && (typeof prev !== 'object' || prev.email !== next.email);
    if (switched && signedInNow && readStartWithLast(next.email)) void startWithLast(next);
  };
  const recheck = async (explicit: boolean, preserveMessage: boolean, current: () => boolean) => {
    try {
      const user = await auth.session();
      if (!current()) return;
      // Demo remains explicit until the user asks to leave it or recheck.
      if (identityRef.current !== 'demo' || explicit) changeIdentity(user ?? 'signed-out');
      if (!preserveMessage) setAuthMessage('');
    } catch (err) {
      if (!current()) return;
      if (identityRef.current === 'checking') changeIdentity('signed-out');
      setAuthMessage(`${err instanceof Error ? err.message : 'Session check failed.'} Session status could not be confirmed.`);
    }
  };
  useEffect(() => {
    const url = new URL(window.location.href);
    const googleFailed = url.searchParams.get('error') === 'google_failed';
    if (googleFailed) {
      url.searchParams.delete('error');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    if (googleFailed) setAuthMessage('Google sign-in failed. Please try again.');
    const controller = sessionChecks(recheck);
    checks.current = controller;
    controller.request(false, googleFailed);
    const focus = () => { if (document.visibilityState === 'visible') checks.current?.request(); };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => { controller.dispose(); if (checks.current === controller) checks.current = null; window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', focus); };
  }, []);
  const signOut = async () => {
    if (operation.current) return;
    if (companyRef.current && !guardSwitch()) return;
    operation.current = true; checks.current?.begin(); setSigningOut(true); setAuthMessage('');
    try {
      if (typeof identityRef.current === 'object') await auth.logout(identityRef.current.sessionBinding);
      changeIdentity('signed-out');
    } catch (err) { setAuthMessage(`${err instanceof Error ? err.message : 'Sign-out failed.'} Session status may have changed; recheck it.`); }
    finally { operation.current = false; checks.current?.end(); setSigningOut(false); }
  };
  // A saved company's name changes in one place and every screen that reads the live
  // company record follows, including report headers and the status bar.
  const applyCompanyInfo = (info: CompanyInfo) => {
    setCompanyInfo({ name: info.name, address: info.address, phone: info.phone, details: info });
    setCompany(info.name);
    setSeed(s => (s ? { ...s, company: info.name } : s));
  };
  const sessionLabel = identity === 'demo' ? 'Sample mode · Local session' : typeof identity === 'object' ? `${identity.email} · ${authMessage ? 'Session status uncertain' : 'Active workspace'}` : '';
  const exitLabel = identity === 'demo' ? 'Exit demo' : 'Sign out';
  const sessionNotice = <>{authMessage && <span role="alert">{authMessage} </span>}{(authMessage || identity === 'demo') && <button className="link" disabled={signingOut} onClick={() => checks.current?.request(true)}>Recheck session</button>}</>;

  MENUS.length = 0;
  MENUS.push(
    {
      label: 'File', items: [
        { label: 'Open Previous Company', hint: !binding || savedCount === 0 ? 'No saved companies' : undefined, go: binding && savedCount !== 0 ? () => { if (!guardSwitch()) return; setMenu(null); void openPrevious(binding); } : undefined },
        { label: 'Open an Existing Company…', go: () => { if (!guardSwitch()) return; setOpenDlg(true); } },
        { label: 'New Company…', go: () => { if (!guardSwitch()) return; setNewCompany(true); } },
        { label: 'Import Backup (.ptb)…', go: () => { backupMode.current = 'import'; backupInput.current?.click(); } },
        { label: 'Restore…', go: () => { backupMode.current = 'restore'; backupInput.current?.click(); } },
        { label: 'Select Period…', go: () => go({ name: 'company' }) },
        { label: 'Close Company', go: () => { if (!guardSwitch()) return; flushSave(); setCompany(null); setCompanyId(null); go({ name: 'business' }); } },
        binding
          ? { label: 'Delete Company…', go: () => { if (!guardSwitch()) return; setDeleteDlg(true); } }
          : { label: 'Delete Company…', hint: 'Sign in to manage saved companies' },
        { label: 'Save Deposit Ticket', hint: 'Deposit tickets save with the company; open Lists → Deposits' },
        { label: 'Print…', go: () => window.print() },
        { label: 'Exit', go: () => { if (!guardSwitch()) return; flushSave(); setCompany(null); setCompanyId(null); go({ name: 'business' }); } },
      ],
    },
    {
      label: 'Edit', items: [
        { label: 'Find Transactions…', hint: 'Use Find on a list or report', go: () => go({ name: 'journal' }) },
      ],
    },
    {
      label: 'Lists', items: [
        { label: 'Customers & Sales', sub: [
          { label: 'Customers', go: () => go({ name: 'customers' }) },
          { label: 'Contacts', go: () => go({ name: 'customers' }) },
          { label: 'Quotes', go: () => go({ name: 'sales', tab: 'Quotes' }) },
          { label: 'Sales Orders', go: () => go({ name: 'sales', tab: 'Sales Orders' }) },
          { label: 'Sales Invoices', go: () => go({ name: 'sales', tab: 'Sales Invoices' }) },
          { label: 'Receipts', go: () => go({ name: 'sales', tab: 'Receive Money' }) },
          { label: 'Deposits', go: () => go({ name: 'banking', tab: 'Select for Deposit' }) },
          { label: 'Credit Memos', go: () => go({ name: 'sales', tab: 'Credit Memos' }) },
          { label: 'Sales Taxes', go: () => go({ name: 'sales-taxes', action: 'view' }) },
          { label: 'Sales Tax Agencies', go: () => go({ name: 'sales-taxes', action: 'view' }) },
        ] },
        { label: 'Vendors & Purchases', sub: [
          { label: 'Vendors', go: () => go({ name: 'vendors' }) },
          { label: 'Purchase Orders', go: () => go({ name: 'purchases', tab: 'Purchase Orders' }) },
          { label: 'Purchases', go: () => go({ name: 'purchases', tab: 'Receive Inventory' }) },
          { label: 'Payments', go: () => go({ name: 'purchases', tab: 'Pay Bills' }) },
          { label: 'Write Checks', go: () => go({ name: 'banking', tab: 'Write Checks' }) },
          { label: 'Vendor Credit Memos', go: () => go({ name: 'purchases', tab: 'Credit Memos' }) },
        ] },
        { label: 'Employees & Payroll', go: () => go({ name: 'payroll', tab: 'Employees' }) },
        { label: 'Chart of Accounts', go: () => go({ name: 'chart' }) },
        { label: 'General Journal Entries', go: () => go({ name: 'journal' }) },
        { label: 'Inventory & Services', sub: [
          { label: 'Items', go: () => go({ name: 'items' }) },
          { label: 'Price Levels', go: () => go({ name: 'items' }) },
          { label: 'Assemblies', go: () => go({ name: 'items', tab: 'Build Assemblies' }) },
        ] },
        { label: 'Jobs', go: () => go({ name: 'jobs', tab: 'Jobs' }) },
        { label: 'Time/Expense', sub: [
          { label: 'Time Tickets', go: () => go({ name: 'jobs', tab: 'Tickets' }) },
          { label: 'Expense Tickets', go: () => go({ name: 'jobs', tab: 'Tickets' }) },
        ] },
      ],
    },
    {
      label: 'Maintain', items: [
        { label: 'Customers/Prospects…', go: () => go({ name: 'customers' }) },
        { label: 'Vendors…', go: () => go({ name: 'vendors' }) },
        { label: 'Employees/Sales Reps', sub: [
          { label: 'Employees…', go: () => go({ name: 'payroll', tab: 'Employees' }) },
          { label: 'Sales Reps…', go: () => go({ name: 'payroll', tab: 'Sales Reps' }) },
        ] },
        { label: 'Payroll', sub: [
          { label: 'Payroll Setup…', go: () => go({ name: 'payroll-setup' }) },
          { label: 'Payroll Tax Tables…', go: () => go({ name: 'payroll', tab: 'Payroll Setup' }) },
        ] },
        { label: 'Chart of Accounts…', go: () => go({ name: 'chart' }) },
        { label: 'Budgets…', go: () => go({ name: 'budgets' }) },
        { label: 'Inventory Items…', go: () => go({ name: 'items' }) },
        { label: 'Item Prices…', go: () => go({ name: 'items' }) },
        { label: 'Job Costs', sub: [
          { label: 'Jobs…', go: () => go({ name: 'jobs', tab: 'Jobs' }) },
          { label: 'Phases…', go: () => go({ name: 'jobs', tab: 'Phases' }) },
          { label: 'Cost Codes…', go: () => go({ name: 'jobs', tab: 'Cost' }) },
        ] },
        { label: 'Fixed Assets', go: () => go({ name: 'fixed-assets' }) },
        { label: 'Company Information…', go: () => go({ name: 'company', tab: 'Company Information' }) },
        { label: 'Memorized Transactions', sub: [
          { label: 'Quotes…', hint: 'Memorized quotes are not available yet; use a sales invoice, general journal or a bill template instead.' },
          { label: 'Sales Invoices…', go: () => go({ name: 'memorized' }) },
          { label: 'Purchase Orders…', hint: 'Memorized purchase orders are not available yet; use a vendor bill template instead.' },
          { label: 'Payments…', hint: 'Memorized payments are not available yet; memorized documents post through their invoice, bill or journal template.' },
          { label: 'General Journal Entries…', go: () => go({ name: 'memorized' }) },
        ] },
        { label: 'Default Information', sub: [
          { label: 'Customers…', go: () => go({ name: 'customer-defaults' }) },
          { label: 'Vendors…', go: () => go({ name: 'vendor-defaults' }) },
          { label: 'Employees…', go: () => go({ name: 'employee-defaults' }) },
          { label: 'Payroll Setup Wizard', go: () => go({ name: 'payroll-setup' }) },
          { label: 'Inventory Items…', go: () => go({ name: 'item-defaults' }) },
          { label: 'Jobs…', go: () => go({ name: 'job-defaults' }) },
          { label: 'Statement/Invoices…', go: () => go({ name: 'statement-defaults' }) },
          { label: 'General Ledger…', go: () => go({ name: 'gl-defaults' }) },
        ] },
        { label: 'Sales Taxes…', go: () => go({ name: 'sales-taxes' }) },
        { label: 'Users', sub: [
          { label: 'Set Up Users and Roles…', go: () => go({ name: 'company', tab: 'Users & Roles' }) },
          { label: 'Set Up Security…', go: () => go({ name: 'settings' }) },
        ] },
      ],
    },
    {
      label: 'Tasks', items: [
        { label: 'Quotes & Sales Orders', sub: [
          { label: 'Quotes…', go: () => go({ name: 'sales', tab: 'Quotes' }) },
          { label: 'Sales Orders…', go: () => go({ name: 'sales' }) },
        ] },
        { label: 'Sales/Invoicing…', go: () => go({ name: 'sales', tab: 'Sales Invoices' }) },
        { label: 'Receipts…', go: () => go({ name: 'sales', tab: 'Receive Money' }) },
        { label: 'Finance Charge…', go: () => go({ name: 'finance-charge' }) },
        { label: 'Select for Deposit…', go: () => go({ name: 'banking', tab: 'Select for Deposit' }) },
        { label: 'Credit Memos…', go: () => go({ name: 'sales', tab: 'Credit Memos' }) },
        { sep: true, label: 'Select for Purchase Orders…', go: () => go({ name: 'po-filter' }) },
        { label: 'Purchase Orders…', go: () => go({ name: 'purchases' }) },
        { label: 'Purchases/Receive Inventory…', go: () => go({ name: 'purchases', tab: 'Receive Inventory' }) },
        { label: 'Bills', sub: [
          { label: 'Enter Bills…', go: () => go({ name: 'purchases', tab: 'Vendor Bills' }) },
          { label: 'Pay Bills…', go: () => go({ name: 'purchases', tab: 'Pay Bills' }) },
        ] },
        { label: 'Select for Payment…', go: () => go({ name: 'purchases', tab: 'Pay Bills' }) },
        { label: 'Payments…', go: () => go({ name: 'purchases', tab: 'Pay Bills' }) },
        { label: 'Write Checks…', go: () => go({ name: 'banking', tab: 'Write Checks' }) },
        { label: 'Vendor Credit Memos…', go: () => go({ name: 'purchases', tab: 'Credit Memos' }) },
        { sep: true, label: 'Account Register…', go: () => go({ name: 'banking', tab: 'Account Register' }) },
        { label: 'Time/Expense', sub: [
          { label: 'Time Tickets…', go: () => go({ name: 'jobs', tab: 'Tickets' }) },
          { label: 'Weekly Timesheet…', go: () => go({ name: 'timesheet' }) },
          { label: 'Expense Tickets…', go: () => go({ name: 'jobs', tab: 'Tickets' }) },
        ] },
        { label: 'Select for Payroll Entry…', go: () => go({ name: 'payroll', tab: 'Pay Employees' }) },
        { label: 'Payroll Entry…', go: () => go({ name: 'payroll', tab: 'Pay Employees' }) },
        { label: 'General Journal Entry…', go: () => go({ name: 'journal' }) },
        { label: 'Inventory Adjustments…', go: () => go({ name: 'items', tab: 'Adjustments' }) },
        { label: 'Assemblies…', go: () => go({ name: 'items', tab: 'Build Assemblies' }) },
        { label: 'Account Reconciliation…', go: () => go({ name: 'banking', tab: 'Account Reconciliation' }) },
        { sep: true, label: 'Void Checks…', go: () => go({ name: 'void-checks' }) },
        { label: 'Action Items…', go: () => go({ name: 'action-items' }) },
        { sep: true, label: 'System', sub: [
          { label: 'Change Accounting Period…', go: () => go({ name: 'change-period' }) },
          { label: 'Company Information…', go: () => go({ name: 'company', tab: 'Company Information' }) },
        ] },
      ],
    },
    {
      label: 'Analysis', items: [
        // Cash Flow Manager is implemented; the other Analysis entries are deferred
        // until after workflow parity and are hidden rather than shown disabled.
        { label: 'Cash Flow Manager…', go: () => go({ name: 'cash-flow' }) },
      ],
    },
    {
      label: 'Options', items: [
        { label: 'Global…', hint: 'Global options are not available yet' },
        { label: `${startLast ? '✓ ' : ''}Start with Last Opened Company`, hint: accountEmail ? undefined : 'Sign in to choose this', go: accountEmail ? () => { writeStartWithLast(accountEmail, !startLast); setMenu(null); } : undefined },
        { label: 'Settings', go: () => go({ name: 'settings' }) },
      ],
    },
    {
      label: 'Reports & Forms', items: [
        {
          // Only groups with a print layout are listed (card 255). Payroll forms and filings are phase 2.
          label: 'Forms', sub: FORM_GROUPS.map(g => ({ label: `${g.name}…`, go: () => go({ name: 'forms', group: g.name }) })),
        },
        ...REPORT_GROUPS.filter(g => g.name !== 'Report Groups').map(g => ({
          // The reference shortens these three labels in the menu.
          label: (g.name === 'Job Reports' ? 'Jobs' : g.name === 'Time/Expense Reports' ? 'Time/Expense' : g.name === 'Company Reports' ? 'Company' : g.name) + '…',
          go: () => go({ name: 'selector', group: g.name, report: (g.reports.find(r => r.run) ?? g.reports[0])?.name ?? '' }),
        })),
        { label: 'Report Groups…', go: () => go({ name: 'selector', group: 'Report Groups', report: '' }) },
      ],
    },
    {
      label: 'Services', items: [
        { label: 'Local backup inspector…', go: () => go({ name: 'inspector' }) },
      ],
    },
    {
      label: 'Help', items: [
        { label: 'Help Topics', go: () => { setMenu(null); openHelp(); } },
        { label: 'About', go: () => go({ name: 'about' }) },
      ],
    },
  );
  // Startup (no company open) shows only File, Options, Services, Help — per c1/f3 captures.
  if (!company) {
    const keep = new Set(['File', 'Options', 'Services', 'Help']);
    for (let i = MENUS.length - 1; i >= 0; i--) if (!keep.has(MENUS[i].label)) MENUS.splice(i, 1);
  }

  useEffect(() => {
    const onChrome = (e: MouseEvent) => {
      const b = (e.target as HTMLElement).closest('button[data-window]');
      if (!b) return;
      const sec = b.closest('section');
      if (!sec) return;
      const action = b.getAttribute('data-window');
      if (action === 'max' || action === 'min') {
        const cls = action === 'max' ? 'win-max' : 'win-min';
        const on = sec.classList.toggle(cls);
        if (action === 'max') sec.classList.remove('win-min');
        if (action === 'min') sec.classList.remove('win-max');
        b.setAttribute('aria-pressed', String(on));
        return;
      }
      const nav = NAV.find(n => n.views.includes(view.name))?.id;
      go(nav === 'Customers & Sales' ? { name: 'customers-home' }
        : nav === 'Vendors & Purchases' ? { name: 'vendors-home' }
        : nav === 'Inventory & Services' ? { name: 'inventory' }
        : nav === 'Employees & Payroll' ? { name: 'payroll' }
        : nav === 'Banking' ? { name: 'banking' }
        : nav === 'Business Status' ? { name: 'business' } : { name: 'company' });
    };
    document.addEventListener('click', onChrome);
    return () => document.removeEventListener('click', onChrome);
  }, [view]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
    const click = (e: MouseEvent) => { if (!menubar.current?.contains(e.target as Node)) setMenu(null); };
    window.addEventListener('keydown', close);
    window.addEventListener('mousedown', click);
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('mousedown', click); };
  }, [menu]);

  // The last opened saved company is remembered per account. Sample and unsaved companies have no id and leave it alone.
  useEffect(() => { if (accountEmail && companyId) writeLastCompany(accountEmail, companyId); }, [accountEmail, companyId]);
  // File > Open Previous Company is disabled when the account has no saved companies; the count refreshes when File opens.
  useEffect(() => {
    if (menu !== 'File' || !binding) return;
    let live = true;
    listCompanies(binding).then(rows => { if (live) setSavedCount(rows.length); }).catch(() => { if (live) setSavedCount(null); });
    return () => { live = false; };
  }, [menu, binding]);

  function addEntry(d: { id?: number; key?: string; date: string; ref: string; memo: string; posted: boolean; lines: JLine[] }): boolean {
    // A pay-check row and its void reversal are written by Payroll only. Editing
    // them here would change a check's posting after the fact, so the edit is refused, with the reason.
    if (d.id && isPayrollRow(entriesRef.current.find(e => e.id === d.id))) { setImportErr(true); setImportMsg(PAYROLL_OWNED); return false; }
    // One period check for every row the journal form, fixed assets or payroll post.
    const why = periodProblem(d.date);
    if (why) { setImportErr(true); setImportMsg(why); return false; }
    setEntries(es => {
      if (d.id) return es.map(e => (e.id === d.id ? { ...e, ...d, id: e.id } : e));
      // A keyed document (a payroll check, a written bank check or its void) posts once.
      // A second row with the same key is refused, not appended: the first keeps its lines.
      if (d.key && es.some(e => e.key === d.key)) return es;
      // A row made on this screen gets its key once, here, so its first save can
      // upsert that row instead of uploading the journal; retries keep the same key.
      const key = d.key?.trim() || newEntryKey(es.map(e => e.key));
      return [...es, { ...d, key, id: es.reduce((n, e) => Math.max(n, e.id), 0) + 1 }];
    });
    return true;
  }
  // Business documents become posted journal entries; the screen reports the outcome
  // rather than claiming a post that the chart could not carry.
  function postDocument(kind: 'invoice' | 'receipt' | 'bill' | 'payment' | 'creditMemo' | 'vendorCredit' | 'payroll', doc: unknown, cashId?: string): PostResult {
    const out = documentEntry(kind, doc as never, cashId);
    if ('reason' in out) return { ok: false, reason: out.reason };
    // The document is only reported as posted when the journal accepted its row.
    const accepted = addEntry(out.entry);
    if (!accepted) return { ok: false, reason: periodProblem(out.entry.date) || PAYROLL_OWNED };
    return { ok: true, message: `Posted ${out.entry.ref} to the general journal.` };
  }
  function togglePost(id: number) {
    // A voided row stays void, and a pay-check row or its void reversal is Payroll's:
    // togglePosted refuses them, and the reason is shown instead of changing a dated balance.
    const out = togglePosted(entriesRef.current, id);
    if (out.reason) { setImportErr(true); setImportMsg(out.reason); return; }
    setEntries(out.entries);
  }
  // A void (or unvoid) of a recorded check takes effect on the date the user enters.
  // The check's own journal row is left as posted; the void is a reversal dated then.
  // Returns the updated check, or the reason nothing changed, so the screen can say so.
  function voidPayCheck(check: PayCheck, voided: boolean, date: string): { check: PayCheck } | { reason: string } {
    const out = applyPayVoid(entriesRef.current, check, voided, date, PERIODS, liveChart());
    if ('reason' in out) return out;
    setEntries(out.entries);
    return { check: out.check };
  }

  function openSelector(group: string, report: string): View {
    return { name: 'selector', group, report };
  }
  function displayReport(group: string, report: string) {
    go({ name: 'report', group, report });
  }
  function drill(group: string, report: string, preset: ReportPreset) {
    go({ name: 'report', group, report, preset });
  }

  const cashAccount = liveChart().find(a => /^cash/i.test(a.desc) || /^cash$/i.test(a.type));
  const cashValue = cashAccount ? (balances(entries, '9999-12-31', false).get(cashAccount.id) ?? 0) : 0;
  const cashLabel = cashAccount ? `${cashAccount.desc} (${cashAccount.id})` : 'Cash account not in chart';
  const cashAmount = cashAccount ? cashValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';

  const currentPeriod = PERIODS.find(p => p.status === 'Current');
  const periodSummary = currentPeriod ? `Period ${currentPeriod.n} · ${currentPeriod.start} – ${currentPeriod.end}` : 'Period 12 · Dec 2026';
  const kind = companyKind({ saved: !!companyId, imported: !!seed, entries: entries.length });

  function body() {
    if (view.name === 'business') {
      return (
        <div>
          <section className="hero">
            <div className="hero-copy">
              <div className="hero-badge"><span className="hero-dot" aria-hidden="true" />{seed ? seed.company : company}</div>
              <h1>Grow the books with one clear view.</h1>
              <p>Customers, vendors, banking, payroll, and financial reporting structured in one calm accounting suite. {kind === 'blank' ? 'Start by setting up your chart of accounts.' : kind === 'imported' ? 'Showing your imported company ledger.' : 'Manage transactions, reconcile accounts, and inspect reports in real time.'}</p>
              <div className="hero-actions">
                {kind === 'blank'
                  ? <button className="btn primary" onClick={() => go({ name: 'chart' })}>Chart of Accounts</button>
                  : <button className="btn primary" onClick={() => go({ name: 'customers-home' })}>Start with Customers</button>}
                <button className="btn hero-ghost" onClick={() => go({ name: 'journal' })}>General Journal</button>
                <button className="btn hero-ghost" onClick={() => go(openSelector('Financial Statements', '<Standard> Income Stmnt'))}>Financial Reports</button>
              </div>
              <div className="hero-meta">
                <span>{periodSummary}</span>
                <span>{liveChart().length} accounts in chart</span>
                <span>{entries.length} journal {entries.length === 1 ? 'entry' : 'entries'}</span>
              </div>
            </div>
            <div className="hero-art" aria-hidden="true">
              <HeroArtwork variant="dashboard" />
            </div>
          </section>

          <div className="page-heading compact">
            <div className="eyebrow">Financial Overview</div>
            <h2>Business Status</h2>
            <p>{periodSummary}. {kind === 'imported' ? 'Figures reflect the imported company ledger.' : kind === 'blank' ? 'No transactions yet. Set up the chart of accounts, then record the first entry.' : 'Balances update live as you record invoices, bills, checks, and journal entries.'}</p>
          </div>

          <div className="status-cards">
            <div className="status-card accent-green">
              <span>{cashLabel}</span>
              <strong>{cashAmount}</strong>
              <small>Current cash balance</small>
            </div>
            <div className="status-card">
              <span>Journal Entries</span>
              <strong>{entries.length}</strong>
              <small>Posted &amp; working entries</small>
            </div>
            <div className="status-card">
              <span>Active Directory</span>
              <strong>{CUSTOMERS.length + VENDORS.length}</strong>
              <small>{CUSTOMERS.length} customers · {VENDORS.length} vendors</small>
            </div>
            <div className="status-card">
              <span>Financial Reports</span>
              <strong>{REPORT_GROUPS.reduce((n, g) => n + g.reports.filter(r => r.run).length, 0)}</strong>
              <small>Live reports ready to run</small>
            </div>
          </div>

          <div className="entry-card overview-card">
            <div className="overview-grid">
              <div>
                <h3 className="h2" style={{ marginTop: 0 }}>Quick Workflows</h3>
                <p className="muted">Jump straight to daily bookkeeping tasks or review company settings.</p>
                <div className="quick-links">
                  <button className="btn sm" onClick={() => go({ name: 'sales', tab: 'Sales Invoices' })}>New Sales Invoice</button>
                  <button className="btn sm" onClick={() => go({ name: 'purchases', tab: 'Vendor Bills' })}>Enter Vendor Bill</button>
                  <button className="btn sm" onClick={() => go({ name: 'banking', tab: 'Account Reconciliation' })}>Reconcile Bank</button>
                  <button className="btn sm" onClick={() => go({ name: 'payroll', tab: 'Pay Employees' })}>Run Payroll</button>
                  <button className="btn sm" onClick={() => go({ name: 'chart' })}>Chart of Accounts</button>
                </div>
              </div>
              <div className="overview-note">
                <strong>About Fig Tree</strong>
                <p className="muted">Signed-in companies save automatically to your account. Use the left navigation to move between modules or <button className="link" onClick={() => go({ name: 'about' })}>learn more about Fig Tree</button>.</p>
              </div>
            </div>
          </div>
        </div>
      );
    }
    if (view.name === 'customers-home') {
      return (
        <ModuleHome title="Customers & Sales" intro="Customers, jobs, taxes, quotes, tickets, orders, invoices and receipts." secondary={['Customer Management']}
          tabs={[
            { label: 'Customers & Sales', tiles: [
              { label: 'Customers', row: 0, onGo: () => go({ name: 'customers' }) },
              { label: 'Jobs', row: 0, onGo: () => go({ name: 'jobs' }) },
              { label: 'Sales Taxes', row: 0, onGo: () => go({ name: 'sales-taxes' }) },
              { label: 'Quotes', row: 1, onGo: () => go({ name: 'sales', tab: 'Quotes' }) },
              { label: 'Time and Expense Tickets', row: 1, onGo: () => go({ name: 'jobs', tab: 'Tickets' }) },
              { label: 'Sales Orders', row: 2, onGo: () => go({ name: 'sales', tab: 'Sales Orders' }) },
              { label: 'Sales Invoices', row: 3, onGo: () => go({ name: 'sales', tab: 'Sales Invoices' }) },
              { label: 'Finance Charges', row: 3, onGo: () => go({ name: 'finance-charge' }) },
              { label: 'Receive Money', row: 3, onGo: () => go({ name: 'sales', tab: 'Receive Money' }) },
              { label: 'Bank Deposits', row: 4, onGo: () => go({ name: 'banking' }) },
              { label: 'Customer Statements', row: 5, onGo: () => go(openSelector('Accounts Receivable', 'AR print')) },
              { label: 'Credits and Returns', row: 5, onGo: () => go({ name: 'sales', tab: 'Credit Memos' }) },
              { label: 'Reports', row: 5, onGo: () => go(openSelector('Accounts Receivable', 'Customer Ledgers')) },
            ]},
            { label: 'Customer Management', tiles: [
              { label: 'Customer List', sub: 'All customers', onGo: () => go({ name: 'customers' }) },
              { label: 'Contact List', sub: 'Phones and contacts', onGo: () => go({ name: 'report', group: 'Accounts Receivable', report: 'Contact List' }) },
              { label: 'Sales History', sub: 'Sales by customer', onGo: () => go(openSelector('Accounts Receivable', 'Customer Sales History')) },
            ]},
          ]} />
      );
    }
    if (view.name === 'customers') return <CustomerWorkspace />;
    if (view.name === 'sales') return <SalesWorkspace key={view.tab ?? 'default'} initialTab={view.tab} onPost={postDocument} entries={entries} onOpenEntry={ref => go({ name: 'journal', ref })} />;
    if (view.name === 'vendors-home') {
      return (
        <ModuleHome title="Vendors & Purchases" intro="Vendors, purchase orders, receiving, bills and payments."
          tabs={[{ label: 'Vendors & Purchases', tiles: [
            { label: 'Vendors', row: 0, onGo: () => go({ name: 'vendors' }) },
            { label: 'Purchase Orders', row: 0, onGo: () => go({ name: 'purchases' }) },
            { label: 'Receive Inventory', row: 0, onGo: () => go({ name: 'purchases', tab: 'Receive Inventory' }) },
            { label: 'Bills', row: 1, onGo: () => go({ name: 'purchases', tab: 'Vendor Bills' }) },
            { label: 'Pay Bills', row: 1, onGo: () => go({ name: 'purchases', tab: 'Pay Bills' }) },
            { label: 'Write Expense Checks', row: 1, onGo: () => go({ name: 'banking', tab: 'Write Checks' }) },
            { label: 'Reports', row: 2, onGo: () => go(openSelector('Accounts Payable', 'Vendor Ledgers')) },
          ]}]} />
      );
    }
    if (view.name === 'vendors') return <VendorWorkspace />;
    if (view.name === 'purchases') return <PurchaseWorkspace key={view.tab ?? 'default'} initialTab={view.tab} onPost={postDocument} entries={entries} onOpenEntry={ref => go({ name: 'journal', ref })} onReports={() => go(openSelector('Accounts Payable', 'Purchase Journal'))} />;
    if (view.name === 'inventory') {
      return (
        <ModuleHome title="Inventory & Services" intro="Items, item prices, assemblies, price levels and jobs."
          tabs={[{ label: 'Inventory & Services', tiles: [
            { label: 'Inventory Items', row: 0, onGo: () => go({ name: 'items' }) },
            { label: 'Item Prices', row: 0, onGo: () => go({ name: 'items' }) },
            { label: 'Assemblies', row: 0, onGo: () => go({ name: 'items' }) },
            { label: 'Price Levels', row: 1, onGo: () => go({ name: 'items' }) },
            { label: 'Count Inventory', row: 1, onGo: () => go({ name: 'items' }) },
            { label: 'Jobs', row: 1, onGo: () => go({ name: 'jobs' }) },
            { label: 'Reports', row: 2, onGo: () => go(openSelector('Inventory', 'Inventory Valuation Report')) },
          ]}]} />
      );
    }
    if (view.name === 'items') return <ItemWorkspace key={view.tab ?? 'default'} initialTab={view.tab} />;
    if (view.name === 'jobs') return <JobWorkspace key={view.tab ?? 'default'} initialTab={view.tab} />;
    if (view.name === 'payroll') return <EmployeeWorkspace key={view.tab ?? 'default'} initialTab={view.tab} onReports={r => go(openSelector('Payroll', r ?? ''))} onJournal={addEntry} onVoidCheck={voidPayCheck} />;
    if (view.name === 'banking') return <ReconcileWorkspace key={view.tab ?? 'default'} initialTab={view.tab} entries={entries} onJournal={addEntry} onReceiveMoney={() => go({ name: 'sales', tab: 'Receive Money' })} />;
    if (view.name === 'company') return <CompanyWorkspace key={`${view.tab ?? 'default'}-${seedVersion}`} initialTab={view.tab} savedId={companyId} binding={binding} saveStatus={saveStatus} editsPending={editsPending} onInfoSaved={applyCompanyInfo} onRefresh={refreshSavedCompany} memberships={typeof identity === 'object' ? identity.memberships : undefined} tenantId={companyTenant ?? undefined} currentEmail={accountEmail} onAccessLost={loseAccess} />;
    if (view.name === 'customer-defaults') return <CustomerDefaultsDialog />;
    if (view.name === 'vendor-defaults') return <VendorDefaultsDialog />;
    if (view.name === 'employee-defaults') return <EmployeeDefaultsDialog />;
    if (view.name === 'item-defaults') return <InventoryDefaultsDialog />;
    if (view.name === 'job-defaults') return <JobDefaultsDialog />;
    if (view.name === 'statement-defaults') return <StatementDefaultsDialog />;
    if (view.name === 'gl-defaults') return <GLDefaultsDialog />;
    if (view.name === 'fixed-assets') return <FixedAssets entries={entries} onJournal={addEntry} onClose={() => go({ name: 'business' })} />;
    if (view.name === 'memorized') return <MemorizedList onPost={(kind, doc) => postDocument(kind, doc)} onJournal={addEntry} journalEntries={entries} onClose={() => go({ name: 'business' })} />;
    if (view.name === 'action-items') return <ActionItems />;
    if (view.name === 'payroll-setup') return <PayrollSetupWizard onClose={() => go({ name: 'payroll' })} />;
    if (view.name === 'change-period') return <ChangeAccountingPeriod onClose={() => go({ name: 'company' })} onApply={() => setPeriodVersion(v => v + 1)} />;
    if (view.name === 'budgets') return <BudgetsWindow onClose={() => go({ name: 'business' })} onReports={() => go(openSelector('General Ledger', 'Budget'))} />;
    if (view.name === 'sales-taxes') return <SalesTaxWizard initialAction={view.action} onClose={() => go({ name: 'business' })} />;
    if (view.name === 'finance-charge') return <FinanceChargeDialog onClose={() => go({ name: 'customers' })} />;
    if (view.name === 'void-checks') return <VoidExistingChecks onClose={() => go({ name: 'banking', tab: 'Account Register' })} onVoidCheck={voidPayCheck} />;
    if (view.name === 'timesheet') return <WeeklyTimesheetWindow onClose={() => go({ name: 'business' })} />;
    if (view.name === 'po-filter') return <SelectForPurchaseOrders onClose={() => go({ name: 'purchases', tab: 'Receive Inventory' })} />;
    if (view.name === 'cash-flow') return <CashFlowManager onClose={() => go({ name: 'business' })} onReports={() => go(openSelector('Financial Statements', '<Standard> Cash Flow'))} />;
    if (view.name === 'chart') return <ChartList entries={entries} />;
    if (view.name === 'journal') return <JournalScreen key={view.ref ?? 'journal'} entries={entries} onSave={addEntry} onTogglePost={togglePost} initialRef={view.ref} />;
    if (view.name === 'forms') return <FormsWindow key={view.group} group={view.group} onClose={() => go({ name: 'business' })} />;
    if (view.name === 'selector') {
      const g = REPORT_GROUPS.find(x => x.name === view.group) ?? REPORT_GROUPS[3];
      // A group can legitimately be empty (the reference has no custom report groups).
      const r: ReportDef | undefined = g.reports.find(x => x.name === view.report) ?? g.reports[0];
      return <ReportSelector initialQuery="" selGroup={g.name}
        onGroup={ng => go(openSelector(ng, (REPORT_GROUPS.find(x => x.name === ng)?.reports.find(x => x.run)?.name) ?? ''))}
        selReport={r?.name ?? ''} onReport={nr => go(openSelector(g.name, nr))}
        onClose={() => go({ name: 'business' })}
        onDisplay={() => { if (r) displayReport(g.name, r.name); }} />;
    }
    if (view.name === 'report') {
      const g = REPORT_GROUPS.find(x => x.name === view.group) ?? REPORT_GROUPS[3];
      const r: ReportDef | undefined = g.reports.find(x => x.name === view.report) ?? g.reports[0];
      if (!r) return <ReportSelector initialQuery="" selGroup={g.name} onGroup={ng => go(openSelector(ng, ''))}
        selReport="" onReport={nr => go(openSelector(g.name, nr))} onClose={() => go({ name: 'business' })} onDisplay={() => {}} />;
      return <ReportView key={`${g.name}|${r.name}|${JSON.stringify(view.preset ?? null)}`} group={g.name} report={r} entries={entries} preset={view.preset} onDrill={drill} onClose={() => go(openSelector(g.name, r.name))} />;
    }
    if (view.name === 'inspector') {
      return (
        <div>
          <div className="page-heading"><div className="eyebrow">Services</div><h1>Local Backup Inspector</h1><p>Counts archive members and version evidence without importing data.</p></div>
          <Inspector />
        </div>
      );
    }
    return <AboutPanel />;
  }

  const backupField = <input ref={backupInput} type="file" accept=".ptb,.json" hidden aria-label="Choose a .ptb backup or Fig Tree company file" onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) void importBackup(f, backupMode.current); }} />;

  if (identity === 'checking') return <main className="auth-page"><p>Checking session…</p></main>;
  if (identity === 'signed-out') return <SignIn message={authMessage} onOperation={active => { operation.current = active; if (active) checks.current?.begin(); else checks.current?.end(); }} onRecheck={() => checks.current?.request(true)} onEnter={user => { checks.current?.invalidate(); setAuthMessage(''); changeIdentity(user); }} onDemo={() => { checks.current?.invalidate(); setAuthMessage(''); changeIdentity('demo'); }} />;

  if (view.name === 'settings') return <div className="app-shell" key={`${seedVersion}-${periodVersion}`}>
    <div className="topmenu"><button type="button" className="topmenu-app" onClick={() => go({ name: 'business' })} title="Go to the main page"><BrandMark size={22} framed /><Wordmark compact /></button><span className="spacer" /><span className="user-chip">{sessionLabel}</span><button className="menu-btn" onClick={signOut} disabled={signingOut}>{exitLabel}</button>{sessionNotice}</div>
    <main className="content settings-page"><div className="page-heading"><div className="eyebrow">Settings</div><h1>Authentication &amp; Access</h1></div>
      <div className="entry-card"><p><strong>{identity === 'demo' ? 'Sample mode — you are not signed in' : authMessage ? 'Session status uncertain' : 'Server session confirmed'}</strong>.</p><p>Sign-in protects saved companies and invitations. Company data is stored per signed-in account; the sample company is not saved.</p><button className="btn" onClick={() => go({ name: 'business' })}>Back to dashboard</button></div>
      {typeof identity === 'object' && <InvitationsCard user={identity} onRotated={changeIdentity} />}
    </main></div>;

  if (!company) {
    return (
      <div className="app-shell" key={`${seedVersion}-${periodVersion}`}>
        <div className="topmenu" ref={menubar} role="menubar" aria-label="Application menus">
          <span className="topmenu-app"><BrandMark size={22} framed /><Wordmark compact /></span>
          {MENUS.map(m => (
            <div key={m.label} className="menu-wrap">
              <button className="menu-btn" aria-haspopup="true" aria-expanded={menu === m.label} onClick={() => setMenu(menu === m.label ? null : m.label)}>{m.label}</button>
              {menu === m.label && (
                <ul className="menu" role="menu">
                  {m.items.map(it => (
                    <li key={it.label} role="none">
                      <button role="menuitem" className="menu-item" disabled={!it.go} title={it.hint} onClick={it.go}>{it.label}{!it.go && it.hint ? <span className="menu-hint">{it.hint}</span> : null}</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
        <div className="session-bar"><span className="user-chip">{sessionLabel}</span><button className="link" onClick={() => go({ name: 'settings' })}>Settings</button><button className="link" onClick={signOut} disabled={signingOut}>{exitLabel}</button>{sessionNotice}</div>
        <StartupScreen onOpen={() => setOpenDlg(true)} onCreate={() => setNewCompany(true)} onSample={() => { clearSessionState(); restoreSyntheticCompany(); setSessionValue(DEFAULTS_KEY, demoDefaults()); setSeed(null); setCompanyId(null); setCompanyTenant(null); setEntries(seedEntries()); setSeedVersion(v => v + 1); setCompany('Synthetic Demo Co. — Dec 2026 (synthetic data only)'); }} />
        <div className="statusbar" role="contentinfo"><span>No company open</span><span className="spacer" /><span>Open or create a company</span></div>
        {openDlg && <OpenDialog binding={binding} email={accountEmail} memberships={typeof identity === 'object' ? identity.memberships : undefined} onPickSaved={(id, tenantId) => void openSavedCompany(id, tenantId)} onClose={() => setOpenDlg(false)} onPick={name => { if (!guardSwitch()) { setOpenDlg(false); return; } clearSessionState(); restoreSyntheticCompany(); setSessionValue(DEFAULTS_KEY, demoDefaults()); setSeed(null); setCompanyId(null); setCompanyTenant(null); setEntries(seedEntries()); setSeedVersion(v => v + 1); setCompany(name); setOpenDlg(false); }} />}
        {importMsg && <div className={importErr ? 'alert' : 'notice'} role={importErr ? 'alert' : 'status'} style={{ margin: '10px 16px' }}>{importMsg}</div>}
        {newCompany && <NewCompanyDialog onClose={() => setNewCompany(false)} onCreate={createCompany} binding={binding} memberships={typeof identity === 'object' ? identity.memberships : undefined} />}
        {deleteDlg && binding && <DeleteCompanyDialog binding={binding} memberships={typeof identity === 'object' ? identity.memberships : undefined} onClose={() => setDeleteDlg(false)} onDeleted={companyDeleted} />}
        {pendingImport && <ImportCompanyDialog doc={pendingImport.doc} suggestedName={pendingImport.suggestedName} title={pendingImport.title} binding={binding} memberships={typeof identity === 'object' ? identity.memberships : undefined} createOnly={pendingImport.createOnly} onClose={() => setPendingImport(null)} onDone={(doc, message, id, tenantId) => { setPendingImport(null); applyCompanyDoc(doc, message, id, tenantId); }} />}
        {backupField}
        <HelpHost />
      </div>
    );
  }

  const activeNav = NAV.find(n => n.views.includes(view.name))?.id ?? 'Business Status';

  return (
    <div className="app-shell" key={`${seedVersion}-${periodVersion}`}>
      <div className="topmenu" ref={menubar} role="menubar" aria-label="Application menus">
        <button type="button" className="topmenu-app" onClick={() => go({ name: 'business' })} title="Go to the main page"><BrandMark size={22} framed /><Wordmark compact /></button>
        {MENUS.map(m => (
          <div key={m.label} className="menu-wrap">
            <button className="menu-btn" aria-haspopup="true" aria-expanded={menu === m.label} onClick={() => setMenu(menu === m.label ? null : m.label)}>{m.label}</button>
            {menu === m.label && (
              <ul className="menu" role="menu">
                {m.items.map(it => (
                  <Fragment key={it.label}>
                  {it.sep && <li role="separator" className="menu-sep" />}
                  <li role="none" className={it.sub ? 'menu-has-sub' : undefined}>
                    <button role="menuitem" className="menu-item" aria-haspopup={it.sub ? 'menu' : undefined} disabled={!it.go && !it.sub} title={it.hint} onClick={it.go}>{it.label}{it.sub ? ' ▸' : ''}{!it.go && it.hint ? <span className="menu-hint">{it.hint}</span> : null}</button>
                    {it.sub && (
                      <ul className="menu submenu" role="menu">
                        {it.sub.map(sub => (
                          <li key={sub.label} role="none">
                            <button role="menuitem" className="menu-item" disabled={!sub.go} title={sub.hint} onClick={sub.go}>{sub.label}{!sub.go && sub.hint ? <span className="menu-hint">{sub.hint}</span> : null}</button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                  </Fragment>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <div className="shell">
        <aside className="navpane" aria-label="Modules">
          {NAV.map(n => (
            <button key={n.id} className={n.id === activeNav ? 'nav-btn active' : 'nav-btn'} aria-current={n.id === activeNav ? 'page' : undefined}
              onClick={() => go(n.id === 'Customers & Sales' ? { name: 'customers-home' }
                : n.id === 'Vendors & Purchases' ? { name: 'vendors-home' }
                : n.id === 'Business Status' ? { name: 'business' }
                : n.id === 'Inventory & Services' ? { name: 'inventory' }
                : n.id === 'Employees & Payroll' ? { name: 'payroll' }
                : n.id === 'Banking' ? { name: 'banking' } : { name: 'company' })}>
              <NavIcon id={n.id} size={17} />{n.label}
            </button>
          ))}
          <div className="shortcuts">
            <p>Shortcuts <button className="link" onClick={() => go({ name: 'about' })}>Customize</button></p>
            <ul>
              {SHORTCUTS.map(s => <li key={s.label}><button className="link" onClick={() => go(s.view)}>{s.label}</button></li>)}
            </ul>
          </div>
        </aside>
        <main className="workarea"><div className="content">
          {importMsg && <div className={importErr ? 'alert' : 'notice'} role={importErr ? 'alert' : 'status'} style={{ marginBottom: 10 }}>{importMsg}</div>}
          {seed && (
            <div className="notice" role="status" style={{ marginBottom: 10 }}>
              Imported company: <strong>{seed.company}</strong> — {seed.balances === 'imported'
                ? `chart headings, customers and vendors came from a local backup copy, and account balances came from a list export you supplied; ${seed.entries ? 'dated journal rows' : 'transactions'} ${seed.entries ? 'came from a journal export' : 'are not imported'}.`
                : seed.entries
                  ? `chart headings, customers and vendors came from a local backup copy, and ${seed.entries} balanced journal entries were decoded from it; opening balances before the earliest entry are not decoded.`
                  : 'chart headings, customers and vendors were imported from a local backup copy; balances, dates and transactions are not imported, so figures stay at zero.'}
              {' '}{(() => {
                const imported = [seed.employees ? 'employees' : '', seed.items ? 'items' : '',
                  seed.entries ? `${seed.entries} journal ${seed.entries === 1 ? 'entry' : 'entries'} with dates` : ''].filter(Boolean);
                const placeholders = [
                  seed.employees ? '' : 'employees', seed.items ? '' : 'items',
                  seed.entries ? '' : 'transactions and dates', 'sales and purchase documents',
                ].filter(Boolean);
                if (!imported.length) return `${placeholders.join(', ')} still hold sample placeholders, not company records.`;
                return `${imported.join(' and ').replace(/^./, c => c.toUpperCase())} came from list exports you supplied; ${placeholders.join(', ')} still hold sample placeholders.`;
              })()}
            </div>
          )}
          <Suspense fallback={<p className="muted">Loading…</p>}>{body()}</Suspense>
        </div></main>
      </div>
      {coach && (view.name === 'business' || view.name === 'customers-home' || view.name === 'vendors-home') && (
        <aside aria-label="Coach tip" className="coach-tip">
          <div className="coach-head">
            <span>Which accounts are affected?</span><span style={{ flex: 1 }} />
            <button type="button" onClick={() => setCoach(false)} aria-label="Close coach tip"
              title="Close this help tip" className="coach-close">✕</button>
          </div>
          <div className="coach-body">
            <span aria-hidden="true" className="coach-bulb"><TipIcon size={16} /></span>
            <p>When you make General Journal entries, you can use a 2-line entry to show which accounts are affected and if they are increased or decreased by the entry. Use Global Options to change the Line Item Entry Display.</p>
          </div>
          <div className="coach-foot">
            <button type="button" className="link" onClick={() => openHelp('journal-entry')} title="Help: how the General Journal Entry window works">Tell me more…</button>
          </div>
        </aside>
      )}
      {openDlg && <OpenDialog binding={binding} email={accountEmail} memberships={typeof identity === 'object' ? identity.memberships : undefined} onPickSaved={(id, tenantId) => void openSavedCompany(id, tenantId)} onClose={() => setOpenDlg(false)} onPick={name => { if (!guardSwitch()) { setOpenDlg(false); return; } clearSessionState(); restoreSyntheticCompany(); setSessionValue(DEFAULTS_KEY, demoDefaults()); setSeed(null); setCompanyId(null); setCompanyTenant(null); setEntries(seedEntries()); setSeedVersion(v => v + 1); setCompany(name); setOpenDlg(false); }} />}
      {newCompany && <NewCompanyDialog onClose={() => setNewCompany(false)} onCreate={createCompany} binding={binding} memberships={typeof identity === 'object' ? identity.memberships : undefined} />}
      {deleteDlg && binding && <DeleteCompanyDialog binding={binding} memberships={typeof identity === 'object' ? identity.memberships : undefined} onClose={() => setDeleteDlg(false)} onDeleted={companyDeleted} />}
      {pendingImport && <ImportCompanyDialog doc={pendingImport.doc} suggestedName={pendingImport.suggestedName} title={pendingImport.title} binding={binding} memberships={typeof identity === 'object' ? identity.memberships : undefined} createOnly={pendingImport.createOnly} onClose={() => setPendingImport(null)} onDone={(doc, message, id, tenantId) => { setPendingImport(null); applyCompanyDoc(doc, message, id, tenantId); }} />}
      {backupField}
      <HelpHost />
      <div className="statusbar" role="contentinfo">
        <span>{seed ? seed.company : company}</span><span className="spacer" />
        {saveStatus !== 'idle' && <span role="status">{saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? 'All changes saved' : saveStatus === 'conflict' ? 'Not saved — changed elsewhere' : 'Not saved'}{(saveStatus === 'failed' || saveStatus === 'conflict') && <button className="link" onClick={() => void retryRef.current()}>Retry</button>}</span>}
        <span>{sessionLabel}</span><button className="link" onClick={() => go({ name: 'settings' })}>Settings</button><button className="link" onClick={signOut} disabled={signingOut}>{exitLabel}</button>{sessionNotice}<span>Accounting period {PERIODS.find(p => p.status === 'Current')?.n ?? 1} — {PERIODS.find(p => p.status === 'Current') ? `${PERIODS.find(p => p.status === 'Current')!.start} to ${PERIODS.find(p => p.status === 'Current')!.end}` : 'no open period'}</span>
      </div>
      <Suspense fallback={null}><PrintHost /></Suspense>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
