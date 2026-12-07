import { useState } from 'react';
import {
  COMPANY_INFO, DEMO_USERS, PERIODS, SEEDED, USER_ROLES, buildDemoBackup, download, fmtDate, parseDemoBackup, periodCsv, userCsv,
} from '../demo';
import type { DemoBackup, DemoCompany, DemoRole, DemoUser, JEntry, Period } from '../demo';
import { updateCompany } from '../company';
import type { CompanyInfo } from '../company';


import { CompanySession } from './ar';
import { FindBox } from '../ui/common';

/* ---------- Company module (cw2 shell: work-area tabs, module banner, task map) ---------- */

const TASKS = [
  { tab: 'Company Information', sub: 'Name, address, methods' },
  { tab: 'Accounting Periods', sub: 'Current period, open and close' },
  { tab: 'Users & Roles', sub: 'Company users and their roles' },
  { tab: 'Back Up / Restore', sub: 'Demo JSON snapshot — not a .ptb file' },
  { tab: 'Year-End Wizard', sub: 'Close the fiscal year (not available)' },
  { tab: 'Purge Wizard', sub: 'Remove old data (not available)' },
] as const;

type TaskTab = (typeof TASKS)[number]['tab'];
type CompanyView = TaskTab | 'Company Management';

const TASK_INTRO: Record<TaskTab, string> = {
  'Company Information': 'Fig Tree keeps this on Maintain ▸ Company Information. Accounting method and fiscal year are fixed; posting method is changeable in Fig Tree.',
  'Accounting Periods': 'Fig Tree opens this from Tasks ▸ System ▸ Change Accounting Period. At most two fiscal years stay open at once.',
  'Users & Roles': 'Fig Tree opens this from Maintain ▸ Users ▸ Set Up Security. Users get roles; roles carry access levels.',
  'Back Up / Restore': 'Fig Tree uses File ▸ Back Up and File ▸ Restore with .ptb files. This preview only writes and reads a labelled demo JSON snapshot.',
  'Year-End Wizard': 'Fig Tree runs the Year-End Wizard from Tasks ▸ System. Close the fiscal year, then open the next one.',
  'Purge Wizard': 'Fig Tree runs the Purge Wizard from Tasks ▸ System. It removes old transactions and inactive records, and never the current period.',
};

/* Reference: captures/p-15-company-home.png — Company module home. Left task list mirrors
   Company Tasks; right column mirrors Recently Used Financial Stmts, Company Reports,
   Revenue: Year to Date and Company Information. Values are synthetic. */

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
      { title: 'Restore a backup', sub: 'Replace data from a snapshot', icon: '↩', tab: 'Back Up / Restore' },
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
      <p className="muted">The company setup screens this preview keeps. Company Information saves to the company on your account; the other screens change this session only.</p>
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

function CompanyHome({ company, current, onTab, onOpen }: {
  company: DemoCompany; current: Period; onTab: (t: TaskTab) => void; onOpen?: (name: string) => void;
}) {
  const off = 'Report output is not modelled in this preview; shown for placement only.';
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
              ['State Employer ID:', company.details?.stateId || '00-0000000 (synthetic)'],
              ['Fed Employer ID:', company.details?.fedId || '00-0000000 (synthetic)'],
              ['State Unemployment ID:', company.details?.stateUnempId || '000000-0 (synthetic)'],
              ['Form of Business:', company.details?.formOfBusiness || 'Corporation'],
              ['Posting Method:', company.posting],
              ['Direct Deposit:', 'Inactive'],
              ['Fig Tree Payroll Service:', 'Inactive'],
              ['Accounting Method:', company.method],
              ['Audit Trail:', 'On'],
            ].map(([k, v]) => (
              <div key={k} style={infoRow}><span style={{ textAlign: 'right' }}>{k}</span><span className="muted" style={{ color: '#333', overflowWrap: 'anywhere' }}>{v}</span></div>
            ))}
            <p className="muted" style={{ margin: '8px 0 0' }}>{company.details ? 'Identifiers and form of business are the ones saved with this company.' : 'Synthetic identifiers. Fig Tree shows the real company here; this preview shows placeholders until the form is saved.'} Current period: {current.n} ({fmtDate(current.start)}–{fmtDate(current.end)}).</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function useCompanySession(entries: JEntry[]): CompanySession & { updateCompany: (c: DemoCompany) => void; applyBackup: (b: DemoBackup) => void; periodsApi: { list: Period[]; setCurrent: (n: number) => void; setStatus: (n: number, s: string) => void; toggle: (n: number) => void }; usersApi: { list: DemoUser[]; setRole: (id: string, r: DemoRole) => void } } {
  const [company, setCompany] = useState<DemoCompany>({ ...COMPANY_INFO });
  const [periods, setPeriods] = useState<Period[]>(PERIODS);
  const [users, setUsers] = useState<DemoUser[]>(DEMO_USERS);
  return {
    company, periods, users,
    updateCompany: setCompany,
    applyBackup: b => { setCompany({ ...b.company }); setPeriods(b.periods.map(p => ({ ...p }))); setUsers(b.users.map(u => ({ ...u }))); },
    periodsApi: {
      list: periods,
      setCurrent: n => setPeriods(ps => ps.map(p => ({ ...p, status: p.n === n ? 'Current' : p.status === 'Current' ? 'Open' : p.status }))),
      setStatus: (n, s) => setPeriods(ps => ps.map(p => (p.n === n ? { ...p, status: s } : p.status === 'Current' && s === 'Current' ? { ...p, status: 'Open' } : p))),
      toggle: n => setPeriods(ps => ps.map(p => (p.n === n ? { ...p, status: p.status === 'Closed' ? 'Open' : p.status === 'Open' ? 'Closed' : p.status } : p))),
    },
    usersApi: { list: users, setRole: (id, r) => setUsers(us => us.map(u => (u.id === id ? { ...u, role: r } : u))) },
  };
}

export function CompanyWorkspace({ session, entries, onRestore, onOpenReport, initialTab, savedId, binding, onInfoSaved, memberships }: {
  onOpenReport?: (name: string) => void; initialTab?: string; entries?: JEntry[]; onRestore?: (b: DemoBackup) => void;
  // The saved company the workspace is editing, when this company came from the server.
  savedId?: string | null; binding?: string; onInfoSaved?: (info: CompanyInfo) => void;
  memberships?: { tenant: string; role: string }[];
  session?: CompanySession & { updateCompany: (c: DemoCompany) => void; periodsApi: { list: Period[]; setCurrent: (n: number) => void; setStatus: (n: number, s: string) => void; toggle: (n: number) => void }; usersApi: { list: DemoUser[]; setRole: (id: string, r: DemoRole) => void } };
}) {
  // Menu entries can open a specific Company view (Maintain ▸ Company Information, Tasks ▸ System).
  const [tab, setTab] = useState<CompanyView | null>((initialTab as CompanyView) ?? null);
  const [hidden, setHidden] = useState(false);
  const fallback = useCompanySession(entries ?? []);
  const s = session ?? fallback;
  const es = entries ?? [];
  const restore = onRestore ?? fallback.applyBackup;
  const current = s.periods.find(p => p.status === 'Current') ?? s.periods[s.periods.length - 1];
  return (
    <div>
      <div className="watabs" role="tablist" aria-label="Company views">
        <button role="tab" aria-selected={tab === null} className={tab === null ? 'watab active' : 'watab'} onClick={() => setTab(null)}>Company</button>
        <button role="tab" aria-selected={tab === 'Company Management'} className={tab === 'Company Management' ? 'watab active' : 'watab'} onClick={() => setTab('Company Management')}>Company Management</button>
      </div>
      <div className="modbanner">
        <button className="btn sm" onClick={() => setHidden(h => !h)}>{hidden ? 'Show' : 'Hide'}</button>
        <button className="modbanner-btn" disabled style={{ background: 'none', border: 0, font: 'inherit', padding: 0, cursor: 'default' }} title="Refresh is not wired in this preview: there is no server data to reload, every figure is synthetic.">← Refresh</button>
        <span>System Date: 12/05/26</span>
        <span>Period {current.n} — {fmtDate(current.start)}–{fmtDate(current.end)}</span>
        <span className="muted">{savedId ? 'ⓘ Company Information saves to this company; the other setup screens change this session only.' : 'ⓘ Sample company; every edit here is session-only.'}</span>
      </div>
      {tab === null ? (
        <>
          {!hidden && <CompanyHome company={s.company} current={current} onTab={setTab} onOpen={onOpenReport} />}
          {hidden && <div className="tabs" role="tablist" aria-label="Company tasks">
            {TASKS.map(t => <button key={t.tab} role="tab" aria-selected={false} className="tab" onClick={() => setTab(t.tab)}>{t.tab}</button>)}
          </div>}
          <p className="muted">Synthetic company home: task list, recent statements and company information mirror Fig Tree placement. Report output, updates and web sync are not modelled in this preview.</p>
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
          <p className="muted">{tab === 'Company Management' ? 'Company setup screens this preview keeps; open one below.' : TASK_INTRO[tab]}</p>
          {tab === 'Company Management' && <CompanyManagement onTab={setTab} />}
          {tab === 'Company Information' && <CompanyGeneral company={s.company} onSave={s.updateCompany} onClose={() => setTab(null)}
            savedId={savedId} binding={binding} onInfoSaved={onInfoSaved} />}
          {tab === 'Accounting Periods' && <CompanyPeriods api={s.periodsApi} />}
          {tab === 'Users & Roles' && <CompanyUsers api={s.usersApi} memberships={memberships} />}
          {tab === 'Back Up / Restore' && <BackupPane company={s.company} periods={s.periods} users={s.users} entries={es} onRestore={restore} />}
          {tab === 'Year-End Wizard' && <YearEndStub />}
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
    city: val(d?.city, 'Synthetic City'), st: val(d?.st, 'ST'), zip: val(d?.zip, '00000'),
    country: val(d?.country, 'United States'),
    fax: val(d?.fax, '(555) 000-0001'), stateId: val(d?.stateId, '00-0000000'), stateUnempId: val(d?.stateUnempId, '000000-0'),
    website: val(d?.website, 'https://example.invalid/synthetic'), email: val(d?.email, 'synthetic@example.invalid'),
    fedId: val(d?.fedId, '00-0000000'), form: d?.formOfBusiness || 'Corporation',
    posting: /real/i.test(c.posting) ? 'Real-time' : 'Batch',
    method: c.method === 'Cash' ? 'Cash' : 'Accrual',
    directDeposit: 'Inactive', managedPayroll: 'Inactive',
  };
}

function CField({ label, nowrap, children }: { label: string; nowrap?: boolean; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} style={{ display: 'grid', gridTemplateColumns: '172px 1fr', alignItems: 'center', columnGap: 8 }}>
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
    <div className="entry-card" style={{ maxWidth: 1000 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#2c4632', color: '#fff', borderRadius: 4, padding: '5px 6px' }}>
        <h2 className="h2" style={{ margin: 0, fontSize: 15, color: '#fff', flex: 1 }}>Maintain Company Information</h2>
        <button className="btn sm" onClick={onClose} disabled={!onClose} aria-label="Close Company Information"
          title={onClose ? 'Close this dialog' : 'This screen sits in the Company work area; close it from the task tabs above.'}>✕</button>
      </div>
      <div className="row-end" style={{ justifyContent: 'flex-start' }}>
        <button className="btn" onClick={cancel} disabled={busy || (!dirty && !onClose)}
          title={!dirty && !onClose ? 'Cancel: nothing has changed and this screen has no parent to close back to' : 'Cancel: discard edits and close this form'}>Cancel</button>
        <button className="btn primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'OK'}</button>
        <button className="btn" disabled title="Fig Tree Help topics are not included in this preview.">Help</button>
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {saved && <p className={savedId ? 'ok' : 'muted'} role="status">{saved}</p>}
      <div style={FORM_GRID}>
        <CField label="Company Name"><input style={IN} value={form.name} onChange={set('name')} autoFocus /></CField>
        <CField label="Address"><input style={IN} value={form.address} onChange={set('address')} /></CField>
        <CField label="City, ST Zip">
          <input style={IN} aria-label="City" value={form.city} onChange={set('city')} />
          <input style={{ ...IN, flex: '0 0 48px' }} aria-label="ST" value={form.st} maxLength={2} onChange={set('st')} />
          <input style={{ ...IN, flex: '0 0 84px' }} aria-label="Zip" value={form.zip} onChange={set('zip')} />
        </CField>
        <CField label="Country"><input style={{ ...IN, flex: '0 1 240px' }} value={form.country} onChange={set('country')} /></CField>
      </div>
      <div style={{ ...FORM_GRID, gridTemplateColumns: '1fr 1fr', marginTop: 10 }}>
        <CField label="Telephone"><input style={IN} value={form.phone} onChange={set('phone')} /></CField>
        <CField label="Web Site" nowrap>
          <input style={IN} value={form.website} onChange={set('website')} />
        </CField>
        <CField label="Fax"><input style={IN} value={form.fax} onChange={set('fax')} /></CField>
        <CField label="E-mail">
          <input style={IN} value={form.email} onChange={set('email')} />
        </CField>
        <CField label="State Employer ID"><input style={IN} value={form.stateId} onChange={set('stateId')} /></CField>
        <CField label="Fed Employer ID"><input style={IN} value={form.fedId} onChange={set('fedId')} /></CField>
        <CField label="State Unemployment ID"><input style={IN} value={form.stateUnempId} onChange={set('stateUnempId')} /></CField>
        <CField label="Form of Business">
          <select style={{ ...IN, flex: '0 0 200px' }} value={form.form} onChange={set('form')}>
            {BIZ_FORMS.map(f => <option key={f}>{f}</option>)}
          </select>
        </CField>
      </div>
      <div style={{ ...FORM_GRID, gridTemplateColumns: '1fr 1fr', marginTop: 10 }}>
        <CField label="Posting Method">
          <select style={{ ...IN, flex: '0 0 170px' }} value={form.posting} disabled
            title="Posting method is fixed in this preview. Saving keeps the other details on this company.">
            {POSTING_METHODS.map(m => <option key={m}>{m}</option>)}
          </select>
        </CField>
        <CField label="Accounting Method">
          <span title="Fig Tree cannot change the accounting method after setup; it means setting the company up again."
            style={{ fontSize: 13 }}>{form.method === 'Cash' ? 'Cash' : 'Accrual'}</span>
        </CField>
        <div style={wide}>
          <CField label="Direct Deposit">
            <select style={{ ...IN, flex: '0 0 170px' }} value={form.directDeposit} disabled
              title="Direct deposit is not modelled in this preview; shown for placement only.">
              {PAYROLL_OPTIONS.map(o => <option key={o}>{o}</option>)}
            </select>
          </CField>
        </div>
        <div style={wide}>
          <CField label="Fig Tree Managed Payroll">
            <select style={{ ...IN, flex: '0 0 170px' }} value={form.managedPayroll} disabled
              title="Payroll service is not modelled in this preview; shown for placement only.">
              {PAYROLL_OPTIONS.map(o => <option key={o}>{o}</option>)}
            </select>
          </CField>
        </div>
      </div>
      <p className="muted">Fiscal year {company.fiscalYear} and the accounting method are fixed once the company exists. Saving updates this whole workspace; for a company saved to your account it is kept there too. Duplicate company names are allowed. {dirty ? 'Unsaved changes.' : 'No changes.'}</p>
    </div>
  );
}

/* ---------- Change Accounting Period ---------- */

export function CompanyPeriods({ api }: { api: { list: Period[]; setCurrent: (n: number) => void; setStatus: (n: number, s: string) => void; toggle: (n: number) => void } }) {
  const [find, setFind] = useState('');
  const current = api.list.find(p => p.status === 'Current') ?? api.list[api.list.length - 1];
  const [pick, setPick] = useState(current.n);
  const shown = api.list.filter(p => !find || `${p.n} ${p.status}`.includes(find));
  const picked = api.list.find(p => p.n === pick);
  const closedCount = api.list.filter(p => p.status === 'Closed').length;
  return (
    <div className="entry-card">
      <p><strong>Change Accounting Period.</strong> Current period: {current.n} ({fmtDate(current.start)}–{fmtDate(current.end)}). Periods 1–{closedCount} are Closed; only Open periods can be made current. Fig Tree also requires network users to exit and batches to be posted; this preview changes the screen only.</p>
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

export function CompanyUsers({ api, memberships }: { api: { list: DemoUser[]; setRole: (id: string, r: DemoRole) => void }; memberships?: { tenant: string; role: string }[] }) {
  const [find, setFind] = useState('');
  if (memberships !== undefined) return (
    <div className="entry-card">
      <p><strong>Workspace roles.</strong> The server stores exactly two roles: <strong>admin</strong> and <strong>member</strong>. Admin can invite and revoke; member can work in the workspace but cannot change access.</p>
      <table className="grid">
        <thead><tr><th scope="col">Workspace</th><th scope="col">Your role</th></tr></thead>
        <tbody>
          {memberships.map(m => <tr key={m.tenant}><td>{m.tenant}</td><td>{m.role}</td></tr>)}
          {memberships.length === 0 && <tr><td colSpan={2}>No workspace membership yet. Accept an invitation in Settings.</td></tr>}
        </tbody>
      </table>
      <p className="muted">The server does not expose a company-wide member list yet, so this shows your own memberships rather than inventing other users. Invitations are created and accepted in Settings; a person gets no access until they accept.</p>
    </div>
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
        <thead><tr><th scope="col">User ID</th><th scope="col">User Name</th><th scope="col">Roles</th><th scope="col">Preview rights</th></tr></thead>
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
            <tr key={r}><td>{r}</td><td>{ROLE_RIGHTS[r].split(' — ')[0]}</td><td className="muted">{ROLE_RIGHTS[r].split(' — ')[1]} (preview mapping)</td></tr>
          ))}
        </tbody>
      </table>
      <p className="muted">These sample role changes stay on this screen only. The real server has admin and member only.</p>
    </div>
  );
}

/* ---------- Back Up / Restore Company Data ---------- */

export function BackupPane({ company, periods, users, entries, onRestore }: { company: DemoCompany; periods: Period[]; users: DemoUser[]; entries: JEntry[]; onRestore: (b: DemoBackup) => void }) {
  const [errs, setErrs] = useState<string[]>([]);
  const [ok, setOk] = useState('');
  const [into, setInto] = useState('existing');
  function backup() {
    setErrs([]); setOk('');
    const snap = buildDemoBackup(company, periods, users, []);
    download('figtree-demo-backup.json', JSON.stringify(snap, null, 2));
    setOk('Demo snapshot downloaded to your browser. Labelled demo-only; it is not a .ptb backup and cannot be restored into Fig Tree.');
  }
  function restore(file: File) {
    setErrs([]); setOk('');
    file.text().then(text => {
      let raw: unknown;
      try { raw = JSON.parse(text); }
      catch { setErrs(['That file is not valid JSON. Real .ptb backups are not imported.']); return; }
      const r = parseDemoBackup(raw);
      if (!r.ok) { setErrs(r.errors); return; }
      onRestore(r.data);
      setOk(`Company information, ${r.data.periods.length} periods and ${r.data.users.length} users replaced while Company Setup stays open. Leaving it resets these changes; journal entries were not restored.`);
    }).catch(() => setErrs(['Could not read that file.']));
  }
  return (
    <div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {ok && <p className="ok" role="status">{ok}</p>}
      <div className="entry-card">
        <h2 className="h2">Back Up Company Data</h2>
        <p>Fig Tree writes a <code>.ptb</code> backup and can include customized forms. This preview writes a labelled demo JSON snapshot instead.</p>
        <div className="form">
          <label className="fld"><span>File name</span><input value="figtree-demo-backup.json" readOnly /></label>
          <label className="fld"><span>Save in</span><input value="Browser downloads" readOnly /></label>
          <label className="fld"><span>Include</span><input value="Company information, periods, users" readOnly /></label>
        </div>
        <p className="muted">Journal entries are not included ({entries.length} on hand). Nothing is written to disk outside your browser download.</p>
        <div className="row-end">
          <span className="spacer" /><button className="btn" onClick={() => setOk('')}>Cancel</button>
          <button className="btn primary" onClick={backup}>Back Up</button>
        </div>
      </div>
      <div className="entry-card">
        <h2 className="h2">Restore Company Data Files</h2>
        <p><strong>Restoring overwrites the destination company.</strong> Fig Tree warns that company data restores as a set, never as single files, and that entries made after the backup are lost. Here the destination is this session's preview company and the effect lasts until you leave the screen.</p>
        <fieldset>
          <legend>Restore into</legend>
          <label><input type="radio" name="restore-into" checked={into === 'existing'} onChange={() => setInto('existing')} /> Existing company — {company.name}</label>
          <br />
          <label className="muted"><input type="radio" name="restore-into" disabled /> New company (not available in this preview)</label>
        </fieldset>
        <fieldset>
          <legend>Restore options</legend>
          <label><input type="checkbox" checked readOnly /> Company Data — required, restores as a set</label>
          <br />
          <label className="muted"><input type="checkbox" disabled /> Customized Forms (not in this preview)</label>
          <br />
          <label className="muted"><input type="checkbox" disabled /> Web Transactions (not in this preview)</label>
        </fieldset>
        <p className="muted">Accepts only a demo JSON snapshot from this preview. Real <code>.ptb</code> backups are never opened, and a restore cannot be undone here.</p>
        <div className="row-end">
          <span className="spacer" /><button className="btn" onClick={() => setOk('')}>Cancel</button>
          <label className="btn primary">Restore…
            <input type="file" accept=".json,application/json" hidden onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) restore(f); }} />
          </label>
        </div>
      </div>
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
      <p><strong>{intro}</strong> Preview only: Fig Tree performs these steps on live data; nothing runs here.</p>
      <ol className="muted">{steps.map((s, i) => <li key={s.label}>{i === step ? <strong>{s.label}</strong> : s.label}</li>)}</ol>
      <div>{steps[step].body}</div>
      <div className="row-end wrap">
        <span className="muted">Step {step + 1} of {steps.length}</span>
        <span className="spacer" />
        <button className="btn" disabled={step === 0} onClick={() => setStep(s => s - 1)}>Back</button>
        <button className="btn" onClick={() => setStep(0)}>Cancel</button>
        {last
          ? <button className="btn primary" disabled title="Not available in this preview">Finish</button>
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

function openYears(periods: Period[]): string[] {
  const cur = periods.find(p => p.status === 'Current') ?? periods[periods.length - 1];
  const base = Number((cur?.start ?? '').slice(0, 4)) || new Date().getFullYear();
  return [base, base + 1].map(y => `January 1, ${y} to December 31, ${y}`);
}

export function YearEndStub({ periods = PERIODS }: { periods?: Period[] } = {}) {
  const [page, setPage] = useState(0);
  const [closed, setClosed] = useState(false);
  const years = openYears(periods);
  if (closed) return <p className="muted">Year-End Wizard closed. Nothing was changed.</p>;
  if (page === 1) return (
    <section style={YEW.win} aria-label="Year-End Wizard - Close the Year">
      <div style={YEW.title}><span>Year-End Wizard - Close the Year</span>
        <button type="button" style={YEW.close} aria-label="Close" onClick={() => setClosed(true)}>✕</button></div>
      <div style={{ padding: 14 }}>
        <p><strong>Closing a year is not performed in this preview.</strong></p>
        <p className="muted">Fig Tree would back up the company, print the year-end reports, move balances into the new year and open the next one. Nothing here is backed up, printed, closed or posted.</p>
      </div>
      <div style={YEW.foot}>
        <button className="btn" onClick={() => setPage(0)}>Back</button>
        <button className="btn" disabled title="Not available: this preview never closes a year">Next</button>
        <button className="btn" onClick={() => setClosed(true)}>Cancel</button>
        <button className="btn" disabled title="Context help is not modelled in this preview">Help</button>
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
        <button className="btn" disabled title="Context help is not modelled in this preview">Help</button>
      </div>
    </section>
  );
}

export function PurgeStub() {
  return (
    <Wizard title="Purge Wizard" intro="Fig Tree purges old transactions and inactive records; open periods, the current period and unposted entries are never purged." steps={[
      { label: 'Introduction', body: <p className="muted">Fig Tree recommends a current backup and warns that a purge cannot be undone. This preview deletes nothing.</p> },
      { label: 'Back Up Company Data', body: <p className="muted">Fig Tree runs a backup before purging. Nothing is backed up or purged here.</p> },
      { label: 'Old Transactions', body: <p className="muted">Criteria pick closed periods on or before a cutoff date, per area — receivables, payables, payroll, inventory, jobs, tickets, general journals. All controls stay disabled.</p> },
      { label: 'Inactive Maintenance Records', body: <p className="muted">Fig Tree can remove inactive customers, vendors, employees, items, jobs and accounts. Not in this preview.</p> },
      { label: 'Account Reconciliation', body: <p className="muted">Fig Tree offers to clear reconciled bank transactions. Not in this preview.</p> },
      { label: 'Summary of Options', body: <p className="muted">Fig Tree lists what will be purged and writes a purge log. Nothing is deleted here; the Purge button is disabled.</p> },
    ]} />
  );
}
