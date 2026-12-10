import { Fragment, useEffect, useMemo, useState } from 'react';
import { checkPage, formContext, showForm } from './forms';
import { isPersisting, useSessionState } from '../session';
import {
  ASSEMBLY_COMPONENTS, BANK_TXNS, COMPANY_INFO, COST_CODES, CUSTOMER_DETAILS, CUSTOMERS, DEMO_USERS, EMPLOYEES,
  GOODS_RECEIPTS, INVOICES, ITEM_CLASSES, ITEMS, JOB_PHASES, JOBS, PAYROLL_TAX_ROWS, PAY_CHECKS, PERIODS, PURCHASE_ORDERS, QUOTES,
  REPORT_GROUPS, SALES_ORDERS, TIME_TICKETS, USER_ROLES, VENDOR_BILLS, VENDOR_DETAILS, VENDOR_PAYMENTS, VENDORS,
  addDays, agedPayables, agedReceivables, agingCsv, adjustmentCsv, balances, bankTxnCsv, billBalance, billListCsv, buildCsv, buildDemoBackup, cashDisbursementsCsv, cashReceiptsCsv, chartCsv,
  costCodeCsv, customerLedgerCsv, customerLedgerRows, depositSlipCsv, depositLinesFor, depositProblem, docSource, docTotal, download, employeeCsv, fmtCell, fmtDate,
  companyInfoCsv, goodsReceiptListCsv, inventoryValuationCsv, invoiceBalance, invoiceRegisterCsv, invoiceTotal, itemCsv, itemValue, jobCostCsv, liveChart,
  jobCostRows, jobCsv, journalCsv, maxDate, openDepositReceipts, parseDemoBackup, partyCsv, payCheckCsv, paymentListCsv, payrollEarningsCsv, payrollTaxCsv,
  periodCsv, phaseCsv, poListCsv, purchaseJournalCsv, quoteRegisterCsv, receiptListCsv, salesJournalCsv, salesOrderListCsv,
  savedDeposits, savedReceipts,
  bankRegisterRows, checkKey, checkNumberInUse, checkVoidEntry, documentEntry, nextCheckNumber,
  periodProblem,
  serialCsv, stockStatus, stockStatusCsv, timeTicketCsv, trialCsv, userCsv, vendorLedgerCsv, vendorLedgerRows,
} from '../demo';
import type { AssemblyBuild, BankCheck, BankRec, BankTxn, CostCode, DemoBackup, DemoCompany, DemoRole, DemoUser, DepositSlip, DocLine, Employee, GoodsReceipt, Invoice, Item, JEntry, JLine, Job, JobPhase, LedgerRow, Party, PayCheck, PayrollTaxRow, Period, PurchaseOrder, Quote, Receipt, RegisterRow, ReportDef, ReportPreset, SalesOrder, SalesPurchDocs, SerialEntry, StockAdjustment, TimeTicket, TrialRow, VendorBill, VendorPayment } from '../demo';
import { openHelp } from '../ui/help';
import { WIN } from '../ui/win-theme';
import { fromCents, roundMoney, sumCents, toCents } from '../money';



// Offset-account pickers read the open company's chart at render time. The sample
// fixture's 6100/6200/6300 rows exist in no other company, so nothing is invented.
const EXPENSE_TYPES = ['Expense', 'Other Expense'];
const INCOME_TYPES = ['Income', 'Other Income'];
function liveAccounts(types: string[]): string[] {
  return liveChart().filter(a => !a.inactive && types.includes(a.type)).map(a => `${a.id} — ${a.desc}`);
}
function firstAccount(types: string[]): string {
  const a = liveChart().find(x => !x.inactive && types.includes(x.type));
  return a ? `${a.id} — ${a.desc}` : '—';
}

export function ReconcileWorkspace({ initialTab, entries = [], onJournal, onReceiveMoney }: {
  initialTab?: string; entries?: JEntry[]; onJournal?: (entry: Omit<JEntry, 'id'>) => boolean; onReceiveMoney?: () => void;
} = {}) {
  const [tab, setTab] = useState(initialTab ?? 'Banking Tasks');
  // Session store, not autosaved: a void or payee set here must still print from the Forms window after navigating away.
  // The sample fixture only seeds an unsaved company; a saved company reads its own journal.
  const [rows, setRows] = useSessionState<BankTxn[]>('bank.rows', isPersisting() ? [] : BANK_TXNS, false);
  // Deposit tickets and written checks are records, so a saved company keeps them across reload.
  const [deposits, setDeposits] = useSessionState<DepositSlip[]>('bank.deposits', []);
  const [checks, setChecks] = useSessionState<BankCheck[]>('bank.checks', []);
  const [recs, setRecs] = useSessionState<BankRec[]>('bank.reconciliations', []);
  // Keep the session list that Reports & Forms prints from in step with saved records.
  useEffect(() => {
    setRows(prev => {
      const keep = prev.filter(r => !checks.some(c => r.payment > 0 && r.ref === c.number && (r.account ?? c.account) === c.account)
        && !deposits.some(d => r.ref === d.id));
      return [
        ...keep,
        ...checks.map(c => ({
          date: c.date, ref: c.number,
          desc: [c.payee, c.memo, c.description].filter(Boolean).join(' — ') || `Check ${c.number}`,
          payment: fromCents(toCents(c.amount)), deposit: 0, cleared: false,
          account: c.account, payee: c.payee, void: c.void,
        } as BankTxn)),
        ...deposits.map(d => ({
          date: d.date, ref: d.id, desc: d.memo || 'Synthetic deposit', payment: 0,
          deposit: fromCents(toCents(d.total)), cleared: false, account: d.account,
        } as BankTxn)),
      ];
    });
  }, [checks, deposits, setRows]);
  function statementDate(): string {
    const p = PERIODS.find(x => x.status === 'Current') ?? PERIODS[PERIODS.length - 1];
    return p.end;
  }
  // One update path for a stored reconciliation: the latest stored row is read inside
  // the state update, so two quick clear clicks cannot drop each other's mark.
  function updateRec(account: string, fn: (current: BankRec) => BankRec): void {
    setRecs(rs => {
      const at = rs.findIndex(r => r.account === account);
      const current = at < 0 ? { account, date: statementDate(), endingCents: 0, cleared: [] } : rs[at];
      const next = { ...fn(current), account };
      return at < 0 ? [...rs, next] : rs.map((r, i) => (i === at ? next : r));
    });
  }
  function writeRec(account: string, patch: Partial<Omit<BankRec, 'account'>>): void {
    updateRec(account, current => ({ ...current, ...patch }));
  }
  function toggleRec(account: string, rowKeys: string[], cleared: boolean, patch?: { date?: string; endingCents?: number }): void {
    updateRec(account, current => {
      const keys = new Set(current.cleared);
      for (const key of rowKeys) { if (cleared) keys.add(key); else keys.delete(key); }
      return { ...current, ...patch, cleared: [...keys] };
    });
    for (const key of rowKeys) {
      if (!key.startsWith('bank:')) continue;
      const i = Number(key.slice(5));
      setRows(rs => rs.map((r, j) => (j === i ? { ...r, cleared } : r)));
    }
  }
  function setCleared(account: string, rowKey: string, cleared: boolean, patch?: { date?: string; endingCents?: number }): void {
    toggleRec(account, [rowKey], cleared, patch);
  }
  function setManyCleared(account: string, rowKeys: string[], cleared: boolean, patch?: { date?: string; endingCents?: number }): void {
    toggleRec(account, rowKeys, cleared, patch);
  }
  function toggleVoid(row: RegisterRow): string {
    if (row.source === 'check') {
      const check = checks.find(c => c.id === row.checkId || checkKey(c.account, c.number) === row.rowKey);
      if (!check) return `Check ${row.ref} is no longer stored with this company, so nothing changed.`;
      if (check.void) return `Check ${check.number} is already void.`;
      const original = entries.find(e => e.key === checkKey(check.account, check.number) || e.key === `check:${check.account}:${check.number}`);
      const out = checkVoidEntry(check, original, check.date);
      if ('reason' in out) return out.reason;
      if (!onJournal || !onJournal(out.entry)) return `Check ${check.number} was not voided: the journal refused the reversing row, so nothing changed.`;
      setChecks(cs => cs.map(c => (c.id === check.id || checkKey(c.account, c.number) === checkKey(check.account, check.number))
        ? { ...c, void: true, voidDate: check.date } : c));
      setRows(rs => rs.map(r => (r.ref === check.number && (r.account ?? check.account) === check.account ? { ...r, void: true } : r)));
      return `Check ${check.number} voided: a reversing entry dated ${fmtDate(check.date)} was posted. The check stays listed for audit.`;
    }
    if (row.source === 'journal') return 'A journal cash line is voided from the General Journal, not the register.';
    if (row.source === 'deposit') return 'A deposit ticket is not a check; it is removed from Select for Deposit.';
    const i = Number(row.rowKey.slice(5));
    setRows(rs => rs.map((r, j) => (j === i ? { ...r, void: !r.void } : r)));
    return '';
  }
  function addTxn(t: BankTxn) { setRows(rs => [...rs, t]); }
  function addDeposit(d: DepositSlip) {
    setDeposits(ds => [...ds, d]);
  }
  function addCheck(c: BankCheck) { setChecks(cs => [...cs, c]); }
  function saveRec(rec: BankRec) { writeRec(rec.account, { date: rec.date, endingCents: rec.endingCents, cleared: rec.cleared }); }
  return (
    <div>
      <div className="page-heading"><div className="eyebrow">Tasks</div><h1>Banking</h1><p>Register, deposits, checks and reconciliation.</p></div>
      <div className="tabs" role="tablist" aria-label="Banking views">
        {['Banking Tasks', 'Account Register', 'Select for Deposit', 'Write Checks', 'Account Reconciliation'].map(t => <button key={t} role="tab" aria-selected={t === tab} className={t === tab ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === 'Banking Tasks' && <div className="entry-card">
        <h2 className="h2">Banking Tasks</h2>
        <p className="muted">Written checks post to the journal and are saved with the company. Deposit tickets and reconciliations are saved too; the register reads the posted cash lines.</p>
        <div className="tiles">
          {[['Write Checks', 'Quick expense check'], ['Account Register', 'Cash account activity'], ['Select for Deposit', 'Group receipts into a ticket'], ['Receive Money', 'Record a customer receipt'], ['Account Reconciliation', 'Clear statement items']].map(([label, sub]) => <button key={label} className="tile" onClick={() => label === 'Receive Money' && onReceiveMoney ? onReceiveMoney() : setTab(label)}><span className="tile-label">{label}</span><span className="tile-sub">{sub}</span><span className="tile-arrow" aria-hidden="true">▾</span></button>)}
        </div>
        <p className="muted">Find reports under Reports &amp; Forms. Online banking is unavailable.</p>
      </div>}
      {tab === 'Account Register' && <BankRegister entries={entries} checks={checks} deposits={deposits} sessionRows={rows} recs={recs} onToggleClear={setCleared} onToggleVoid={toggleVoid} />}
      {tab === 'Select for Deposit' && <DepositList deposits={deposits} onAdd={addDeposit} />}
      {tab === 'Write Checks' && <WriteChecks entries={entries} checks={checks} deposits={deposits} sessionRows={rows} recs={recs} onAddCheck={addCheck} onJournal={onJournal} />}
      {tab === 'Account Reconciliation' && <ReconcilePane entries={entries} checks={checks} deposits={deposits} sessionRows={rows} recs={recs} onToggleClear={setCleared} onClearRange={setManyCleared} onAdjust={addTxn} onSaveRec={saveRec} />}
    </div>
  );
}

/* ---------- Account Register window (p-38) ---------- */

// Inline window chrome for the p-38 capture; local to BankRegister.
const BR: Record<string, React.CSSProperties> = {
  ...WIN,
  titleBtn: WIN.tbBtn,
  glyph: WIN.tglyph,
  topbar: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', margin: '0 0 10px' },
  cell: { border: '1px solid var(--line-strong)', borderRadius: 5, background: '#fff', padding: '3px 6px', fontSize: 12, height: 26, boxSizing: 'border-box', fontFamily: 'inherit', width: '100%' },
  gridWrap: { background: '#fff', border: '1px solid var(--line)', borderRadius: 10, overflowX: 'auto' },
  tdWrap: { border: '1px solid var(--line)', padding: '5px 8px', fontSize: 12, minHeight: 24, whiteSpace: 'normal', lineHeight: '16px', wordBreak: 'break-word' },
  icon: { border: '1px solid var(--line-strong)', borderRadius: 5, background: 'var(--surface-quiet)', width: 20, height: 20, padding: 0, fontSize: 10, lineHeight: '18px', color: 'var(--ink)' },
  foot: { ...WIN.foot, display: 'flex', alignItems: 'center', gap: 8 },
  printMenu: { position: 'absolute', top: '100%', left: 0, border: '1px solid var(--line)', borderRadius: 9, background: 'var(--surface)', boxShadow: 'var(--shadow-md)', padding: 4, zIndex: 5, whiteSpace: 'nowrap' },
  printItem: { display: 'block', width: '100%', border: 0, background: 'none', textAlign: 'left', padding: '5px 10px', borderRadius: 6, fontSize: 12, fontFamily: 'inherit', color: 'var(--ink)', cursor: 'pointer' },
};

function BankToolBtn({ icon, label, onClick, disabled, title, chevron }: {
  icon: string; label: string; onClick?: () => void; disabled?: boolean; title: string; chevron?: boolean;
}) {
  return (
    <button type="button" style={{ ...BR.tbtn, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }} onClick={onClick} disabled={disabled} title={title} aria-disabled={disabled}>
      <span style={BR.glyph} aria-hidden="true">{icon}</span>
      <span>{label}{chevron ? ' ▾' : ''}</span>
    </button>
  );
}

// The fixture only carries a description, so Type and GL Account are derived for the capture's columns.
function bankType(r: BankTxn) { return r.payment > 0 ? 'Payment' : /^JE/i.test(r.ref) ? 'Journal Entry' : 'Receipt'; }
function bankGl(r: BankTxn) {
  const row = r as RegisterRow;
  if (row.source === 'check' && row.gl) return `${row.gl} — ${liveChart().find(a => a.id === row.gl)?.desc ?? ''}`.replace(/ — $/, '');
  return r.payment > 0 ? firstAccount(EXPENSE_TYPES) : /^JE/i.test(r.ref) ? firstAccount(INCOME_TYPES) : firstAccount(['Accounts Receivable']);
}

const BLANK_ENTRY = { date: '12/25/26', type: 'Payment', ref: '', payee: '', gl: '', memo: '', payment: '', receipt: '' };

export function BankRegister({ entries, checks, deposits, sessionRows, recs, onToggleClear, onToggleVoid, account, show = 'This Period', sort = 'Date' }: {
  entries: JEntry[]; checks: BankCheck[]; deposits: DepositSlip[]; sessionRows: BankTxn[]; recs: BankRec[];
  onToggleClear: (account: string, rowKey: string, cleared: boolean) => void;
  onToggleVoid: (row: RegisterRow) => string;
  account?: string; show?: string; sort?: string;
}) {
  // Default to a cash account the open company actually has, not the sample seed's 1000.
  const defaultAcct = account ?? liveChart().find(a => a.type === 'Cash')?.id ?? '';
  const [acct, setAcct] = useState(defaultAcct);
  const [showFor, setShowFor] = useState(show);
  const [sortBy, setSortBy] = useState(sort);
  const [closed, setClosed] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [note, setNote] = useState('');
  const [entry, setEntry] = useState(BLANK_ENTRY);
  const setField = (k: keyof typeof BLANK_ENTRY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setEntry(v => ({ ...v, [k]: e.target.value })); setNote(''); };

  // The register is the posted journal for this cash account plus saved checks and
  // deposits; the cleared marks come from the stored reconciliation.
  const rows = useMemo(() => bankRegisterRows({ account: acct, entries, checks, deposits, session: sessionRows, recs }),
    [acct, entries, checks, deposits, sessionRows, recs]);
  const period = PERIODS.find(p => p.status === 'Current') ?? PERIODS[PERIODS.length - 1];
  const listed = useMemo(() => {
    const pairs = rows.map((r, i) => ({ r, i }))
      .filter(({ r }) => showFor !== 'This Period' || (r.date >= period.start && r.date <= period.end));
    if (sortBy === 'Type') pairs.sort((a, b) => bankType(a.r).localeCompare(bankType(b.r)) || a.r.date.localeCompare(b.r.date));
    else if (sortBy === 'Reference') pairs.sort((a, b) => a.r.ref.localeCompare(b.r.ref));
    else pairs.sort((a, b) => a.r.date.localeCompare(b.r.date));
    return pairs;
  }, [rows, showFor, sortBy, period.start, period.end]);

  const total = listed.filter(({ r }) => !r.void).reduce((a, { r }) => a + r.deposit - r.payment, 0);
  let running = 0;
  const balances = listed.map(({ r }) => { if (!r.void) running += r.deposit - r.payment; return running; });

  function refresh() {
    setAcct(defaultAcct); setShowFor(show); setSortBy(sort); setEntry(BLANK_ENTRY);
    setNote('Refresh: redrew the register from the posted journal, saved checks and deposits. Nothing was reloaded from disk.');
  }
  function newEntry() {
    setEntry(BLANK_ENTRY);
    setNote('New: cleared the entry row. Register entry saving is not available yet.');
  }

  return (
    <>
      <section style={BR.win} aria-label="Account Register">
        <div style={BR.title}>
          <span aria-hidden="true">❖</span><span>Account Register</span>
          <span style={{ flex: 1 }} />
          <button data-window="min" style={{ ...BR.titleBtn, cursor: 'default' }} aria-label="Minimize">_</button>
          <button data-window="max" style={{ ...BR.titleBtn, cursor: 'default' }} aria-label="Maximize">▢</button>
          <button style={BR.titleBtn} onClick={() => setClosed(true)} aria-label="Close">✕</button>
        </div>
        <div style={BR.menu}>
          {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title="Not available yet.">{m}</span>)}
        </div>
        <div style={BR.bar} role="toolbar" aria-label="Account Register toolbar">
          <BankToolBtn icon="✕" label="Close" onClick={() => setClosed(true)} title="Close: hide this window on screen. Reopen it from the window body; nothing is stored." />
          <BankToolBtn icon="▤" label="New" onClick={newEntry} title="New: clear the register entry row on this screen. Nothing is stored until Save." />
          <BankToolBtn icon="📂" label="Select" disabled title="Select: selecting receipts for deposit is on the Select for Deposit tab." />
          <BankToolBtn icon="🔖" label="Memorize" disabled title="Not available yet." />
          <BankToolBtn icon="⟳" label="Refresh" onClick={refresh} title="Refresh: redraw the session register rows and reset the combos. Nothing is reloaded from disk." />
          <span style={{ position: 'relative', display: 'inline-block' }}>
            <BankToolBtn icon="🖨" label="Print" chevron onClick={() => setPrintOpen(o => !o)} title="Print: opens the print menu. Export Register (CSV) downloads the register rows." />
            {printOpen && <span style={BR.printMenu} role="menu" aria-label="Print menu">
              <button type="button" role="menuitem" disabled style={{ ...BR.printItem, opacity: 0.5, cursor: 'default' }} title="Not available yet.">Print Register</button>
              <button type="button" role="menuitem" style={BR.printItem} onClick={() => { download('bank-register.csv', bankTxnCsv(rows)); setPrintOpen(false); setNote('Export Register: wrote the register rows to CSV. Nothing was printed or posted.'); }} title="Export the register rows to CSV.">Export Register (CSV)</button>
            </span>}
          </span>
          <BankToolBtn icon="🗑" label="Delete" disabled title="Not available yet." />
          <BankToolBtn icon="⇄" label="Reconcile" disabled title="Reconcile: open the Account Reconciliation tab to clear this account's items." />
          <BankToolBtn icon="?" label="Help" onClick={() => openHelp('account-register')} title="Help: how this window works" />
        </div>
        {closed ? (
          <div style={{ ...BR.body, display: 'flex', gap: 10, alignItems: 'center' }}>
            <span>This window is closed on screen.</span>
            <button type="button" style={{ ...BR.btn20, width: 'auto', padding: '0 8px' }} onClick={() => setClosed(false)} title="Reopen the window on this screen">Reopen</button>
          </div>
        ) : (
          <>
            <div style={BR.body}>
              <div style={BR.topbar}>
                <span>Cash Account:</span>
                <select id="bank-register-account" name="cashAccount" style={{ ...BR.inp, width: 150 }} value={acct} onChange={e => { setAcct(e.target.value); setNote(''); }} aria-label="Cash Account">
                  {liveChart().filter(a => a.type === 'Cash').map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
                </select>
                <span style={{ flex: 1 }} />
                <span>Show transactions for:</span>
                <select id="bank-register-show" name="showTransactionsFor" style={{ ...BR.inp, width: 116 }} value={showFor} onChange={e => { setShowFor(e.target.value); setNote(''); }} aria-label="Show transactions for">
                  <option>This Period</option>
                  <option>All Transactions</option>
                </select>
              </div>

              <div style={BR.gridWrap}>
                <table className="grid" style={{ fontSize: 11, tableLayout: 'fixed', width: '100%', borderCollapse: 'collapse' }}>
                  <colgroup>
                    <col style={{ width: '4.5%' }} /><col style={{ width: '7%' }} /><col style={{ width: '9%' }} /><col style={{ width: '6.5%' }} />
                    <col style={{ width: '19%' }} /><col style={{ width: '17%' }} /><col style={{ width: '17%' }} />
                    <col style={{ width: '6.5%' }} /><col style={{ width: '6.5%' }} /><col style={{ width: '4.5%' }} /><col style={{ width: '6.5%' }} />
                  </colgroup>
                  <thead><tr>
                    {['Edit', 'Date', 'Type', 'Reference', 'Payee/Paid By', 'GL Account', 'Memo', 'Payment', 'Receipt', 'Sales Tax', 'Balance'].map(h => (
                      <th key={h} scope="col" style={{ ...BR.th, textAlign: h === 'Payment' || h === 'Receipt' || h === 'Sales Tax' || h === 'Balance' ? 'right' : 'left' }}>{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {/* Edit/entry row: the capture's first row carries the edit-state icons and Save. */}
                    <tr>
                      <td style={BR.td}>
                        <button type="button" style={{ ...BR.icon, cursor: 'default' }} disabled title="The entry row is read-only." aria-label="Entry row accepted">✔</button>
                        <button type="button" style={{ ...BR.icon, marginLeft: 2, cursor: 'default' }} disabled title="Not available yet." aria-label="Edit entry row">✎</button>
                      </td>
                      <td style={BR.td}><input id="bank-entry-date" name="entryDate" style={BR.cell} value={entry.date} onChange={setField('date')} aria-label="Entry Date" /></td>
                      <td style={BR.td}><select id="bank-entry-type" name="entryType" style={BR.cell} value={entry.type} onChange={setField('type')} aria-label="Entry Type"><option>Payment</option><option>Receipt</option><option>Journal Entry</option></select></td>
                      <td style={BR.td}><input id="bank-entry-ref" name="entryReference" style={BR.cell} value={entry.ref} onChange={setField('ref')} placeholder="Ref" aria-label="Entry Reference" /></td>
                      <td style={BR.td}><input id="bank-entry-payee" name="entryPayee" style={BR.cell} value={entry.payee} onChange={setField('payee')} placeholder="Payee/Paid By" aria-label="Entry Payee or Paid By" /></td>
                      <td style={BR.td}><input id="bank-entry-gl" name="entryGlAccount" style={BR.cell} value={entry.gl} onChange={setField('gl')} placeholder="GL Account" aria-label="Entry GL Account" /></td>
                      <td style={BR.td}><input id="bank-entry-memo" name="entryMemo" style={BR.cell} value={entry.memo} onChange={setField('memo')} placeholder="Memo" aria-label="Entry Memo" /></td>
                      <td style={BR.td}><input id="bank-entry-payment" name="entryPayment" style={{ ...BR.cell, textAlign: 'right' }} value={entry.payment} onChange={setField('payment')} placeholder="Payment" aria-label="Entry Payment" /></td>
                      <td style={BR.td}><input id="bank-entry-receipt" name="entryReceipt" style={{ ...BR.cell, textAlign: 'right' }} value={entry.receipt} onChange={setField('receipt')} placeholder="Receipt" aria-label="Entry Receipt" /></td>
                      <td style={BR.td} />
                      <td style={{ ...BR.td, textAlign: 'right' }}>
                        <button type="button" style={{ ...BR.btn20, width: 'auto', padding: '0 5px', cursor: 'default' }} disabled title="Not available yet. Add checks from Write Checks instead.">💾 Save</button>
                      </td>
                    </tr>
                    {listed.map(({ r, i }, k) => (
                      <tr key={i}>
                        <td style={BR.td}>
                          <button type="button" style={{ ...BR.icon, cursor: r.void ? 'default' : 'pointer' }} disabled={r.void} onClick={() => onToggleClear(acct, r.rowKey, !r.cleared)}
                            title={r.void ? 'Cleared: a void row cannot be cleared.' : r.cleared ? 'Cleared: click to mark outstanding. The stored reconciliation keeps the mark.' : 'Outstanding: click to mark cleared. The stored reconciliation keeps the mark.'}
                            aria-label={`${r.cleared ? 'Unclear' : 'Clear'} ${r.ref}`}>{r.cleared ? '✔' : '○'}</button>
                          <button type="button" style={{ ...BR.icon, marginLeft: 2, cursor: r.void || r.source === 'journal' || r.source === 'deposit' ? 'default' : 'pointer' }}
                            disabled={r.void || r.source === 'journal' || r.source === 'deposit'}
                            onClick={() => { const msg = onToggleVoid(r); if (msg) setNote(msg); }}
                            title={r.source === 'check' ? 'Void: post a reversing entry and keep the check listed for audit.' : r.source === 'journal' ? 'Void: a journal entry is voided from the General Journal.' : r.source === 'deposit' ? 'Void: a deposit ticket is removed from Select for Deposit.' : r.void ? 'Void: click to restore this row. Kept until you leave the screen.' : 'Void: strike this row. Kept until you leave the screen.'}
                            aria-label={`${r.void ? 'Unvoid' : 'Void'} ${r.ref}`}>{r.void ? '↺' : '⚑'}</button>
                        </td>
                        <td style={r.void ? { ...BR.td, color: '#7a7666' } : BR.td}>{fmtDate(r.date)}</td>
                        <td style={r.void ? { ...BR.td, color: '#7a7666' } : BR.td}>{r.void ? 'Void' : bankType(r)}</td>
                        <td style={r.void ? { ...BR.td, color: '#7a7666' } : BR.td}>{r.ref}</td>
                        <td title={r.desc} style={r.void ? { ...BR.tdWrap, color: '#7a7666' } : BR.tdWrap}>{r.desc}</td>
                        <td title={bankGl(r)} style={r.void ? { ...BR.tdWrap, color: '#7a7666' } : BR.tdWrap}>{bankGl(r)}</td>
                        <td title={r.desc} style={r.void ? { ...BR.tdWrap, color: '#7a7666' } : BR.tdWrap}>{r.desc}</td>
                        <td style={{ ...BR.td, textAlign: 'right' }}>{r.payment ? r.payment.toFixed(2) : ''}</td>
                        <td style={{ ...BR.td, textAlign: 'right' }}>{r.deposit ? r.deposit.toFixed(2) : ''}</td>
                        <td style={BR.td}>{'\u00a0'}</td>
                        <td style={{ ...BR.td, textAlign: 'right', color: r.void ? '#7a7666' : undefined }}>{balances[k].toFixed(2)}</td>
                      </tr>
                    ))}
                    {listed.length === 0 && <tr><td colSpan={11} style={BR.td}>{rows.length === 0 ? 'No bank transactions in this session.' : 'No transactions fall in this period. Choose All Transactions.'}</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
            <div style={BR.foot}>
              <span>Sort By:</span>
              <select id="bank-register-sort" name="sortBy" style={{ ...BR.inp, width: 92 }} value={sortBy} onChange={e => { setSortBy(e.target.value); setNote(''); }} aria-label="Sort By">
                <option>Date</option><option>Type</option><option>Reference</option>
              </select>
              <span style={{ flex: 1 }} />
              <span>Total:</span>
              <span aria-live="polite" style={{ minWidth: 72, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{total.toFixed(2)}</span>
            </div>
          </>
        )}
      </section>
      <p className="muted">Clearing is kept in the saved reconciliation. Voiding a check posts a reversing entry; the check stays for audit.</p>
      <div role="status" aria-live="polite" className="muted">{note}</div>
    </>
  );
}

/* ---------- Select for Deposit window (p-31) ---------- */

// Inline window chrome for the p-31 capture; local to DepositList, same approach as the other frames.
const DP: Record<string, React.CSSProperties> = {
  ...WIN,
  titleBtn: WIN.tbBtn,
  glyph: WIN.tglyph,
  row: { display: 'flex', gap: 6, alignItems: 'center' },
};

function DepToolBtn({ icon, label, onClick, disabled, title }: {
  icon: string; label: string; onClick?: () => void; disabled?: boolean; title: string;
}) {
  return (
    <button type="button" style={{ ...DP.tbtn, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }} onClick={onClick} disabled={disabled} title={title}>
      <span style={DP.glyph} aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

// Synthetic payment method per listed receipt: capture has the column but no rows.
const DEP_METHODS = ['Check', 'Cash', 'Check', 'Other'];

export function DepositList({ deposits, onAdd }: { deposits: DepositSlip[]; onAdd: (d: DepositSlip) => void }) {
  const cashAccounts = liveChart().filter(a => a.type === 'Cash');
  const [date, setDate] = useState('2026-12-05');
  const [ticket, setTicket] = useState(() => String(103 + deposits.length));
  const [account, setAccount] = useState(() => cashAccounts[0]?.id ?? '');
  const [sel, setSel] = useState<string[]>([]);
  const [errs, setErrs] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [closed, setClosed] = useState(false);
  const open = openDepositReceipts(savedReceipts(), deposits);
  const listed = open.map((r, i) => ({
    r,
    method: DEP_METHODS[i % DEP_METHODS.length],
    ref: DEP_METHODS[i % DEP_METHODS.length] === 'Check' ? r.id.replace(/\D/g, '') || r.id : '',
  }));
  function toggle(id: string) { setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id])); setNote(''); }
  const picked = listed.filter(({ r }) => sel.includes(r.id));
  const total = fromCents(sumCents(picked.map(({ r }) => r.amount)));
  const sumBy = (m: string) => fromCents(sumCents(picked.filter(({ method }) => method === m).map(({ r }) => r.amount)));
  const cashTotal = sumBy('Cash'), checkTotal = sumBy('Check'), otherTotal = sumBy('Other');
  const money = (v: number) => v.toFixed(2);
  function nextTicket() { return String(103 + deposits.length); }
  function save() {
    const e: string[] = [];
    const receipts = savedReceipts();
    const id = ticket.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Deposit Ticket Date must be YYYY-MM-DD.');
    else {
      const why = periodProblem(date);
      if (why) e.push(why);
    }
    if (!id) e.push('Deposit Ticket ID is required.');
    if (savedDeposits().some(d => d.id === id)) e.push(`Deposit Ticket ID ${id} is already used, so nothing was saved.`);
    if (!cashAccounts.some(a => a.id === account.trim())) e.push("Account ID must be a cash account in this company's chart.");
    if (sel.length === 0) e.push('Select at least one receipt in the Deposit column.');
    // Re-read the saved tickets at save time: a receipt covered since this screen
    // rendered must be refused here, not silently put on two tickets.
    const built = depositLinesFor(receipts, sel);
    if ('reason' in built) e.push(built.reason);
    const draft: DepositSlip = {
      id, date, account: account.trim(), receipts: sel, memo: 'Synthetic deposit ticket',
      total: 'total' in built ? built.total : 0, lines: 'lines' in built ? built.lines : [],
    };
    const why = depositProblem(draft, receipts, savedDeposits());
    if (why) e.push(why);
    setErrs(e);
    if (e.length) return;
    onAdd(draft);
    setSel([]); setErrs([]); setTicket(nextTicket());
    setNote(`Deposit ticket ${id} saved${isPersisting() ? ' with this company' : ' for this session'}.`);
  }
  function newTicket() {
    setSel([]); setErrs([]); setTicket(nextTicket());
    setNote('New ticket on this screen. Nothing is stored until Save.');
  }

  return (
    <div>
      <section style={DP.win} aria-label="Select for Deposit">
        <div style={DP.title}>
          <span aria-hidden="true">❖</span><span>Select for Deposit</span>
          <span style={{ flex: 1 }} />
          <button style={DP.titleBtn} onClick={() => setClosed(true)} aria-label="Close">✕</button>
        </div>
        <div style={DP.menu}>
          {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title="Not available yet.">{m}</span>)}
        </div>
        <div style={DP.bar} role="toolbar" aria-label="Select for Deposit toolbar">
          <DepToolBtn icon="✕" label="Close" onClick={() => setClosed(true)} title="Close: hide this window on screen. Switch tabs to reopen; nothing is stored." />
          <DepToolBtn icon="▤" label="New" onClick={newTicket} title="New: clear the receipt selection and start the next ticket on this screen." />
          <DepToolBtn icon="📂" label="Open" onClick={() => setNote(`${deposits.length} saved deposit ticket(s) are listed under the window. Nothing is loaded or changed.`)} title="Open: saved tickets are listed under the window." />
          <DepToolBtn icon="💾" label="Save" onClick={save} title="Save this ticket with the company. A receipt already on another ticket is refused." />
          <DepToolBtn icon="🖨" label="Print ▾" disabled title="Not available yet. Use Print/Export Tickets under the window for CSV." />
          <DepToolBtn icon="🗑" label="Delete" onClick={() => { setSel([]); setNote('Delete: cleared the receipt selection on this screen; saved tickets are unchanged.'); }} disabled={sel.length === 0} title={sel.length ? 'Delete: clear the selected receipts from this ticket on screen only.' : 'Delete: select receipts in the Deposit column first.'} />
          <DepToolBtn icon="☑" label="All" disabled title="All: disabled in the p-31 capture; select receipts in the Deposit column." />
          <DepToolBtn icon="☑" label="All" disabled title="All: disabled in the p-31 capture; select receipts in the Deposit column." />
          <DepToolBtn icon="?" label="Help" onClick={() => openHelp('select-for-deposit')} title="Help: how this window works" />
        </div>
        {closed ? (
          <div style={{ ...DP.body, display: 'flex', gap: 10, alignItems: 'center' }}>
            <span>This window is closed on screen.</span>
            <button type="button" style={{ ...DP.btn20, width: 'auto', padding: '0 8px' }} onClick={() => setClosed(false)} title="Reopen the window on this screen">Reopen</button>
          </div>
        ) : (
          <div style={DP.body}>
            {errs.length > 0 && <div className="alert" role="alert" style={{ margin: '0 0 6px' }}><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', alignItems: 'flex-start' }}>
              <div style={DP.row}>
                <span>Account ID:</span>
                <input id="deposit-account" name="accountId" style={{ ...DP.inp, width: 64 }} value={account} onChange={e => { setAccount(e.target.value); setNote(''); }} aria-label="Account ID" />
              </div>
              <span style={{ flex: 1 }} />
              <div style={{ display: 'grid', gap: 3 }}>
                <div style={DP.row}>
                  <span>Deposit Ticket Date:</span>
                  <input id="deposit-date" name="ticketDate" type="date" style={{ ...DP.inp, width: 118 }} value={date} min="2026-01-01" max="2026-12-31" onChange={e => { setDate(e.target.value); setNote(''); }} aria-label="Deposit Ticket Date" />
                </div>
                <div style={{ ...DP.row, justifyContent: 'flex-end' }}>
                  <span>Deposit Ticket ID:</span>
                  <input id="deposit-ticket" name="ticketId" style={{ ...DP.inp, width: 74 }} value={ticket} onChange={e => { setTicket(e.target.value); setNote(''); }} aria-label="Deposit Ticket ID" />
                </div>
              </div>
            </div>

            <div style={{ fontWeight: 700, textAlign: 'right', margin: '4px 0 2px' }}>Deposit</div>
            <div style={{ background: '#fff', border: '1px solid #9aa59a' }}>
              <table className="grid" style={{ fontSize: 12, tableLayout: 'fixed' }}>
                <thead><tr>
                  <th scope="col" style={{ width: '13%' }}>Date</th>
                  <th scope="col" style={{ width: '23%' }}>Received From</th>
                  <th scope="col" style={{ width: '20%' }}>Payment Method</th>
                  <th scope="col" style={{ width: '16%' }}>Check/Ref No.</th>
                  <th scope="col" style={{ width: '15%' }} className="num">Amount</th>
                  <th scope="col" style={{ width: '13%' }}>Deposit</th>
                </tr></thead>
                <tbody>
                  {listed.map(({ r, method, ref }) => (
                    <tr key={r.id}>
                      <td>{fmtDate(r.date)}</td>
                      <td>{CUSTOMERS.find(c => c.id === r.customer)?.name ?? 'Synthetic customer'}</td>
                      <td>{method}</td>
                      <td>{ref || '\u00a0'}</td>
                      <td className="num">{money(r.amount)}</td>
                      <td><input id={`deposit-receipt-${r.id}`} name={`deposit-receipt-${r.id}`} type="checkbox" checked={sel.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Deposit receipt ${r.id}`} /></td>
                    </tr>
                  ))}
                  {Array.from({ length: 5 }, (_, i) => (
                    <tr key={`blank-${i}`} aria-hidden="true"><td>{'\u00a0'}</td><td /><td /><td /><td /><td /></tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: 10, padding: '10px 0 2px', flexWrap: 'wrap' }} aria-label="Deposit totals">
              {[['Total Cash', cashTotal], ['Total Checks', checkTotal], ['Total Other', otherTotal]].map(([label, v], i) => (
                <Fragment key={label as string}>
                  {i > 0 && <span style={{ paddingBottom: 1 }}>+</span>}
                  <span style={{ display: 'inline-grid', justifyItems: 'center', gap: 1 }}>
                    <span style={{ borderTop: '1px solid #555', padding: '0 4px', textDecoration: 'underline' }}>{label}</span>
                    <span className="num" style={{ fontVariantNumeric: 'tabular-nums' }}>{money(v as number)}</span>
                  </span>
                </Fragment>
              ))}
              <span style={{ paddingBottom: 1 }}>=</span>
              <span style={{ display: 'inline-grid', justifyItems: 'center', gap: 1 }}>
                <span style={{ borderTop: '1px solid #555', padding: '0 4px', textDecoration: 'underline' }}>Total Deposit</span>
                <span className="num" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{money(total)}</span>
              </span>
            </div>
          </div>
        )}
        <div style={DP.foot}>
          <div>{isPersisting() ? 'Tickets and dates are saved with this company; a selection not yet saved is kept until you leave the screen.' : 'Tickets, selections and dates are kept until you leave the screen.'}</div>
          <div role="status" aria-live="polite">{note}</div>
        </div>
      </section>
      <div className="row-end wrap">
        <span className="muted">Saved deposit tickets: {deposits.length} {isPersisting() ? 'saved with this company' : 'this session'}.</span>
        <span className="spacer" />
        <button className="btn" disabled={deposits.length === 0} onClick={() => download('deposit-tickets.csv', depositSlipCsv(deposits))}>Print/Export Tickets (CSV)</button>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Deposit Ticket ID</th><th scope="col">Date</th><th scope="col">Cash Account</th><th scope="col">Receipts</th><th scope="col" className="num">Total</th></tr></thead>
        <tbody>
          {deposits.map(d => <tr key={d.id}><td>{d.id}</td><td>{fmtDate(d.date)}</td><td>{d.account}</td><td>{d.receipts.join(', ')}</td><td className="num">{d.total.toFixed(2)}</td></tr>)}
          {deposits.length === 0 && <tr><td colSpan={5}>No deposit tickets saved yet. A receipt already on a ticket is not offered again.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export function WriteChecks({ entries, checks, deposits, sessionRows, recs, onAddCheck, onJournal }: {
  entries: JEntry[]; checks: BankCheck[]; deposits: DepositSlip[]; sessionRows: BankTxn[]; recs: BankRec[];
  onAddCheck: (c: BankCheck) => void; onJournal?: (entry: Omit<JEntry, 'id'>) => boolean;
}) {
  // The check is drawn on a cash account this company actually has; nothing is
  // assumed from the sample chart. Without one, Save refuses instead of posting.
  const cashAccounts = liveChart().filter(a => a.type === 'Cash' && !a.inactive);
  const [cash, setCash] = useState(() => cashAccounts[0]?.id ?? '');
  const [payee, setPayee] = useState('');
  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState('2026-12-05');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [lineDesc, setLineDesc] = useState('');
  const [expense, setExpense] = useState(() => liveAccounts(EXPENSE_TYPES)[0] ?? '');
  const [errs, setErrs] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const [lastRef, setLastRef] = useState('');
  const rows = useMemo(() => bankRegisterRows({ account: cash, entries, checks, deposits, session: sessionRows, recs }),
    [cash, entries, checks, deposits, sessionRows, recs]);
  // The next number comes from stored checks and register rows, so a number is never reused.
  const next = nextCheckNumber(checks, rows, cash);
  const cashBal = rows.filter(r => !r.void).reduce((a, r) => a + r.deposit - r.payment, 0);
  function save() {
    const e: string[] = [];
    const a = Number(amount);
    if (!cash) e.push('This company has no cash account, so the check cannot be posted. Add a Cash account in Maintain Chart of Accounts.');
    if (!payee.trim()) e.push('Vendor ID or payee is required.');
    if (!(a > 0)) e.push('Check Amount must exceed zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    else {
      const why = periodProblem(date);
      if (why) e.push(why);
    }
    if (checkNumberInUse(checks, rows, cash, next)) e.push(`Check ${next} is already used for this account, so nothing was saved.`);
    setErrs(e);
    if (e.length) { setSaved(''); return; }
    const expenseId = expense.split(/\s+[·—]\s+/)[0]?.trim() ?? '';
    const check: BankCheck = {
      id: checkKey(cash, next), account: cash, number: next, date, payee: payee.trim(),
      amount: roundMoney(a), expense: expenseId, memo: memo.trim() || undefined,
      description: lineDesc.trim() || undefined,
    };
    const out = documentEntry('check', check);
    if ('reason' in out) { setErrs([out.reason]); setSaved(''); return; }
    if (!onJournal || !onJournal(out.entry)) {
      setErrs(['The journal refused this check, so nothing was saved.']); setSaved(''); return;
    }
    onAddCheck(check);
    setLastRef(next);
    setPayee(''); setVendor(''); setAmount(''); setMemo(''); setLineDesc(''); setErrs([]);
    setSaved(`Check ${next} for ${payee.trim()} saved and posted: debit ${expenseId}, credit ${cash}.`);
  }
  return (
    <div className="entry-card">
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {saved && <p className="ok" role="status">{saved}</p>}
      <div className="form">
        <label className="fld"><span>Vendor ID</span><select id="check-vendor" name="vendor" value={vendor} onChange={e => { setVendor(e.target.value); const v = VENDORS.find(x => x.id === e.target.value); if (v) setPayee(v.name); }}><option value="">(none — type payee)</option>{VENDORS.map(v => <option key={v.id} value={v.id}>{v.id} — {v.name}</option>)}</select></label>
        <label className="fld"><span>Check Number</span><input id="check-number" name="checkNumber" value={next} readOnly /></label>
        <label className="fld"><span>Date</span><input id="check-date" name="checkDate" type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} /></label>
        <label className="fld"><span>Cash Account</span>
          {cashAccounts.length
            ? <select id="check-cash-account" name="cashAccount" value={cash} onChange={e => setCash(e.target.value)}>{cashAccounts.map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}</select>
            : <input id="check-cash-account-missing" name="cashAccountMissing" value="" readOnly placeholder="No cash account in this company's chart" />}
        </label>
        <label className="fld"><span>Cash Account Balance</span><input id="check-cash-balance" name="cashBalance" value={cashBal.toFixed(2)} readOnly className="num" /></label>
        <label className="fld"><span>Check Amount</span><input id="check-amount" name="checkAmount" className="num" type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <label className="fld"><span>Pay to the Order of</span><input id="check-payee" name="payee" value={payee} onChange={e => setPayee(e.target.value)} placeholder="Synthetic payee" /></label>
        <label className="fld"><span>Memo</span><input id="check-memo" name="memo" value={memo} onChange={e => setMemo(e.target.value)} placeholder="Synthetic memo" /></label>
        <label className="fld"><span>Expense Account</span><select id="check-expense-account" name="expenseAccount" value={expense} onChange={e => setExpense(e.target.value)}>{liveAccounts(EXPENSE_TYPES).map(a => <option key={a} value={a}>{a}</option>)}</select></label>
        <label className="fld"><span>Description</span><input id="check-description" name="description" value={lineDesc} onChange={e => setLineDesc(e.target.value)} placeholder="Synthetic expense" /></label>
      </div>
      <div className="row-end wrap">
        <span className="muted">The check posts to the journal and appears in the Account Register. A duplicate number is refused; Print opens a print preview.</span>
        <span className="spacer" />
        <button className="btn" disabled={!lastRef} title={lastRef ? `Print check ${lastRef}: opens a print preview` : 'Save a check first, then print it'}
          onClick={() => { const r = rows.find(x => x.ref === lastRef && x.payment > 0); if (!r) { setSaved('That check is not in the register this session.'); return; } const p = checkPage(r, formContext({ checks: rows })); if ('error' in p) setSaved(p.error); else showForm(p); }}>Print</button>
        <button className="btn" onClick={() => setSaved(checks.length ? `${checks.length} saved check(s) for this company. Use the Account Register task to view them.` : 'No written checks saved yet.')}>List</button>
        <button className="btn primary" onClick={save}>Save</button>
      </div>
    </div>
  );
}

/* ---------- Account Reconciliation window (p-24) ---------- */

// Inline window chrome: this file owns no stylesheet, same approach as the
// customer/vendor windows in ar.tsx. Placement follows the capture.
const RC: Record<string, React.CSSProperties> = {
  ...WIN,
  titleBtn: WIN.tbBtn,
  glyph: WIN.tglyph,
  row: { display: 'flex', gap: 6, alignItems: 'center' },
  swatch: { display: 'inline-block', width: 12, height: 12, borderRadius: 3, border: '1px solid var(--green-mid)', verticalAlign: '-2px' },
};

function RecToolBtn({ icon, label, onClick, disabled, title }: {
  icon: string; label: string; onClick?: () => void; disabled?: boolean; title: string;
}) {
  return (
    <button type="button" style={{ ...RC.tbtn, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }} onClick={onClick} disabled={disabled} title={title}>
      <span style={RC.glyph} aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

export function ReconcilePane({ entries, checks, deposits, sessionRows, recs, onToggleClear, onClearRange, onAdjust, onSaveRec }: {
  entries: JEntry[]; checks: BankCheck[]; deposits: DepositSlip[]; sessionRows: BankTxn[]; recs: BankRec[];
  onToggleClear: (account: string, rowKey: string, cleared: boolean, patch: { date: string; endingCents: number }) => void;
  onClearRange: (account: string, rowKeys: string[], cleared: boolean, patch: { date: string; endingCents: number }) => void;
  onAdjust: (t: BankTxn) => void; onSaveRec: (rec: BankRec) => void;
}) {
  const lastRec = (account: string): BankRec | undefined => {
    let found: BankRec | undefined;
    for (const r of recs) if (r.account === account) found = r;
    return found;
  };
  const firstAcct = liveChart().find(a => a.type === 'Cash')?.id ?? '';
  const startRec = lastRec(firstAcct);
  const [acct, setAcct] = useState(firstAcct);
  const [stmtDate, setStmtDate] = useState(startRec?.date ?? '2026-12-31');
  const [ending, setEnding] = useState(startRec ? fromCents(startRec.endingCents).toFixed(2) : '1325.00');
  const [show, setShow] = useState('All');
  const [find, setFind] = useState('');
  const [findOpen, setFindOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rangeOpen, setRangeOpen] = useState(false);
  const [interest, setInterest] = useState('');
  const [interestDate, setInterestDate] = useState('2026-12-31');
  const [interestAcct, setInterestAcct] = useState(() => liveAccounts(INCOME_TYPES)[0] ?? '');
  const [charge, setCharge] = useState('');
  const [chargeDate, setChargeDate] = useState('2026-12-31');
  const [chargeAcct, setChargeAcct] = useState(() => liveAccounts(EXPENSE_TYPES)[0] ?? '');
  const [note, setNote] = useState('');
  const [errs, setErrs] = useState<string[]>([]);

  const rows = useMemo(() => bankRegisterRows({ account: acct, entries, checks, deposits, session: sessionRows, recs }),
    [acct, entries, checks, deposits, sessionRows, recs]);
  const live = rows.filter(r => !r.void);
  const pairs = live.map(r => ({ r, i: r.rowKey }));
  const listed = (show === 'Deposits and Bank Credits First'
    ? [...pairs].sort((a, b) => Number(b.r.deposit > 0) - Number(a.r.deposit > 0))
    : pairs
  ).filter(({ r }) => !find || `${r.ref} ${r.desc}`.toLowerCase().includes(find.toLowerCase()));

  const cleared = live.filter(r => r.cleared);
  const clearedChecks = cleared.filter(r => r.payment > 0);
  const clearedDeposits = cleared.filter(r => r.deposit > 0);
  const outstandingChecks = live.filter(r => !r.cleared && r.payment > 0).reduce((a, r) => a + r.payment, 0);
  const depositsInTransit = live.filter(r => !r.cleared && r.deposit > 0).reduce((a, r) => a + r.deposit, 0);
  const bookBal = live.reduce((a, r) => a + r.deposit - r.payment, 0);
  const endNum = Number(ending);
  const diff = Number.isFinite(endNum) ? endNum - outstandingChecks + depositsInTransit - bookBal : NaN;
  const balanced = Number.isFinite(diff) && Math.abs(diff) < 0.005;
  const period = PERIODS.find(p => p.status === 'Current') ?? PERIODS[PERIODS.length - 1];
  const inPeriod = stmtDate >= period.start && stmtDate <= period.end;

  function toggle(rowKey: string, cleared: boolean) {
    onToggleClear(acct, rowKey, cleared, { date: stmtDate, endingCents: endCents() });
    setNote(cleared ? 'Cleared: the mark is saved with this reconciliation.' : 'Outstanding: the mark is saved with this reconciliation.');
  }
  function endCents(): number {
    const n = Number(ending);
    return Number.isFinite(n) ? toCents(n) : 0;
  }
  function pickAccount(value: string) {
    setAcct(value);
    const rec = lastRec(value);
    const period = PERIODS.find(p => p.status === 'Current') ?? PERIODS[PERIODS.length - 1];
    setStmtDate(rec?.date ?? period.end);
    setEnding(rec ? fromCents(rec.endingCents).toFixed(2) : '0.00');
    setNote(rec ? 'Loaded the saved reconciliation for this account.' : 'No reconciliation saved for this account yet.');
  }
  function clearRange() {
    const a = Number(from), b = Number(to);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    const keys = live.filter(r => {
      const n = Number(r.ref.replace(/[^0-9]/g, ''));
      return Number.isFinite(n) && n >= Math.min(a, b) && n <= Math.max(a, b);
    }).map(r => r.rowKey);
    onClearRange(acct, keys, true, { date: stmtDate, endingCents: endCents() });
    setRangeOpen(false);
    setNote(`Range: cleared ${keys.length} item(s) with numbers ${Math.min(a, b)}–${Math.max(a, b)} and saved the reconciliation.`);
  }
  function adjust() {
    const iv = Number(interest), cv = Number(charge);
    const addInterest = interest.trim() !== '' && iv > 0;
    const addCharge = charge.trim() !== '' && cv > 0;
    const e: string[] = [];
    if (addInterest) { const why = periodProblem(interestDate); if (why) e.push(why); }
    if (addCharge) { const why = periodProblem(chargeDate); if (why) e.push(why); }
    if (e.length) { setErrs(e); setNote(''); return; }
    const bits: string[] = [];
    if (addInterest) { onAdjust({ date: interestDate, ref: 'INT', desc: `Synthetic interest — ${interestAcct}`, payment: 0, deposit: iv, cleared: true, account: acct }); bits.push(`interest ${iv.toFixed(2)}`); }
    if (addCharge) { onAdjust({ date: chargeDate, ref: 'FEE', desc: `Synthetic service charge — ${chargeAcct}`, payment: cv, deposit: 0, cleared: true, account: acct }); bits.push(`service charges ${cv.toFixed(2)}`); }
    if (!bits.length) { setErrs(['Adjust: enter an Interest Income or Service Charges amount first. Nothing was added.']); setNote(''); return; }
    setInterest(''); setCharge(''); setErrs([]);
    setNote(`Adjust: added ${bits.join(' and ')} as cleared items in the register. No journal entry is created. Kept until you leave the screen.`);
  }
  function ok() {
    onSaveRec({ account: acct, date: stmtDate, endingCents: endCents(), cleared: live.filter(r => r.cleared).map(r => r.rowKey) });
    setNote(balanced
      ? 'OK: the reconciliation is saved with this company. Cleared marks and the statement balance survive reload.'
      : `OK: reconciliation saved with the Unreconciled Difference still ${Number.isFinite(diff) ? diff.toFixed(2) : '—'}.`);
  }
  function cancel() {
    setFind(''); setRangeOpen(false); setFindOpen(false); setInterest(''); setCharge(''); setNote('');
    setNote("Cancel: this window's unsaved choices were discarded. Cleared marks already saved stay in the reconciliation.");
  }

  const num = (v: number) => v.toFixed(2);

  return (
    <section style={RC.win} aria-label="Account Reconciliation">
      <div style={RC.title}>
        <span aria-hidden="true">❖</span><span>Account Reconciliation</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" style={RC.titleBtn} aria-label="Minimize">_</button>
        <button data-window="max" style={RC.titleBtn} aria-label="Maximize">▢</button>
        <button data-window="close" style={RC.titleBtn} aria-label="Close">✕</button>
      </div>
      <div style={RC.menu}>
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title="Not available yet.">{m}</span>)}
      </div>
      <div style={RC.caption}>Account Reconciliation</div>
      <div style={RC.bar} role="toolbar" aria-label="Account Reconciliation toolbar">
        <RecToolBtn icon="✕" label="Cancel" onClick={cancel} title="Cancel: discard this window's unsaved choices. Nothing was stored." />
        <RecToolBtn icon="✔" label="OK" onClick={ok} title="OK: save this reconciliation with the company. Cleared marks and the statement balance survive reload." />
        <RecToolBtn icon="↔" label="Range" onClick={() => setRangeOpen(o => !o)} title="Range: clear checks and deposits by number on this screen only." />
        <RecToolBtn icon="⎙" label="Print" disabled title="Not available yet." />
        <RecToolBtn icon="🔍" label="Find" onClick={() => setFindOpen(o => !o)} title="Find: filter the listed transactions by reference or description." />
        <RecToolBtn icon="▤" label="Row" disabled title="Not available yet." />
        <RecToolBtn icon="🏦" label="Banking" disabled title="Banking: banking tasks are already in the tabs above this window." />
        <RecToolBtn icon="⇩" label="Import" disabled title="Not available yet." />
        <RecToolBtn icon="▦" label="Detail" disabled title="Transaction detail is read-only." />
        <RecToolBtn icon="✎" label="Adjust" onClick={adjust} title="Add the entered interest and service charges as cleared items." />
        <RecToolBtn icon="📄" label="Reports" disabled title="Not available yet." />
        <RecToolBtn icon="?" label="Help" onClick={() => openHelp('reconciliation')} title="Help: how this window works" />
      </div>
      <div style={RC.body}>
        {errs.length > 0 && <div className="alert" role="alert" style={{ margin: '0 0 6px' }}><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', alignItems: 'center' }}>
          <div style={RC.row}>
            <span>Account to Reconcile:</span>
            <select id="reconcile-account" name="account" style={{ ...RC.inp, width: 186 }} value={acct} onChange={e => pickAccount(e.target.value)} aria-label="Account to Reconcile">
              {liveChart().filter(a => a.type === 'Cash').map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
            </select>
          </div>
          <span style={{ flex: 1 }} />
          <div style={RC.row}>
            <span>Show:</span>
            <select id="reconcile-show" name="show" style={{ ...RC.inp, width: 180 }} value={show} onChange={e => { setShow(e.target.value); setNote(''); }} aria-label="Show">
              <option>All</option>
              <option>Deposits and Bank Credits First</option>
            </select>
          </div>
        </div>

        {/* Capture p-24: the cleared summary sits beside Show and the Statement Date field. */}
        <div style={{ ...RC.row, margin: '4px 0 2px', lineHeight: '15px' }}>
          <span>Checks and Bank Debits - Cleared {clearedChecks.length} for {num(clearedChecks.reduce((a, r) => a + r.payment, 0))}</span>
          <span style={{ flex: 1 }} />
          <span>Statement Date:</span>
          <input id="reconcile-statement-date" name="statementDate" type="date" style={{ ...RC.inp, width: 118 }} value={stmtDate} min={period.start} max={period.end} onChange={e => { setStmtDate(e.target.value); setNote(''); }} aria-label="Statement Date" />
        </div>
        <div style={{ margin: '0 0 5px', lineHeight: '15px' }}>
          <div>Deposits and Bank Credits - Cleared {clearedDeposits.length} for {num(clearedDeposits.reduce((a, r) => a + r.deposit, 0))}</div>
        </div>
        {!inPeriod && <p className="muted" style={{ margin: '0 0 5px' }}>Statement Date must be inside the current period ({fmtDate(period.start)}–{fmtDate(period.end)}).</p>}

        {rangeOpen && <div style={{ ...RC.row, margin: '0 0 5px', flexWrap: 'wrap' }}>
          <span>Clear checks from</span>
          <input id="reconcile-clear-from" name="clearFrom" style={{ ...RC.inp, width: 60 }} value={from} onChange={e => setFrom(e.target.value)} size={6} aria-label="Clear checks from number" />
          <span>to</span>
          <input id="reconcile-clear-to" name="clearTo" style={{ ...RC.inp, width: 60 }} value={to} onChange={e => setTo(e.target.value)} size={6} aria-label="Clear checks to number" />
          <button style={RC.btn20} onClick={clearRange} title="Apply the range on this screen only">✔</button>
          <button style={RC.btn20} onClick={() => setRangeOpen(false)} title="Close the range without applying it">✕</button>
          <span className="muted">Deposit references inside the range are cleared too. Screen only.</span>
        </div>}

        {findOpen && <div style={{ ...RC.row, margin: '0 0 5px' }}>
          <span>Find:</span>
          <input id="reconcile-find" name="find" style={{ ...RC.inp, width: 220 }} value={find} onChange={e => setFind(e.target.value)} placeholder="Reference or description" aria-label="Find transactions" />
          <button style={{ ...RC.btn20, width: 'auto', padding: '0 6px' }} onClick={() => setFind('')} title="Clear the Find text">Clear</button>
        </div>}

        <div style={{ background: '#fff', border: '1px solid #9aa59a', minHeight: 188 }}>
          <table className="grid" style={{ fontSize: 12, tableLayout: 'fixed' }}>
            <thead><tr>
              <th scope="col" style={{ width: '9%' }}>Status</th>
              <th scope="col" style={{ width: '14%' }}>Reference</th>
              <th scope="col" style={{ width: '19%' }} className="num">Deposit/Bank Credit</th>
              <th scope="col" style={{ width: '18%' }} className="num">Check/Bank Debit</th>
              <th scope="col" style={{ width: '9%' }}>Date</th>
              <th scope="col">Payee/Description</th>
            </tr></thead>
            <tbody>
              {listed.map(({ r, i }) => (
                <tr key={i}>
                  <td><input id={`reconcile-cleared-${r.rowKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`} name={`reconcile-cleared-${r.rowKey}`} type="checkbox" checked={r.cleared} onChange={() => toggle(r.rowKey, !r.cleared)} aria-label={`${r.cleared ? 'Unclear' : 'Clear'} ${r.ref}`} title={r.cleared ? 'Cleared' : 'Uncleared'} /></td>
                  <td>{r.ref}</td>
                  <td className="num">{r.deposit ? r.deposit.toFixed(2) : ''}</td>
                  <td className="num">{r.payment ? r.payment.toFixed(2) : ''}</td>
                  <td>{fmtDate(r.date)}</td>
                  <td>{r.desc}</td>
                </tr>
              ))}
              {listed.length === 0 && <tr><td colSpan={6}>{live.length === 0 ? 'No live bank transactions in this session (voids excluded).' : 'No transactions match the Find text.'}</td></tr>}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', gap: 14, alignItems: 'center', padding: '4px 2px 8px', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700 }}>Key:</span>
          <span style={RC.row}><span style={{ ...RC.swatch, background: '#fff' }} aria-hidden="true" />Uncleared</span>
          <span style={RC.row}><span style={{ ...RC.swatch, background: '#fff', color: '#2c5a2e', textAlign: 'center', lineHeight: '11px', fontSize: 10 }} aria-hidden="true">✔</span>Cleared</span>
          <span style={RC.row}><span style={{ ...RC.swatch, background: '#dcebd8', color: '#2c5a2e', textAlign: 'center', lineHeight: '11px', fontSize: 10 }} aria-hidden="true">✔</span>Autocleared</span>
          <span style={RC.row}><span style={{ ...RC.swatch, background: '#fdeceb', color: '#a11', textAlign: 'center', lineHeight: '11px', fontSize: 10 }} aria-hidden="true">⚑</span>New Bank Record</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(190px,1fr) minmax(190px,1fr) minmax(250px,1.15fr)', gap: 18, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Interest Income:</span><input id="reconcile-interest" name="interestIncome" className="num" type="number" min="0" step="0.01" style={{ ...RC.inp, width: 78, textAlign: 'right' }} value={interest} onChange={e => setInterest(e.target.value)} placeholder="0.00" aria-label="Interest Income" /></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Date:</span><input id="reconcile-interest-date" name="interestDate" type="date" style={{ ...RC.inp, width: 108 }} value={interestDate} min="2026-12-01" max="2026-12-31" onChange={e => setInterestDate(e.target.value)} aria-label="Interest Date" /></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Account:</span><select id="reconcile-interest-account" name="interestAccount" style={{ ...RC.inp, width: 120 }} value={interestAcct} onChange={e => setInterestAcct(e.target.value)} aria-label="Interest Account">{liveAccounts(INCOME_TYPES).map(a => <option key={a}>{a}</option>)}</select></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Imported Interest:</span><input id="reconcile-imported-interest" name="importedInterest" className="num" style={{ ...RC.inp, width: 78, textAlign: 'right', background: '#e9e4d2' }} value="0.00" readOnly aria-label="Imported Interest" /></div>
          </div>
          <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Service Charges:</span><input id="reconcile-service-charges" name="serviceCharges" className="num" type="number" min="0" step="0.01" style={{ ...RC.inp, width: 78, textAlign: 'right' }} value={charge} onChange={e => setCharge(e.target.value)} placeholder="0.00" aria-label="Service Charges" /></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Date:</span><input id="reconcile-charges-date" name="chargesDate" type="date" style={{ ...RC.inp, width: 108 }} value={chargeDate} min="2026-12-01" max="2026-12-31" onChange={e => setChargeDate(e.target.value)} aria-label="Service Charges Date" /></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Account:</span><select id="reconcile-charges-account" name="chargesAccount" style={{ ...RC.inp, width: 120 }} value={chargeAcct} onChange={e => setChargeAcct(e.target.value)} aria-label="Service Charges Account">{liveAccounts(EXPENSE_TYPES).map(a => <option key={a}>{a}</option>)}</select></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Imported Charges:</span><input id="reconcile-imported-charges" name="importedCharges" className="num" style={{ ...RC.inp, width: 78, textAlign: 'right', background: '#e9e4d2' }} value="0.00" readOnly aria-label="Imported Charges" /></div>
          </div>
          <div style={{ display: 'grid', gap: 4 }}>
            <div style={RC.row}><span style={{ flex: 1 }}>Statement Ending Balance:</span><input id="reconcile-ending-balance" name="endingBalance" className="num" type="number" step="0.01" style={{ ...RC.inp, width: 92, textAlign: 'right' }} value={ending} onChange={e => { setEnding(e.target.value); setNote(''); }} aria-label="Statement Ending Balance" /></div>
            <div style={RC.row}><span style={{ flex: 1 }}>- Outstanding Checks</span><span style={{ width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{num(outstandingChecks)}</span></div>
            <div style={RC.row}><span style={{ flex: 1 }}>+ Deposits in Transit</span><span style={{ width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{num(depositsInTransit)}</span></div>
            <div style={RC.row}><span style={{ flex: 1 }}>- GL (System) Balance</span><span style={{ width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{num(bookBal)}</span></div>
            <div style={RC.row}><span style={{ flex: 1 }}>= Unreconciled Difference</span><span aria-live="polite" style={{ width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: balanced ? undefined : '#a11', fontWeight: balanced ? undefined : 700 }}>{Number.isFinite(diff) ? diff.toFixed(2) : '—'}</span></div>
            <div style={{ marginTop: 6 }}>
              <button type="button" className="btn sm" disabled title="Not available yet.">Beginning Transactions</button>
            </div>
          </div>
        </div>
      </div>
      <div style={RC.foot}>
        <div>Cleared marks and the statement ending balance are saved with the company when you clear an item or click OK. Interest and service charges stay on this screen.</div>
        <div role="status" aria-live="polite">{note}</div>
      </div>
    </section>
  );
}

/* ---------- customers / vendors maintain with tabs ---------- */

