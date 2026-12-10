import { useEffect, useState } from 'react';
import {
  COMPANY_INFO, DEMO_USERS, PERIODS, SEEDED, USER_ROLES, buildDemoBackup, closeFiscalYear, confirmFiscalYear, download, fiscalSetup, fiscalYearWindow, fmtDate, openFiscalYears, periodCsv, setCurrentPeriod, setPeriodClosed, systemDate, userCsv,
} from '../demo';
import type { DemoCompany, DemoRole, DemoUser, JEntry, Period } from '../demo';
import { notifyRecordsChanged } from '../session';
import { backupReadiness, companyFileName, exportCompany, updateCompany } from '../company';
import { AuthError, apiGet, listMembers, removeMember, revokeInvitation, setMemberRole } from '../auth';
import type { WorkspaceInvitation, WorkspaceMember } from '../auth';
import type { CompanyInfo } from '../company';
import type { SaveStatus } from '../save-queue';


import { CompanySession } from './ar';
import { FindBox } from '../ui/common';
import { openHelp } from '../ui/help';

/* ---------- Company module (cw2 shell: work-area tabs, module banner, task map) ---------- */

const TASKS = [
  { tab: 'Company Information', sub: 'Name, address, methods' },
  { tab: 'Accounting Periods', sub: 'Current period, open and close' },
  { tab: 'Users & Roles', sub: 'Company users and their roles' },
  { tab: 'Back Up / Restore', sub: 'Download a company file; restore for 30 days after delete' },
  { tab: 'History', sub: 'Who changed what, and when' },
  { tab: 'Year-End Wizard', sub: 'Close the fiscal year (not available)' },
  { tab: 'Purge Wizard', sub: 'Remove old data (not available)' },
] as const;

type TaskTab = (typeof TASKS)[number]['tab'];
type CompanyView = TaskTab | 'Company Management';

const TASK_INTRO: Record<TaskTab, string> = {
  'Company Information': 'Fig Tree keeps this on Maintain ▸ Company Information. Accounting method and fiscal year are fixed; posting method is changeable in Fig Tree.',
  'Accounting Periods': 'Fig Tree opens this from Tasks ▸ System ▸ Change Accounting Period. At most two fiscal years stay open at once.',
  'Users & Roles': 'Fig Tree opens this from Maintain ▸ Users ▸ Set Up Security. Users get roles; roles carry access levels.',
  'Back Up / Restore': 'Fig Tree uses File ▸ Back Up and File ▸ Restore with .ptb files. A saved company can also download a company file that File ▸ Restore opens.',
  'History': 'Every save that changes this company is recorded with the person, the time and the record before and after.',
  'Year-End Wizard': 'Fig Tree runs the Year-End Wizard from Tasks ▸ System. Close the fiscal year, then open the next one.',
  'Purge Wizard': 'Fig Tree runs the Purge Wizard from Tasks ▸ System. It removes old transactions and inactive records, and never the current period.',
};

/* Reference: captures/p-15-company-home.png — Company module home. Left task list mirrors
   Company Tasks; right column mirrors Recently Used Financial Stmts, Company Reports,
   Revenue: Year to Date and Company Information. Values are synthetic. */

// Card 282: one answer for what kind of company is open, kept in ../company-kind so
// the app entry can read it without loading this screen module.
export { companyKind } from '../company-kind';
export type { CompanyKind } from '../company-kind';

type HomeTile = { label: string; icon: string; tab?: TaskTab; report?: string };
type HomeTask = { title: string; sub: string; icon: string; tab?: TaskTab; report?: string };
type HomeGroup = { group?: string; tasks: HomeTask[] };

const HOME_TILES: HomeTile[] = [
  { label: 'Setup Guide', icon: '📖', tab: 'Company Information' },
  { label: 'Users', icon: '👥', tab: 'Users & Roles' },
  { label: 'Chart of Accounts', icon: '📊', report: 'Chart of Accounts' },
  { label: 'Analysis Tools', icon: '📈', report: 'Analysis Tools' },
];

const HOME_TASKS: HomeGroup[] = [
  {
    group: 'Data Maintenance',
    tasks: [
      { title: 'Back up your company data', sub: 'Write a snapshot of this session', icon: '🗂', tab: 'Back Up / Restore' },
      { title: 'Automate your backup process', sub: 'Schedule and name backup sets', icon: '🗓', tab: 'Back Up / Restore' },
      { title: 'Verify that company files are not missing or damaged', sub: 'Check data integrity', icon: '🛡', tab: 'Back Up / Restore' },
      { title: 'Change old company data', sub: 'Post entries to an earlier period', icon: '🕘', tab: 'Accounting Periods' },
      { title: 'Purge unused or inactive data', sub: 'Remove records you no longer need', icon: '🧹', tab: 'Purge Wizard' },
      { title: 'Import/Export data from other applications', sub: 'Exchange data with other software', icon: '⇄', report: 'Import/Export' },
    ],
  },
  {
    tasks: [
      { title: 'Check for Fig Tree Updates', sub: 'Find and install program updates', icon: '🔔', report: 'Check for Fig Tree Updates' },
      { title: 'Year-End Wizard', sub: 'Close out an open fiscal year, payroll tax year, or both', icon: 'YE', tab: 'Year-End Wizard' },
      { title: 'General Journal Entry', sub: 'Create journal entries for things like beginning balances, depreciation, and balance transfers', icon: '📝', report: 'General Journal Entry' },
      { title: 'Synchronize Fig Tree Data on the Web', sub: 'Synchronize web resources with your Fig Tree desktop application', icon: '☁', report: 'Synchronize Fig Tree Data on the Web' },
      { title: 'Reports', sub: 'View company reports', icon: '📄', report: 'Reports' },
    ],
  },
];

const FIN_STMTS = ['Std Income Stmnt', 'Std Balance Sheet', 'Std Income 2 yrs', 'Std Income/Budget', 'Std GL Account Summary'];
const COMPANY_REPORTS = ['General Ledger', 'Audit Trail Report', 'Find Transactions Report'];
// Card 275/276: history is real, so the row says where it lives instead of
// claiming a status nobody can check.
const AUDIT_TRAIL_STATUS = 'Sign-ins and every company change are recorded under History.';
const REVENUE_ROWS = [
  { label: 'Total Revenue', color: '#2c2c2c' },
  { label: 'Cost of Sales –', color: '#d4a017' },
  { label: 'Gross Profit', color: '#2c4632' },
  { label: 'Expenses –', color: '#c0392b' },
  { label: 'Net Income', color: '#2c5a2e' },
];

function ReportLinks({ name, onOpen }: { name: string; onOpen?: (name: string) => void }) {
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      {onOpen
        ? <button className="link" onClick={() => onOpen(name)}>View</button>
        : <button className="link" disabled title="Open this company report from Reports & Forms; the link needs the workspace open.">View</button>}
      {' '}
      <button className="link" onClick={() => window.print()} aria-label={`Print ${name}`} title="Print: opens the browser print dialog for this page">Print</button>
    </span>
  );
}

function CompanyManagement({ onTab }: { onTab: (t: TaskTab) => void }) {
  return (
    <div className="entry-card">
      <h2 className="h2">Company Management</h2>
      <p className="muted">Company setup screens. Company Information saves to the company on your account; the other screens are not saved.</p>
      <table className="grid">
        <thead><tr><th scope="col">Screen</th><th scope="col">What it holds</th><th scope="col"><span className="vh">Open</span></th></tr></thead>
        <tbody>
          {TASKS.map(t => (
            <tr key={t.tab}><td>{t.tab}</td><td className="muted">{t.sub}</td><td><button className="btn sm" onClick={() => onTab(t.tab)}>Open</button></td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CompanyHome({ company, current, onTab, onOpen, saved }: {
  company: DemoCompany; current: Period; onTab: (t: TaskTab) => void; onOpen?: (name: string) => void; saved: boolean;
}) {
  const off = 'Report output is not available yet.';
  const go = (t: { tab?: TaskTab; report?: string; label?: string; title?: string }) => () => {
    if (t.tab) onTab(t.tab); else if (onOpen) onOpen(t.report ?? t.label ?? t.title ?? '');
  };
  const offTitle = (t: { tab?: TaskTab }) => (!t.tab && !onOpen ? off : undefined);
  const ledgerRow: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 8, alignItems: 'center', padding: '2px 0' };
  const infoRow: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.1fr)', gap: 8, padding: '2px 0' };
  return (
    <div className="home-split" style={{ marginTop: 12 }}>
      <div className="side-panel">
        <div className="side-head">Company Tasks</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 8, padding: '10px 10px 6px' }}>
          {HOME_TILES.map(t => (
            <button key={t.label} className="tile" style={{ minHeight: 66, padding: '8px 4px', gap: 2 }} disabled={!!offTitle(t)} title={offTitle(t)} onClick={go(t)}>
              <span className="tile-icon" aria-hidden="true" style={{ fontSize: 18 }}>{t.icon}</span>
              <span className="tile-label" style={{ fontSize: 11, lineHeight: 1.2 }}>{t.label}</span>
            </button>
          ))}
        </div>
        <div style={{ padding: '4px 10px 12px' }}>
          {HOME_TASKS.map(g => (
            <div key={g.group ?? 'more'}>
              {g.group && <div style={{ fontWeight: 700, padding: '6px 2px 2px' }}>{g.group}</div>}
              {g.tasks.map((t, i) => (
                <button key={t.title} disabled={!!offTitle(t)} title={offTitle(t)} onClick={go(t)} style={{
                  display: 'flex', gap: 10, alignItems: 'flex-start', width: '100%', textAlign: 'left',
                  background: 'transparent', border: 0, borderTop: i === 0 ? '1px solid #e5e0cf' : '0',
                  padding: '7px 2px', cursor: offTitle(t) ? 'default' : 'pointer', color: 'inherit',
                }}>
                  <span aria-hidden="true" style={{ flex: 'none', width: 24, fontSize: 15, lineHeight: '18px', textAlign: 'center' }}>{t.icon}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 700, color: '#2c4632', textDecoration: 'underline', fontSize: 13 }}>{t.title}</span>
                    <span className="muted" style={{ display: 'block', lineHeight: 1.3 }}>{t.sub}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="home-side">
        <div className="side-panel">
          <div className="side-head">Recently Used Financial Stmts</div>
          <div style={{ padding: '6px 10px', fontSize: 12 }}>
            {FIN_STMTS.map(n => <div key={n} style={ledgerRow}><span>{n}</span><ReportLinks name={n} onOpen={onOpen} /></div>)}
            <button className="link" disabled={!onOpen} title={onOpen ? undefined : off} onClick={() => onOpen?.('View All Financial Statements')}>View All Financial Statements</button>
          </div>
        </div>
        <div className="side-panel">
          <div className="side-head">Company Reports</div>
          <div style={{ padding: '6px 10px', fontSize: 12 }}>
            {COMPANY_REPORTS.map(n => <div key={n} style={ledgerRow}><span>{n}</span><ReportLinks name={n} onOpen={onOpen} /></div>)}
            <button className="link" disabled={!onOpen} title={onOpen ? undefined : off} onClick={() => onOpen?.('View All Company Reports')}>View All Company Reports</button>
          </div>
        </div>
        <div className="side-panel">
          <div className="side-head">Revenue: Year to Date</div>
          <div style={{ padding: '8px 10px 10px' }}>
            <div style={{ position: 'relative', height: 104, margin: '4px 0 0 30px', borderLeft: '1px solid #666', borderBottom: '1px solid #666' }}>
              <span className="muted" style={{ position: 'absolute', left: -28, bottom: -6 }}>$0.00</span>
              <span className="muted" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center', padding: 4 }}>No posted activity</span>
            </div>
            <div className="muted" style={{ display: 'flex', justifyContent: 'space-between', margin: '2px 0 8px 30px', fontSize: 10 }}>
              {['Oct 31', 'Nov 30', 'Dec 31'].map(d => <span key={d}>{d}</span>)}
            </div>
            <table className="grid compact"><tbody>
              {REVENUE_ROWS.map(r => (
                <tr key={r.label}>
                  <td style={{ width: 12, padding: 0, border: 0 }}><span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, background: r.color, marginLeft: 4 }} /></td>
                  <td style={{ border: 0 }}>{r.label}</td>
                  <td className="num" style={{ border: 0 }}>$0.00</td>
                </tr>
              ))}
            </tbody></table>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              <button className="link" disabled={!onOpen} title={onOpen ? undefined : off} onClick={() => onOpen?.('View Income Statement')}>View Income Statement</button>
              <button className="link" disabled={!onOpen} title={onOpen ? undefined : off} onClick={() => onOpen?.('Set up a Budget')}>Set up a Budget</button>
            </div>
          </div>
        </div>
        <div className="side-panel">
          <div className="side-head">Company Information <button className="link" onClick={() => onTab('Company Information')}>🖉 Edit Company Information</button></div>
          <div style={{ padding: '8px 10px 10px', fontSize: 12 }}>
            {[
              ['State Employer ID:', company.details?.stateId || (saved ? 'Not set' : '00-0000000 (synthetic)')],
              ['Fed Employer ID:', company.details?.fedId || (saved ? 'Not set' : '00-0000000 (synthetic)')],
              ['State Unemployment ID:', company.details?.stateUnempId || (saved ? 'Not set' : '000000-0 (synthetic)')],
              ['Form of Business:', company.details?.formOfBusiness || (saved ? 'Not set' : 'Corporation')],
              ['Posting Method:', company.posting],
              // Payroll service and direct deposit are placeholders. In a saved company
              // they would claim a state the company never chose, so the rows are hidden.
              ...(saved ? [] : [['Direct Deposit:', 'Inactive'], ['Fig Tree Payroll Service:', 'Inactive']]),
              ['Accounting Method:', company.method],
              ['Audit Trail:', AUDIT_TRAIL_STATUS],
            ].map(([k, v]) => (
              <div key={k} style={infoRow}><span style={{ textAlign: 'right' }}>{k}</span><span className="muted" style={{ color: '#333', overflowWrap: 'anywhere' }}>{v}</span></div>
            ))}
            <p className="muted" style={{ margin: '8px 0 0' }}>{saved ? 'Identifiers and form of business are the ones saved with this company; “Not set” means the form has not been filled in.' : 'Synthetic identifiers. Fig Tree shows the real company here; placeholders show until the form is saved.'} Current period: {current.n} ({fmtDate(current.start)}–{fmtDate(current.end)}).</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function useCompanySession(entries: JEntry[]): CompanySession & { updateCompany: (c: DemoCompany) => void; periodsApi: { list: Period[]; setCurrent: (n: number) => void; setStatus: (n: number, s: string) => void; toggle: (n: number) => void; confirm: () => void; closeYear: () => void }; usersApi: { list: DemoUser[]; setRole: (id: string, r: DemoRole) => void } } {
  const [company, setCompany] = useState<DemoCompany>({ ...COMPANY_INFO });
  const [periods, setPeriods] = useState<Period[]>(() => PERIODS.map(p => ({ ...p })));
  const [users, setUsers] = useState<DemoUser[]>(DEMO_USERS);
  // The shared period list is what the shell, journal and reports read, so every
  // change here is made on it and the local list is only the rendered copy.
  const sync = () => { setPeriods(PERIODS.map(p => ({ ...p }))); notifyRecordsChanged(); };
  return {
    company, periods, users,
    updateCompany: setCompany,
    periodsApi: {
      list: periods,
      setCurrent: n => { setCurrentPeriod(n); sync(); },
      setStatus: (n, s) => { if (s === 'Current') setCurrentPeriod(n); else setPeriodClosed(n, s === 'Closed'); sync(); },
      toggle: n => {
        const p = PERIODS.find(x => x.n === n);
        if (!p || p.status === 'Current') return;
        setPeriodClosed(n, p.status !== 'Closed');
        sync();
      },
      confirm: () => { confirmFiscalYear(); sync(); },
      closeYear: () => { closeFiscalYear(); sync(); },
    },
    usersApi: { list: users, setRole: (id, r) => setUsers(us => us.map(u => (u.id === id ? { ...u, role: r } : u))) },
  };
}

export function CompanyWorkspace({ session, entries, onOpenReport, initialTab, savedId, binding, onInfoSaved, memberships, tenantId, currentEmail, onAccessLost, saveStatus, editsPending = false, onRefresh }: {
  onOpenReport?: (name: string) => void; initialTab?: string; entries?: JEntry[];
  // The saved company the workspace is editing, when this company came from the server.
  savedId?: string | null; binding?: string; onInfoSaved?: (info: CompanyInfo) => void;
  saveStatus?: SaveStatus; editsPending?: boolean;
  // Flushes a pending save, then reloads the saved company. Resolves with the reason when refused.
  onRefresh?: () => Promise<{ ok: boolean; message: string }>;
  memberships?: { tenant: string; role: string }[];
  // The workspace that owns this saved company, so the Users screen reads its members.
  tenantId?: string; currentEmail?: string; onAccessLost?: (message: string) => void;
  session?: CompanySession & { updateCompany: (c: DemoCompany) => void; periodsApi: { list: Period[]; setCurrent: (n: number) => void; setStatus: (n: number, s: string) => void; toggle: (n: number) => void; confirm: () => void; closeYear: () => void }; usersApi: { list: DemoUser[]; setRole: (id: string, r: DemoRole) => void } };
}) {
  // Menu entries can open a specific Company view (Maintain ▸ Company Information, Tasks ▸ System).
  const [tab, setTab] = useState<CompanyView | null>((initialTab as CompanyView) ?? null);
  const [hidden, setHidden] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState('');
  const refresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true); setRefreshNote('');
    try {
      const out = await onRefresh();
      setRefreshNote(out.message);
    } catch (err) {
      setRefreshNote(`Could not refresh: ${err instanceof Error ? err.message : 'unknown error'}. Nothing on screen changed.`);
    } finally { setRefreshing(false); }
  };
  const fallback = useCompanySession(entries ?? []);
  const s = session ?? fallback;
  const es = entries ?? [];
  const current = s.periods.find(p => p.status === 'Current') ?? s.periods[s.periods.length - 1];
  return (
    <div>
      <div className="watabs" role="tablist" aria-label="Company views">
        <button role="tab" aria-selected={tab === null} className={tab === null ? 'watab active' : 'watab'} onClick={() => setTab(null)}>Company</button>
        <button role="tab" aria-selected={tab === 'Company Management'} className={tab === 'Company Management' ? 'watab active' : 'watab'} onClick={() => setTab('Company Management')}>Company Management</button>
      </div>
      <div className="modbanner">
        <button className="btn sm" onClick={() => setHidden(h => !h)}>{hidden ? 'Show' : 'Hide'}</button>
        <button className="modbanner-btn" disabled={!savedId || !onRefresh || refreshing} onClick={() => void refresh()}
          style={{ background: 'none', border: 0, font: 'inherit', padding: 0, cursor: savedId && onRefresh ? 'pointer' : 'default' }}
          title={savedId
            ? 'Refresh: save any pending changes, then reload this company from the server.'
            : 'Refresh is available in a saved company. The sample company lives in this browser tab, so there is no saved copy to reload.'}>{refreshing ? 'Refreshing…' : '← Refresh'}</button>
        <span>System Date: {systemDate()}</span>
        <span>Period {current.n} — {fmtDate(current.start)}–{fmtDate(current.end)}</span>
        <span className="muted">{savedId ? 'ⓘ Company Information is saved with your company; other setup screens are temporary.' : 'ⓘ Sample company changes are not saved.'}</span>
        {refreshNote && <span role="status" className="muted">{refreshNote}</span>}
      </div>
      {tab === null ? (
        <>
          {!hidden && <CompanyHome company={s.company} current={current} onTab={setTab} onOpen={onOpenReport} saved={!!savedId} />}
          {hidden && <div className="tabs" role="tablist" aria-label="Company tasks">
            {TASKS.map(t => <button key={t.tab} role="tab" aria-selected={false} className="tab" onClick={() => setTab(t.tab)}>{t.tab}</button>)}
          </div>}
          <p className="muted">Company tasks, statements and company information.</p>
        </>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Company tasks">
            {TASKS.map(t => <button key={t.tab} role="tab" aria-selected={t.tab === tab} className={t.tab === tab ? 'tab active' : 'tab'} onClick={() => setTab(t.tab)}>{t.tab}</button>)}
          </div>
          <div className="rtoolbar">
            <button className="btn sm" onClick={() => setTab(null)}>‹ Company Tasks</button>
            <strong>{tab}</strong>
            <span className="spacer" />
          </div>
          <p className="muted">{tab === 'Company Management' ? 'Company setup screens; open one below.' : TASK_INTRO[tab]}</p>
          {tab === 'Company Management' && <CompanyManagement onTab={setTab} />}
          {tab === 'Company Information' && <CompanyGeneral company={s.company} onSave={s.updateCompany} onClose={() => setTab(null)}
            savedId={savedId} binding={binding} onInfoSaved={onInfoSaved} />}
          {tab === 'Accounting Periods' && <CompanyPeriods api={s.periodsApi} />}
          {tab === 'Users & Roles' && <CompanyUsers api={s.usersApi} memberships={memberships} tenantId={tenantId} binding={binding} currentEmail={currentEmail} onAccessLost={onAccessLost} />}
          {tab === 'Back Up / Restore' && <BackupPane company={s.company} periods={s.periods} users={s.users} entries={es} savedId={savedId} binding={binding} saveStatus={saveStatus} editsPending={editsPending} />}
          {tab === 'History' && <HistoryPane savedId={savedId} binding={binding} />}
          {tab === 'Year-End Wizard' && <YearEndStub periods={s.periods} onCloseYear={s.periodsApi.closeYear} />}
          {tab === 'Purge Wizard' && <PurgeStub />}
        </>
      )}
    </div>
  );
}

/* ---------- Maintain Company Information (captures/p-52-maintain-company-information.png) ---------- */

const BIZ_FORMS = ['Corporation', 'S Corporation', 'Partnership', 'Limited Liability Company', 'Sole Proprietorship', 'Nonprofit'];
const POSTING_METHODS = ['Real-time', 'Batch'];
const PAYROLL_OPTIONS = ['Inactive', 'Active'];

const IN: React.CSSProperties = { padding: 6, border: '1px solid #b9c6b4', borderRadius: 4, font: 'inherit', fontWeight: 400, flex: '1 1 140px', minWidth: 0 };
const FORM_GRID: React.CSSProperties = { display: 'grid', gap: 6 };

// Capture fields Fig Tree stores but this preview's DemoCompany does not: panel-local, synthetic defaults.
type CompanyInfoForm = {
  name: string; address: string; city: string; st: string; zip: string; country: string;
  phone: string; fax: string; stateId: string; stateUnempId: string;
  website: string; email: string; fedId: string; form: string;
  posting: string; method: string; directDeposit: string; managedPayroll: string;
};

function companyForm(c: DemoCompany): CompanyInfoForm {
  // Saved details win. A seeded company imports the name and chart only, so fields
  // it did not bring stay blank instead of carrying synthetic stand-ins that look
  // imported.
  const s = SEEDED;
  const d = c.details;
  const val = (v: string | undefined, fallback: string) => v ?? (s ? '' : fallback);
  return {
    name: c.name, address: c.address, phone: c.phone,
    city: val(d?.city, ''), st: val(d?.st, ''), zip: val(d?.zip, ''),
    country: val(d?.country, 'United States'),
    fax: val(d?.fax, '(555) 000-0001'), stateId: val(d?.stateId, '00-0000000'), stateUnempId: val(d?.stateUnempId, '000000-0'),
    website: val(d?.website, ''), email: val(d?.email, ''),
    fedId: val(d?.fedId, '00-0000000'), form: d?.formOfBusiness || 'Corporation',
    posting: /real/i.test(c.posting) ? 'Real-time' : 'Batch',
    method: c.method === 'Cash' ? 'Cash' : 'Accrual',
    directDeposit: 'Inactive', managedPayroll: 'Inactive',
  };
}

function CField({ label, nowrap, children }: { label: string; nowrap?: boolean; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="ph-field" style={{ display: 'grid', gridTemplateColumns: '172px 1fr', alignItems: 'center', columnGap: 8 }}>
      <span style={{ textAlign: 'right', fontSize: 13, fontWeight: 600 }}>{label}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: nowrap ? 'nowrap' : 'wrap', minWidth: 0 }}>{children}</span>
    </div>
  );
}

export function CompanyGeneral({ company, onSave, onClose, savedId, binding, onInfoSaved }: {
  company: DemoCompany; onSave: (c: DemoCompany) => void; onClose?: () => void;
  savedId?: string | null; binding?: string; onInfoSaved?: (info: CompanyInfo) => void;
  memberships?: { tenant: string; role: string }[];
}) {
  const start = companyForm(company);
  const [form, setForm] = useState<CompanyInfoForm>(start);
  const [base, setBase] = useState<CompanyInfoForm>(start);
  const [errs, setErrs] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = (Object.keys(form) as (keyof CompanyInfoForm)[]).some(k => form[k] !== base[k]);
  const set = (k: keyof CompanyInfoForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));
  function cancel() {
    setForm(base); setErrs([]); setSaved('Changes discarded. Nothing was saved.');
    // The reference closes the form on Cancel; only stay open when there is no parent to return to.
    onClose?.();
  }
  async function save() {
    const e: string[] = [];
    const name = form.name.trim();
    if (!name) e.push('Company name is required.');
    if ([...name].length > 120) e.push('Company name must be 120 characters or fewer.');
    if (!form.address.trim()) e.push('Address is required.');
    setErrs(e);
    if (e.length) return;
    const next = { ...form, name, address: form.address.trim(), phone: form.phone.trim() };
    const info: CompanyInfo = {
      name, address: next.address, phone: next.phone, city: form.city.trim(), st: form.st.trim(),
      zip: form.zip.trim(), country: form.country.trim(), fax: form.fax.trim(), website: form.website.trim(),
      email: form.email.trim(), fedId: form.fedId.trim(), stateId: form.stateId.trim(),
      stateUnempId: form.stateUnempId.trim(), formOfBusiness: form.form,
      // The accounting calendar is saved with Company Information; this form does not edit it.
      fiscalYearStart: company.fiscalYearStart, closedThrough: company.closedThrough,
    };
    const apply = () => {
      onSave({ ...company, name: next.name, address: next.address, phone: next.phone, details: info });
      onInfoSaved?.(info);
      setForm(next); setBase(next);
    };
    // No saved company behind this form: be honest that the edit dies with the session.
    if (!savedId || !binding) {
      apply();
      setSaved('Sample company: changes are not saved. Sign in, open a saved company, then save again to keep them.');
      return;
    }
    setBusy(true); setSaved('');
    try {
      const summary = await updateCompany(binding, savedId, { company: next.name, companyInfo: info });
      apply();
      setSaved(`Saved to “${summary.name}”. The name and details now show throughout the workspace and in the saved companies list.`);
    } catch (err) {
      // Nothing was written: keep the edits in the form so the operator can retry.
      setErrs([err instanceof Error ? err.message : 'The company details could not be saved. Nothing was changed.']);
    } finally { setBusy(false); }
  }
  const wide = { gridColumn: '1 / -1' };
  return (
    <div className="entry-card" style={{ maxWidth: 1000, padding: 0, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(135deg, #21402c 0%, #193222 100%)', color: '#fff', padding: '10px 16px' }}>
        <h2 className="h2" style={{ margin: 0, fontSize: 15, color: '#fff', flex: 1 }}>Maintain Company Information</h2>
        <button className="btn sm" onClick={onClose} disabled={!onClose} aria-label="Close Company Information"
          title={onClose ? 'Close this dialog' : 'This screen sits in the Company work area; close it from the task tabs above.'}>✕</button>
      </div>
      <div style={{ padding: '16px 20px' }}>
      <div className="row-end" style={{ justifyContent: 'flex-start' }}>
        <button className="btn" onClick={cancel} disabled={busy || (!dirty && !onClose)}
          title={!dirty && !onClose ? 'Cancel: nothing has changed and this screen has no parent to close back to' : 'Cancel: discard edits and close this form'}>Cancel</button>
        <button className="btn primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'OK'}</button>
        <button className="btn" onClick={() => openHelp('company-info')} title="Help: how this window works">Help</button>
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {saved && <p className={savedId ? 'ok' : 'muted'} role="status">{saved}</p>}
      <div style={FORM_GRID}>
        <CField label="Company Name"><input id="company-info-name" name="company-name" aria-label="Company Name" style={IN} value={form.name} onChange={set('name')} autoFocus /></CField>
        <CField label="Address"><input id="company-info-address" name="company-address" aria-label="Address" style={IN} value={form.address} onChange={set('address')} /></CField>
        <CField label="City, ST Zip">
          <input id="company-info-city" name="company-city" style={IN} aria-label="City" value={form.city} onChange={set('city')} />
          <input id="company-info-st" name="company-state" style={{ ...IN, flex: '0 0 48px' }} aria-label="ST" value={form.st} maxLength={2} onChange={set('st')} />
          <input id="company-info-zip" name="company-zip" style={{ ...IN, flex: '0 0 84px' }} aria-label="Zip" value={form.zip} onChange={set('zip')} />
        </CField>
        <CField label="Country"><input id="company-info-country" name="company-country" aria-label="Country" style={{ ...IN, flex: '0 1 240px' }} value={form.country} onChange={set('country')} /></CField>
      </div>
      <div className="ph-stack" style={{ ...FORM_GRID, gridTemplateColumns: '1fr 1fr', marginTop: 10 }}>
        <CField label="Telephone"><input id="company-info-phone" name="company-phone" aria-label="Telephone" style={IN} value={form.phone} onChange={set('phone')} /></CField>
        <CField label="Web Site" nowrap>
          <input id="company-info-website" name="company-website" aria-label="Web Site" style={IN} value={form.website} onChange={set('website')} />
        </CField>
        <CField label="Fax"><input id="company-info-fax" name="company-fax" aria-label="Fax" style={IN} value={form.fax} onChange={set('fax')} /></CField>
        <CField label="E-mail">
          <input id="company-info-email" name="company-email" aria-label="E-mail" style={IN} value={form.email} onChange={set('email')} />
        </CField>
        <CField label="State Employer ID"><input id="company-info-state-id" name="company-state-id" aria-label="State Employer ID" style={IN} value={form.stateId} onChange={set('stateId')} /></CField>
        <CField label="Fed Employer ID"><input id="company-info-fed-id" name="company-fed-id" aria-label="Fed Employer ID" style={IN} value={form.fedId} onChange={set('fedId')} /></CField>
        <CField label="State Unemployment ID"><input id="company-info-state-unemp-id" name="company-state-unemp-id" aria-label="State Unemployment ID" style={IN} value={form.stateUnempId} onChange={set('stateUnempId')} /></CField>
        <CField label="Form of Business">
          <select id="company-info-form" name="company-form" aria-label="Form of Business" style={{ ...IN, flex: '0 0 200px' }} value={form.form} onChange={set('form')}>
            {BIZ_FORMS.map(f => <option key={f}>{f}</option>)}
          </select>
        </CField>
      </div>
      <div className="ph-stack" style={{ ...FORM_GRID, gridTemplateColumns: '1fr 1fr', marginTop: 10 }}>
        <CField label="Posting Method">
          <select id="company-info-posting" name="company-posting" aria-label="Posting Method" style={{ ...IN, flex: '0 0 170px' }} value={form.posting} disabled
            title="Posting method is fixed. Saving keeps the other details on this company.">
            {POSTING_METHODS.map(m => <option key={m}>{m}</option>)}
          </select>
        </CField>
        <CField label="Accounting Method">
          <span title="Fig Tree cannot change the accounting method after setup; it means setting the company up again."
            style={{ fontSize: 13 }}>{form.method === 'Cash' ? 'Cash' : 'Accrual'}</span>
        </CField>
        <div style={wide}>
          <CField label="Direct Deposit">
            <select id="company-info-direct-deposit" name="company-direct-deposit" aria-label="Direct Deposit" style={{ ...IN, flex: '0 0 170px' }} value={form.directDeposit} disabled
              title="Direct deposit is not available yet.">
              {PAYROLL_OPTIONS.map(o => <option key={o}>{o}</option>)}
            </select>
          </CField>
        </div>
        <div style={wide}>
          <CField label="Fig Tree Managed Payroll">
            <select id="company-info-managed-payroll" name="company-managed-payroll" aria-label="Fig Tree Managed Payroll" style={{ ...IN, flex: '0 0 170px' }} value={form.managedPayroll} disabled
              title="Payroll service is not available yet.">
              {PAYROLL_OPTIONS.map(o => <option key={o}>{o}</option>)}
            </select>
          </CField>
        </div>
      </div>
      <p className="muted">Fiscal year {company.fiscalYear} and the accounting method are fixed once the company exists. Saving updates this whole workspace; for a company saved to your account it is kept there too. Duplicate company names are allowed. {dirty ? 'Unsaved changes.' : 'No changes.'}</p>
      </div>
    </div>
  );
}

/* ---------- Change Accounting Period ---------- */

export function CompanyPeriods({ api }: { api: { list: Period[]; setCurrent: (n: number) => void; setStatus: (n: number, s: string) => void; toggle: (n: number) => void; confirm: () => void } }) {
  const [find, setFind] = useState('');
  const current = api.list.find(p => p.status === 'Current') ?? api.list[api.list.length - 1];
  const [pick, setPick] = useState(current.n);
  const shown = api.list.filter(p => !find || `${p.n} ${p.status}`.includes(find));
  const picked = api.list.find(p => p.n === pick);
  const closedCount = api.list.filter(p => p.status === 'Closed').length;
  const setup = fiscalSetup();
  return (
    <div className="entry-card">
      {!setup.confirmed && (
        <div className="alert" role="status">
          <p style={{ margin: '0 0 6px' }}><strong>Confirm your fiscal year.</strong> This company has no saved fiscal year, so its periods start at {fmtDate(setup.fiscalYearStart)} (from its earliest entry, or this year when it has none). No period is closed yet.</p>
          <button className="btn sm" onClick={api.confirm}>Use this fiscal year</button>
        </div>
      )}
      <p><strong>Change Accounting Period.</strong> Fiscal year starts {fmtDate(setup.fiscalYearStart)}. Current period: {current.n} ({fmtDate(current.start)}–{fmtDate(current.end)}). {closedCount > 0 ? `Periods ending on or before ${fmtDate(setup.closedThrough)} are Closed` : 'No period is Closed'}; only Open periods can be made current. Posting a transaction dated in a Closed period is refused. Closing or opening a period is saved with the company.</p>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('accounting-periods.csv', periodCsv(api.list))}>Export CSV</button>
      </div>
      <table className="grid">
        <thead><tr><th scope="col" className="num">Period</th><th scope="col">Beginning Date</th><th scope="col">Ending Date</th><th scope="col">Status</th><th scope="col">Action</th><th scope="col">Select</th></tr></thead>
        <tbody>
          {shown.map(p => (
            <tr key={p.n} className={p.status === 'Current' ? 'group-row' : undefined}>
              <td className="num">{p.n}</td><td>{fmtDate(p.start)}</td><td>{fmtDate(p.end)}</td>
              <td><span className={p.status === 'Current' ? 'badge ok-bg' : 'badge'}>{p.status}</span></td>
              <td>
                {p.status === 'Current' && <span className="muted">Current period cannot be closed</span>}
                {p.status !== 'Current' && <button className="btn sm" onClick={() => api.toggle(p.n)} aria-label={`${p.status === 'Closed' ? 'Open' : 'Close'} period ${p.n}`}>{p.status === 'Closed' ? 'Open period' : 'Close period'}</button>}
              </td>
              <td>
                <label className="vh" htmlFor={`pick-${p.n}`}>Select period {p.n}</label>
                <input id={`pick-${p.n}`} type="radio" name="period-pick" checked={pick === p.n} disabled={p.status === 'Closed'} onChange={() => setPick(p.n)} />
              </td>
            </tr>
          ))}
          {shown.length === 0 && <tr><td colSpan={6}>{api.list.length === 0 ? 'No periods in this session.' : 'No periods match. Clear the Find box.'}</td></tr>}
        </tbody>
      </table>
      <div className="row-end wrap">
        <span className="muted">{picked && picked.status === 'Closed' ? `Period ${pick} is Closed; reopen it before making it current.` : `Change the current period to ${pick}.`}</span>
        <span className="spacer" />
        <button className="btn primary" disabled={!picked || picked.status !== 'Open'} onClick={() => api.setCurrent(pick)}>OK</button>
      </div>
    </div>
  );
}

/* ---------- Set Up Company Users and Roles ---------- */

const ROLE_RIGHTS: Record<DemoRole, string> = {
  Admin: 'Full Access — setup, users and all entries',
  Accountant: 'Edit — entries and reports, no user setup',
  Viewer: 'View Only — reports and lists, no entries',
};

function WorkspaceMembers({ memberships, tenantId, binding, currentEmail, onAccessLost }: {
  memberships: { tenant: string; role: string }[];
  tenantId?: string; binding?: string; currentEmail?: string; onAccessLost?: (message: string) => void;
}) {
  const own = tenantId ? memberships.find(m => m.tenant === tenantId) : undefined;
  const isAdmin = own?.role === 'admin';
  const [data, setData] = useState<{ members: WorkspaceMember[]; invitations: WorkspaceInvitation[] } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [reload, setReload] = useState(0);
  const lost = () => onAccessLost?.('You no longer have access to this workspace. Open another company or ask a workspace admin to invite you back.');
  useEffect(() => {
    if (!tenantId || !binding || !isAdmin) return;
    let live = true;
    setError('');
    listMembers(tenantId, binding).then(
      rows => { if (live) setData(rows); },
      err => {
        if (!live) return;
        if (err instanceof AuthError && (err.status === 401 || err.status === 403)) { lost(); return; }
        setError(err instanceof Error ? err.message : 'The workspace members could not be loaded.');
      },
    );
    return () => { live = false; };
  }, [tenantId, binding, isAdmin, reload]);

  async function change(member: WorkspaceMember, role: 'admin' | 'member') {
    if (!tenantId || !binding || busy || member.role === role) return;
    setBusy(member.userId); setError(''); setNotice('');
    try {
      await setMemberRole(tenantId, member.userId, role, binding);
      setNotice(`${member.email} is now ${role}.`);
      setReload(n => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The role could not be changed.');
    } finally { setBusy(''); }
  }

  async function remove(member: WorkspaceMember) {
    if (!tenantId || !binding || busy) return;
    if (!window.confirm(`Remove ${member.email} from this workspace? They will lose access to its companies.`)) return;
    setBusy(member.userId); setError(''); setNotice('');
    try {
      await removeMember(tenantId, member.userId, binding);
      if (member.email.toLowerCase() === (currentEmail ?? '').toLowerCase()) {
        onAccessLost?.('You removed yourself from this workspace. You no longer have access to its companies.');
        return;
      }
      setNotice(`${member.email} was removed from this workspace.`);
      setReload(n => n + 1);
    } catch (err) {
      if (err instanceof AuthError && (err.status === 401 || err.status === 403 || err.status === 404)) { lost(); return; }
      setError(err instanceof Error ? err.message : 'That person could not be removed.');
    } finally { setBusy(''); }
  }

  async function revoke(invitation: WorkspaceInvitation) {
    if (!tenantId || !binding || busy) return;
    setBusy(invitation.id); setError(''); setNotice('');
    try {
      await revokeInvitation(tenantId, invitation.id, binding);
      setNotice(`The invitation for ${invitation.email} was revoked.`);
      setReload(n => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The invitation could not be revoked.');
    } finally { setBusy(''); }
  }

  if (!tenantId) return (
    <div className="entry-card">
      <p><strong>Workspace roles.</strong> Companies are shared by everyone in the workspace. Open a company saved to a workspace to see who else can work in it.</p>
    </div>
  );

  if (!isAdmin) return (
    <div className="entry-card">
      <p><strong>Workspace roles.</strong> Companies are shared by everyone in the workspace. Admins can invite, change roles, remove people and delete companies; members can open and edit.</p>
      <table className="grid">
        <thead><tr><th scope="col">Person</th><th scope="col">Role</th></tr></thead>
        <tbody><tr><td>{currentEmail || 'You'}</td><td>{own?.role ?? 'member'}</td></tr></tbody>
      </table>
      <p>Only admins can change roles or remove people.</p>
    </div>
  );

  return (
    <div className="entry-card">
      <p><strong>Workspace roles.</strong> Companies are shared by everyone in the workspace. Admins can invite, change roles, remove people and delete companies; members can open and edit.</p>
      {!binding && <p role="alert">The member list needs the signed-in workspace.</p>}
      {!data && !error && binding && <p className="muted">Loading workspace members…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {data && <>
        <table className="grid">
          <thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col"><span className="vh">Remove</span></th></tr></thead>
          <tbody>
            {data.members.map(m => (
              <tr key={m.userId}>
                <td>{m.email}{m.email.toLowerCase() === (currentEmail ?? '').toLowerCase() ? ' (you)' : ''}</td>
                <td>
                  <label className="vh" htmlFor={`member-role-${m.userId}`}>Role for {m.email}</label>
                  <select id={`member-role-${m.userId}`} name={`member-role-${m.userId}`} value={m.role}
                    disabled={!!busy} onChange={e => void change(m, e.target.value as 'admin' | 'member')}>
                    <option value="admin">admin</option><option value="member">member</option>
                  </select>
                </td>
                <td><button type="button" className="link" aria-label={`Remove ${m.email} from this workspace`} disabled={!!busy} onClick={() => void remove(m)}>Remove</button></td>
              </tr>
            ))}
            {data.members.length === 0 && <tr><td colSpan={3}>No active members in this workspace.</td></tr>}
          </tbody>
        </table>
        <h2 className="h2">Pending invitations</h2>
        {data.invitations.length === 0 ? <p className="muted">No pending invitations. Invite people from Settings.</p> :
          <ul>{data.invitations.map(i => (
            <li key={i.id}>{i.email} — {i.role} <button type="button" className="link" aria-label={`Revoke invitation for ${i.email}`} disabled={!!busy} onClick={() => void revoke(i)}>Revoke</button></li>
          ))}</ul>}
      </>}
    </div>
  );
}

export function CompanyUsers({ api, memberships, tenantId, binding, currentEmail, onAccessLost }: {
  api: { list: DemoUser[]; setRole: (id: string, r: DemoRole) => void };
  memberships?: { tenant: string; role: string }[];
  tenantId?: string; binding?: string; currentEmail?: string; onAccessLost?: (message: string) => void;
}) {
  const [find, setFind] = useState('');
  if (memberships !== undefined) return (
    <WorkspaceMembers memberships={memberships} tenantId={tenantId} binding={binding} currentEmail={currentEmail} onAccessLost={onAccessLost} />
  );
  const shown = api.list.filter(u => !find || `${u.id} ${u.name} ${u.role}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <div className="entry-card">
      <p><strong>Sample company users.</strong> This sample workspace has no signed-in account, so it keeps three illustrative users. Its Admin/Accountant/Viewer names are sample-only; a saved company uses the server's real admin/member roles.</p>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('user-list.csv', userCsv(api.list))}>Export CSV</button>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">User ID</th><th scope="col">User Name</th><th scope="col">Roles</th><th scope="col">Access Rights</th></tr></thead>
        <tbody>
          {shown.map(u => (
            <tr key={u.id}>
              <td>{u.id}</td><td>{u.name}</td>
              <td>
                <label className="vh" htmlFor={`urole-${u.id}`}>Role for {u.id}</label>
                <select id={`urole-${u.id}`} value={u.role} onChange={e => api.setRole(u.id, e.target.value as DemoRole)}>
                  {USER_ROLES.map(r => <option key={r}>{r}</option>)}
                </select>
              </td>
              <td className="muted">{ROLE_RIGHTS[u.role]}</td>
            </tr>
          ))}
          {shown.length === 0 && <tr><td colSpan={4}>{api.list.length === 0 ? 'No users in this session.' : 'No users match. Clear the Find box.'}</td></tr>}
        </tbody>
      </table>
      <h2 className="h2">Sample roles</h2>
      <table className="grid">
        <thead><tr><th scope="col">Role</th><th scope="col">Access level</th><th scope="col">Notes</th></tr></thead>
        <tbody>
          {USER_ROLES.map(r => (
            <tr key={r}><td>{r}</td><td>{ROLE_RIGHTS[r].split(' — ')[0]}</td><td className="muted">{ROLE_RIGHTS[r].split(' — ')[1]}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="muted">These sample role changes stay on this screen only. The real server has admin and member only.</p>
    </div>
  );
}

/* ---------- Back Up / Restore Company Data ---------- */

export function BackupPane({ company, periods, users, entries, savedId, binding, saveStatus, editsPending = false }: { company: DemoCompany; periods: Period[]; users: DemoUser[]; entries: JEntry[]; savedId?: string | null; binding?: string; saveStatus?: SaveStatus; editsPending?: boolean }) {
  const [ok, setOk] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const readiness = backupReadiness(editsPending, saveStatus);
  function backup() {
    setOk('');
    const snap = buildDemoBackup(company, periods, users, []);
    download('figtree-demo-backup.json', JSON.stringify(snap, null, 2));
    setOk('Demo snapshot downloaded to your browser. Labelled demo-only; it is not a .ptb backup and cannot be restored into Fig Tree.');
  }
  async function downloadSaved() {
    if (!savedId || !binding || !readiness.ready) return;
    setOk(''); setErr(''); setBusy(true);
    try {
      const file = await exportCompany(binding, savedId);
      download(companyFileName(company.name, new Date(file.exportedAt)), JSON.stringify(file, null, 2));
      setOk('Company file downloaded. File ▸ Restore opens it as a new company and never overwrites this one.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The company file could not be downloaded.');
    } finally { setBusy(false); }
  }
  if (savedId) return (
    <div>
      {ok && <p className="ok" role="status">{ok}</p>}
      {err && <p role="alert">{err}</p>}
      {!readiness.ready && <p role="status">{readiness.reason}</p>}
      <div className="entry-card">
        <h2 className="h2">Back Up Company Data</h2>
        <p>Download a company file, then open it with File ▸ Restore. Restore always creates a new company, so this saved company is never overwritten.</p>
        <div className="form">
          <label className="fld"><span>File name</span><input id="backup-file-name" name="backupFileName" value={companyFileName(company.name)} readOnly /></label>
          <label className="fld"><span>Save in</span><input id="backup-save-in" name="backupSaveIn" value="Browser downloads" readOnly /></label>
          <label className="fld"><span>Include</span><input id="backup-include" name="backupInclude" value="Company information, records, journal entries" readOnly /></label>
        </div>
        <div className="row-end">
          <span className="spacer" />
          <button className="btn primary" onClick={() => void downloadSaved()} disabled={busy || !binding || !readiness.ready}>{busy ? 'Downloading…' : 'Download company file'}</button>
        </div>
      </div>
    </div>
  );
  return (
    <div>
      {ok && <p className="ok" role="status">{ok}</p>}
      {err && <p role="alert">{err}</p>}
      <div className="entry-card">
        <h2 className="h2">Back Up Company Data</h2>
        <p>Fig Tree writes a <code>.ptb</code> backup and can include customized forms. Back Up writes a labelled demo JSON snapshot instead.</p>
        <div className="form">
          <label className="fld"><span>File name</span><input id="demo-backup-file-name" name="demoBackupFileName" value="figtree-demo-backup.json" readOnly /></label>
          <label className="fld"><span>Save in</span><input id="demo-backup-save-in" name="demoBackupSaveIn" value="Browser downloads" readOnly /></label>
          <label className="fld"><span>Include</span><input id="demo-backup-include" name="demoBackupInclude" value="Company information, periods, users" readOnly /></label>
        </div>
        <p className="muted">Journal entries are not included ({entries.length} on hand). Nothing is written to disk outside your browser download.</p>
        <div className="row-end">
          <span className="spacer" /><button className="btn" onClick={() => setOk('')}>Cancel</button>
          <button className="btn primary" onClick={backup}>Back Up</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Company History (card 275) ---------- */

type CompanyChange = {
  id: number; at: string; userId: string; action: string; section: string;
  ref?: string; before?: unknown; after?: unknown; truncated?: boolean;
};

const CHANGE_LABELS: Record<string, string> = {
  create: 'Added', update: 'Changed', delete: 'Removed', merge: 'Imported', restore: 'Restored',
};

function changeValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

// Pure row renderer so the history pane can be checked without a server.
export function HistoryList({ rows }: { rows: CompanyChange[] }) {
  if (rows.length === 0) return <p className="muted">No changes recorded for this company.</p>;
  return (
    <table className="grid compact">
      <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What changed</th><th scope="col">Entry</th><th scope="col">Before / After</th></tr></thead>
      <tbody>
        {rows.map(row => (
          <tr key={row.id}>
            <td style={{ whiteSpace: 'nowrap' }}>{row.at ? new Date(row.at).toLocaleString() : ''}</td>
            <td style={{ overflowWrap: 'anywhere' }}>{row.userId}</td>
            <td>{CHANGE_LABELS[row.action] ?? row.action} {row.section}{row.truncated ? ' (truncated)' : ''}</td>
            <td>{row.ref || ''}</td>
            <td>
              {row.before !== undefined && row.before !== null && (
                <details><summary>Before</summary><pre style={{ margin: 0, maxHeight: 220, overflow: 'auto' }}>{changeValue(row.before)}</pre></details>
              )}
              {row.after !== undefined && row.after !== null && (
                <details><summary>After</summary><pre style={{ margin: 0, maxHeight: 220, overflow: 'auto' }}>{changeValue(row.after)}</pre></details>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function HistoryPane({ savedId, binding }: { savedId?: string | null; binding?: string }) {
  const [rows, setRows] = useState<CompanyChange[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);

  async function load(before?: number) {
    if (!savedId || !binding) return;
    setLoading(true); setErr('');
    try {
      const page = await apiGet<{ changes?: CompanyChange[] }>(
        `/companies/${encodeURIComponent(savedId)}/changes?limit=50${before ? `&before=${before}` : ''}`, binding,
      );
      const next = Array.isArray(page?.changes) ? page.changes : [];
      setRows(current => (before ? [...current, ...next] : next));
      setDone(next.length < 50);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The change history could not be read.');
    } finally { setLoading(false); }
  }

  useEffect(() => { setRows([]); setDone(false); void load(); }, [savedId, binding]);

  if (!savedId) return <p className="muted">Open a saved company to see its change history. Sample companies keep no history.</p>;
  return (
    <div className="entry-card">
      <h2 className="h2">Change History</h2>
      {err && <p role="alert">{err}</p>}
      {loading && rows.length === 0 && <p className="muted">Reading change history…</p>}
      <HistoryList rows={rows} />
      {!done && rows.length > 0 && (
        <div className="row-end">
          <span className="spacer" />
          <button className="btn sm" disabled={loading} onClick={() => void load(rows[rows.length - 1]?.id)}>Load older changes</button>
        </div>
      )}
    </div>
  );
}

/* ---------- wizards (Year-End, Purge) ---------- */

function Wizard({ title, intro, steps }: { title: string; intro: string; steps: { label: string; body: React.ReactNode }[] }) {
  const [step, setStep] = useState(0);
  const last = step === steps.length - 1;
  return (
    <div className="entry-card">
      <h2 className="h2">{title}</h2>
      <p><strong>{intro}</strong> These steps run against live company books; this screen outlines the workflow.</p>
      <ol className="muted">{steps.map((s, i) => <li key={s.label}>{i === step ? <strong>{s.label}</strong> : s.label}</li>)}</ol>
      <div>{steps[step].body}</div>
      <div className="row-end wrap">
        <span className="muted">Step {step + 1} of {steps.length}</span>
        <span className="spacer" />
        <button className="btn" disabled={step === 0} onClick={() => setStep(s => s - 1)}>Back</button>
        <button className="btn" onClick={() => setStep(0)}>Cancel</button>
        {last
          ? <button className="btn primary" disabled title="Not available">Finish</button>
          : <button className="btn primary" onClick={() => setStep(s => s + 1)}>Next</button>}
      </div>
    </div>
  );
}

/* ---------- Year-End Wizard (captures/p-60-year-end-wizard-welcome.png) ---------- */

const YEW: Record<string, React.CSSProperties> = {
  win: { border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  close: { marginLeft: 'auto', border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, padding: 0, cursor: 'pointer' },
  body: { display: 'flex', gap: 14, padding: 14 },
  pic: { flex: '0 0 120px', alignSelf: 'flex-start', height: 160, border: '1px solid #8a97a8', background: 'repeating-linear-gradient(45deg,#e8dfba 0 8px,#f4f1e6 8px 16px)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#7a6a3a', textAlign: 'center', padding: 6 },
  foot: { display: 'flex', gap: 8, justifyContent: 'flex-end', padding: '0 14px 14px' },
};

function openYears(): string[] {
  return openFiscalYears();
}

export function YearEndStub({ periods = PERIODS, onCloseYear }: { periods?: Period[]; onCloseYear?: () => void } = {}) {
  const [page, setPage] = useState(0);
  const [closed, setClosed] = useState(false);
  const [done, setDone] = useState('');
  const years = openYears();
  const current = periods.find(p => p.status === 'Current') ?? periods[periods.length - 1];
  if (closed) return <p className="muted">Year-End Wizard closed. {done || 'Nothing was changed.'}</p>;
  if (page === 1) return (
    <section style={YEW.win} aria-label="Year-End Wizard - Close the Year">
      <div style={YEW.title}><span>Year-End Wizard - Close the Year</span>
        <button type="button" style={YEW.close} aria-label="Close" onClick={() => setClosed(true)}>✕</button></div>
      <div style={{ padding: 14 }}>
        {done ? <p className="ok" role="status">{done}</p> : (
          <>
            <p><strong>Close the fiscal year ending {fmtDate(fiscalYearWindow().end)}?</strong></p>
            <p className="muted">This locks every period up to the year end. Posting a transaction dated in a Closed period is refused, and the next fiscal year opens as the current period. Back up the company and print the year-end reports first; balances stay in the accounts and carry into the new year.</p>
            <p className="muted">Current period: {current.n} ({fmtDate(current.start)}–{fmtDate(current.end)}).</p>
          </>
        )}
      </div>
      <div style={YEW.foot}>
        <button className="btn" onClick={() => setPage(0)}>Back</button>
        {done
          ? <button className="btn primary" onClick={() => setClosed(true)}>Finish</button>
          : <button className="btn primary" onClick={() => { onCloseYear?.(); setDone(`Fiscal year closed through ${fmtDate(fiscalSetup().closedThrough)}. The current period moved into the next year.`); }}>Close the year</button>}
        <button className="btn" onClick={() => setClosed(true)}>Cancel</button>
        <button className="btn" onClick={() => openHelp('year-end')} title="Help: how this window works">Help</button>
      </div>
    </section>
  );
  return (
    <section style={YEW.win} aria-label="Year-End Wizard - Welcome">
      <div style={YEW.title}><span>Year-End Wizard - Welcome</span>
        <button type="button" style={YEW.close} aria-label="Close" onClick={() => setClosed(true)}>✕</button></div>
      <div style={YEW.body}>
        <div style={YEW.pic} aria-hidden="true">YEAR<br />END</div>
        <div>
          <h3 style={{ margin: '0 0 6px' }}>Welcome to the Fig Tree Year-End Wizard</h3>
          <p style={{ margin: '0 0 6px' }}>Fig Tree allows you to enter and maintain data in two open payroll tax years and two open fiscal years. The term "payroll tax year" refers to the calendar year in which company payroll taxes are collected and paid, and vendor 1099 taxes are printed. The term "fiscal year" refers to the annual time frame in which general ledger transactions are entered.</p>
          <p style={{ margin: '0 0 8px' }}>This Year-End Wizard will assist you in closing the first of two open years (payroll or fiscal or both).</p>
          <h4 style={{ margin: '0 0 4px' }}>Important</h4>
          <p style={{ margin: '0 0 8px' }}>To ensure that you have prepared for a year-end close, please refer to the Fig Tree Year-End Guide.</p>
          <h4 style={{ margin: '0 0 4px' }}>Current Open Years</h4>
          <div style={{ display: 'flex', gap: 18 }}>
            {['Fiscal Years:', 'Payroll Tax Years:'].map(label => (
              <div key={label}>
                <div style={{ fontWeight: 700 }}>{label}</div>
                {years.map(y => <div key={y} style={{ border: '1px solid #b9c6b4', background: '#fff', padding: '2px 4px', marginTop: 2, whiteSpace: 'nowrap' }}>{y}</div>)}
              </div>
            ))}
          </div>
          <p style={{ margin: '10px 0 2px' }}>Click Next to continue.</p>
          <p style={{ margin: 0 }}>Click Help for more information on any window.</p>
        </div>
      </div>
      <div style={YEW.foot}>
        <button className="btn" disabled title="Welcome page: there is no previous page">Back</button>
        <button className="btn primary" onClick={() => setPage(1)}>Next</button>
        <button className="btn" onClick={() => setClosed(true)}>Cancel</button>
        <button className="btn" onClick={() => openHelp('year-end')} title="Help: how this window works">Help</button>
      </div>
    </section>
  );
}

export function PurgeStub() {
  return (
    <Wizard title="Purge Wizard" intro="Fig Tree purges old transactions and inactive records; open periods, the current period and unposted entries are never purged." steps={[
      { label: 'Introduction', body: <p className="muted">Fig Tree recommends a current backup and warns that a purge cannot be undone. Nothing is deleted.</p> },
      { label: 'Back Up Company Data', body: <p className="muted">Fig Tree runs a backup before purging. Nothing is backed up or purged here.</p> },
      { label: 'Old Transactions', body: <p className="muted">Criteria pick closed periods on or before a cutoff date, per area — receivables, payables, payroll, inventory, jobs, tickets, general journals. All controls stay disabled.</p> },
      { label: 'Inactive Maintenance Records', body: <p className="muted">Fig Tree can remove inactive customers, vendors, employees, items, jobs and accounts. Not.</p> },
      { label: 'Account Reconciliation', body: <p className="muted">Fig Tree offers to clear reconciled bank transactions. Not.</p> },
      { label: 'Summary of Options', body: <p className="muted">Fig Tree lists what will be purged and writes a purge log. Nothing is deleted here; the Purge button is disabled.</p> },
    ]} />
  );
}
