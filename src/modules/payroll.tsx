import { useMemo, useState } from 'react';
import { ACCOUNTS, EMPLOYEES, PAY_CHECKS, PAYROLL_TAXES, SEEDED, deleteRecord, documentEntry, download, employeeCsv, fmtDate, isSalesRep, normCheckNo, payCheckCsv, referencesTo, renameReferences, repUsage, setEmployeeRecords } from '../demo';
import type { Employee, JEntry, PayCheck, PayrollTax } from '../demo';
import { isPersisting, useSessionState } from '../session';
import { calculateCPF, calculateSDL, calculateSHG } from '../payroll-sg';
import { FindBox } from '../ui/common';
import { useCompanyDefaults } from '../defaults';
import { openHelp } from '../ui/help';

/* Fig Tree default hourly pay levels are Regular and Overtime; additional named
   types are synthetic here. Payroll taxes come from the editable company table. */
const PAY_LEVELS = ['Regular', 'Overtime', 'Double Time', 'Sick', 'Vacation', 'Bonus'];

const PREVIEW_NOTE = 'Preview only. Synthetic staff and hours; every edit, check and void lives in this browser session and is lost on reload. A recorded check posts to the general journal; nothing is filed.';

type EarnRow = { level: string; hours: string; rate: string };
type DedRow = { desc: string; amount: string };
type TaxLine = { id: string; name: string; employee: number; employer: number; liability: string; expense?: string };

type PayPane = 'home' | 'Employees' | 'Sales Reps' | 'Pay Employees' | 'Check Register' | 'Payroll Setup';

export function EmployeeWorkspace({ initialTab, onReports, onJournal, onVoidCheck }: { initialTab?: string; onReports?: (report?: string) => void; onJournal?: (entry: Omit<JEntry, 'id'>) => void; onVoidCheck?: (check: PayCheck, voided: boolean, date: string) => { check: PayCheck } | { reason: string } } = {}) {
  const [pane, setPane] = useState<PayPane>((initialTab as PayPane) ?? 'home');
  const [employees, setEmployees] = useState<Employee[]>(EMPLOYEES);
  const [sel, setSel] = useState((initialTab === 'Sales Reps' ? EMPLOYEES.filter(isSalesRep)[0] : EMPLOYEES[0])?.id ?? '');
  const [checks, setChecks] = useSessionState<PayCheck[]>('payChecks', PAY_CHECKS);
  // Saved into the shared staff list, so invoices, other screens and the saved company see it.
  function saveEmp(p: Employee, isNew: boolean) {
    const next = isNew ? [...EMPLOYEES, p] : EMPLOYEES.map(e => (e.id === p.id ? p : e));
    setEmployeeRecords(next);
    setEmployees(next);
    setSel(p.id);
  }
  function addCheck(c: PayCheck) { setChecks(cs => [...cs, c]); }
  // Employee IDs change only here: the helper rewrites every record that names the employee.
  function renameEmp(from: string, to: string): string {
    if (to !== from && EMPLOYEES.some(e => e.id.toUpperCase() === to.toUpperCase())) return 'That Employee ID already exists (IDs are not case-sensitive). Nothing changed.';
    renameReferences('employee', from, to);
    setEmployees([...EMPLOYEES]);
    setSel(to);
    return '';
  }
  function deleteEmp(id: string): string {
    const uses = referencesTo('employee', id);
    if (uses.length) return `${id} cannot be deleted: used by ${uses.map(u => `${u.count} ${u.where}`).join(', ')}. Mark it Inactive instead.`;
    deleteRecord('employee', id);
    setEmployees([...EMPLOYEES]);
    setSel(EMPLOYEES[0]?.id ?? '');
    return '';
  }
  // The void date is the day the void takes effect. The check and its original journal
  // row stay as they were; the void is a reversal dated on that day.
  function toggleVoid(i: number, date: string): string {
    const c = checks[i];
    if (!c) return 'That check is no longer in the register.';
    const out = onVoidCheck ? onVoidCheck(c, !c.void, date) : { check: { ...c, void: !c.void } };
    if ('reason' in out) return out.reason;
    setChecks(cs => cs.map((x, j) => (j === i ? out.check : x)));
    return '';
  }
  // Task map mirrors the reference module home (p-02-employees-payroll-home.png).
  // A tile with no `go` is a real control the preview cannot honour: disabled, with the reason in its title.
  // Column offsets follow p-02: the pay chain and the bottom row start one column in.
  const rows: { label: string; row: number; go?: PayPane; off?: string; blank?: boolean }[] = [
    { label: '', row: 2, blank: true },
    { label: '', row: 3, blank: true },
    { label: 'Employees', row: 0, go: 'Employees' },
    { label: 'Users', row: 0, off: 'Company users are not modelled in this preview; payroll keeps no user list. Shown for placement only.' },
    { label: '1099s', row: 0, off: '1099 vendor maintenance is not modelled in this preview; no 1099 records are kept.' },
    { label: 'Payroll Setup', row: 0, go: 'Payroll Setup' },
    { label: 'Time and Expense Tickets', row: 1, off: 'Time and expense tickets are not modelled in this preview.' },
    { label: 'Pay Employees', row: 2, go: 'Pay Employees' },
    { label: 'Direct Deposit', row: 2, off: 'Direct deposit is not modelled: no prenotes, bank files or transmission in this preview.' },
    { label: 'Print Payroll Checks', row: 2, go: 'Check Register' },
    { label: 'Reports', row: 3, off: 'Employee report output is not modelled in this preview. Shown for placement only.' },
    { label: 'Forms', row: 3, off: 'Payroll form output is not modelled in this preview. Shown for placement only.' },
    { label: 'Void Checks', row: 3, go: 'Check Register' },
  ];
  const map = new Map<number, typeof rows>();
  rows.forEach(r => map.set(r.row, [...(map.get(r.row) ?? []), r]));
  const recent = ['Payroll Register', 'Payroll Check Register', 'Tax Liability Report', 'Current Earnings Report', 'Payroll Journal'];
  // Recently used names map onto the Payroll report group of Reports & Forms.
  const REPORT_OF: Record<string, string> = {
    'Payroll Register': 'Payroll Journal', 'Payroll Check Register': 'Payroll Journal', 'Tax Liability Report': 'Tax Liability',
    'Current Earnings Report': 'Earnings Register', 'Payroll Journal': 'Payroll Journal',
    'Employee List': 'Employee List', 'Employee Labels': 'Employee List', 'Earnings Register': 'Earnings Register', 'Tax Liability': 'Tax Liability',
  };
  const openReport = (name: string) => onReports?.(REPORT_OF[name] ?? 'Employee List');
  return (
    <div>
      {pane === 'home' && (
        <div className="home-split">
          <div className="entry-card">
            <div className="entry-head"><strong>Employees &amp; Payroll Tasks</strong></div>
            <div className="taskmap plain">
              {[...map.entries()].sort((a, b) => a[0] - b[0]).map(([r, tiles]) => (
                <div className="taskrow" key={r}>
                  {tiles.map(t => t.blank ? <span key={`blank-${t.row}`} className="tile" aria-hidden="true" style={{ visibility: 'hidden' }} /> : (
                    <button key={t.label} className="tile" disabled={!t.go} title={t.off} onClick={() => t.go && setPane(t.go)}>
                      <span className="tile-icon" aria-hidden="true">▦</span>
                      <span className="tile-label">{t.label}</span>
                      <span className="tile-arrow" aria-hidden="true">▾</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="home-side">
            <div className="side-panel">
              <div className="side-head">Employees <button className="link" onClick={() => setPane('Employees')} title="Open the full employee list">View Detailed List</button></div>
              <table className="grid compact"><thead><tr><th scope="col">Employee ID</th><th scope="col">Last Name</th><th scope="col">First Name</th><th scope="col">Home Phone</th><th scope="col">Pay Method</th></tr></thead>
                <tbody>{employees.slice(0, 5).map(e => <tr key={e.id}><td>{e.id}</td><td>{e.name.split(' ').slice(-1)[0]}</td><td>{e.name.split(' ')[0]}</td><td>{e.phone}</td><td>{e.payMethod}</td></tr>)}</tbody></table>
            </div>
            <div className="side-panel">
              <div className="side-head">1099 Vendors <span className="muted">View Detailed List</span></div>
              <table className="grid compact"><thead><tr><th scope="col">1099 Vendor ID</th><th scope="col">1099 Vendor Name</th><th scope="col">Telephone 1</th><th scope="col">Last Payment Amt</th></tr></thead>
                <tbody><tr><td colSpan={4} className="muted">No 1099 vendors are kept in this preview.</td></tr></tbody></table>
            </div>
            <div className="side-panel">
              <div className="side-head">Recently Used Employee Reports</div>
              <ul className="side-list">{recent.map(r => <li key={r}>{r} <button className="link" disabled={!onReports} onClick={() => openReport(r)} title={onReports ? `Open the ${REPORT_OF[r] ?? r} report in Reports & Forms` : 'Open Reports & Forms from the menu to display this report'}>View</button></li>)}</ul>
            </div>
            <div className="side-panel">
              <div className="side-head">Fig Tree Solutions</div>
              <ul className="side-list">
                {['Full-Service Payroll', 'In-House Payroll', 'Checks & Forms', 'Product Feedback'].map(item => (
                  <li key={item}><button className="link" disabled title="This opens the vendor's online service; the preview keeps the placement only.">{item}</button></li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
      {pane === 'home' && <p className="muted">{SEEDED
        ? 'Imported employee names, ids and pay methods only; rates, taxes, direct deposit and payroll forms are not imported, so pay entry cannot run for this company yet.'
        : 'Preview: synthetic staff, session-only. Payroll setup covers the tax table; 1099s, direct deposit and payroll forms are not modelled.'}</p>}
      {pane === 'Employees' && <EmployeeList employees={employees} sel={sel} onSelect={setSel} onSave={saveEmp} onReport={openReport} onRename={renameEmp} onDelete={deleteEmp} />}
      {pane === 'Sales Reps' && <EmployeeList filter="Sales Reps" employees={employees} sel={sel} onSelect={setSel} onSave={saveEmp} onReport={openReport} onRename={renameEmp} onDelete={deleteEmp} />}
      {pane === 'Pay Employees' && <PayEntry checks={checks} onAdd={addCheck} onPost={onJournal} />}
      {pane === 'Payroll Setup' && <PayrollTaxTables />}
      {pane === 'Check Register' && <CheckRegister checks={checks} onToggleVoid={toggleVoid} />}
      {pane !== 'home' && <p className="muted">{PREVIEW_NOTE}</p>}
    </div>
  );
}

export function EmployeeList({ employees, sel, onSelect, onSave, onReport, filter = 'Employees', onRename, onDelete }: { employees: Employee[]; sel: string; onSelect: (id: string) => void; onSave: (p: Employee, isNew: boolean) => void; onReport?: (name: string) => void; filter?: 'Employees' | 'Sales Reps'; onRename?: (from: string, to: string) => string; onDelete?: (id: string) => string }) {
  const [find, setFind] = useState('');
  const [companyDefaults] = useCompanyDefaults();
  const [draft, setDraft] = useState(false);
  const reps = filter === 'Sales Reps';
  const pool = reps ? employees.filter(isSalesRep) : employees;
  const title = reps ? 'Sales Reps' : 'Employees';
  const shown = pool.filter(e => !find || `${e.id} ${e.name} ${e.payMethod} ${e.frequency}`.toLowerCase().includes(find.toLowerCase()));
  const emp = pool.find(e => e.id === sel) ?? pool[0];
  const idx = emp ? pool.findIndex(e => e.id === emp.id) : -1;
  return (
    <div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('employee-list.csv', employeeCsv(shown))}>Export CSV</button>
        <button className="btn" onClick={() => setDraft(true)}>{reps ? 'New Sales Rep' : 'New Employee'}</button>
      </div>
      <h2 className="h2">{title} ({shown.length}{find ? ` of ${pool.length}` : ''})</h2>
      <div id="employee-list">
      <table className="grid">
        <thead><tr><th scope="col">Employee ID</th><th scope="col">Name</th><th scope="col">Pay Method</th><th scope="col">Pay Frequency</th><th scope="col" className="num">Rate</th><th scope="col">Phone</th><th scope="col"><span className="vh">Open</span></th></tr></thead>
        <tbody>
          {shown.map(e => (
            <tr key={e.id} className={e.id === sel && !draft ? 'group-row' : undefined} onDoubleClick={() => { onSelect(e.id); setDraft(false); }}>
              <td>{e.id}</td><td>{e.name}</td><td>{e.payMethod}</td><td>{e.frequency}</td><td className="num">{e.rate}</td><td>{e.phone}</td>
              <td><button className="btn sm" onClick={() => { onSelect(e.id); setDraft(false); }}>Open</button></td>
            </tr>
          ))}
          {shown.length === 0 && <tr><td colSpan={7}>No {reps ? 'sales reps' : 'employees'} match. Clear the Find box or add a new {reps ? 'sales rep' : 'employee'}.</td></tr>}
        </tbody>
      </table>
      </div>
      <p className="muted">Double-click a row to open it, as in the reference list. Records stay on this screen only.</p>
      <h2 className="h2">{draft ? (reps ? 'New Sales Rep' : 'New Employee') : `${reps ? 'Sales Rep' : 'Employee'}: ${emp?.id ?? '—'}`}</h2>
      {emp || draft ? <EmployeeMaintain key={draft ? 'new' : emp.id} emp={draft ? { id: '', name: '', payMethod: companyDefaults.employees.payMethod || 'Hourly', frequency: companyDefaults.employees.payFrequency || 'Weekly', rate: 0, phone: '', kind: reps ? 'Sales Rep' : 'Employee' } : emp} isNew={draft} existingIds={employees.map(e => e.id)} onSave={(p, isNew) => { onSave(p, isNew); setDraft(false); }}
        onNew={() => setDraft(true)} onReport={onReport} onRename={onRename} onDelete={onDelete}
        onPrev={!draft && idx > 0 ? () => onSelect(pool[idx - 1].id) : undefined}
        onNext={!draft && idx >= 0 && idx < pool.length - 1 ? () => onSelect(pool[idx + 1].id) : undefined} /> : <p className="muted">No employee records in this demo.</p>}
    </div>
  );
}

/* ---------- captured chrome for p-40 (inline: this file owns no stylesheet) ---------- */

const ES: Record<string, React.CSSProperties> = {
  win: { border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#eceae1', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'default', padding: 0 },
  caption: { background: '#e9e4d2', borderBottom: '1px solid #b9b3a0', textAlign: 'center', fontWeight: 700, fontSize: 13, padding: '2px 0', color: '#3b3a33' },
  menu: { display: 'flex', gap: 14, padding: '2px 10px', borderBottom: '1px solid #b9b3a0', background: '#eceae1', fontSize: 12 },
  bar: { display: 'flex', gap: 2, alignItems: 'center', padding: '3px 8px', borderBottom: '1px solid #b9b3a0', background: 'linear-gradient(#fbfaf5,#e4e1d4)', flexWrap: 'wrap' },
  tbtn: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 0, border: '1px solid transparent', background: 'none', padding: '1px 6px', fontSize: 10, lineHeight: '11px', cursor: 'pointer', color: '#1c2733' },
  tglyph: { fontSize: 13, lineHeight: '14px' },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '2px 4px', fontSize: 12, height: 20, boxSizing: 'border-box', font: 'inherit' },
  label: { textAlign: 'right', fontSize: 12, paddingRight: 6, alignSelf: 'center' },
  head: { display: 'grid', gridTemplateColumns: '100px auto auto 1fr', columnGap: 6, rowGap: 6, alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid #b9b3a0' },
  panel: { border: '1px solid #8b94a1', background: '#f7f5ea', padding: '8px 12px 12px', minHeight: 330 },
  foot: { borderTop: '1px solid #b9b3a0', background: '#eceae1', padding: '4px 8px', color: '#7a7666', fontSize: 11 },
  arrow: { border: '1px solid #8b94a1', background: 'linear-gradient(#fff,#e0ddd2)', width: 20, height: 20, padding: 0, fontSize: 10, lineHeight: 1, cursor: 'pointer' },
  chk: { display: 'flex', gap: 5, alignItems: 'center', fontSize: 12 },
  hint: { color: '#7a7666', fontSize: 11, lineHeight: '15px' },
  grp: { position: 'relative', border: '1px solid #8b94a1', background: '#f7f5ea', padding: '12px 12px 10px', marginTop: 16 },
  legend: { position: 'absolute', top: -8, left: 10, background: '#f7f5ea', padding: '0 4px', fontSize: 11 },
  link: { border: 0, background: 'none', color: '#2c4632', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: 11 },
};

function TBtn({ icon, label, onClick, disabled, caret, title }: {
  icon?: string; label: string; onClick?: () => void; disabled?: boolean; caret?: boolean; title?: string;
}) {
  return (
    <button type="button" style={{ ...ES.tbtn, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }} onClick={onClick} disabled={disabled}
      title={title ?? (onClick ? label : `${label}: shown for placement only in this preview`)}>
      {icon && <span style={ES.tglyph} aria-hidden="true">{icon}</span>}
      <span>{label}{caret ? ' ▾' : ''}</span>
    </button>
  );
}

function Win({ title, caption, bar, foot, children }: {
  title: string; caption?: string; bar: React.ReactNode; foot?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section style={ES.win} aria-label={title}>
      <div style={ES.title}>
        <span aria-hidden="true">❖</span><span>{title}</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" style={ES.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={ES.tbBtn} aria-label="Maximize" >▢</button>
        <button data-window="close" style={ES.tbBtn} aria-label="Close" >✕</button>
      </div>
      <div style={ES.menu} aria-hidden="true">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title="In-window menus are shown for placement only; the app menu bar above carries the working commands">{m}</span>)}
      </div>
      <div style={ES.bar} role="toolbar" aria-label={`${title} toolbar`}>{bar}</div>
      {caption && <div style={ES.caption}>{caption}</div>}
      {children}
      {foot && <div style={ES.foot}>{foot}</div>}
    </section>
  );
}

const ES_TABS = ['General', 'Additional Info', 'Pay Info', 'Withholding Info', 'Vacation/Sick Time', 'Employee Fields', 'Company Fields'];
type EsTab = (typeof ES_TABS)[number];
const ES_REPORTS = ['Employee List', 'Employee Labels', 'Payroll Journal', 'Earnings Register', 'Tax Liability'];
const ES_TYPES = ['Regular', 'Officer', 'Owner'];
const ES_METHODS = ['Hourly', 'Salary', 'Hourly - Time Ticket'];
const ES_FREQS = ['Weekly', 'Biweekly', 'Monthly'];

function splitName(full: string) {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? '', mi: '', last: parts.slice(1).join(' '), suffix: '', nick: '' };
}

function joinName(first: string, mi: string, last: string, suffix: string) {
  return [first, mi, last, suffix].map(s => s.trim()).filter(Boolean).join(' ');
}

export function EmployeeMaintain({ emp, isNew, existingIds, onSave, onNew, onPrev, onNext, onReport, onRename, onDelete }: {
  emp: Employee; isNew: boolean; existingIds: string[]; onSave: (p: Employee, isNew: boolean) => void;
  onNew?: () => void; onPrev?: () => void; onNext?: () => void; onReport?: (name: string) => void;
  onRename?: (from: string, to: string) => string; onDelete?: (id: string) => string;
}) {
  const [idOpen, setIdOpen] = useState(false);
  const [idNew, setIdNew] = useState(emp.id);
  const [idErr, setIdErr] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const seed = splitName(emp.name);
  const [tab, setTab] = useState<EsTab>('General');
  const [reportsOpen, setReportsOpen] = useState(false);
  const [id, setId] = useState(emp.id);
  const [first, setFirst] = useState(seed.first);
  const [mi, setMi] = useState(seed.mi);
  const [last, setLast] = useState(seed.last);
  const [suffix, setSuffix] = useState(seed.suffix);
  const [nick, setNick] = useState(seed.nick);
  const [kind, setKind] = useState<'Employee' | 'Sales Rep' | 'Both'>(emp.kind ?? 'Employee');
  const [inactive, setInactive] = useState(emp.inactive ?? false);
  const [commission, setCommission] = useState(String(emp.commission ?? 0));
  const [method, setMethod] = useState(emp.payMethod);
  const [freq, setFreq] = useState(emp.frequency);
  const [rate, setRate] = useState(String(emp.rate));
  const [workPhone, setWorkPhone] = useState(emp.phone);
  const [homePhone, setHomePhone] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [ssn, setSsn] = useState('');
  const [empType, setEmpType] = useState(ES_TYPES[0]);
  const [address, setAddress] = useState(emp.address ?? '');
  const [city, setCity] = useState('');
  const [st, setSt] = useState('');
  const [zip, setZip] = useState('');
  const [country, setCountry] = useState('');
  const [email, setEmail] = useState('');
  const [email2, setEmail2] = useState('');
  const [custom, setCustom] = useState(['', '', '', '', '']);
  const [taxStatus, setTaxStatus] = useState(emp.taxStatus ?? 'Single');
  const [allow, setAllow] = useState(String(emp.allowances ?? 0));
  const [bank, setBank] = useState(emp.ddBank ?? '');
  const [ddAcct, setDdAcct] = useState(emp.ddAccount ?? '');
  const [dob, setDob] = useState(emp.dob ?? '');
  const [citizenship, setCitizenship] = useState(emp.citizenship ?? 'Citizen');
  const [race, setRace] = useState(emp.race ?? '');
  const [religion, setReligion] = useState(emp.religion ?? '');
  const [prFullCpf, setPrFullCpf] = useState(emp.prFullCpf ?? false);
  const [shgOverride, setShgOverride] = useState(emp.shgOverride ?? 'Auto');
  const [errs, setErrs] = useState<string[]>([]);
  const [saved, setSaved] = useState('');

  /* ponytail: city/state/ZIP are stored back into the single synthetic address line.
     Add structured address fields to Employee when the demo record grows them. */
  function fullAddress() {
    const tail = [city.trim(), st.trim(), zip.trim()].filter(Boolean).join(' ').trim();
    if (!tail) return address.trim();
    if (!address.trim()) return tail;
    return `${address.trim()}, ${tail}`;
  }

  function save(thenNew = false) {
    const e: string[] = [];
    const nid = id.trim();
    const name = joinName(first, mi, last, suffix);
    if (!nid) e.push('Employee ID is required.');
    else if (nid.length > 20) e.push('Employee ID is limited to 20 characters in this demo.');
    else if (isNew && existingIds.some(x => x.toUpperCase() === nid.toUpperCase())) e.push('That Employee ID already exists (IDs are not case-sensitive).');
    if (!name) e.push('Name is required.');
    const r = Number(rate), a = Number(allow), c = Number(commission);
    if (!Number.isFinite(r) || r < 0) e.push('Rate must be zero or more.');
    if (!Number.isFinite(a) || a < 0) e.push('Allowances must be zero or more.');
    if (kind !== 'Employee' && (!Number.isFinite(c) || c < 0 || c > 100)) e.push('Commission must be between 0 and 100.');
    // A rep that documents already name cannot be switched off or turned back into a plain employee.
    const wasRep = !isNew && (emp.kind === 'Sales Rep' || emp.kind === 'Both');
    const used = wasRep ? repUsage(emp.id) : 0;
    if (used > 0 && inactive && !emp.inactive) e.push(`${emp.id} is the sales rep on ${used} quote, order or invoice document${used === 1 ? '' : 's'}, so it cannot be made inactive.`);
    if (used > 0 && kind === 'Employee') e.push(`${emp.id} is the sales rep on ${used} quote, order or invoice document${used === 1 ? '' : 's'}, so it must stay a sales rep.`);
    setErrs(e);
    if (e.length) return;
    onSave({ id: nid, name, payMethod: method, frequency: freq, rate: r, phone: workPhone, address: fullAddress(), taxStatus, allowances: a, ddBank: bank, ddAccount: ddAcct, kind, commission: kind !== 'Employee' && Number.isFinite(c) && c >= 0 ? c : 0, inactive, dob, citizenship, race, religion, prFullCpf, shgOverride }, isNew);
    setSaved(`Saved ${nid} for this preview screen only — lost on leaving the screen or reload. Nothing posts.`);
    if (thenNew) onNew?.();
  }

  function reset() {
    const s = splitName(emp.name);
    setId(emp.id); setFirst(s.first); setMi(s.mi); setLast(s.last); setSuffix(s.suffix); setNick(s.nick);
    setMethod(emp.payMethod); setFreq(emp.frequency); setRate(String(emp.rate));
    setWorkPhone(emp.phone); setHomePhone(''); setMobilePhone(''); setSsn('');
    setAddress(emp.address ?? ''); setCity(''); setSt(''); setZip(''); setCountry(''); setEmail(''); setEmail2('');
    setTaxStatus(emp.taxStatus ?? 'Single'); setAllow(String(emp.allowances ?? 0));
    setBank(emp.ddBank ?? ''); setDdAcct(emp.ddAccount ?? '');
    setDob(emp.dob ?? ''); setCitizenship(emp.citizenship ?? 'Citizen'); setRace(emp.race ?? ''); setReligion(emp.religion ?? ''); setPrFullCpf(emp.prFullCpf ?? false); setShgOverride(emp.shgOverride ?? 'Auto');
    setKind(emp.kind ?? 'Employee'); setInactive(emp.inactive ?? false); setCommission(String(emp.commission ?? 0)); setCustom(['', '', '', '', '']);
    setErrs([]); setSaved('Edits discarded; the last saved values are back on this screen.');
  }

  const L = ({ children }: { children: React.ReactNode }) => <span style={ES.label}>{children}</span>;
  const F = ({ v, set, label, width }: { v: string; set: (s: string) => void; label: string; width?: number }) => (
    <input style={{ ...ES.inp, width }} value={v} maxLength={80} onChange={e => set(e.target.value)} aria-label={label} />
  );

  const general = (
    <div>
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: 'minmax(300px,1fr) 240px 170px', columnGap: 20, alignItems: 'start' }}>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '84px 1fr', columnGap: 6, rowGap: 6, alignItems: 'center' }}>
          <L>Address:</L>
          <F v={address} set={setAddress} label="Address" />
          <L>City, ST, Zip:</L>
          <div style={{ display: 'flex', gap: 4 }}>
            <input style={{ ...ES.inp, width: 120 }} value={city} onChange={e => setCity(e.target.value)} aria-label="City" />
            <input style={{ ...ES.inp, width: 40 }} value={st} maxLength={2} onChange={e => setSt(e.target.value)} aria-label="State" />
            <input style={{ ...ES.inp, width: 68 }} value={zip} maxLength={10} onChange={e => setZip(e.target.value)} aria-label="ZIP code" />
          </div>
          <L>Country:</L>
          <select style={{ ...ES.inp, width: 200 }} value={country} onChange={e => setCountry(e.target.value)} aria-label="Country" title="The captured country list was not opened; these values are synthetic placeholders.">
            <option value=""> </option><option>U.S.A.</option><option>Canada</option>
          </select>
          <L>E-mail:</L>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input style={{ ...ES.inp, width: 200 }} value={email} onChange={e => setEmail(e.target.value)} aria-label="E-mail" title="E-mail is kept on this form only; the synthetic employee record has no e-mail field." />
          </div>
          <L>E-mail 2:</L>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input style={{ ...ES.inp, width: 200 }} value={email2} onChange={e => setEmail2(e.target.value)} aria-label="E-mail 2" title="E-mail is kept on this form only; the synthetic employee record has no e-mail field." />
          </div>
        </div>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '112px 1fr', columnGap: 6, rowGap: 6, alignItems: 'center' }}>
          <L>Home phone:</L>
          <input style={ES.inp} value={homePhone} onChange={e => setHomePhone(e.target.value)} aria-label="Home phone" title="Home phone stays on this form only; the synthetic employee record keeps one phone, the Work phone." />
          <L>Work phone:</L>
          <input style={ES.inp} value={workPhone} onChange={e => setWorkPhone(e.target.value)} aria-label="Work phone" />
          <L>Mobile phone:</L>
          <input style={ES.inp} value={mobilePhone} onChange={e => setMobilePhone(e.target.value)} aria-label="Mobile phone" title="Mobile phone stays on this form only; the synthetic employee record keeps one phone, the Work phone." />
          <L>Social Security No.:</L>
          <input style={ES.inp} value={ssn} onChange={e => setSsn(e.target.value)} aria-label="Social Security No." maxLength={11} placeholder="Synthetic only" title="Synthetic placeholder only: no SSN is validated, stored, or shown in the list." />
          <L>Type:</L>
          <select style={ES.inp} value={empType} onChange={e => setEmpType(e.target.value)} aria-label="Employee type" title="The captured Type list was not opened; Fig Tree-style values are synthetic placeholders and are not saved.">
            {ES_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
          <span />
          <button type="button" style={{ ...ES.link, justifySelf: 'start', border: '1px solid #8b94a1', background: 'linear-gradient(#fff,#e0ddd2)', padding: '3px 8px', textDecoration: 'none', color: '#1c2733' }}
            disabled title="Employee beginning balances (pay, withholding, vacation/sick) are not modelled or stored in this preview.">Employee Beginning Balances</button>
        </div>
        <div style={{ border: '1px dashed #8b94a1', background: '#e3e0d4', height: 150, display: 'grid', placeItems: 'center' }}>
          <button type="button" style={{ ...ES.link, color: '#7a7666', textDecoration: 'none' }} disabled title="Employee photos are not stored in this preview.">Add Photo</button>
        </div>
      </div>
      <div style={ES.grp}>
        <span style={ES.legend}>Customizable Fields</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', columnGap: 60, justifyContent: 'start' }}>
          <div>
            {[0, 1, 2].map(i => (
              <span key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                <span style={{ width: 14, textAlign: 'right' }}>{i + 1}.</span>
                <input style={{ ...ES.inp, width: 140 }} value={custom[i]} onChange={e => setCustom(cs => cs.map((c, j) => (j === i ? e.target.value : c)))} aria-label={`Customizable field ${i + 1}`} title="Custom field values are not stored in this preview." />
              </span>
            ))}
          </div>
          <div>
            {[3, 4].map(i => (
              <span key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                <span style={{ width: 14, textAlign: 'right' }}>{i + 1}.</span>
                <input style={{ ...ES.inp, width: 140 }} value={custom[i]} onChange={e => setCustom(cs => cs.map((c, j) => (j === i ? e.target.value : c)))} aria-label={`Customizable field ${i + 1}`} title="Custom field values are not stored in this preview." />
              </span>
            ))}
            <button type="button" style={ES.link} disabled title="Custom field labels are not stored; the Employee Fields tab says what is modelled.">Customize these fields for your business</button>
          </div>
        </div>
      </div>
    </div>
  );

  const pay = (
    <div className="form">
      <label className="fld"><span>Pay method</span><select value={method} onChange={e => setMethod(e.target.value)}>{ES_METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
      <label className="fld"><span>Pay frequency</span><select value={freq} onChange={e => setFreq(e.target.value)}>{ES_FREQS.map(f => <option key={f}>{f}</option>)}</select></label>
      <label className="fld"><span>Rate (hourly or per period, stub)</span><input className="num" type="number" min="0" step="0.01" value={rate} onChange={e => setRate(e.target.value)} /></label>
      <p style={ES.hint}>Synthetic pay defaults only. Earnings are entered per check on Pay Employees; nothing is calculated here.</p>
    </div>
  );

  const additional = (
    <div>
      <p style={{ ...ES.hint, marginTop: 0 }}>The Additional Info tab was not captured. Singapore statutory fields are added below the direct-deposit stub; they drive CPF, SDL and SHG on Pay Employees.</p>
      <div className="form">
        <label className="fld"><span>Bank (stub)</span><input value={bank} onChange={e => setBank(e.target.value)} placeholder="Synthetic Bank" /></label>
        <label className="fld"><span>Account (stub, masked)</span><input value={ddAcct} onChange={e => setDdAcct(e.target.value)} placeholder="****0001" /></label>
        <p className="muted">Stub only: no prenotes, no bank file, nothing transmitted or deposited.</p>
      </div>
      <div className="form">
        <label className="fld"><span>Date of birth</span><input type="date" value={dob} onChange={e => setDob(e.target.value)} /></label>
        <label className="fld"><span>Citizenship / pass</span><select value={citizenship} onChange={e => setCitizenship(e.target.value)}><option>Citizen</option><option>PR_Yr1</option><option>PR_Yr2</option><option>PR_Yr3Plus</option><option>EP</option><option>SPass</option><option>WP</option></select></label>
        <label className="fld"><span>Race</span><select value={race} onChange={e => setRace(e.target.value)}><option value=""> </option><option>Chinese</option><option>Malay</option><option>Indian</option><option>Eurasian</option><option>Other</option></select></label>
        <label className="fld"><span>Religion</span><input value={religion} onChange={e => setReligion(e.target.value)} placeholder="Optional" /></label>
        <label className="fld"><span>SHG override</span><select value={shgOverride} onChange={e => setShgOverride(e.target.value)}><option>Auto</option><option>None</option><option>CDAC</option><option>SINDA</option><option>ECF</option><option>MBMF</option></select></label>
        <label className="fld"><span>PR full CPF</span><label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={prFullCpf} onChange={e => setPrFullCpf(e.target.checked)} /> Opt in to full rates</label></label>
      </div>
      <p className="muted">CPF uses the 2024–2026 effective-dated table for monthly ordinary wages only. Additional wages and annual ceilings are not modelled.</p>
    </div>
  );

  const withholding = (
    <div>
      <div className="form">
        <label className="fld"><span>Filing status (stub)</span><select value={taxStatus} onChange={e => setTaxStatus(e.target.value)}><option>Single</option><option>Married</option></select></label>
        <label className="fld"><span>Allowances (stub)</span><input className="num" type="number" min="0" step="1" value={allow} onChange={e => setAllow(e.target.value)} /></label>
      </div>
      <p style={ES.hint}>Fig Tree withholding tables are not invented. Pay Employees applies the editable payroll tax table; this tab keeps the reference placement.</p>
    </div>
  );

  const leave = (
    <div>
      <p style={{ ...ES.hint, marginTop: 0 }}>The Vacation/Sick Time tab was not captured.</p>
      <p className="muted">Leave accrual, carry-over and per-employee overrides of the company defaults are not in this preview. Applied leave hours are entered as a Sick or Vacation earning on the Pay Employees grid.</p>
    </div>
  );

  const employeeFields = (
    <div>
      <p style={{ ...ES.hint, marginTop: 0 }}>The Employee Fields tab was not captured.</p>
      <p className="muted">Custom employee labels come from Employee Defaults in the reference. This preview keeps no custom fields and shows no saved label values.</p>
    </div>
  );

  const companyFields = (
    <div>
      <p style={{ ...ES.hint, marginTop: 0 }}>The Company Fields tab was not captured.</p>
      <p className="muted">No company field labels, defaults or values are modelled in this preview, so nothing is shown or saved for this tab.</p>
    </div>
  );

  return (
    <Win
      title="Maintain Employees & Sales Reps"
      caption="Maintain Employees & Sales Reps"
      bar={<>
        <TBtn icon="✕" label="Close" onClick={reset} title="Discard edits on this form and restore the last saved values" />
        <TBtn icon="✚" label="New" onClick={onNew} disabled={!onNew} title={onNew ? 'Start a blank employee record' : 'New needs the employee list above to add the record'} />
        <TBtn icon="☰" label="List" onClick={() => document.getElementById('employee-list')?.scrollIntoView({ block: 'start' })} title="Jump to the employee list above; this record stays open" />
        <TBtn icon="▣" label="Save" onClick={() => save()} />
        <TBtn icon="▣" label="Save & New" onClick={() => save(true)} disabled={!onNew} title={onNew ? 'Save this record, then open a blank one' : 'Save & New needs the employee list above to add the next record'} />
        <TBtn icon="✗" label="Delete" onClick={() => { setActionMsg(''); if (isNew) { reset(); return; } const e = onDelete?.(emp.id) ?? ''; setActionMsg(e); }} title="Delete this employee if nothing refers to it" />
        <TBtn icon="⇄" label="Change ID" onClick={() => { setActionMsg(''); setIdErr(''); setIdNew(emp.id); setIdOpen(true); }} disabled={isNew} title="Rename this employee ID and every record that uses it" />
        <div className="menu-wrap" style={{ marginLeft: 4 }}>
          <TBtn icon="▤" label="Reports" caret onClick={() => setReportsOpen(o => !o)} />
          {reportsOpen && (
            <ul className="menu">
              {ES_REPORTS.map(r => <li key={r}><button className="menu-item" disabled={!onReport} onClick={() => onReport?.(r)} title={onReport ? `Open the ${r} report in Reports & Forms` : 'Open Reports & Forms from the menu to display this report'}>{r}</button></li>)}
            </ul>
          )}
        </div>
        <TBtn icon="?" label="Help" onClick={() => openHelp('employees')} title="Help: how this window works" />
      </>}
      foot={saved || 'Edits stay on this screen only; leaving the screen or reloading loses them. Statutory rates are used as published; filings are not in scope.'}
    >
      {idOpen && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Change Employee ID">
          <div className="dialog">
            <div className="dialog-title"><span>Change Employee ID</span><button className="x" onClick={() => setIdOpen(false)} aria-label="Close Change Employee ID">✕</button></div>
            <p>Every record that refers to {emp.id} follows the new ID.</p>
            <div className="form">
              <label className="fld"><span>New Employee ID</span><input value={idNew} onChange={e => setIdNew(e.target.value)} aria-label="New Employee ID" /></label>
              {idErr && <p className="alert" role="alert">{idErr}</p>}
            </div>
            <div className="row-end">
              <button className="btn" onClick={() => setIdOpen(false)}>Cancel</button>
              <button className="btn primary" onClick={() => {
                const next = idNew.trim();
                if (!next) { setIdErr('The new ID cannot be blank or spaces only. Nothing changed.'); return; }
                if (next.length > 20) { setIdErr('Employee ID is limited to 20 characters in this demo.'); return; }
                const e = onRename?.(emp.id, next) ?? '';
                if (e) { setIdErr(e); return; }
                setIdOpen(false);
              }}>OK</button>
            </div>
          </div>
        </div>
      )}
      {actionMsg && <p role="alert" style={{ margin: '0 0 8px', color: '#8a1f11', fontWeight: 600 }}>{actionMsg}</p>}
      <div className="ph-head" style={ES.head}>
        <L>*Employee ID:</L>
        <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
          <input style={{ ...ES.inp, width: 210, background: isNew ? '#fff' : '#e3dfd0' }} value={id} readOnly={!isNew} onChange={e => setId(e.target.value)} aria-label="Employee ID" title={isNew ? undefined : 'Employee IDs stay fixed once saved; open another record from the list.'} />
        </div>
        <div style={{ display: 'flex', gap: 3 }}>
          <button type="button" style={ES.arrow} onClick={onPrev} disabled={!onPrev} title={onPrev ? 'Previous employee in the list' : 'Start of the list'} aria-label="Previous employee">◄</button>
          <button type="button" style={ES.arrow} onClick={onNext} disabled={!onNext} title={onNext ? 'Next employee in the list' : 'End of the list'} aria-label="Next employee">►</button>
        </div>
        <div style={{ display: 'flex', gap: 18, alignItems: 'center', justifyContent: 'flex-start' }}>
          {(['Employee', 'Sales Rep', 'Both'] as const).map(k => (
            <label key={k} style={ES.chk} title="A sales rep is this employee record with a commission; there is no separate sales-rep list.">
              <input type="radio" name="employee-kind" checked={kind === k} onChange={() => setKind(k)} />{k}
            </label>
          ))}
          {kind !== 'Employee' && (
            <label style={{ ...ES.chk, marginLeft: 8 }} title="Commission percent applies to sales reps; a sales rep is an employee record, so it is saved with the record.">
              Commission %:
              <input style={{ ...ES.inp, width: 60 }} className="num" type="number" min="0" max="100" step="0.01" value={commission} onChange={e => setCommission(e.target.value)} aria-label="Commission percent" />
            </label>
          )}
          <label style={{ ...ES.chk, marginLeft: 12 }} title="Inactive is saved with the record; the list keeps showing it, as the reference does.">
            <input type="checkbox" checked={inactive} onChange={e => setInactive(e.target.checked)} />Inactive
          </label>
        </div>

        <L>Name:</L>
        <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', gridColumn: '2 / -1' }}>
          {([
            ['First', first, setFirst, 120, 20],
            ['MI', mi, setMi, 34, 2],
            ['Last', last, setLast, 140, 20],
            ['Suffix', suffix, setSuffix, 50, 5],
            ['Nickname', nick, setNick, 90, 20],
          ] as const).map(([label, value, set, width, max]) => (
            <label key={label} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span style={{ fontSize: 10, color: '#4c4636' }}>{label}</span>
              <input style={{ ...ES.inp, width }} value={value} maxLength={max} onChange={e => set(e.target.value)} aria-label={label}
                title={label === 'Nickname' ? 'Nickname stays on this form only; the synthetic record keeps First, MI, Last and Suffix.' : undefined} />
            </label>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 1, padding: '8px 12px 0' }} role="tablist" aria-label="Employee sections">
        {ES_TABS.map(t => {
          const active = t === tab;
          return (
            <button key={t} type="button" role="tab" aria-selected={active}
              style={{ border: '1px solid #8b94a1', borderBottom: active ? '1px solid #f7f5ea' : '1px solid #8b94a1', background: active ? '#f7f5ea' : '#e9e4d2', padding: '4px 8px', fontSize: 11, marginRight: 1, fontWeight: active ? 700 : 400, position: 'relative', top: 1 }}
              onClick={() => setTab(t as EsTab)}>{t}</button>
          );
        })}
      </div>

      <div style={{ padding: '0 12px 12px' }}>
        <div style={ES.panel} role="tabpanel" aria-label={`${tab} tab`}>
          {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
          {tab === 'General' && general}
          {tab === 'Additional Info' && additional}
          {tab === 'Pay Info' && pay}
          {tab === 'Withholding Info' && withholding}
          {tab === 'Vacation/Sick Time' && leave}
          {tab === 'Employee Fields' && employeeFields}
          {tab === 'Company Fields' && companyFields}
        </div>
        <p style={{ ...ES.hint, margin: '6px 0 0' }}>Preview only: synthetic employee values, session-only. Photos, e-mail, home/mobile phones, SSN, employee type, custom fields, reports and attachments are shown for placement and are not stored or sent.</p>
      </div>
    </Win>
  );
}

export function CheckRegister({ checks, onToggleVoid }: { checks: PayCheck[]; onToggleVoid: (i: number, date: string) => string }) {
  const [find, setFind] = useState('');
  const [pending, setPending] = useState<number | null>(null);
  const [voidDate, setVoidDate] = useState('2026-12-05');
  const [voidMsg, setVoidMsg] = useState('');
  const doVoid = (i: number) => {
    const msg = onToggleVoid(i, voidDate);
    setVoidMsg(msg);
    setPending(null);
  };
  const shown = checks.map((c, i) => ({ c, i })).filter(({ c }) => !find || `${c.checkNo ?? ''} ${c.id} ${c.name}`.toLowerCase().includes(find.toLowerCase()));
  const live = checks.filter(c => !c.void);
  const tg = live.reduce((a, c) => a + c.gross, 0), tn = live.reduce((a, c) => a + c.net, 0);
  const td = live.reduce((a, c) => a + (c.deductions ?? c.gross - c.net), 0);
  return (
    <div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('check-register.csv', payCheckCsv(checks))}>Export CSV</button>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Check</th><th scope="col">Date</th><th scope="col">Employee</th><th scope="col" className="num">Gross</th><th scope="col" className="num">Deductions</th><th scope="col" className="num">Net</th><th scope="col">Status</th><th scope="col"><span className="vh">Void</span></th></tr></thead>
        <tbody>
          {shown.map(({ c, i }) => (
            <tr key={i} className={c.void ? 'sub-row' : undefined}>
              <td>{c.checkNo ?? '—'}</td><td>{fmtDate(c.date)}</td><td>{c.id} — {c.name}</td>
              <td className="num">{c.gross.toFixed(2)}</td><td className="num">{(c.deductions ?? c.gross - c.net).toFixed(2)}</td><td className="num">{c.net.toFixed(2)}</td>
              <td>{c.void ? 'Void' : 'Outstanding'}</td>
              <td>{pending === i
                ? <><span className="muted">Void {c.checkNo ?? 'check'} as of {fmtDate(voidDate)}? </span><button className="btn sm" autoFocus onClick={() => setPending(null)}>Keep</button> <button className="btn sm" onClick={() => doVoid(i)}>Void</button></>
                : <button className="btn sm" onClick={() => (c.void ? doVoid(i) : setPending(i))} aria-label={`${c.void ? 'Unvoid' : 'Void'} check ${c.checkNo ?? i}`}>{c.void ? 'Unvoid' : 'Void'}</button>}</td>
            </tr>
          ))}
          {shown.length === 0 && <tr><td colSpan={8}>{checks.length === 0 ? 'No checks recorded yet this session. Record one on Pay Employees.' : 'No checks match. Clear the Find box.'}</td></tr>}
        </tbody>
        <tfoot>
          <tr className="total-row"><td colSpan={3}>Totals — voids excluded ({live.length} live, {checks.length - live.length} void)</td><td className="num">{tg.toFixed(2)}</td><td className="num">{td.toFixed(2)}</td><td className="num">{tn.toFixed(2)}</td><td colSpan={2} /></tr>
        </tfoot>
      </table>
      <div className="rtoolbar">
        <label className="fld"><span>Void date</span><input type="date" value={voidDate} min="2026-01-01" max="2026-12-31" onChange={e => setVoidDate(e.target.value)} aria-label="Void date" /></label>
      </div>
      {voidMsg && <div className="alert" role="alert">{voidMsg}</div>}
      <p className="muted" aria-live="polite">Void keeps the check listed and out of the totals. It posts a reversal dated on the void date, so balances before that date are unchanged. The check itself is not edited. This session only.</p>
    </div>
  );
}

export function PayEntry({ checks, onAdd, onPost }: { checks: PayCheck[]; onAdd: (c: PayCheck) => void; onPost?: (entry: Omit<JEntry, 'id'>) => void }) {
  const [emp, setEmp] = useState(EMPLOYEES[0]?.id ?? '');
  const [checkDate, setCheckDate] = useState('2026-12-05');
  const [cash, setCash] = useState('1000');
  const [payEnd, setPayEnd] = useState('2026-12-05');
  const [manualNo, setManualNo] = useState('');
  const [earns, setEarns] = useState<EarnRow[]>([{ level: 'Regular', hours: '40', rate: String(EMPLOYEES[0]?.rate ?? 0) }]);
  const [deds, setDeds] = useState<DedRow[]>([{ desc: 'Synthetic withholding', amount: '0' }]);
  const [taxTable] = useSessionState<PayrollTax[]>('payrollTaxes', PAYROLL_TAXES);
  const [preview, setPreview] = useState<PayCheck | null>(null);
  const [errs, setErrs] = useState<string[]>([]);
  function pick(id: string) { setEmp(id); const f = EMPLOYEES.find(x => x.id === id)!; setEarns([{ level: 'Regular', hours: '40', rate: String(f.rate) }]); }
  const gross = earns.reduce((a, r) => a + (Number(r.hours) || 0) * (Number(r.rate) || 0), 0);
  const dedTotal = deds.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const person = EMPLOYEES.find(x => x.id === emp) ?? EMPLOYEES[0];
  // Rates are effective-dated and copied from the statutory engine; only the
  // accounts, SDL rate and custom percent rows are edited in Payroll Setup.
  const taxLines: TaxLine[] = taxTable.filter(t => !t.inactive).map(t => {
    if (t.kind === 'cpf') {
      const c = calculateCPF(gross, person?.dob ?? '', person?.citizenship ?? '', checkDate, person?.prFullCpf);
      return { id: t.id, name: t.name, employee: c.employee, employer: c.employer, liability: t.liabilityAccount, expense: t.expenseAccount };
    }
    if (t.kind === 'shg') {
      const shg = calculateSHG(gross, person?.race ?? '', person?.religion ?? '', person?.citizenship ?? '', person?.shgOverride ?? '');
      return { id: t.id, name: `${t.name}${shg.type === 'None' ? '' : ` (${shg.type})`}`, employee: shg.deduction, employer: 0, liability: t.liabilityAccount, expense: t.expenseAccount };
    }
    if (t.kind === 'sdl') {
      return { id: t.id, name: t.name, employee: 0, employer: calculateSDL(gross, t.rate, t.wageLimit, t.minAmount, t.maxAmount), liability: t.liabilityAccount, expense: t.expenseAccount };
    }
    const base = t.wageLimit > 0 ? Math.min(gross, t.wageLimit) : gross;
    const amount = Math.round(base * (t.rate / 100) * 100) / 100;
    return { id: t.id, name: t.name, employee: t.paidBy === 'Employer' ? 0 : amount, employer: t.paidBy === 'Employee' ? 0 : amount, liability: t.liabilityAccount, expense: t.expenseAccount };
  });
  const taxTotal = taxLines.reduce((a, r) => a + r.employee, 0);
  const erTotal = taxLines.reduce((a, r) => a + r.employer, 0);
  const net = Math.round((gross - dedTotal - taxTotal) * 100) / 100;
  const nextNo = String(Math.max(500, ...checks.map(c => Number(c.checkNo) || 0)) + 1);

  function save() {
    const er: string[] = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkDate)) er.push('Check date must be YYYY-MM-DD.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payEnd)) er.push('Pay-period end must be YYYY-MM-DD.');
    if (payEnd > checkDate) er.push('Pay-period end cannot be after the check date.');
    earns.forEach((r, i) => {
      if (!r.level) er.push(`Earning row ${i + 1}: pay level is required.`);
      if (!(Number(r.hours) >= 0 && Number(r.rate) >= 0 && r.hours !== '' && r.rate !== '')) er.push(`Earning row ${i + 1}: hours and rate must be zero or more.`);
    });
    deds.forEach((r, i) => {
      if (r.desc === '' && r.amount === '') return;
      if (!(Number(r.amount) >= 0)) er.push(`Deduction row ${i + 1}: amount must be zero or more.`);
    });
    if (manualNo !== '' && !/^\d{1,10}$/.test(manualNo)) er.push('Manual check number must be digits only.');
    else if (manualNo !== '' && checks.some(c => normCheckNo(c.checkNo) === normCheckNo(manualNo))) er.push(`Check ${manualNo} is already in the register. The reference marks a reused number Duplicate; this preview refuses it.`);
    if (gross <= 0) er.push('Gross pay must be more than zero.');
    if (net < 0) er.push('Net pay cannot be negative.');
    setErrs(er);
    if (er.length) { setPreview(null); return; }
    const e2 = EMPLOYEES.find(x => x.id === emp)!;
    setPreview({ date: checkDate, id: e2.id, name: e2.name, gross, net, cash, payEnd, deductions: Math.round((dedTotal + taxTotal) * 100) / 100, checkNo: manualNo || nextNo, taxes: taxLines, employerTaxes: erTotal });
    setErrs([]);
  }
  function record() {
    if (!preview) return;
    // Re-check at record time: the preview may have been taken before another check
    // with the same number was recorded.
    if (checks.some(c => normCheckNo(c.checkNo) === normCheckNo(preview.checkNo))) {
      setErrs([`Check ${preview.checkNo} is already in the register, so nothing was recorded. Edit the check number and preview again.`]);
      setPreview(null);
      return;
    }
    if (onPost) {
      const out = documentEntry('payroll', preview, preview.cash);
      if ('reason' in out) { setErrs([out.reason]); return; }
      onPost(out.entry);
    }
    onAdd(preview);
    setPreview(null);
    setManualNo('');
    setErrs([]);
  }
  return (
    <div className="entry-card">
      <div className="form">
        <label className="fld"><span>Employee</span><select value={emp} onChange={e => pick(e.target.value)}>{EMPLOYEES.map(x => <option key={x.id} value={x.id}>{x.id} — {x.name}</option>)}</select></label>
        <label className="fld"><span>Check date</span><input type="date" value={checkDate} min="2026-01-01" max="2026-12-31" onChange={e => setCheckDate(e.target.value)} /></label>
        <label className="fld"><span>Cash account</span><select value={cash} onChange={e => setCash(e.target.value)}>{ACCOUNTS.filter(a => a.type === 'Cash').map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}</select></label>
        <label className="fld"><span>Pay-period end</span><input type="date" value={payEnd} min="2026-01-01" max="2026-12-31" onChange={e => setPayEnd(e.target.value)} /></label>
        <label className="fld"><span>Check number (blank = assign)</span><input className="num" inputMode="numeric" value={manualNo} onChange={e => setManualNo(e.target.value.trim())} placeholder={`Next ${nextNo}`} /></label>
      </div>
      <p className="muted">Blank check number for a printed check; type the number for a handwritten one, as in the reference manual-paycheck flow.</p>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <h3 className="h2">Earnings</h3>
      <table className="grid">
        <thead><tr><th scope="col">Pay level</th><th scope="col" className="num">Hours</th><th scope="col" className="num">Rate</th><th scope="col" className="num">Amount</th><th scope="col"><span className="vh">Remove</span></th></tr></thead>
        <tbody>
          {earns.map((r, i) => (
            <tr key={i}>
              <td><select value={r.level} onChange={e => setEarns(ls => ls.map((x, j) => (j === i ? { ...x, level: e.target.value } : x)))} aria-label={`Earning ${i + 1} pay level`}>{PAY_LEVELS.map(l => <option key={l}>{l}</option>)}</select></td>
              <td><input className="num" type="number" min="0" step="0.01" value={r.hours} onChange={e => setEarns(ls => ls.map((x, j) => (j === i ? { ...x, hours: e.target.value } : x)))} aria-label={`Earning ${i + 1} hours`} /></td>
              <td><input className="num" type="number" min="0" step="0.01" value={r.rate} onChange={e => setEarns(ls => ls.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} aria-label={`Earning ${i + 1} rate`} /></td>
              <td className="num">{((Number(r.hours) || 0) * (Number(r.rate) || 0)).toFixed(2)}</td>
              <td><button className="btn sm" onClick={() => setEarns(ls => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))} aria-label={`Remove earning ${i + 1}`}>✕</button></td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="total-row"><td colSpan={3}>Gross pay</td><td className="num">{gross.toFixed(2)}</td><td /></tr></tfoot>
      </table>
      <div className="row-end"><button className="btn sm" onClick={() => setEarns(ls => [...ls, { level: 'Overtime', hours: '', rate: ls[0]?.rate ?? '' }])}>Add earning</button></div>
      <h3 className="h2">Deductions</h3>
      <table className="grid">
        <thead><tr><th scope="col">Description</th><th scope="col" className="num">Amount</th><th scope="col"><span className="vh">Remove</span></th></tr></thead>
        <tbody>
          {deds.map((r, i) => (
            <tr key={i}>
              <td><input value={r.desc} onChange={e => setDeds(ls => ls.map((x, j) => (j === i ? { ...x, desc: e.target.value } : x)))} aria-label={`Deduction ${i + 1} description`} /></td>
              <td><input className="num" type="number" min="0" step="0.01" value={r.amount} onChange={e => setDeds(ls => ls.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} aria-label={`Deduction ${i + 1} amount`} /></td>
              <td><button className="btn sm" onClick={() => setDeds(ls => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))} aria-label={`Remove deduction ${i + 1}`}>✕</button></td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="total-row"><td>Deductions</td><td className="num">{dedTotal.toFixed(2)}</td><td /></tr></tfoot>
      </table>
      <div className="row-end"><button className="btn sm" onClick={() => setDeds(ls => [...ls, { desc: '', amount: '' }])}>Add deduction</button></div>
      <h3 className="h2">Taxes</h3>
      <table className="grid">
        <thead><tr><th scope="col">Tax</th><th scope="col" className="num">Employee</th><th scope="col" className="num">Employer</th><th scope="col">Liability</th></tr></thead>
        <tbody>
          {taxLines.map(r => (
            <tr key={r.id}><td>{r.name}</td><td className="num">{r.employee.toFixed(2)}</td><td className="num">{r.employer.toFixed(2)}</td><td>{r.liability}</td></tr>
          ))}
          {taxLines.length === 0 && <tr><td colSpan={4} className="muted">No active payroll taxes. Set them up in Payroll Setup.</td></tr>}
        </tbody>
        <tfoot><tr className="total-row"><td>Taxes</td><td className="num">{taxTotal.toFixed(2)}</td><td className="num">{erTotal.toFixed(2)}</td><td /></tr></tfoot>
      </table>
      <p className="muted">Calculated from the company tax table. CPF and SHG use the effective-dated statutory bands; SDL and custom rows use the rate and limits in Payroll Setup. Employer amounts are expensed, not deducted from net.</p>
      <div className="row-end wrap">
        <span aria-live="polite"><strong>Gross {gross.toFixed(2)}</strong> · Deductions {dedTotal.toFixed(2)} · Taxes {taxTotal.toFixed(2)} · <strong>Net {net.toFixed(2)}</strong> · Employer taxes {erTotal.toFixed(2)}</span>
        <span className="spacer" />
        <button className="btn primary" onClick={save}>Preview check (demo only)</button>
      </div>
      {preview && (
        <div className="entry-card" role="status" aria-live="polite">
          <h3 className="h2">Check preview — demo amounts, not a real check</h3>
          <p><strong>Pay to:</strong> {preview.name} ({preview.id}) · <strong>Check {preview.checkNo}</strong> · {fmtDate(preview.date)}</p>
          <p>Pay period end {fmtDate(preview.payEnd ?? preview.date)} · Cash {preview.cash}</p>
          <table className="grid">
            <thead><tr><th scope="col">Gross</th><th scope="col">Deductions</th><th scope="col">Employee taxes</th><th scope="col">Employer taxes</th><th scope="col">Net</th></tr></thead>
            <tbody><tr><td className="num">{preview.gross.toFixed(2)}</td><td className="num">{dedTotal.toFixed(2)}</td><td className="num">{taxTotal.toFixed(2)}</td><td className="num">{erTotal.toFixed(2)}</td><td className="num">{preview.net.toFixed(2)}</td></tr></tbody>
          </table>
          <div className="row-end wrap">
            <span className="muted">Recording posts to the general journal. It does not print or direct-deposit.</span>
            <span className="spacer" />
            <button className="btn" onClick={() => setPreview(null)}>Edit</button>
            <button className="btn primary" onClick={record}>Record check</button>
          </div>
        </div>
      )}
      <div className="rtoolbar">
        <span className="muted">{checks.filter(c => !c.void).length} live check{checks.filter(c => !c.void).length === 1 ? '' : 's'} this session (voids excluded).</span>
        <span className="spacer" />
        {checks.length > 0 && <button className="btn" onClick={() => download('pay-checks.csv', payCheckCsv(checks))}>Export CSV</button>}
      </div>
    </div>
  );
}

export function PayrollTaxTables() {
  const [rows, setRows] = useSessionState<PayrollTax[]>('payrollTaxes', PAYROLL_TAXES);
  const [checks] = useSessionState<PayCheck[]>('payChecks', PAY_CHECKS);
  const [note, setNote] = useState('');
  const update = (id: string, patch: Partial<PayrollTax>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...patch } : r)));
  // A tax on a recorded check stays in the table as inactive: removing it would
  // leave that check's tax lines pointing at a row the company no longer has.
  function remove(id: string) {
    if (checks.some(c => (c.taxes ?? []).some(t => t.id === id))) {
      update(id, { inactive: true });
      setNote(`${id} is used on a recorded check; kept inactive.`);
      return;
    }
    setRows(rs => rs.filter(x => x.id !== id));
    setNote('');
  }
  function add() {
    const n = rows.reduce((m, r) => Math.max(m, Number(/^CUSTOM(\d+)$/.exec(r.id)?.[1]) || 0), 0) + 1;
    const id = `CUSTOM${n}`;
    setRows(rs => [...rs, { id, name: `Custom deduction ${n}`, kind: 'percent', rate: 0, wageLimit: 0, minAmount: 0, maxAmount: 0, paidBy: 'Employee', liabilityAccount: '', expenseAccount: '' }]);
  }
  return (
    <div className="entry-card">
      <h3 className="h2">Payroll tax table</h3>
      <p className="muted">Company-wide setup, saved with the company. Rates are yours to enter; check your tax authority. CPF uses the 2024–2026 published statutory bands and SHG uses the published self-help group bands, so their rate boxes are not used. SDL uses rate, wage limit, minimum and maximum. A percentage row uses its rate and optional wage limit.</p>
      <table className="grid">
        <thead><tr><th scope="col">ID</th><th scope="col">Name</th><th scope="col">Kind</th><th scope="col" className="num">Rate %</th><th scope="col" className="num">Wage limit</th><th scope="col" className="num">Min</th><th scope="col" className="num">Max</th><th scope="col">Paid by</th><th scope="col">Liability</th><th scope="col">Expense</th><th scope="col">Active</th><th scope="col"><span className="vh">Remove</span></th></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id}>
              <td>{r.id}</td>
              <td><input value={r.name} onChange={e => update(r.id, { name: e.target.value })} aria-label={`${r.id} name`} /></td>
              <td><select value={r.kind} onChange={e => update(r.id, { kind: e.target.value as PayrollTax['kind'] })} aria-label={`${r.id} kind`}><option value="cpf">CPF</option><option value="sdl">SDL</option><option value="shg">SHG</option><option value="percent">Percent</option></select></td>
              <td><input className="num" type="number" min="0" step="0.01" disabled={r.kind === 'cpf' || r.kind === 'shg'} value={r.rate} onChange={e => update(r.id, { rate: Number(e.target.value) })} aria-label={`${r.id} rate`} /></td>
              <td><input className="num" type="number" min="0" step="0.01" disabled={r.kind === 'cpf' || r.kind === 'shg'} value={r.wageLimit} onChange={e => update(r.id, { wageLimit: Number(e.target.value) })} aria-label={`${r.id} wage limit`} /></td>
              <td><input className="num" type="number" min="0" step="0.01" disabled={r.kind !== 'sdl'} value={r.minAmount} onChange={e => update(r.id, { minAmount: Number(e.target.value) })} aria-label={`${r.id} minimum`} /></td>
              <td><input className="num" type="number" min="0" step="0.01" disabled={r.kind !== 'sdl'} value={r.maxAmount} onChange={e => update(r.id, { maxAmount: Number(e.target.value) })} aria-label={`${r.id} maximum`} /></td>
              <td><select value={r.paidBy} disabled={r.kind === 'cpf' || r.kind === 'shg'} onChange={e => update(r.id, { paidBy: e.target.value as PayrollTax['paidBy'] })} aria-label={`${r.id} paid by`}><option>Employee</option><option>Employer</option><option>Both</option></select></td>
              <td><select value={r.liabilityAccount} onChange={e => update(r.id, { liabilityAccount: e.target.value })} aria-label={`${r.id} liability account`}><option value=""> </option>{ACCOUNTS.map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}</select></td>
              <td><select value={r.expenseAccount ?? ''} onChange={e => update(r.id, { expenseAccount: e.target.value })} aria-label={`${r.id} expense account`}><option value=""> </option>{ACCOUNTS.filter(a => /expense/i.test(a.type)).map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}</select></td>
              <td><input type="checkbox" checked={!r.inactive} onChange={e => update(r.id, { inactive: !e.target.checked })} aria-label={`${r.id} active`} /></td>
              <td><button className="btn sm" onClick={() => remove(r.id)} aria-label={`Remove ${r.id}`}>✕</button></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={12} className="muted">No payroll taxes. Pay Employees will deduct nothing.</td></tr>}
        </tbody>
      </table>
      <div className="row-end"><button className="btn sm" onClick={add}>Add tax</button></div>
      {note && <p className="muted" role="status" aria-live="polite">{note}</p>}
      <p className="muted">No filing, CPF submission, IR8A or bank file is produced. Additional wages, annual ceilings and leave accrual are outside this preview.</p>
    </div>
  );
}
