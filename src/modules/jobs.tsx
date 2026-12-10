import { Fragment, useMemo, useState } from 'react';
import {
  ASSEMBLY_COMPONENTS, BANK_TXNS, COMPANY_INFO, COST_CODES, CUSTOMER_DETAILS, CUSTOMERS, DEMO_USERS, EMPLOYEES,
  GOODS_RECEIPTS, INVOICES, ITEM_CLASSES, ITEMS, JOB_PHASES, JOBS, PAYROLL_TAX_ROWS, PAY_CHECKS, PERIODS, PURCHASE_ORDERS, QUOTES,
  deleteRecord, referencesTo, renameReferences,
  RECEIPTS, REPORT_GROUPS, SALES_ORDERS, TIME_TICKETS, USER_ROLES, VENDOR_BILLS, VENDOR_DETAILS, VENDOR_PAYMENTS, VENDORS,
  addDays, agedPayables, agedReceivables, agingCsv, adjustmentCsv, balances, bankTxnCsv, billBalance, billListCsv, buildCsv, buildDemoBackup, cashDisbursementsCsv, cashReceiptsCsv, chartCsv,
  costCodeCsv, customerLedgerCsv, customerLedgerRows, depositSlipCsv, docSource, docTotal, download, employeeCsv, fmtCell, fmtDate,
  companyInfoCsv, goodsReceiptListCsv, inventoryValuationCsv, invoiceBalance, invoiceRegisterCsv, invoiceTotal, itemCsv, itemValue, jobCostCsv,
  jobCostRows, jobCsv, journalCsv, maxDate, parseDemoBackup, partyCsv, payCheckCsv, paymentListCsv, payrollEarningsCsv, payrollTaxCsv,
  periodCsv, phaseCsv, poListCsv, purchaseJournalCsv, quoteRegisterCsv, receiptListCsv, salesJournalCsv, salesOrderListCsv,
  serialCsv, stockStatus, stockStatusCsv, timeTicketCsv, trialCsv, userCsv, vendorLedgerCsv, vendorLedgerRows,
} from '../demo';
import type { AssemblyBuild, BankTxn, CostCode, DemoBackup, DemoCompany, DemoRole, DemoUser, DepositSlip, DocLine, Employee, GoodsReceipt, Invoice, Item, JEntry, JLine, Job, JobPhase, LedgerRow, Party, PayCheck, PayrollTaxRow, Period, PurchaseOrder, Quote, Receipt, ReportDef, ReportPreset, SalesOrder, SalesPurchDocs, SerialEntry, StockAdjustment, TimeTicket, TrialRow, VendorBill, VendorPayment } from '../demo';


import { FindBox } from '../ui/common';
import { useCompanyDefaults } from '../defaults';
import { isPersisting } from '../session';
import { openHelp } from '../ui/help';
import { WIN } from '../ui/win-theme';

/* Captured window chrome. Placement follows p-43 Maintain Jobs and p-42 Time Tickets;
   labels, tab order and toolbar order mirror the captures. Values and storage stay
   synthetic: nothing is written to job cost, invoicing or payroll. */

const HINT = { color: '#7a7666', fontSize: 11, lineHeight: '15px' } as const;
const SESSION = 'Job details are kept on this screen until you leave it and are not saved with the company. Only job ID, description, customer, inactive flag and estimate are kept in the job list.';

function TBtn({ icon, label, onClick, disabled, title }: {
  icon?: string; label: string; onClick?: () => void; disabled?: boolean; title?: string;
}) {
  return (
    <button type="button" className="btn sm" onClick={onClick} disabled={disabled}
      title={title ?? (onClick ? label : `${label}: Not available yet.`)}>
      {icon && <span aria-hidden="true" style={{ marginRight: 4 }}>{icon}</span>}{label}
    </button>
  );
}

function ReportsMenu({ label = 'Reports ▾', items }: { label?: string; items: { label: string; csv: () => void }[] }) {
  return (
    <details style={{ position: 'relative' }}>
      <summary className="btn sm" style={{ cursor: 'pointer', listStyle: 'none' }} title="Reports are available as CSV downloads only">{label}</summary>
      <div style={{ position: 'absolute', zIndex: 5, right: 0, minWidth: 200, background: '#fff', border: '1px solid #b9c6b4', borderRadius: 4, padding: 4, display: 'grid', gap: 2 }}>
        {items.map(i => <button key={i.label} type="button" className="btn sm" onClick={i.csv}>{i.label}</button>)}
      </div>
    </details>
  );
}

/* ---------- captured chrome for p-43 / p-42 (inline: this file owns no stylesheet) ---------- */

const JW: Record<string, React.CSSProperties> = {
  ...WIN,
};

function Win({ title, bar, caption, onClose, children }: {
  title: string; bar: React.ReactNode; caption?: string; onClose?: () => void; children: React.ReactNode;
}) {
  return (
    <section style={JW.win} aria-label={title}>
      <div style={JW.title}>
        <span aria-hidden="true">❖</span><span>{title}</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" type="button" style={JW.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" type="button" style={JW.tbBtn} aria-label="Maximize" >▢</button>
        {onClose && <button data-window="close" type="button" style={JW.tbBtn} onClick={onClose} aria-label={`Close ${title}`}
          title="Close: collapse this window on screen; nothing is stored">✕</button>}
      </div>
      <div style={JW.menu} aria-hidden="true">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title="In-window menus are not available; use the menu bar above">{m}</span>)}
      </div>
      <div role="toolbar" aria-label={`${title} toolbar`} style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', padding: '4px 8px', borderBottom: '1px solid #b9b3a0' }}>{bar}</div>
      {caption && <div style={JW.caption}>{caption}</div>}
      {children}
    </section>
  );
}

/* ---------- job fields (p-43) ---------- */

const JOB_FIELDS = ['startDate', 'endDate', 'supervisor', 'jobAddress', 'city', 'state', 'zip', 'country', 'jobType', 'po', 'pct',
  'secondContact', 'specialInstr', 'sitePhone', 'contractDate', 'workPhone', 'notes'];
const BLANK_JOB: Record<string, string> = Object.fromEntries(JOB_FIELDS.map(k => [k, '']));
const JOB_TYPES = ['', 'Commercial', 'Residential', 'Service', 'Other'];
const JOB_CUSTOM: [string, string][] = [['secondContact', '1. Second Contact'], ['specialInstr', '2. Special Instruct.'],
  ['sitePhone', '3. Site Phone #'], ['contractDate', '4. Contract Date'], ['workPhone', '5. Work Phone #']];
const JOB_NOTE = 'Notes are not stored with the job.';

export function JobWorkspace({ initialTab }: { initialTab?: string } = {}) {
  const [tab, setTab] = useState<'Jobs' | 'Phases' | 'Tickets' | 'Cost'>((initialTab as 'Jobs' | 'Phases' | 'Tickets' | 'Cost') ?? 'Jobs');
  const [jobs, setJobs] = useState<Job[]>(JOBS);
  const [sel, setSel] = useState(JOBS[0]?.id ?? '');
  const [find, setFind] = useState('');
  const shown = jobs.filter(j => !find || `${j.id} ${j.desc} ${j.customer}`.toLowerCase().includes(find.toLowerCase()));
  // Job IDs change only here: phases, tickets and the job list all follow the new ID.
  function renameJob(from: string, to: string): string {
    if (isPersisting()) return 'Jobs are not saved with a company yet, so Change ID would be lost on reload. Nothing changed.';
    if (to !== from && jobs.some(j => j.id.toUpperCase() === to.toUpperCase())) return 'That Job ID already exists (IDs are not case-sensitive). Nothing changed.';
    renameReferences('job', from, to);
    setJobs(ls => ls.map(j => (j.id === from ? { ...j, id: to } : j)));
    setSel(to);
    return '';
  }
  function deleteJob(id: string): string {
    if (isPersisting()) return 'Jobs are not saved with a company yet, so a delete would be lost on reload. Nothing changed.';
    const uses = referencesTo('job', id);
    if (uses.length) return `${id} cannot be deleted: used by ${uses.map(u => `${u.count} ${u.where}`).join(', ')}. Mark it Closed instead.`;
    deleteRecord('job', id);
    setJobs(ls => ls.filter(j => j.id !== id));
    setSel(jobs.find(j => j.id !== id)?.id ?? '');
    return '';
  }
  const job = jobs.find(j => j.id === sel) ?? jobs[0];
  const draftJob: Job = job ?? { id: 'J001', desc: '', customer: '', status: 'Open', estimate: 0, actual: 0 };
  return (
    <div>
      <div className="page-heading"><div className="eyebrow">Maintain</div><h1>Maintain Jobs</h1><p>Jobs, phases, time tickets and job cost. Job details are kept on this screen until you leave it and are not saved with the company.</p></div>
      <div className="rtoolbar" role="tablist" aria-label="Job sections">
        {(['Jobs', 'Phases', 'Tickets', 'Cost'] as const).map(t => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'btn primary' : 'btn'} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {tab === 'Jobs' && (
        <div>
          <div className="rtoolbar">
            <FindBox find={find} onFind={setFind} />
            <span className="muted">Select job, then maintain details below.</span>
            <span className="spacer" />
            <button className="btn" onClick={() => download('job-list.csv', jobCsv(shown))}>Export CSV</button>
          </div>
          <table className="grid" id="job-list">
            <thead><tr><th scope="col">Job ID</th><th scope="col">Description</th><th scope="col">Customer ID</th><th scope="col">Status</th><th scope="col" className="num">Estimated expenses</th><th scope="col" className="num">Actual expenses</th><th scope="col"><span className="vh">Maintain</span></th></tr></thead>
            <tbody>
              {shown.map(j => <tr key={j.id} className={j.id === sel ? 'group-row' : undefined}><td>{j.id}</td><td>{j.desc}</td><td>{j.customer || '—'}</td><td>{j.status}</td><td className="num">{j.estimate.toFixed(2)}</td><td className="num">{j.actual.toFixed(2)}</td><td><button className="btn sm" aria-label={`Maintain ${j.id}`} onClick={() => setSel(j.id)}>Maintain</button></td></tr>)}
              {shown.length === 0 && <tr><td colSpan={7}>No jobs match. Clear the Find box.</td></tr>}
            </tbody>
          </table>
          <JobMaintain key={draftJob.id} job={draftJob} jobIds={jobs.map(j => j.id)} onPick={setSel} onRename={renameJob} onDelete={deleteJob}
            onSave={p => { setJobs(ls => (ls.some(x => x.id === p.id) ? ls.map(x => (x.id === p.id ? p : x)) : [...ls, p])); }} />
        </div>
      )}
      {tab === 'Phases' && <PhasePane />}
      {tab === 'Tickets' && <TicketPane onClose={() => setTab('Jobs')} />}
      {tab === 'Cost' && <JobCostPane jobs={jobs} />}
    </div>
  );
}

function PhasePane() {
  const [phases, setPhases] = useState<JobPhase[]>(JOB_PHASES);
  const [job, setJob] = useState(JOBS[0]?.id ?? '');
  const [code, setCode] = useState(COST_CODES[0]?.code ?? '');
  const [desc, setDesc] = useState('');
  const [estimate, setEstimate] = useState('');
  const [err, setErr] = useState('');
  const shown = phases.filter(p => p.job === job);
  function add() {
    const v = Number(estimate);
    if (!desc.trim() || !(v >= 0)) { setErr('Enter a description and a non-negative estimate.'); return; }
    setPhases(ls => [...ls, { id: `${job}-${String(ls.length + 1).padStart(2, '0')}`, job, code, desc: desc.trim(), estimate: v, actual: 0 }]);
    setDesc(''); setEstimate(''); setErr('');
  }
  return (
    <div>
      <div className="form">
        <label className="fld"><span>Job</span><select id="jobs-phase-job" name="phaseJob" value={job} onChange={e => setJob(e.target.value)}>{JOBS.map(j => <option key={j.id} value={j.id}>{j.id} — {j.desc}</option>)}</select></label>
        <label className="fld"><span>Cost code</span><select id="jobs-phase-code" name="phaseCostCode" value={code} onChange={e => setCode(e.target.value)}>{COST_CODES.map(c => <option key={c.code} value={c.code}>{c.code} — {c.desc}</option>)}</select></label>
        <label className="fld"><span>Phase description</span><input id="jobs-phase-desc" name="phaseDesc" value={desc} onChange={e => setDesc(e.target.value)} /></label>
        <label className="fld"><span>Estimate</span><input id="jobs-phase-estimate" name="phaseEstimate" className="num" type="number" min="0" step="0.01" value={estimate} onChange={e => setEstimate(e.target.value)} /></label>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row-end"><button className="btn primary" onClick={add}>Add phase</button><span className="spacer" /><button className="btn" onClick={() => download(`phases-${job}.csv`, phaseCsv(shown))}>Export CSV</button></div>
      <h2 className="h2">Phases for {job}</h2>
      <table className="grid">
        <thead><tr><th scope="col">Phase ID</th><th scope="col">Cost code</th><th scope="col">Description</th><th scope="col" className="num">Estimated expenses</th><th scope="col" className="num">Actual expenses</th></tr></thead>
        <tbody>
          {shown.map(p => <tr key={p.id}><td>{p.id}</td><td>{p.code}</td><td>{p.desc}</td><td className="num">{p.estimate.toFixed(2)}</td><td className="num">{p.actual.toFixed(2)}</td></tr>)}
          {shown.length === 0 && <tr><td colSpan={5}>No phases for this job. Add one above.</td></tr>}
        </tbody>
      </table>
      <p className="muted">Phases are kept on this tab until you leave it and are not saved with the company. Cost code maintenance, detailed estimates and retainage are not available yet.</p>
    </div>
  );
}

function TicketPane({ onClose }: { onClose?: () => void } = {}) {
  const [tickets, setTickets] = useState<TimeTicket[]>(TIME_TICKETS);
  const [date, setDate] = useState('2026-12-05');
  const [employee, setEmployee] = useState(EMPLOYEES[0]?.id ?? '');
  const [job, setJob] = useState(JOBS[0]?.id ?? '');
  const [hours, setHours] = useState('');
  const [desc, setDesc] = useState('');
  const [whose, setWhose] = useState<'Employee' | 'Vendor'>('Employee');
  const [appliedTo, setAppliedTo] = useState('To a Customer Invoice');
  const [customer, setCustomer] = useState(JOBS[0]?.customer ?? '');
  const [activity, setActivity] = useState(ITEMS[1]?.id ?? ITEMS[0]?.id ?? '');
  const [timeMode, setTimeMode] = useState<'Enter time' | 'Calculate time'>('Enter time');
  const [billingStatus, setBillingStatus] = useState('Billable');
  const [billingType, setBillingType] = useState('Employee Rate');
  const [payLevel, setPayLevel] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const nextId = `T${String(tickets.reduce((n, t) => Math.max(n, Number(t.id.replace(/\D/g, '')) || 0), 0) + 1).padStart(3, '0')}`;
  const emp = EMPLOYEES.find(e => e.id === employee);
  const act = ITEMS.find(i => i.id === activity);
  const rate = billingType === 'Employee Rate' ? (emp?.rate ?? 0) : billingType === 'Activity Rate' ? (act?.price ?? 0) : 0;
  const amount = (Number(hours) || 0) * rate;
  function add() {
    const h = Number(hours);
    if (!(h > 0) || h > 24) { setErr('Enter hours between 0 and 24.'); return; }
    if (!desc.trim()) { setErr('Enter a description.'); return; }
    setTickets(ls => [...ls, { id: nextId, date, employee, job, hours: h, desc: desc.trim() }]);
    setHours(''); setDesc(''); setErr('');
    setInfo(`Ticket ${nextId} added. Tickets are kept on this tab until you leave it and are not saved with the company. Customer, activity, billing and payroll fields are not stored with the ticket.`);
  }
  function blank() {
    setDate('2026-12-05'); setHours(''); setDesc(''); setErr('');
    setInfo('Blank ticket ready. Save adds it to the session list below.');
  }
  return (
    <Win title="Time Tickets" caption="Time Tickets" onClose={onClose} bar={<>
        <TBtn icon="✚" label="New" onClick={blank} title="Start a blank ticket in this session" />
        <TBtn icon="▤" label="List" onClick={() => document.getElementById('ticket-list')?.scrollIntoView({ block: 'start' })} title="Scroll to the ticket list below" />
        <TBtn icon="🗓" label="Timesheet" disabled title="Weekly timesheets are not available yet; enter and list tickets on this tab" />
        <TBtn icon="💾" label="Save" onClick={add} title="Save this ticket into the session list; hours must be over 0 and up to 24, and a description is required" />
        <TBtn icon="✕" label="Delete" disabled title="Tickets cannot be deleted from the list" />
        <ReportsMenu items={[{ label: 'Time ticket register (CSV)', csv: () => download('time-tickets.csv', timeTicketCsv(tickets)) }]} />
        <TBtn icon="?" label="Help" onClick={() => openHelp('time-tickets')} title="Help: how this window works" />
        <span className="spacer" />
        <button type="button" className="btn sm" disabled title="Tickets cannot be selected here; the list below shows every ticket">‹</button>
        <button type="button" className="btn sm" disabled title="Tickets cannot be selected here; the list below shows every ticket">›</button>
      </>}>
      <div className="criteria" role="status" style={{ display: 'flex', gap: 24, flexWrap: 'wrap', fontWeight: 700 }}>
        <span>Ticket Number: {nextId}</span>
        <span>Has this ticket been applied to an invoice? No</span>
      </div>
      <fieldset style={{ border: '1px solid #9aa59a', padding: '10px 12px', margin: '10px 0 0' }}>
        <legend style={{ fontSize: 12, fontWeight: 700, padding: '0 4px' }}>Whose Time Is To Be Billed?</legend>
        <div className="form">
          <div className="fld">
            <div style={{ display: 'flex', gap: 12 }}>
              <label className="check"><input type="radio" name="ticket-whose" checked={whose === 'Employee'} onChange={() => setWhose('Employee')} />Employee</label>
              <label className="check" title="Vendor time tickets are not available yet; a ticket always records the employee"><input type="radio" name="ticket-whose" checked={whose === 'Vendor'} onChange={() => setWhose('Vendor')} />Vendor</label>
            </div>
          </div>
          <label className="fld"><span>*Employee ID</span><select id="ticket-employee" name="ticketEmployee" value={employee} onChange={e => setEmployee(e.target.value)}>{EMPLOYEES.map(x => <option key={x.id} value={x.id}>{x.id}</option>)}</select></label>
          <label className="fld"><span>Employee name</span><input id="ticket-employee-name" name="ticketEmployeeName" value={emp?.name ?? ''} readOnly /></label>
        </div>
        {whose === 'Vendor' && <p style={HINT}>Vendor time tickets are not available yet; the ticket records the employee.</p>}
      </fieldset>
      <fieldset style={{ border: '1px solid #9aa59a', padding: '10px 12px', margin: '10px 0 0' }}>
        <legend style={{ fontSize: 12, fontWeight: 700, padding: '0 4px' }}>Why Is This Ticket Being Recorded?</legend>
        <div className="form">
          <label className="fld"><span>To be applied</span><select id="ticket-applied-to" name="ticketAppliedTo" value={appliedTo} onChange={e => setAppliedTo(e.target.value)} title="Tickets are not applied to an invoice or job"><option>To a Customer Invoice</option><option>To a Job</option></select></label>
          <label className="fld"><span>*Customer ID</span><select id="ticket-customer" name="ticketCustomer" value={customer} onChange={e => setCustomer(e.target.value)} title="The ticket keeps the job, not the customer"><option value="">— none —</option>{CUSTOMERS.map(c => <option key={c.id} value={c.id}>{c.id}</option>)}</select></label>
          <label className="fld"><span>Customer name</span><input id="ticket-customer-name" name="ticketCustomerName" value={CUSTOMERS.find(c => c.id === customer)?.name ?? ''} readOnly /></label>
        </div>
      </fieldset>
      <fieldset style={{ border: '1px solid #9aa59a', padding: '10px 12px', margin: '10px 0 0' }}>
        <legend style={{ fontSize: 12, fontWeight: 700, padding: '0 4px' }}>Ticket Details</legend>
        <div className="form">
          <label className="fld"><span>*Activity Item</span><select id="ticket-activity" name="ticketActivity" value={activity} onChange={e => setActivity(e.target.value)} title="The ticket keeps the description, not the activity item">{ITEMS.map(i => <option key={i.id} value={i.id}>{i.id} — {i.desc}</option>)}</select></label>
          <label className="fld"><span>Activity name</span><input id="ticket-activity-name" name="ticketActivityName" value={act?.desc ?? ''} readOnly /></label>
          <label className="fld fld-wide"><span>Invoice description</span>
            <textarea id="ticket-desc" name="ticketDesc" value={desc} onChange={e => setDesc(e.target.value)} rows={5}
              style={{ padding: 7, border: '1px solid #b9c6b4', borderRadius: 4, font: 'inherit' }} />
          </label>
          <label className="fld"><span>Job</span><select id="ticket-job" name="ticketJob" aria-label="Job" value={job} onChange={e => { setJob(e.target.value); setCustomer(JOBS.find(j => j.id === e.target.value)?.customer ?? ''); }}>{JOBS.map(j => <option key={j.id} value={j.id}>{j.id} — {j.desc}</option>)}</select></label>
        </div>
      </fieldset>
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16, alignItems: 'start' }}>
      <fieldset style={{ border: '1px solid #9aa59a', padding: '10px 12px', margin: '10px 0 0' }}>
        <legend style={{ fontSize: 12, fontWeight: 700, padding: '0 4px' }}>Time Details</legend>
        <div className="form">
          <label className="fld"><span>*Ticket date</span><input id="ticket-date" name="ticketDate" type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} /></label>
          <div className="fld">
            <div style={{ display: 'flex', gap: 12 }}>
              <label className="check"><input type="radio" name="ticket-time" checked={timeMode === 'Enter time'} onChange={() => setTimeMode('Enter time')} />Enter time</label>
              <label className="check"><input type="radio" name="ticket-time" checked={timeMode === 'Calculate time'} onChange={() => setTimeMode('Calculate time')} />Calculate time</label>
            </div>
          </div>
          <label className="fld"><span>Duration</span><input id="ticket-hours" name="ticketHours" className="num" type="number" min="0" max="24" step="0.25" value={hours} onChange={e => setHours(e.target.value)} /></label>
          <div className="fld"><span>Timer</span>
            <button type="button" className="btn sm" disabled title="Timer is not available yet; type the duration">Start Timer</button>
          </div>
        </div>
        {timeMode === 'Calculate time' && <p style={HINT}>Calculate time is not available yet; type the duration directly.</p>}
      </fieldset>
      <fieldset style={{ border: '1px solid #9aa59a', padding: '10px 12px', margin: '10px 0 0' }}>
        <legend style={{ fontSize: 12, fontWeight: 700, padding: '0 4px' }}>Billing Details</legend>
        <div className="form">
          <label className="fld"><span>Billing status</span><select id="ticket-billing-status" name="ticketBillingStatus" value={billingStatus} onChange={e => setBillingStatus(e.target.value)} title="Billing status is not stored with the ticket">{['Billable', 'Non-Billable', 'No Charge', 'Hold'].map(o => <option key={o}>{o}</option>)}</select></label>
          <label className="fld"><span>Billing type</span><select id="ticket-billing-type" name="ticketBillingType" value={billingType} onChange={e => setBillingType(e.target.value)} title="Billing type is not stored with the ticket">{['Employee Rate', 'Activity Rate', 'Override', 'Flat Fee'].map(o => <option key={o}>{o}</option>)}</select></label>
          <label className="fld"><span>Billing rate</span><input id="ticket-billing-rate" name="ticketBillingRate" className="num" value={rate.toFixed(2)} readOnly title="Derived from the selected employee or activity; not stored with the ticket" /></label>
          <label className="fld"><span>Unit duration</span><input id="ticket-unit-duration" name="ticketUnitDuration" className="num" value="1.00" readOnly title="Units are not stored with the ticket" /></label>
          <label className="fld"><span>Billing amount</span><input id="ticket-billing-amount" name="ticketBillingAmount" className="num" value={amount.toFixed(2)} readOnly title="Calculated for display; not stored or posted to invoicing" /></label>
        </div>
        <p style={HINT}>Billing fields are calculated for display only. The ticket keeps date, employee, job, hours and description; it is not posted to invoicing.</p>
      </fieldset>
      </div>
      <fieldset style={{ border: '1px solid #9aa59a', padding: '10px 12px', margin: '10px 0 0' }}>
        <legend style={{ fontSize: 12, fontWeight: 700, padding: '0 4px' }}>Payroll Details</legend>
        <div className="form">
          <label className="fld"><span>Pay level</span><select id="ticket-pay-level" name="ticketPayLevel" value={payLevel} onChange={e => setPayLevel(e.target.value)} title="The pay level is not stored with the ticket"><option value="">— none —</option><option>Level 1</option><option>Level 2</option></select></label>
          <div className="fld"><span>Payroll</span>
            <label className="check" title="Tickets are not posted to payroll"><input id="ticket-applied-payroll" name="ticketAppliedPayroll" type="checkbox" disabled />Has this ticket been applied to Payroll?</label>
          </div>
        </div>
      </fieldset>
      {err && <p className="err" role="alert">{err}</p>}
      {info && <p className="ok" role="status">{info}</p>}
      <div className="row-end"><button className="btn primary" onClick={add}>Add ticket</button><span className="spacer" /><button className="btn" onClick={() => download('time-tickets.csv', timeTicketCsv(tickets))}>Export CSV</button></div>
      <h2 className="h2" id="ticket-list">Time tickets</h2>
      <table className="grid">
        <thead><tr><th scope="col">Ticket</th><th scope="col">Date</th><th scope="col">Employee</th><th scope="col">Job</th><th scope="col" className="num">Hours</th><th scope="col">Description</th></tr></thead>
        <tbody>
          {tickets.map(t => <tr key={t.id}><td>{t.id}</td><td>{t.date}</td><td>{t.employee}</td><td>{t.job}</td><td className="num">{t.hours.toFixed(2)}</td><td>{t.desc}</td></tr>)}
          {tickets.length === 0 && <tr><td colSpan={6}>No time tickets. Add one above.</td></tr>}
        </tbody>
      </table>
      <p className="muted">Tickets are kept on this tab until you leave it and are not saved with the company. Customer, activity, billing and payroll values are not stored with tickets. Timesheets are not available yet. Tickets are not posted to payroll, invoicing or job cost.</p>
    </Win>
  );
}
function JobCostPane({ jobs }: { jobs: Job[] }) {
  const [tickets] = useState<TimeTicket[]>(TIME_TICKETS);
  const rows = jobCostRows(jobs, tickets, EMPLOYEES);
  return (
    <div>
      <div className="rtoolbar"><span className="muted">Estimates vs actuals with ticket hours valued at employee rates.</span><span className="spacer" /><button className="btn" onClick={() => download('job-cost.csv', jobCostCsv(rows))}>Export CSV</button></div>
      <table className="grid">
        <thead><tr><th scope="col">Job</th><th scope="col">Description</th><th scope="col" className="num">Estimate</th><th scope="col" className="num">Actual</th><th scope="col" className="num">Ticket hrs</th><th scope="col" className="num">Ticket value</th></tr></thead>
        <tbody>
          {rows.map(r => <tr key={r.job}><td>{r.job}</td><td>{r.desc}</td><td className="num">{r.estimate.toFixed(2)}</td><td className="num">{r.actual.toFixed(2)}</td><td className="num">{r.ticketHours.toFixed(2)}</td><td className="num">{r.ticketValue.toFixed(2)}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6}>No jobs. Maintain one on the Jobs tab.</td></tr>}
        </tbody>
      </table>
      <p className="muted">Tickets do not feed actual expenses.</p>
    </div>
  );
}

export function JobMaintain({ job, onSave, jobIds, onPick, onRename, onDelete }: {
  job: Job; onSave: (j: Job) => void; jobIds?: string[]; onPick?: (id: string) => void;
  onRename?: (from: string, to: string) => string; onDelete?: (id: string) => string;
}) {
  const [idOpen, setIdOpen] = useState(false);
  const [idNew, setIdNew] = useState(job.id);
  const [idErr, setIdErr] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const ids = jobIds ?? [];
  const [companyDefaults] = useCompanyDefaults();
  const jobCustom = JOB_CUSTOM.map(([key, fallback], i) => ({
    key, label: companyDefaults.jobs.custom.labels[i] || fallback.replace(/^\d+\.\s*/, ''),
    enabled: companyDefaults.jobs.custom.enabled[i],
  }));
  const [open, setOpen] = useState(true);
  const [draftId, setDraftId] = useState(job.id);
  const [desc, setDesc] = useState(job.desc);
  const [customer, setCustomer] = useState(job.customer);
  const [inactive, setInactive] = useState(job.status === 'Closed');
  const [estimate, setEstimate] = useState(String(job.estimate));
  const [usePhases, setUsePhases] = useState(false);
  const [f, setF] = useState<Record<string, string>>(() => ({
    ...BLANK_JOB, pct: job.estimate > 0 ? ((job.actual / job.estimate) * 100).toFixed(2) : '0.00',
  }));
  const [tab, setTab] = useState<'General' | 'Estimated Expenses & Revenue' | 'Notes'>('General');
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const set = (k: string, v: string) => setF(s => ({ ...s, [k]: v }));
  const phases = JOB_PHASES.filter(p => p.job === job.id);
  const tickets = TIME_TICKETS.filter(t => t.job === job.id);
  const costs = jobCostRows([job], tickets, EMPLOYEES)[0];
  const comboIds = ids.includes(draftId) ? ids : [...ids, draftId].filter(Boolean);

  function blank() {
    const top = ids.reduce((n, id) => Math.max(n, Number(id.replace(/\D/g, '')) || 0), 0);
    setDraftId(`J${String(top + 1).padStart(3, '0')}`);
    setDesc(''); setCustomer(''); setInactive(false); setEstimate('0'); setUsePhases(false);
    setF({ ...BLANK_JOB }); setTab('General'); setBad(false);
    setMsg('Blank job ready. Save adds it to the session list; nothing is written to a database.');
  }
  function save(alsoNew = false) {
    const v = Number(estimate);
    if (!draftId.trim() || !desc.trim() || !(v >= 0)) { setBad(true); setMsg('Enter a job ID, a description and a non-negative estimated expense before saving.'); return; }
    onSave({ ...job, id: draftId.trim(), desc: desc.trim(), customer, status: inactive ? 'Closed' : 'Open', estimate: v });
    setBad(false);
    if (alsoNew) blank();
    else setMsg(`${draftId.trim()} is kept on this screen until you leave it and is not saved with the company.`);
  }
  function step(d: number) {
    if (!ids.length || !onPick) return;
    const i = Math.max(ids.indexOf(job.id), 0);
    const next = ids[(i + d + ids.length) % ids.length];
    if (next && next !== job.id) onPick(next);
  }

  if (!open) {
    return (
      <section className="entry-card" aria-label="Maintain Jobs (closed)">
        <p className="muted">Maintain Jobs closed.</p>
        <button className="btn" onClick={() => setOpen(true)}>Reopen Maintain Jobs</button>
      </section>
    );
  }

  const panel = { background: '#f7f5ea', border: '1px solid #9aa59a', padding: '10px 12px' };

  return (
    <Win title="Maintain Jobs" caption="Maintain Jobs" onClose={() => setOpen(false)} bar={<>
        <TBtn icon="✕" label="Close" onClick={() => setOpen(false)} title="Close this window; the job list above stays open" />
        <TBtn icon="✚" label="New" onClick={blank} title="Start a blank job record in this session" />
        <TBtn icon="▤" label="List" onClick={() => document.getElementById('job-list')?.scrollIntoView({ block: 'start' })} title="Scroll to the job list above" />
        <TBtn icon="💾" label="Save" onClick={() => save()} />
        <TBtn icon="💾" label="Save & New" onClick={() => save(true)} title="Save this job, then start a blank one" />
        <TBtn icon="✕" label="Delete" onClick={() => { setActionMsg(''); const e = onDelete?.(job.id) ?? ''; setActionMsg(e); }} title="Delete this job if no phase or ticket refers to it" />
        <TBtn icon="⇄" label="Change ID" onClick={() => { setActionMsg(''); setIdErr(''); setIdNew(job.id); setIdOpen(true); }} title="Rename this job ID and every phase and ticket that uses it" />
        <ReportsMenu items={[
          { label: 'Job cost (CSV)', csv: () => download(`job-${job.id}-cost.csv`, jobCostCsv([costs])) },
          { label: 'Phases (CSV)', csv: () => download(`job-${job.id}-phases.csv`, phaseCsv(phases)) },
          { label: 'Job list (CSV)', csv: () => download('job-list.csv', jobCsv(JOBS)) },
        ]} />
        <TBtn icon="?" label="Help" onClick={() => openHelp('jobs')} title="Help: how this window works" />
      </>}>
      {idOpen && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Change Job ID">
          <div className="dialog">
            <div className="dialog-title"><span>Change Job ID</span><button className="x" onClick={() => setIdOpen(false)} aria-label="Close Change Job ID">✕</button></div>
            <p>Every phase and time ticket for {job.id} follows the new ID.</p>
            <div className="form">
              <label className="fld"><span>New Job ID</span><input id="job-maint-new-id" name="newJobId" value={idNew} onChange={e => setIdNew(e.target.value)} aria-label="New Job ID" /></label>
              {idErr && <p className="alert" role="alert">{idErr}</p>}
            </div>
            <div className="row-end">
              <button className="btn" onClick={() => setIdOpen(false)}>Cancel</button>
              <button className="btn primary" onClick={() => {
                const next = idNew.trim();
                if (!next) { setIdErr('The new ID cannot be blank or spaces only. Nothing changed.'); return; }
                if (next.length > 20) { setIdErr('Job ID is limited to 20 characters in this demo.'); return; }
                const e = onRename?.(job.id, next) ?? '';
                if (e) { setIdErr(e); return; }
                setIdOpen(false);
              }}>OK</button>
            </div>
          </div>
        </div>
      )}
      {actionMsg && <p role="alert" style={{ margin: '0 0 8px', color: '#8a1f11', fontWeight: 600 }}>{actionMsg}</p>}
      <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 24, rowGap: 8, padding: '10px 12px' }}>
        <div style={{ display: 'grid', rowGap: 8, alignContent: 'start' }}>
        <div className="fld"><span>*Job ID:</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <select id="job-maint-id" name="jobId" value={draftId} aria-label="Job ID"
              onChange={e => { const id = e.target.value; if (comboIds.includes(id) && id !== draftId) { setDraftId(id); if (ids.includes(id)) onPick?.(id); } }}
              title={onPick ? 'Lookup: choose another job from this session list' : 'This window shows the job selected in the list above'}>
              {comboIds.map(id => <option key={id} value={id}>{id}</option>)}
            </select>
            <button type="button" className="btn sm" onClick={() => step(-1)} disabled={!onPick || ids.length < 2}
              title={onPick ? 'Previous job in this session' : 'Pick another job in the list above'}>‹</button>
            <button type="button" className="btn sm" onClick={() => step(1)} disabled={!onPick || ids.length < 2}
              title={onPick ? 'Next job in this session' : 'Pick another job in the list above'}>›</button>
          </div>
        </div>
        <label className="fld"><span>Description:</span><input id="job-maint-desc" name="jobDesc" value={desc} onChange={e => setDesc(e.target.value)} /></label>
        <label className="check" style={{ marginLeft: 24 }}
          title="Phases always show on the Phases tab; this flag is not stored"><input id="job-maint-use-phases" name="usePhases" type="checkbox" checked={usePhases} onChange={e => setUsePhases(e.target.checked)} />Use phases to track job in more detail</label>
        </div>
        <div style={{ display: 'grid', rowGap: 8, alignContent: 'start' }}>
        <label className="fld"><span>Start Date:</span><input id="job-maint-start-date" name="jobStartDate" type="date" value={f.startDate} onChange={e => set('startDate', e.target.value)} title="Job dates are not stored with the job" /></label>
        <label className="fld"><span>End Date:</span><input id="job-maint-end-date" name="jobEndDate" type="date" value={f.endDate} onChange={e => set('endDate', e.target.value)} title="Job dates are not stored with the job" /></label>
        <label className="check"><input id="job-maint-inactive" name="jobInactive" type="checkbox" checked={inactive} onChange={e => setInactive(e.target.checked)} />Inactive</label>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Maintain Jobs sections">
        {(['General', 'Estimated Expenses & Revenue', 'Notes'] as const).map(t => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {msg && <p className={bad ? 'err' : 'ok'} role={bad ? 'alert' : 'status'}>{msg}</p>}
      {tab === 'General' && <div style={panel}>
        <div className="form">
          <label className="fld"><span>Supervisor</span><input id="job-maint-supervisor" name="jobSupervisor" value={f.supervisor} onChange={e => set('supervisor', e.target.value)} title="The supervisor is not stored with the job" /></label>
          <label className="fld"><span>For Customer</span><select id="job-maint-customer" name="jobCustomer" value={customer} onChange={e => setCustomer(e.target.value)}><option value="">— none —</option>{CUSTOMERS.map(c => <option key={c.id} value={c.id}>{c.id} — {c.name}</option>)}</select></label>
          <label className="fld"><span>Job Address</span><input id="job-maint-address" name="jobAddress" value={f.jobAddress} onChange={e => set('jobAddress', e.target.value)} title="The job address is not stored with the job" /></label>
          <div className="fld"><span>City, ST, Zip</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <input id="job-maint-city" name="jobCity" aria-label="City" value={f.city} onChange={e => set('city', e.target.value)} style={{ flex: 2 }} title="Not stored with the job" />
              <input id="job-maint-state" name="jobState" aria-label="State" value={f.state} onChange={e => set('state', e.target.value)} style={{ flex: 1 }} title="Not stored with the job" />
              <input id="job-maint-zip" name="jobZip" aria-label="Zip" value={f.zip} onChange={e => set('zip', e.target.value)} style={{ flex: 1 }} title="Not stored with the job" />
            </div>
          </div>
          <label className="fld"><span>Country</span><input id="job-maint-country" name="jobCountry" value={f.country} onChange={e => set('country', e.target.value)} title="Not stored with the job" /></label>
          <label className="fld"><span>Job Type</span><select id="job-maint-type" name="jobType" value={f.jobType} onChange={e => set('jobType', e.target.value)} title="The job type is not stored with the job">{JOB_TYPES.map(t => <option key={t} value={t}>{t || '— none —'}</option>)}</select></label>
          <label className="fld"><span>PO Number</span><input id="job-maint-po" name="jobPo" value={f.po} onChange={e => set('po', e.target.value)} title="The PO number is not stored with the job" /></label>
          <label className="fld"><span>Percent Complete</span><input id="job-maint-pct" name="jobPercentComplete" className="num" type="number" min="0" max="100" step="0.01" value={f.pct} onChange={e => set('pct', e.target.value)} title="Percent complete is not stored with the job; the default is actual over estimated expenses" /></label>
          <div className="fld"><span>Beginning balances</span>
            <button type="button" className="btn sm" disabled title="Beginning balances are not available yet; jobs open with zero beginning balances">Job Beginning Balances</button>
          </div>
        </div>
        <section className="entry-card" aria-label="Customizable Fields" style={{ margin: '12px 0 0', background: '#fbf9f3' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 13 }}>Customizable Fields</h3>
          <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 24, rowGap: 8 }}>
            {[jobCustom.slice(0, 3), jobCustom.slice(3)].map((col, i) => (
              <div key={i} style={{ display: 'grid', rowGap: 8, alignContent: 'start' }}>
                {col.map(({ key, label, enabled }) => (
                  <label className="fld" key={key}><span>{label || '—'}</span><input id={`job-maint-custom-${key}`} name={`jobCustom-${key}`} value={f[key]} disabled={!enabled} onChange={e => set(key, e.target.value)} title={enabled ? 'Custom field values are not stored with the job' : 'This custom field is disabled in Job Defaults'} /></label>
                ))}
              </div>
            ))}
          </div>
          <button type="button" className="link" disabled title="Custom-field labels cannot be changed here">Customize these fields for your business</button>
        </section>
      </div>}
      {tab === 'Estimated Expenses & Revenue' && <div style={panel}>
        <div className="form">
          <label className="fld"><span>Estimated expenses</span><input id="job-maint-estimate" name="jobEstimate" className="num" type="number" min="0" step="0.01" value={estimate} onChange={e => setEstimate(e.target.value)} /></label>
          <label className="fld"><span>Actual expenses (not from postings)</span><input id="job-maint-actual" name="jobActual" value={job.actual.toFixed(2)} readOnly /></label>
          <label className="fld"><span>Estimated revenue</span><input id="job-maint-revenue" name="jobRevenue" value="—" readOnly title="Revenue estimates are not available yet" /></label>
        </div>
        <p style={HINT}>Job details are kept on this screen until you leave it and are not saved with the company.</p>
        <table className="grid"><thead><tr><th scope="col">Phase</th><th scope="col">Cost code</th><th scope="col">Description</th><th scope="col" className="num">Estimated expenses</th><th scope="col" className="num">Actual expenses</th></tr></thead><tbody>
          {phases.map(p => <tr key={p.id}><td>{p.id}</td><td>{p.code}</td><td>{p.desc}</td><td className="num">{p.estimate.toFixed(2)}</td><td className="num">{p.actual.toFixed(2)}</td></tr>)}
          {!phases.length && <tr><td colSpan={5}>No phases for this job.</td></tr>}
        </tbody></table>
        <div className="status-cards">
          <div className="status-card"><span>Estimated expenses</span><strong>{costs.estimate.toFixed(2)}</strong></div>
          <div className="status-card"><span>Actual expenses</span><strong>{costs.actual.toFixed(2)}</strong></div>
          <div className="status-card"><span>Ticket hours</span><strong>{costs.ticketHours.toFixed(2)}</strong></div>
          <div className="status-card"><span>Illustrative ticket value</span><strong>{costs.ticketValue.toFixed(2)}</strong></div>
        </div>
      </div>}
      {tab === 'Notes' && <div style={panel}>
        <p style={HINT}>{JOB_NOTE}</p>
        <label className="fld"><span>Notes (not stored with the job)</span>
          <textarea id="job-maint-notes" name="jobNotes" value={f.notes} onChange={e => set('notes', e.target.value)} rows={5} style={{ padding: 7, border: '1px solid #b9c6b4', borderRadius: 4, font: 'inherit' }} />
        </label>
      </div>}
      <p className="muted">{SESSION}</p>
    </Win>
  );
}

/* ---------- sales: quotes, orders, invoices, receipts, customer ledgers ---------- */

