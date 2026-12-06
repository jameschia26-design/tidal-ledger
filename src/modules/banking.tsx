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



// Local synthetic offset accounts for layout parity; not in the shared chart.
const EXPENSE_ACCOUNTS = ['6100 — Synthetic Office Expense', '6200 — Synthetic Bank Charges', '6300 — Synthetic Interest Income'];
const INTEREST_ACCOUNTS = ['6300 — Synthetic Interest Income', '3000 — Synthetic Capital'];
const CHARGE_ACCOUNTS = ['6200 — Synthetic Bank Charges', '3100 — Synthetic Retained Earnings'];

export function ReconcileWorkspace({ initialTab, onReceiveMoney }: { initialTab?: string; onReceiveMoney?: () => void } = {}) {
  const [tab, setTab] = useState(initialTab ?? 'Banking Tasks');
  const [rows, setRows] = useState<BankTxn[]>(BANK_TXNS);
  const [deposits, setDeposits] = useState<DepositSlip[]>([]);
  function addTxn(t: BankTxn) { setRows(rs => [...rs, t]); }
  function addDeposit(d: DepositSlip) {
    setDeposits(ds => [...ds, d]);
    setRows(rs => [...rs, { date: d.date, ref: d.id, desc: d.memo || 'Synthetic deposit', payment: 0, deposit: d.total, cleared: false, account: d.account }]);
  }
  function toggleClear(i: number) { setRows(rs => rs.map((r, j) => (j === i ? { ...r, cleared: !r.cleared } : r))); }
  function toggleVoid(i: number) { setRows(rs => rs.map((r, j) => (j === i ? { ...r, void: !r.void } : r))); }
  function setAll(cleared: boolean) { setRows(rs => rs.map(r => ({ ...r, cleared }))); }
  function clearRange(a: number, b: number) {
    setRows(rs => rs.map(r => {
      const n = Number(r.ref.replace(/[^0-9]/g, ''));
      if (Number.isFinite(n) && n >= Math.min(a, b) && n <= Math.max(a, b)) return { ...r, cleared: true };
      return r;
    }));
  }
  return (
    <div>
      <div className="page-heading"><div className="eyebrow">TASKS</div><h1>Banking</h1><p>Register, deposits, checks and reconciliation. Synthetic bank data only; session-only, nothing posts.</p></div>
      <div className="tabs" role="tablist" aria-label="Banking views">
        {['Banking Tasks', 'Account Register', 'Select for Deposit', 'Write Checks', 'Account Reconciliation'].map(t => <button key={t} role="tab" aria-selected={t === tab} className={t === tab ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === 'Banking Tasks' && <div className="entry-card">
        <h2 className="h2">Banking Tasks</h2>
        <p className="muted">Synthetic preview. Changes stay in this session and are lost on reload; nothing posts or saves reconciliation records.</p>
        <div className="tiles">
          {[['Write Checks', 'Quick expense check'], ['Account Register', 'Cash account activity'], ['Select for Deposit', 'Group receipts into a ticket'], ['Receive Money', 'Record a customer receipt'], ['Account Reconciliation', 'Clear statement items']].map(([label, sub]) => <button key={label} className="tile" onClick={() => label === 'Receive Money' && onReceiveMoney ? onReceiveMoney() : setTab(label)}><span className="tile-label">{label}</span><span className="tile-sub">{sub}</span><span className="tile-arrow" aria-hidden="true">▾</span></button>)}
        </div>
        <p className="muted">Reports for this module are under Reports &amp; Forms; recurring transactions, budgets and online banking are not in scope in this preview.</p>
      </div>}
      {tab === 'Account Register' && <BankRegister rows={rows} onToggleClear={toggleClear} onToggleVoid={toggleVoid} />}
      {tab === 'Select for Deposit' && <DepositList deposits={deposits} onAdd={addDeposit} />}
      {tab === 'Write Checks' && <WriteChecks rows={rows} onAdd={addTxn} />}
      {tab === 'Account Reconciliation' && <ReconcilePane rows={rows} onToggleClear={toggleClear} onClearRange={clearRange} onSetAll={setAll} onAdjust={addTxn} />}
    </div>
  );
}

/* ---------- Account Register window (p-38) ---------- */

// Inline window chrome for the p-38 capture; local to BankRegister.
const BR: Record<string, React.CSSProperties> = {
  win: { border: '1px solid #6b7d68', margin: '12px 0 14px', background: '#e7e3d2', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  titleBtn: { marginLeft: 2, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, padding: 0 },
  menu: { display: 'flex', gap: 14, padding: '2px 8px', borderBottom: '1px solid #b9b3a0' },
  bar: { display: 'flex', gap: 2, alignItems: 'flex-start', padding: '3px 6px', borderBottom: '1px solid #b9b3a0', flexWrap: 'wrap' },
  tbtn: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 0, border: '1px solid transparent', background: 'none', padding: '1px 5px', fontSize: 10, lineHeight: '11px', color: '#1c2733' },
  glyph: { fontSize: 13, lineHeight: '14px' },
  topbar: { display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', margin: '0 0 5px' },
  body: { padding: '6px 8px 8px', background: '#d9d4bf' },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '1px 3px', fontSize: 11, height: 19, boxSizing: 'border-box', fontFamily: 'inherit', borderRadius: 0 },
  cell: { border: '1px solid #b9c6b4', background: '#fff', padding: '0 3px', fontSize: 11, height: 18, boxSizing: 'border-box', fontFamily: 'inherit', width: '100%', borderRadius: 0 },
  btn20: { border: '1px solid #7f8c9b', background: '#e9e4d2', width: 20, height: 19, padding: 0, fontSize: 10, lineHeight: '15px', color: '#1c2733' },
  gridWrap: { background: '#fff', border: '1px solid #9aa59a', overflowX: 'auto' },
  th: { background: '#d7d1bd', border: '1px solid #9aa59a', padding: '1px 4px', fontWeight: 400, fontSize: 11, textAlign: 'left', whiteSpace: 'nowrap' },
  td: { border: '1px solid #d8d2bd', padding: '0 4px', fontSize: 11, height: 20, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  tdWrap: { border: '1px solid #d8d2bd', padding: '0 4px', fontSize: 11, minHeight: 20, whiteSpace: 'normal', lineHeight: '14px', wordBreak: 'break-word' },
  icon: { border: '1px solid #7f8c9b', background: '#e9e4d2', width: 15, height: 14, padding: 0, fontSize: 9, lineHeight: '12px', color: '#1c2733' },
  foot: { display: 'flex', alignItems: 'center', gap: 5, background: '#f4f1e6', borderTop: '1px solid #c9c2ab', padding: '4px 8px' },
  printMenu: { position: 'absolute', top: '100%', left: 0, border: '1px solid #7f8c9b', background: '#f4f1e6', boxShadow: '1px 1px 3px rgba(0,0,0,.35)', padding: 2, zIndex: 5, whiteSpace: 'nowrap' },
  printItem: { display: 'block', width: '100%', border: 0, background: 'none', textAlign: 'left', padding: '2px 10px', fontSize: 11, fontFamily: 'inherit', color: '#1c2733' },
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
function bankGl(r: BankTxn) { return r.payment > 0 ? EXPENSE_ACCOUNTS[0] : /^JE/i.test(r.ref) ? INTEREST_ACCOUNTS[1] : '1100 — Synthetic Receivables'; }

const BLANK_ENTRY = { date: '12/25/26', type: 'Payment', ref: '', payee: '', gl: '', memo: '', payment: '', receipt: '' };

export function BankRegister({ rows, onToggleClear, onToggleVoid, account = '1000', show = 'This Period', sort = 'Date' }: {
  rows: BankTxn[]; onToggleClear: (i: number) => void; onToggleVoid: (i: number) => void;
  account?: string; show?: string; sort?: string;
}) {
  const [acct, setAcct] = useState(account);
  const [showFor, setShowFor] = useState(show);
  const [sortBy, setSortBy] = useState(sort);
  const [closed, setClosed] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [note, setNote] = useState('');
  const [entry, setEntry] = useState(BLANK_ENTRY);
  const setField = (k: keyof typeof BLANK_ENTRY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setEntry(v => ({ ...v, [k]: e.target.value })); setNote(''); };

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
    setAcct(account); setShowFor(show); setSortBy(sort); setEntry(BLANK_ENTRY);
    setNote('Refresh: redrew this register from the session rows; nothing was reloaded from disk.');
  }
  function newEntry() {
    setEntry(BLANK_ENTRY);
    setNote('New: cleared the entry row on this screen. Nothing is stored until Save, and Save does not post in this preview.');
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
          {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title="Menu shown for placement only in this preview">{m}</span>)}
        </div>
        <div style={BR.bar} role="toolbar" aria-label="Account Register toolbar">
          <BankToolBtn icon="✕" label="Close" onClick={() => setClosed(true)} title="Close: hide this window on screen. Reopen it from the window body; nothing is stored." />
          <BankToolBtn icon="▤" label="New" onClick={newEntry} title="New: clear the register entry row on this screen. Nothing is stored until Save." />
          <BankToolBtn icon="📂" label="Select" disabled title="Select: selecting receipts for deposit is on the Select for Deposit tab." />
          <BankToolBtn icon="🔖" label="Memorize" disabled title="Memorize: memorized transactions are not in this preview." />
          <BankToolBtn icon="⟳" label="Refresh" onClick={refresh} title="Refresh: redraw the session register rows and reset the combos. Nothing is reloaded from disk." />
          <span style={{ position: 'relative', display: 'inline-block' }}>
            <BankToolBtn icon="🖨" label="Print" chevron onClick={() => setPrintOpen(o => !o)} title="Print: opens the print menu. No printer is wired in this preview; Export Register (CSV) downloads the session rows." />
            {printOpen && <span style={BR.printMenu} role="menu" aria-label="Print menu">
              <button type="button" role="menuitem" disabled style={{ ...BR.printItem, opacity: 0.5, cursor: 'default' }} title="Print Register: no printer is wired in this preview.">Print Register</button>
              <button type="button" role="menuitem" style={BR.printItem} onClick={() => { download('bank-register.csv', bankTxnCsv(rows)); setPrintOpen(false); setNote('Export Register: wrote the session rows to CSV. Nothing was printed or posted.'); }} title="Export the session register rows to CSV.">Export Register (CSV)</button>
            </span>}
          </span>
          <BankToolBtn icon="🗑" label="Delete" disabled title="Delete: deleting register rows is not wired in this preview; rows come from the session fixtures." />
          <BankToolBtn icon="⇄" label="Reconcile" disabled title="Reconcile: open the Account Reconciliation tab to clear this account's items." />
          <BankToolBtn icon="🔁" label="Recur" disabled title="Recur: recurring transactions are not in this preview." />
          <BankToolBtn icon="🗓" label="Event" disabled title="Event: scheduled events are not in this preview." />
          <BankToolBtn icon="?" label="Help" disabled title="Help: no help file ships with this preview." />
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
                <select style={{ ...BR.inp, width: 150 }} value={acct} onChange={e => { setAcct(e.target.value); setNote(''); }} aria-label="Cash Account">
                  {ACCOUNTS.filter(a => a.type === 'Cash').map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
                </select>
                <button style={BR.btn20} disabled title="Account lookup: the cash account is chosen from the list in this preview." aria-label="Look up cash account">▾</button>
                <span style={{ flex: 1 }} />
                <span>Show transactions for:</span>
                <select style={{ ...BR.inp, width: 116 }} value={showFor} onChange={e => { setShowFor(e.target.value); setNote(''); }} aria-label="Show transactions for">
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
                        <button type="button" style={{ ...BR.icon, cursor: 'default' }} disabled title="Row accepted: the entry row is read-only in this preview; nothing posts." aria-label="Entry row accepted">✔</button>
                        <button type="button" style={{ ...BR.icon, marginLeft: 2, cursor: 'default' }} disabled title="Edit row: register entry editing is not wired in this preview." aria-label="Edit entry row">✎</button>
                      </td>
                      <td style={BR.td}><input style={BR.cell} value={entry.date} onChange={setField('date')} aria-label="Entry Date" /></td>
                      <td style={BR.td}><select style={BR.cell} value={entry.type} onChange={setField('type')} aria-label="Entry Type"><option>Payment</option><option>Receipt</option><option>Journal Entry</option></select></td>
                      <td style={BR.td}><input style={BR.cell} value={entry.ref} onChange={setField('ref')} placeholder="Ref" aria-label="Entry Reference" /></td>
                      <td style={BR.td}><input style={BR.cell} value={entry.payee} onChange={setField('payee')} placeholder="Payee/Paid By" aria-label="Entry Payee or Paid By" /></td>
                      <td style={BR.td}><input style={BR.cell} value={entry.gl} onChange={setField('gl')} placeholder="GL Account" aria-label="Entry GL Account" /></td>
                      <td style={BR.td}><input style={BR.cell} value={entry.memo} onChange={setField('memo')} placeholder="Memo" aria-label="Entry Memo" /></td>
                      <td style={BR.td}><input style={{ ...BR.cell, textAlign: 'right' }} value={entry.payment} onChange={setField('payment')} placeholder="Payment" aria-label="Entry Payment" /></td>
                      <td style={BR.td}><input style={{ ...BR.cell, textAlign: 'right' }} value={entry.receipt} onChange={setField('receipt')} placeholder="Receipt" aria-label="Entry Receipt" /></td>
                      <td style={BR.td} />
                      <td style={{ ...BR.td, textAlign: 'right' }}>
                        <button type="button" style={{ ...BR.btn20, width: 'auto', padding: '0 5px', cursor: 'default' }} disabled title="Save: posting from the register is not wired in this read-only synthetic preview. Add checks from Write Checks instead.">💾 Save</button>
                      </td>
                    </tr>
                    {listed.map(({ r, i }, k) => (
                      <tr key={i}>
                        <td style={BR.td}>
                          <button type="button" style={{ ...BR.icon, cursor: r.void ? 'default' : 'pointer' }} disabled={r.void} onClick={() => onToggleClear(i)}
                            title={r.void ? 'Cleared: a void row cannot be cleared.' : r.cleared ? 'Cleared: click to mark outstanding. Session only; nothing posts.' : 'Outstanding: click to mark cleared. Session only; nothing posts.'}
                            aria-label={`${r.cleared ? 'Unclear' : 'Clear'} ${r.ref}`}>{r.cleared ? '✔' : '○'}</button>
                          <button type="button" style={{ ...BR.icon, marginLeft: 2 }} onClick={() => onToggleVoid(i)}
                            title={r.void ? 'Void: click to restore this row for this session. Nothing posts.' : 'Void: strike this row for this session only. Nothing posts.'}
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
              <select style={{ ...BR.inp, width: 92 }} value={sortBy} onChange={e => { setSortBy(e.target.value); setNote(''); }} aria-label="Sort By">
                <option>Date</option><option>Type</option><option>Reference</option>
              </select>
              <span style={{ flex: 1 }} />
              <span>Total:</span>
              <span aria-live="polite" style={{ minWidth: 72, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{total.toFixed(2)}</span>
            </div>
          </>
        )}
      </section>
      <p className="muted">Synthetic preview. Clearing, voiding and the entry row stay in this browser session and are lost on reload; nothing posts.</p>
      <div role="status" aria-live="polite" className="muted">{note}</div>
    </>
  );
}

/* ---------- Select for Deposit window (p-31) ---------- */

// Inline window chrome for the p-31 capture; local to DepositList, same approach as the other frames.
const DP: Record<string, React.CSSProperties> = {
  win: { border: '1px solid #6b7d68', margin: '12px 0 14px', background: '#e7e3d2', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  titleBtn: { marginLeft: 2, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'pointer', padding: 0 },
  menu: { display: 'flex', gap: 14, padding: '2px 8px', borderBottom: '1px solid #b9b3a0' },
  bar: { display: 'flex', gap: 2, alignItems: 'flex-start', padding: '3px 6px', borderBottom: '1px solid #b9b3a0', flexWrap: 'wrap' },
  tbtn: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 0, border: '1px solid transparent', background: 'none', padding: '1px 5px', fontSize: 10, lineHeight: '11px', cursor: 'pointer', color: '#1c2733' },
  glyph: { fontSize: 13, lineHeight: '14px' },
  body: { padding: '8px 14px 10px', background: '#e7e3d2' },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '2px 4px', fontSize: 12, height: 20, boxSizing: 'border-box', fontFamily: 'inherit' },
  btn20: { border: '1px solid #7f8c9b', background: '#e9e4d2', width: 20, height: 20, padding: 0, fontSize: 10, lineHeight: '16px', cursor: 'pointer', color: '#1c2733' },
  row: { display: 'flex', gap: 4, alignItems: 'center' },
  foot: { borderTop: '1px solid #c9c2ab', background: '#f4f1e6', padding: '4px 8px', color: '#7a7666', fontSize: 11 },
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
  const cashAccounts = ACCOUNTS.filter(a => a.type === 'Cash');
  const [date, setDate] = useState('2026-12-05');
  const [ticket, setTicket] = useState(() => String(103 + deposits.length));
  const [account, setAccount] = useState('1000');
  const [sel, setSel] = useState<string[]>([]);
  const [errs, setErrs] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [closed, setClosed] = useState(false);
  const open = RECEIPTS.filter(r => !deposits.some(d => d.receipts.includes(r.id)));
  const listed = open.map((r, i) => ({
    r,
    method: DEP_METHODS[i % DEP_METHODS.length],
    ref: DEP_METHODS[i % DEP_METHODS.length] === 'Check' ? r.id.replace(/\D/g, '') || r.id : '',
  }));
  function toggle(id: string) { setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id])); setNote(''); }
  const picked = listed.filter(({ r }) => sel.includes(r.id));
  const total = picked.reduce((a, { r }) => a + r.amount, 0);
  const sumBy = (m: string) => picked.filter(({ method }) => method === m).reduce((a, { r }) => a + r.amount, 0);
  const cashTotal = sumBy('Cash'), checkTotal = sumBy('Check'), otherTotal = sumBy('Other');
  const money = (v: number) => v.toFixed(2);
  function nextTicket() { return String(103 + deposits.length); }
  function save() {
    const e: string[] = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Deposit Ticket Date must be YYYY-MM-DD.');
    if (!ticket.trim()) e.push('Deposit Ticket ID is required.');
    if (deposits.some(d => d.id === ticket.trim())) e.push('Deposit Ticket ID is already used this session.');
    if (!cashAccounts.some(a => a.id === account.trim())) e.push('Account ID must be a cash account in the shared chart (1000).');
    if (sel.length === 0) e.push('Select at least one receipt in the Deposit column.');
    setErrs(e);
    if (e.length) return;
    onAdd({ id: ticket.trim(), date, account: account.trim(), receipts: sel, total, memo: 'Synthetic deposit ticket' });
    setSel([]); setErrs([]); setTicket(nextTicket());
    setNote(`Deposit ticket ${ticket.trim()} saved for this session. Nothing posts.`);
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
          {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title="Menu shown for placement only in this preview">{m}</span>)}
        </div>
        <div style={DP.bar} role="toolbar" aria-label="Select for Deposit toolbar">
          <DepToolBtn icon="✕" label="Close" onClick={() => setClosed(true)} title="Close: hide this window on screen. Switch tabs to reopen; nothing is stored." />
          <DepToolBtn icon="▤" label="New" onClick={newTicket} title="New: clear the receipt selection and start the next ticket on this screen." />
          <DepToolBtn icon="📂" label="Open" onClick={() => setNote(`${deposits.length} saved deposit ticket(s) this session are listed under the window. Nothing is loaded or changed.`)} title="Open: saved tickets this session are listed under the window." />
          <DepToolBtn icon="💾" label="Save" onClick={save} title="Save: add this ticket to the session register. Nothing posts." />
          <DepToolBtn icon="🖨" label="Print ▾" disabled title="Print: no printer is wired in this preview. Use Print/Export Tickets under the window for CSV." />
          <DepToolBtn icon="🗑" label="Delete" onClick={() => { setSel([]); setNote('Delete: cleared the receipt selection on this screen; saved tickets are unchanged.'); }} disabled={sel.length === 0} title={sel.length ? 'Delete: clear the selected receipts from this ticket on screen only.' : 'Delete: select receipts in the Deposit column first.'} />
          <DepToolBtn icon="☑" label="All" disabled title="All: disabled in the p-31 capture; select receipts in the Deposit column." />
          <DepToolBtn icon="☑" label="All" disabled title="All: disabled in the p-31 capture; select receipts in the Deposit column." />
          <DepToolBtn icon="?" label="Help" disabled title="Help: no help file ships with this preview." />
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
                <input style={{ ...DP.inp, width: 64 }} value={account} onChange={e => { setAccount(e.target.value); setNote(''); }} aria-label="Account ID" />
                <button style={DP.btn20} disabled title="Account lookup: type the cash account ID; the shared chart has 1000." aria-label="Look up account">⌕</button>
              </div>
              <span style={{ flex: 1 }} />
              <div style={{ display: 'grid', gap: 3 }}>
                <div style={DP.row}>
                  <span>Deposit Ticket Date:</span>
                  <input type="date" style={{ ...DP.inp, width: 118 }} value={date} min="2026-01-01" max="2026-12-31" onChange={e => { setDate(e.target.value); setNote(''); }} aria-label="Deposit Ticket Date" />
                  <button style={DP.btn20} disabled title="Calendar: use the date field in this preview." aria-label="Calendar">▦</button>
                </div>
                <div style={{ ...DP.row, justifyContent: 'flex-end' }}>
                  <span>Deposit Ticket ID:</span>
                  <input style={{ ...DP.inp, width: 74 }} value={ticket} onChange={e => { setTicket(e.target.value); setNote(''); }} aria-label="Deposit Ticket ID" />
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
                      <td><input type="checkbox" checked={sel.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Deposit receipt ${r.id}`} /></td>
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
          <div>Synthetic preview. Tickets, selections and dates stay in this browser session and are lost on reload; nothing posts.</div>
          <div role="status" aria-live="polite">{note}</div>
        </div>
      </section>
      <div className="row-end wrap">
        <span className="muted">Saved deposit tickets: {deposits.length} this session.</span>
        <span className="spacer" />
        <button className="btn" disabled={deposits.length === 0} onClick={() => download('deposit-tickets.csv', depositSlipCsv(deposits))}>Print/Export Tickets (CSV)</button>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Deposit Ticket ID</th><th scope="col">Date</th><th scope="col">Cash Account</th><th scope="col">Receipts</th><th scope="col" className="num">Total</th></tr></thead>
        <tbody>
          {deposits.map(d => <tr key={d.id}><td>{d.id}</td><td>{fmtDate(d.date)}</td><td>{d.account}</td><td>{d.receipts.join(', ')}</td><td className="num">{d.total.toFixed(2)}</td></tr>)}
          {deposits.length === 0 && <tr><td colSpan={5}>No deposit tickets saved in this session.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export function WriteChecks({ rows, onAdd }: { rows: BankTxn[]; onAdd: (t: BankTxn) => void }) {
  const [payee, setPayee] = useState('');
  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState('2026-12-05');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [lineDesc, setLineDesc] = useState('');
  const [expense, setExpense] = useState(EXPENSE_ACCOUNTS[0]);
  const [errs, setErrs] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const nums = rows.map(r => Number(r.ref.replace(/[^0-9]/g, ''))).filter(Number.isFinite);
  const next = String((nums.length ? Math.max(...nums) : 102) + 1);
  const cashBal = rows.filter(r => !r.void).reduce((a, r) => a + r.deposit - r.payment, 0);
  function save() {
    const e: string[] = [];
    const a = Number(amount);
    if (!payee.trim()) e.push('Vendor ID or payee is required.');
    if (!(a > 0)) e.push('Check Amount must exceed zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    setErrs(e);
    if (e.length) { setSaved(''); return; }
    onAdd({ date, ref: next, desc: `${payee.trim()}${memo ? ` — ${memo}` : ''}${lineDesc ? ` (${lineDesc})` : ''}`, payment: a, deposit: 0, cleared: false, account: '1000' });
    setPayee(''); setVendor(''); setAmount(''); setMemo(''); setLineDesc(''); setErrs([]);
    setSaved(`Check ${next} for ${payee.trim()} added to the Account Register this session (uncleared). Nothing posts.`);
  }
  return (
    <div className="entry-card">
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {saved && <p className="ok" role="status">{saved}</p>}
      <div className="form">
        <label className="fld"><span>Vendor ID</span><select value={vendor} onChange={e => { setVendor(e.target.value); const v = VENDORS.find(x => x.id === e.target.value); if (v) setPayee(v.name); }}><option value="">(none — type payee)</option>{VENDORS.map(v => <option key={v.id} value={v.id}>{v.id} — {v.name}</option>)}</select></label>
        <label className="fld"><span>Check Number</span><input value={next} readOnly /></label>
        <label className="fld"><span>Date</span><input type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} /></label>
        <label className="fld"><span>Cash Account</span><input value="1000 — Synthetic Cash" readOnly /></label>
        <label className="fld"><span>Cash Account Balance</span><input value={cashBal.toFixed(2)} readOnly className="num" /></label>
        <label className="fld"><span>Check Amount</span><input className="num" type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <label className="fld"><span>Pay to the Order of</span><input value={payee} onChange={e => setPayee(e.target.value)} placeholder="Synthetic payee" /></label>
        <label className="fld"><span>Memo</span><input value={memo} onChange={e => setMemo(e.target.value)} placeholder="Synthetic memo" /></label>
        <label className="fld"><span>Expense Account</span><select value={expense} onChange={e => setExpense(e.target.value)}>{EXPENSE_ACCOUNTS.map(a => <option key={a} value={a}>{a}</option>)}</select></label>
        <label className="fld"><span>Description</span><input value={lineDesc} onChange={e => setLineDesc(e.target.value)} placeholder="Synthetic expense" /></label>
      </div>
      <div className="row-end wrap">
        <span className="muted">Synthetic preview. The check appears in the Account Register for this session only; nothing posts, nothing prints.</span>
        <span className="spacer" />
        <button className="btn" disabled title="Printing is not in scope in this preview">Print</button>
        <button className="btn" onClick={() => setSaved(rows.length ? `${rows.length} register rows this session. Use the Account Register task to view checks.` : 'No checks in this session.')}>List</button>
        <button className="btn primary" onClick={save}>Save</button>
      </div>
    </div>
  );
}

/* ---------- Account Reconciliation window (p-24) ---------- */

// Inline window chrome: this file owns no stylesheet, same approach as the
// customer/vendor windows in ar.tsx. Placement follows the capture.
const RC: Record<string, React.CSSProperties> = {
  win: { border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  titleBtn: { marginLeft: 2, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'default', padding: 0 },
  menu: { display: 'flex', gap: 14, padding: '2px 8px', borderBottom: '1px solid #b9b3a0' },
  caption: { background: '#e9e4d2', borderBottom: '1px solid #b9b3a0', textAlign: 'center', fontWeight: 700, fontSize: 13, padding: '2px 0', color: '#3b3a33' },
  bar: { display: 'flex', gap: 2, alignItems: 'flex-start', padding: '3px 6px', borderBottom: '1px solid #b9b3a0', flexWrap: 'wrap' },
  tbtn: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 0, border: '1px solid transparent', background: 'none', padding: '1px 5px', fontSize: 10, lineHeight: '11px', cursor: 'pointer', color: '#1c2733' },
  glyph: { fontSize: 13, lineHeight: '14px' },
  body: { padding: '8px 10px 10px', background: '#e7e3d2' },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '2px 4px', fontSize: 12, height: 20, boxSizing: 'border-box', fontFamily: 'inherit' },
  btn20: { border: '1px solid #7f8c9b', background: '#e9e4d2', width: 20, height: 20, padding: 0, fontSize: 10, lineHeight: '16px', cursor: 'pointer', color: '#1c2733' },
  row: { display: 'flex', gap: 4, alignItems: 'center' },
  foot: { borderTop: '1px solid #c9c2ab', background: '#f4f1e6', padding: '4px 8px', color: '#7a7666', fontSize: 11 },
  swatch: { display: 'inline-block', width: 11, height: 11, border: '1px solid #6b7d68', verticalAlign: '-1px' },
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

export function ReconcilePane({ rows, onToggleClear, onClearRange, onSetAll, onAdjust }: { rows: BankTxn[]; onToggleClear: (i: number) => void; onClearRange: (a: number, b: number) => void; onSetAll: (cleared: boolean) => void; onAdjust: (t: BankTxn) => void }) {
  const [acct, setAcct] = useState('1000');
  const [stmtDate, setStmtDate] = useState('2026-12-31');
  const [ending, setEnding] = useState('1325.00');
  const [show, setShow] = useState('All');
  const [find, setFind] = useState('');
  const [findOpen, setFindOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rangeOpen, setRangeOpen] = useState(false);
  const [interest, setInterest] = useState('');
  const [interestDate, setInterestDate] = useState('2026-12-31');
  const [interestAcct, setInterestAcct] = useState(INTEREST_ACCOUNTS[0]);
  const [charge, setCharge] = useState('');
  const [chargeDate, setChargeDate] = useState('2026-12-31');
  const [chargeAcct, setChargeAcct] = useState(CHARGE_ACCOUNTS[0]);
  const [note, setNote] = useState('');

  const live = rows.filter(r => !r.void);
  const liveIdx = live.map(r => rows.indexOf(r));
  const pairs = live.map((r, k) => ({ r, i: liveIdx[k] }));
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
  const inPeriod = /^2026-12-\d{2}$/.test(stmtDate);

  function toggle(i: number) { onToggleClear(i); setNote(''); }
  function clearRange() {
    const a = Number(from), b = Number(to);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    onClearRange(a, b);
    setRangeOpen(false);
    setNote(`Range: cleared checks and deposits with numbers ${Math.min(a, b)}–${Math.max(a, b)} on this screen only. Nothing is stored.`);
  }
  function adjust() {
    const iv = Number(interest), cv = Number(charge);
    const bits: string[] = [];
    if (interest.trim() !== '' && iv > 0) { onAdjust({ date: interestDate, ref: 'INT', desc: `Synthetic interest — ${interestAcct}`, payment: 0, deposit: iv, cleared: true }); bits.push(`interest ${iv.toFixed(2)}`); }
    if (charge.trim() !== '' && cv > 0) { onAdjust({ date: chargeDate, ref: 'FEE', desc: `Synthetic service charge — ${chargeAcct}`, payment: cv, deposit: 0, cleared: true }); bits.push(`service charges ${cv.toFixed(2)}`); }
    if (!bits.length) { setNote('Adjust: enter an Interest Income or Service Charges amount first. Nothing was added.'); return; }
    setInterest(''); setCharge('');
    setNote(`Adjust: added preview ${bits.join(' and ')} as cleared items in this session's register. No journal entry is created and nothing posts.`);
  }
  function ok() {
    setNote(balanced
      ? 'OK: this reconciliation is a preview. No reconciliation record is stored and nothing posts; cleared marks stay in this browser session only and are lost on reload.'
      : `OK: the Unreconciled Difference is still ${Number.isFinite(diff) ? diff.toFixed(2) : '—'}. This reconciliation is a preview; no record is stored and nothing posts.`);
  }
  function cancel() {
    setFind(''); setRangeOpen(false); setFindOpen(false); setInterest(''); setCharge(''); setNote('');
    setNote("Cancel: this window's unsaved choices were discarded. Cleared marks already toggled stay in this session; nothing was stored or posted.");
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
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title="Menu shown for placement only in this preview">{m}</span>)}
      </div>
      <div style={RC.caption}>Account Reconciliation</div>
      <div style={RC.bar} role="toolbar" aria-label="Account Reconciliation toolbar">
        <RecToolBtn icon="✕" label="Cancel" onClick={cancel} title="Cancel: discard this window's unsaved choices. Nothing was stored." />
        <RecToolBtn icon="✔" label="OK" onClick={ok} title="OK: finish on this screen. No reconciliation record is stored." />
        <RecToolBtn icon="↔" label="Range" onClick={() => setRangeOpen(o => !o)} title="Range: clear checks and deposits by number on this screen only." />
        <RecToolBtn icon="⎙" label="Print" disabled title="Print: no printer is wired in this preview." />
        <RecToolBtn icon="🔍" label="Find" onClick={() => setFindOpen(o => !o)} title="Find: filter the listed transactions by reference or description." />
        <RecToolBtn icon="▤" label="Row" disabled title="Row: row settings are not available in this preview." />
        <RecToolBtn icon="🏦" label="Banking" disabled title="Banking: banking tasks are already in the tabs above this window." />
        <RecToolBtn icon="⇩" label="Import" disabled title="Import: statement import is not in this preview; nothing is downloaded." />
        <RecToolBtn icon="▦" label="Detail" disabled title="Detail: transaction detail is read-only in this preview." />
        <RecToolBtn icon="✎" label="Adjust" onClick={adjust} title="Adjust: add the entered interest and service charges as cleared preview items." />
        <RecToolBtn icon="📄" label="Reports" disabled title="Reports: reconciliation reports are not written in this preview." />
        <RecToolBtn icon="?" label="Help" disabled title="Help: no help file ships with this preview." />
      </div>
      <div style={RC.body}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', alignItems: 'center' }}>
          <div style={RC.row}>
            <span>Account to Reconcile:</span>
            <select style={{ ...RC.inp, width: 186 }} value={acct} onChange={e => { setAcct(e.target.value); setNote(''); }} aria-label="Account to Reconcile">
              {ACCOUNTS.filter(a => a.type === 'Cash').map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
            </select>
            <button style={RC.btn20} disabled title="Account lookup: pick the cash account in the list in this preview." aria-label="Look up account">▾</button>
          </div>
          <span style={{ flex: 1 }} />
          <div style={RC.row}>
            <span>Show:</span>
            <select style={{ ...RC.inp, width: 180 }} value={show} onChange={e => { setShow(e.target.value); setNote(''); }} aria-label="Show">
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
          <input type="date" style={{ ...RC.inp, width: 118 }} value={stmtDate} min="2026-12-01" max="2026-12-31" onChange={e => { setStmtDate(e.target.value); setNote(''); }} aria-label="Statement Date" />
          <button style={RC.btn20} disabled title="Calendar: use the date field in this preview." aria-label="Calendar">▦</button>
        </div>
        <div style={{ margin: '0 0 5px', lineHeight: '15px' }}>
          <div>Deposits and Bank Credits - Cleared {clearedDeposits.length} for {num(clearedDeposits.reduce((a, r) => a + r.deposit, 0))}</div>
        </div>
        {!inPeriod && <p className="muted" style={{ margin: '0 0 5px' }}>Statement Date must be inside the current period (12/01/26–12/31/26).</p>}

        {rangeOpen && <div style={{ ...RC.row, margin: '0 0 5px', flexWrap: 'wrap' }}>
          <span>Clear checks from</span>
          <input style={{ ...RC.inp, width: 60 }} value={from} onChange={e => setFrom(e.target.value)} size={6} aria-label="Clear checks from number" />
          <span>to</span>
          <input style={{ ...RC.inp, width: 60 }} value={to} onChange={e => setTo(e.target.value)} size={6} aria-label="Clear checks to number" />
          <button style={RC.btn20} onClick={clearRange} title="Apply the range on this screen only">✔</button>
          <button style={RC.btn20} onClick={() => setRangeOpen(false)} title="Close the range without applying it">✕</button>
          <span className="muted">Deposit references inside the range are cleared too. Screen only.</span>
        </div>}

        {findOpen && <div style={{ ...RC.row, margin: '0 0 5px' }}>
          <span>Find:</span>
          <input style={{ ...RC.inp, width: 220 }} value={find} onChange={e => setFind(e.target.value)} placeholder="Reference or description" aria-label="Find transactions" />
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
                  <td><input type="checkbox" checked={r.cleared} onChange={() => toggle(i)} aria-label={`${r.cleared ? 'Unclear' : 'Clear'} ${r.ref}`} title={r.cleared ? 'Cleared' : 'Uncleared'} /></td>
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
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Interest Income:</span><input className="num" type="number" min="0" step="0.01" style={{ ...RC.inp, width: 78, textAlign: 'right' }} value={interest} onChange={e => setInterest(e.target.value)} placeholder="0.00" aria-label="Interest Income" /></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Date:</span><input type="date" style={{ ...RC.inp, width: 108 }} value={interestDate} min="2026-12-01" max="2026-12-31" onChange={e => setInterestDate(e.target.value)} aria-label="Interest Date" /><button style={RC.btn20} disabled title="Calendar: use the date field in this preview." aria-label="Interest calendar">▦</button></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Account:</span><select style={{ ...RC.inp, width: 120 }} value={interestAcct} onChange={e => setInterestAcct(e.target.value)} aria-label="Interest Account">{INTEREST_ACCOUNTS.map(a => <option key={a}>{a}</option>)}</select><button style={RC.btn20} disabled title="Account lookup: pick the account in the list in this preview." aria-label="Look up interest account">▾</button></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Imported Interest:</span><input className="num" style={{ ...RC.inp, width: 78, textAlign: 'right', background: '#e9e4d2' }} value="0.00" readOnly aria-label="Imported Interest" /></div>
          </div>
          <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Service Charges:</span><input className="num" type="number" min="0" step="0.01" style={{ ...RC.inp, width: 78, textAlign: 'right' }} value={charge} onChange={e => setCharge(e.target.value)} placeholder="0.00" aria-label="Service Charges" /></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Date:</span><input type="date" style={{ ...RC.inp, width: 108 }} value={chargeDate} min="2026-12-01" max="2026-12-31" onChange={e => setChargeDate(e.target.value)} aria-label="Service Charges Date" /><button style={RC.btn20} disabled title="Calendar: use the date field in this preview." aria-label="Service charges calendar">▦</button></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Account:</span><select style={{ ...RC.inp, width: 120 }} value={chargeAcct} onChange={e => setChargeAcct(e.target.value)} aria-label="Service Charges Account">{CHARGE_ACCOUNTS.map(a => <option key={a}>{a}</option>)}</select><button style={RC.btn20} disabled title="Account lookup: pick the account in the list in this preview." aria-label="Look up service charge account">▾</button></div>
            <div style={RC.row}><span style={{ width: 112, whiteSpace: 'nowrap' }}>Imported Charges:</span><input className="num" style={{ ...RC.inp, width: 78, textAlign: 'right', background: '#e9e4d2' }} value="0.00" readOnly aria-label="Imported Charges" /></div>
          </div>
          <div style={{ display: 'grid', gap: 4 }}>
            <div style={RC.row}><span style={{ flex: 1 }}>Statement Ending Balance:</span><input className="num" type="number" step="0.01" style={{ ...RC.inp, width: 92, textAlign: 'right' }} value={ending} onChange={e => { setEnding(e.target.value); setNote(''); }} aria-label="Statement Ending Balance" /></div>
            <div style={RC.row}><span style={{ flex: 1 }}>- Outstanding Checks</span><span style={{ width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{num(outstandingChecks)}</span></div>
            <div style={RC.row}><span style={{ flex: 1 }}>+ Deposits in Transit</span><span style={{ width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{num(depositsInTransit)}</span></div>
            <div style={RC.row}><span style={{ flex: 1 }}>- GL (System) Balance</span><span style={{ width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{num(bookBal)}</span></div>
            <div style={RC.row}><span style={{ flex: 1 }}>= Unreconciled Difference</span><span aria-live="polite" style={{ width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: balanced ? undefined : '#a11', fontWeight: balanced ? undefined : 700 }}>{Number.isFinite(diff) ? diff.toFixed(2) : '—'}</span></div>
            <div style={{ marginTop: 6 }}>
              <button type="button" className="btn sm" disabled title="Beginning Transactions: prior-period reconciliation history is not in this preview.">Beginning Transactions</button>
            </div>
          </div>
        </div>
      </div>
      <div style={RC.foot}>
        <div>Synthetic preview. Cleared marks, interest and service charges stay in this session; no reconciliation record is stored and nothing posts.</div>
        <div role="status" aria-live="polite">{note}</div>
      </div>
    </section>
  );
}

/* ---------- customers / vendors maintain with tabs ---------- */

