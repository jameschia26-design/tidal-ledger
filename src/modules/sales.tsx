import { cashAccounts, nextDocNo, salesDocLists } from '../demo';
import { useState } from 'react';
import {
  CUSTOMER_DETAILS, CUSTOMERS, EMPLOYEES, GOODS_RECEIPTS, INVOICES, ITEMS, JOBS, PURCHASE_ORDERS, QUOTES, RECEIPTS, SALES_ORDERS, SALES_TAXES, VENDOR_BILLS, VENDOR_CREDIT_MEMOS, VENDOR_PAYMENTS, isActiveSalesRep,
  CREDIT_MEMOS, creditApplyAmount, creditMemoApplied, creditMemoListCsv, creditMemoTotal,
  docSource, docTotal, documentEntryFor, download, fmtDate, invoiceBalance, invoiceRegisterCsv, invoiceTotal, taxAmount, periodProblem,
  quoteRegisterCsv, receiptListCsv, salesOrderListCsv, partyCreditLimitCents,
} from '../demo';
import type { CreditMemo, DocLine, Invoice, JEntry, PostResult, Quote, Receipt, SalesOrder, SalesPurchDocs } from '../demo';

import { CustomerLedgerView } from './ar';
import { fromCents, roundMoney, toCents } from '../money';
import { FindBox } from '../ui/common';
import { useSessionState } from '../session';
import { advanceDate, useMemorized } from './memorized';
import { creditPage, formContext, invoicePage, showForm } from './forms';

const TODAY = '2026-12-05';

/* Header fields Fig Tree keeps on every sales document (client PO, ship-to,
   terms, sales rep). The demo document types have no room for them, so they
   ride along as optional extras and are copied on conversion. */
type Hdr = { shipTo?: string; terms?: string; rep?: string; po?: string };
type QuoteX = Quote & Hdr;
type OrderX = SalesOrder & Hdr;
type InvoiceX = Invoice & Hdr;

const custName = (id: string) => CUSTOMERS.find(c => c.id === id)?.name ?? id;
const custDetail = (id: string) => CUSTOMER_DETAILS.find(d => d.id === id);
const invStatus = (i: Invoice, receipts: Receipt[]) => {
  const due = invoiceBalance(i, receipts);
  if (due <= 0.004) return 'Paid';
  const paid = receipts.some(r => r.invoice === i.id);
  return paid ? 'Partial' : 'Open';
};

export type LineDraft = { item: string; qty: string; price: string };
export const blankDocLine = (): LineDraft => ({ item: ITEMS[0]?.id ?? '', qty: '1', price: String(ITEMS[0]?.price ?? 0) });

export function LineEditor({ lines, onChange, taxable = true }: { lines: LineDraft[]; onChange: (ls: LineDraft[]) => void; taxable?: boolean }) {
  function set(i: number, patch: Partial<LineDraft>) {
    onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }
  const total = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
  return (
    <div>
      <table className="grid">
        <thead><tr><th scope="col">Item ID</th><th scope="col">Description</th><th scope="col" className="num">Qty</th><th scope="col" className="num">Price</th><th scope="col" className="num">Amount</th><th scope="col">Tax</th><th scope="col"><span className="vh">Remove</span></th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td><select id={`line-${i + 1}-item`} name={`line-${i + 1}-item`} value={l.item} onChange={e => set(i, { item: e.target.value, price: String(ITEMS.find(x => x.id === e.target.value)?.price ?? 0) })} aria-label={`Line ${i + 1} item`}>
                {ITEMS.map(x => <option key={x.id} value={x.id}>{x.id}</option>)}
              </select></td>
              <td>{ITEMS.find(x => x.id === l.item)?.desc ?? '—'}</td>
              <td><input id={`line-${i + 1}-qty`} name={`line-${i + 1}-qty`} className="num" type="number" min="0" step="1" value={l.qty} onChange={e => set(i, { qty: e.target.value })} aria-label={`Line ${i + 1} quantity`} /></td>
              <td><input id={`line-${i + 1}-price`} name={`line-${i + 1}-price`} className="num" type="number" min="0" step="0.01" value={l.price} onChange={e => set(i, { price: e.target.value })} aria-label={`Line ${i + 1} price`} /></td>
              <td className="num">{((Number(l.qty) || 0) * (Number(l.price) || 0)).toFixed(2)}</td>
              <td>{taxable ? 'Taxable' : 'Exempt'}</td>
              <td><button className="btn sm" onClick={() => onChange(lines.length > 1 ? lines.filter((_, j) => j !== i) : [blankDocLine()])} aria-label={`Remove line ${i + 1}`}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row-end wrap">
        <button className="btn sm" onClick={() => onChange([...lines, blankDocLine()])}>Add line</button>
        <span className="spacer" />
        <span aria-live="polite"><strong>Total {total.toFixed(2)}</strong> before sales tax</span>
      </div>
    </div>
  );
}

export function docLinesOf(drafts: LineDraft[]): { lines: DocLine[]; errs: string[] } {
  const lines: DocLine[] = [];
  const errs: string[] = [];
  drafts.forEach((l, i) => {
    const q = Number(l.qty), p = Number(l.price);
    if (!l.item) errs.push(`Line ${i + 1}: item is required.`);
    else if (!(q > 0) || !(p >= 0)) errs.push(`Line ${i + 1}: quantity must exceed zero; price zero or more.`);
    else lines.push({ item: l.item, qty: q, price: roundMoney(p) });
  });
  if (!lines.length) errs.push('Add at least one line.');
  return { lines, errs };
}

/* Fig Tree header block: customer first (defaults the rest), then date,
   document number, ship-to, terms, sales rep and client PO. */
function DocHeader({
  customer, onCustomer, date, onDate, docNo, terms, onTerms, shipTo, onShipTo, rep, onRep, po, onPo,
}: {
  customer: string; onCustomer: (id: string) => void; date: string; onDate: (v: string) => void; docNo: string;
  terms: string; onTerms: (v: string) => void; shipTo: string; onShipTo: (v: string) => void;
  rep: string; onRep: (v: string) => void; po: string; onPo: (v: string) => void;
}) {
  return (
    <div className="form">
      <label className="fld"><span>Customer ID</span>
        <select id="sales-doc-customer" name="customer" value={customer} onChange={e => onCustomer(e.target.value)}>
          {CUSTOMERS.map(c => <option key={c.id} value={c.id}>{c.id} — {c.name}</option>)}
        </select>
      </label>
      <label className="fld"><span>Date</span><input id="sales-doc-date" name="date" type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => onDate(e.target.value)} /></label>
      <label className="fld"><span>Document no.</span><input id="sales-doc-number" name="docNo" value={docNo} readOnly /></label>
      <label className="fld"><span>Ship to</span><input id="sales-doc-ship-to" name="shipTo" value={shipTo} onChange={e => onShipTo(e.target.value)} /></label>
      <label className="fld"><span>Terms</span>
        <select id="sales-doc-terms" name="terms" value={terms} onChange={e => onTerms(e.target.value)}><option>Net 30</option><option>Net 15</option><option>Due on receipt</option></select>
      </label>
      <label className="fld"><span>Sales rep</span>
        <select id="sales-doc-rep" name="rep" value={rep} onChange={e => onRep(e.target.value)}>
          {EMPLOYEES.filter(isActiveSalesRep).map(e => <option key={e.id} value={e.id}>{e.id} — {e.name}</option>)}
          {EMPLOYEES.some(isActiveSalesRep) === false && !rep && <option value="">— none —</option>}
          {/* A document keeps showing its rep even after that rep became inactive or was removed. */}
          {rep && !EMPLOYEES.some(e => e.id === rep && isActiveSalesRep(e)) && <option value={rep}>{rep} — saved rep</option>}
        </select>
      </label>
      <label className="fld"><span>PO number</span><input id="sales-doc-po" name="po" value={po} placeholder="Client PO (optional)" onChange={e => onPo(e.target.value)} /></label>
    </div>
  );
}

type PostFn = (kind: 'invoice' | 'receipt' | 'creditMemo', doc: InvoiceX | Receipt | CreditMemo, cashId?: string) => PostResult;

/** Screen text for a posting outcome: only a real post says it went to the journal. */
export const postText = (r: PostResult | undefined, fallback = 'Nothing posted.') => r ? (r.ok ? r.message : r.reason) : fallback;

export function SalesWorkspace({ initialTab, onPost, entries, onOpenEntry }: {
  initialTab?: string; onPost?: PostFn; entries?: JEntry[]; onOpenEntry?: (ref: string) => void;
} = {}) {
  const [tab, setTab] = useState(initialTab ?? 'Quotes');
  const [quotes, setQuotes] = useSessionState<QuoteX[]>('sales.quotes', QUOTES);
  const [orders, setOrders] = useSessionState<OrderX[]>('sales.orders', SALES_ORDERS);
  const [invoices, setInvoices] = useSessionState<InvoiceX[]>('sales.invoices', INVOICES);
  const [receipts, setReceipts] = useSessionState<Receipt[]>('sales.receipts', RECEIPTS);
  const [credits, setCredits] = useSessionState<CreditMemo[]>('sales.credits', CREDIT_MEMOS);
  const [msg, setMsgState] = useState('');
  const [msgBad, setMsgBad] = useState(false);
  const setMsg = (text: string, bad = false) => { setMsgState(text); setMsgBad(bad); };
  const [cash, setCash] = useState(() => cashAccounts()[0]?.id ?? '');
  const docs: SalesPurchDocs = {
    quotes, orders, invoices, receipts,
    pos: PURCHASE_ORDERS, grs: GOODS_RECEIPTS, bills: VENDOR_BILLS, payments: VENDOR_PAYMENTS,
    credits, vendorCredits: VENDOR_CREDIT_MEMOS,
  };
  const carry = (d: Hdr): Hdr => ({ shipTo: d.shipTo, terms: d.terms, rep: d.rep, po: d.po });

  function convertQuote(q: QuoteX) {
    const why = periodProblem(TODAY);
    if (why) { setMsg(why, true); return; }
    const id = nextDocNo('SO', ...salesDocLists());
    if (!window.confirm(`Convert quote ${q.id} for ${custName(q.customer)} to sales order ${id}?`)) return;
    setOrders(ls => [...ls, { id, customer: q.customer, date: TODAY, status: 'Open', quote: q.id, lines: q.lines.map(l => ({ ...l })), ...carry(q) }]);
    setQuotes(ls => ls.map(x => (x.id === q.id ? { ...x, status: 'Accepted' } : x)));
    setTab('Sales Orders');
    setMsg(`Sales order ${id} created from quote ${q.id}. Quote marked Accepted.`);
  }
  function convertQuoteDirect(q: QuoteX) {
    const id = nextDocNo('INV', ...salesDocLists());
    if (!window.confirm(`Create invoice ${id} from quote ${q.id} directly? Fig Tree normally routes through a sales order.`)) return;
    const why = periodProblem(TODAY);
    if (why) { setMsg(why, true); return; }
    const doc = { id, customer: q.customer, date: TODAY, quote: q.id, tax: 0, lines: q.lines.map(l => ({ ...l })), ...carry(q) };
    // Post first: a refused post leaves the quote unaccepted and the list unchanged.
    const result = onPost?.('invoice', doc);
    if (result && !result.ok) { setMsg(result.reason, true); return; }
    setInvoices(ls => [...ls, doc]);
    setQuotes(ls => ls.map(x => (x.id === q.id ? { ...x, status: 'Accepted' } : x)));
    setTab('Sales Invoices');
    setMsg(`Invoice ${id} created from quote ${q.id}. ${postText(result)}`);
  }
  function convertOrder(o: OrderX) {
    const id = nextDocNo('INV', ...salesDocLists());
    if (!window.confirm(`Convert sales order ${o.id} for ${custName(o.customer)} to invoice ${id}? The order will be marked Fulfilled.`)) return;
    const why = periodProblem(TODAY);
    if (why) { setMsg(why, true); return; }
    const doc = { id, customer: o.customer, date: TODAY, quote: o.quote ?? '', order: o.id, tax: 0, lines: o.lines.map(l => ({ ...l })), ...carry(o) };
    // Post first: a refused post leaves the order unfulfilled and the list unchanged.
    const result = onPost?.('invoice', doc);
    if (result && !result.ok) { setMsg(result.reason, true); return; }
    setInvoices(ls => [...ls, doc]);
    setOrders(ls => ls.map(x => (x.id === o.id ? { ...x, status: 'Fulfilled' } : x)));
    setTab('Sales Invoices');
    setMsg(`Invoice ${id} created from sales order ${o.id}. Order marked Fulfilled. ${postText(result)}`);
  }
  // Save a credit memo and, when it is applied at entry, put the credit on the invoice.
  // The journal entry comes first: a memo the chart cannot post is not saved, and
  // never lowers what the customer owes. Returns whether it was saved.
  function addCredit(m: CreditMemo, appliedTo?: string, applied = 0): boolean {
    const result = onPost?.('creditMemo', m);
    if (result && !result.ok) { setMsg(`Credit memo not saved. ${result.reason}`, true); return false; }
    setCredits(ls => [...ls, m]);
    if (appliedTo && applied > 0) {
      setInvoices(ls => ls.map(i => (i.id === appliedTo ? { ...i, credits: [...(i.credits ?? []), { id: m.id, amount: applied }] } : i)));
    }
    setMsg(postText(result, ''));
    return true;
  }
  function applyCredit(id: string, invoiceId: string) {
    const memo = credits.find(x => x.id === id);
    const inv = invoices.find(i => i.id === invoiceId);
    if (!memo || !inv) return;
    const applied = creditApplyAmount(creditMemoTotal(memo), invoiceBalance(inv, receipts));
    if (applied <= 0) { setMsg(`Nothing is open on ${invoiceId}, so credit memo ${id} stays unapplied.`); return; }
    setCredits(ls => ls.map(x => (x.id === id ? { ...x, appliedTo: invoiceId } : x)));
    setInvoices(ls => ls.map(i => (i.id === invoiceId ? { ...i, credits: [...(i.credits ?? []), { id, amount: applied }] } : i)));
    const left = creditMemoTotal(memo) - applied;
    setMsg(`Applied ${applied.toFixed(2)} of credit memo ${id} to ${invoiceId}.${left > 0.004 ? ` ${left.toFixed(2)} stays unapplied.` : ''}`);
  }
  const flow = ['Quotes', 'Sales Orders', 'Sales Invoices', 'Receive Money', 'Apply Receipts', 'Credit Memos', 'Customer Ledgers'];
  return (
    <div>
      <div className="page-heading"><div className="eyebrow">Tasks</div><h1>Customers &amp; Sales</h1>
        <p>Reference task order: Quotes → Sales Orders → Sales Invoices → Receive Money, with Apply Receipts and Customer Ledgers alongside. The sample company resets on reload. Saved invoices and receipts post to the general journal.</p></div>
      {msg && <p className={msgBad ? 'alert' : 'ok'} role={msgBad ? 'alert' : 'status'}>{msg}</p>}
      <div className="tabs" role="tablist" aria-label="Sales views">
        {flow.map(t => (
          <button key={t} role="tab" aria-selected={t === tab} className={t === tab ? 'tab active' : 'tab'} onClick={() => { setTab(t); setMsg(''); }}>{t}</button>
        ))}
      </div>
      {tab === 'Quotes' && <QuoteList quotes={quotes} onAdd={q => setQuotes(ls => [...ls, q])} onToOrder={convertQuote} onToInvoice={convertQuoteDirect} />}
      {tab === 'Sales Orders' && <SalesOrderList orders={orders} onAdd={o => setOrders(ls => [...ls, o])} onToInvoice={convertOrder} />}
      {tab === 'Sales Invoices' && <InvoiceList invoices={invoices} receipts={receipts} entries={entries ?? []} onOpenEntry={onOpenEntry} onAdd={i => {
        // Post first: a refused post is not a saved invoice, so its lines stay typed.
        const r = onPost?.('invoice', i);
        if (r && !r.ok) { setMsg(postText(r), true); return false; }
        setInvoices(ls => [...ls, i]);
        setMsg(postText(r, ''));
        return true;
      }} />}
      {tab === 'Receive Money' && <ReceiveMoneyPane invoices={invoices} receipts={receipts} entries={entries ?? []} onOpenEntry={onOpenEntry} cash={cash} onCash={setCash} onAdd={r => {
        const out = onPost?.('receipt', r, cash);
        if (out && !out.ok) return out;
        setReceipts(ls => [...ls, r]);
        return out ?? { ok: true, message: '' };
      }} />}
      {tab === 'Apply Receipts' && <ApplyReceiptPane invoices={invoices} receipts={receipts} cash={cash} onAdd={r => {
        const out = onPost?.('receipt', r, cash);
        if (out && !out.ok) return out;
        setReceipts(ls => [...ls, r]);
        return out ?? { ok: true, message: '' };
      }} />}
      {tab === 'Credit Memos' && <CreditMemoPane credits={credits} invoices={invoices} receipts={receipts} entries={entries ?? []} onOpenEntry={onOpenEntry} onAdd={addCredit} onApply={applyCredit} />}
      {tab === 'Customer Ledgers' && <CustomerLedgerView docs={docs} />}
    </div>
  );
}

function useDocHeader() {
  const [cust, setCust] = useState(CUSTOMERS[0]?.id ?? '');
  const det = custDetail(cust);
  const [date, setDate] = useState(TODAY);
  const [terms, setTerms] = useState(det?.terms ?? 'Net 30');
  const [shipTo, setShipTo] = useState(det?.address ?? '');
  const [rep, setRep] = useState(EMPLOYEES.find(isActiveSalesRep)?.id ?? '');
  const [po, setPo] = useState('');
  function onCustomer(id: string) {
    const d = custDetail(id);
    setCust(id); setTerms(d?.terms ?? 'Net 30'); setShipTo(d?.address ?? '');
  }
  return { customer: cust, onCustomer, date, onDate: setDate, terms, onTerms: setTerms, shipTo, onShipTo: setShipTo, rep, onRep: setRep, po, onPo: setPo };
}

function QuoteList({ quotes, onAdd, onToOrder, onToInvoice }: { quotes: QuoteX[]; onAdd: (q: QuoteX) => void; onToOrder: (q: QuoteX) => void; onToInvoice: (q: QuoteX) => void }) {
  const [find, setFind] = useState('');
  const h = useDocHeader();
  const [goodThru, setGoodThru] = useState('2026-12-31');
  const [lines, setLines] = useState<LineDraft[]>([blankDocLine()]);
  const [errs, setErrs] = useState<string[]>([]);
  const shown = quotes.filter(q => !find || `${q.id} ${q.customer} ${custName(q.customer)} ${q.po ?? ''}`.toLowerCase().includes(find.toLowerCase()));
  function save() {
    const parsed = docLinesOf(lines);
    const e = [...parsed.errs];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(h.date); if (why) e.push(why); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(goodThru)) e.push('Good-thru must be YYYY-MM-DD.');
    setErrs(e);
    if (e.length) return;
    onAdd({ id: nextDocNo('Q', ...salesDocLists()), customer: h.customer, date: h.date, goodThru, status: 'Open', lines: parsed.lines, terms: h.terms, shipTo: h.shipTo, rep: h.rep, po: h.po });
    setLines([blankDocLine()]); setErrs([]);
  }
  return (
    <div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('quote-register.csv', quoteRegisterCsv(shown))}>Export CSV</button>
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <div className="entry-card">
        <h2 className="h2">New Quote</h2>
        <DocHeader {...h} docNo={nextDocNo('Q', ...salesDocLists())} />
        <div className="form">
          <label className="fld"><span>Good thru</span><input id="quote-good-thru" name="goodThru" type="date" value={goodThru} min="2026-01-01" max="2026-12-31" onChange={e => setGoodThru(e.target.value)} /></label>
        </div>
        <LineEditor lines={lines} onChange={setLines} taxable={custDetail(h.customer)?.taxable ?? true} />
        <div className="row-end"><button className="btn primary" onClick={save}>Save quote</button></div>
        <p className="muted">Good-thru is a date only; quotes do not expire automatically or post to the journal.</p>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Quote #</th><th scope="col">Customer</th><th scope="col">Name</th><th scope="col">Date</th><th scope="col">Good thru</th><th scope="col">Rep</th><th scope="col" className="num">Amount</th><th scope="col">Status</th><th scope="col">Convert</th></tr></thead>
        <tbody>
          {shown.map(q => <tr key={q.id}><td>{q.id}</td><td>{q.customer}</td><td>{custName(q.customer)}</td><td>{fmtDate(q.date)}</td><td>{fmtDate(q.goodThru)}</td><td>{q.rep ?? '—'}</td><td className="num">{docTotal(q.lines).toFixed(2)}</td><td>{q.status}</td>
            <td>
              <button className="btn sm" onClick={() => onToOrder(q)} aria-label={`Convert ${q.id} to sales order`}>To order</button>{' '}
              <button className="btn sm" onClick={() => onToInvoice(q)} aria-label={`Convert ${q.id} to invoice`}>To invoice</button>
            </td></tr>)}
          {shown.length === 0 && <tr><td colSpan={9}>No quotes match. Add one above or clear the Find box.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function SalesOrderList({ orders, onAdd, onToInvoice }: { orders: OrderX[]; onAdd: (o: OrderX) => void; onToInvoice: (o: OrderX) => void }) {
  const [find, setFind] = useState('');
  const h = useDocHeader();
  const [lines, setLines] = useState<LineDraft[]>([blankDocLine()]);
  const [errs, setErrs] = useState<string[]>([]);
  const shown = orders.filter(o => !find || `${o.id} ${o.customer} ${custName(o.customer)} ${o.quote ?? ''} ${o.po ?? ''}`.toLowerCase().includes(find.toLowerCase()));
  function save() {
    const parsed = docLinesOf(lines);
    const e = [...parsed.errs];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(h.date); if (why) e.push(why); }
    setErrs(e);
    if (e.length) return;
    onAdd({ id: nextDocNo('SO', ...salesDocLists()), customer: h.customer, date: h.date, status: 'Open', lines: parsed.lines, terms: h.terms, shipTo: h.shipTo, rep: h.rep, po: h.po });
    setLines([blankDocLine()]); setErrs([]);
  }
  return (
    <div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('sales-orders.csv', salesOrderListCsv(shown))}>Export CSV</button>
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <div className="entry-card">
        <h2 className="h2">New Sales Order</h2>
        <DocHeader {...h} docNo={nextDocNo('SO', ...salesDocLists())} />
        <LineEditor lines={lines} onChange={setLines} taxable={custDetail(h.customer)?.taxable ?? true} />
        <div className="row-end"><button className="btn primary" onClick={save}>Save order</button></div>
        <p className="muted">Orders do not reserve stock or post to the journal. Convert copies the lines and header into a new invoice.</p>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Order #</th><th scope="col">Customer</th><th scope="col">Name</th><th scope="col">Date</th><th scope="col">Quote</th><th scope="col">PO</th><th scope="col" className="num">Amount</th><th scope="col">Status</th><th scope="col">Convert</th></tr></thead>
        <tbody>
          {shown.map(o => <tr key={o.id}><td>{o.id}</td><td>{o.customer}</td><td>{custName(o.customer)}</td><td>{fmtDate(o.date)}</td><td>{o.quote || '—'}</td><td>{o.po || '—'}</td><td className="num">{docTotal(o.lines).toFixed(2)}</td><td>{o.status}</td>
            <td>{o.status === 'Fulfilled' ? <span className="muted">Invoiced</span> : <button className="btn sm" onClick={() => onToInvoice(o)} aria-label={`Convert ${o.id} to invoice`}>To invoice</button>}</td></tr>)}
          {shown.length === 0 && <tr><td colSpan={9}>No sales orders match. Add one above or clear the Find box.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function InvoiceList({ invoices, receipts, entries, onOpenEntry, onAdd }: {
  invoices: InvoiceX[]; receipts: Receipt[]; entries: JEntry[]; onOpenEntry?: (ref: string) => void; onAdd: (i: InvoiceX) => boolean;
}) {
  const [find, setFind] = useState('');
  const h = useDocHeader();
  const [taxCode, setTaxCode] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([blankDocLine()]);
  const [errs, setErrs] = useState<string[]>([]);
  const [memoMsg, setMemoMsg] = useState('');
  const [memorized, setMemorized] = useMemorized();
  const shown = invoices.filter(i => !find || `${i.id} ${i.customer} ${custName(i.customer)} ${i.quote} ${i.po ?? ''}`.toLowerCase().includes(find.toLowerCase()));
  const taxRec = SALES_TAXES.find(t => t.id === taxCode && !t.inactive);
  const net = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
  const tax = taxRec ? taxAmount(net, taxRec.rate) : 0;
  // The stored credit limit is the one the customer record saved; over it, the form
  // warns but never blocks the operator.
  const limitCents = partyCreditLimitCents('Customer', h.customer);
  const dueCents = toCents(CUSTOMERS.find(c => c.id === h.customer)?.balance ?? 0) + toCents(net + tax);
  const overLimit = limitCents > 0 && dueCents > limitCents;
  // The form posts on save, so Journal shows the entry for the newest invoice in this list.
  const newest = invoices[invoices.length - 1];
  const posted = newest ? documentEntryFor(entries, newest.id) : undefined;
  function save() {
    const parsed = docLinesOf(lines);
    const e = [...parsed.errs];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(h.date); if (why) e.push(why); }
    setErrs(e);
    if (e.length) return;
    if (!onAdd({ id: nextDocNo('INV', ...salesDocLists()), customer: h.customer, date: h.date, quote: '', tax, taxCode: taxRec?.id, lines: parsed.lines, terms: h.terms, shipTo: h.shipTo, rep: h.rep, po: h.po })) return;
    setLines([blankDocLine()]); setTaxCode(''); setErrs([]); setMemoMsg('');
  }
  function memorize() {
    const parsed = docLinesOf(lines);
    if (parsed.errs.length) { setErrs(parsed.errs); return; }
    const name = window.prompt('Name this memorized invoice', 'Monthly invoice');
    if (!name?.trim()) return;
    setMemorized(ls => [...ls, { id: nextDocNo('MEM', ls), name: name.trim(), kind: 'invoice',
      frequency: 'monthly', nextDate: advanceDate(h.date, 'monthly'),
      body: { customer: h.customer, terms: h.terms, shipTo: h.shipTo, rep: h.rep, po: h.po, taxCode: taxRec?.id, lines: parsed.lines } }]);
    setErrs([]); setMemoMsg(`Memorized “${name.trim()}” for ${advanceDate(h.date, 'monthly')}. Template only; nothing posted.`);
  }
  return (
    <div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('invoice-register.csv', invoiceRegisterCsv(shown, receipts))}>Export CSV</button>
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <div className="entry-card">
        <h2 className="h2">New Sales Invoice</h2>
        <DocHeader {...h} docNo={nextDocNo('INV', ...salesDocLists())} />
        <div className="form">
          <label className="fld"><span>Sales tax</span>
            <select id="invoice-tax-code" name="taxCode" value={taxCode} onChange={e => setTaxCode(e.target.value)} aria-label="Sales tax">
              <option value="">No sales tax</option>
              {SALES_TAXES.filter(t => !t.inactive).map(t => <option key={t.id} value={t.id}>{t.id} — {t.name} ({t.rate}%)</option>)}
            </select>
          </label>
          <label className="fld"><span>Tax amount</span><input id="invoice-tax-amount" name="taxAmount" className="num" readOnly value={tax.toFixed(2)} aria-label="Tax amount" /></label>
        </div>
        <LineEditor lines={lines} onChange={setLines} taxable={custDetail(h.customer)?.taxable ?? true} />
        {overLimit && <p className="alert" role="status">This invoice takes {h.customer} to {fromCents(dueCents).toFixed(2)}, over its stored credit limit of {fromCents(limitCents).toFixed(2)}. Saving is still allowed.</p>}
        {memoMsg && <p className="ok" role="status">{memoMsg}</p>}
        <div className="row-end"><button className="btn" disabled={!posted} onClick={() => newest && onOpenEntry?.(newest.id)} title={posted ? `Journal: show the posted entry for invoice ${newest?.id}` : 'This document has no journal entry'}>Journal</button><button className="btn" onClick={memorize} title="Save this form as a template; no document is created or posted">Memorize</button><button className="btn primary" onClick={save}>Save invoice</button></div>
        <p className="muted">Tax is {taxRec ? `${taxRec.rate}% of ${net.toFixed(2)}` : 'not charged'} on this invoice; it posts to each agency's payable account when the chart carries them. Legacy invoices keep their stored tax amount.</p>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Invoice #</th><th scope="col">Customer</th><th scope="col">Name</th><th scope="col">Date</th><th scope="col">From</th><th scope="col">PO</th><th scope="col" className="num">Total</th><th scope="col" className="num">Paid</th><th scope="col" className="num">Balance</th><th scope="col">Status</th><th scope="col"><span className="vh">Print</span></th></tr></thead>
        <tbody>
          {shown.map(i => {
            const paid = invoiceTotal(i) - invoiceBalance(i, receipts);
            return <tr key={i.id}><td>{i.id}</td><td>{i.customer}</td><td>{custName(i.customer)}</td><td>{fmtDate(i.date)}</td><td>{docSource(i)}</td><td>{i.po || '—'}</td><td className="num">{invoiceTotal(i).toFixed(2)}</td><td className="num">{paid.toFixed(2)}</td><td className="num">{invoiceBalance(i, receipts).toFixed(2)}</td><td>{invStatus(i, receipts)}</td>
              <td><button className="btn sm" onClick={() => showForm(invoicePage(i, formContext({ docs: { invoices, receipts } })))} aria-label={`Print ${i.id}`} title="Print: opens a print preview of this invoice">Print</button></td></tr>;
          })}
          {shown.length === 0 && <tr><td colSpan={11}>No invoices match. Convert a quote or order, add one above, or clear the Find box.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/* Receive Money: pick customer, then its open invoices with remaining balance.
   Fig Tree's Pay button fills the whole balance; a partial amount is allowed. */
function ReceiveMoneyPane({ receipts, invoices, entries, onOpenEntry, onAdd, cash, onCash }: {
  receipts: Receipt[]; invoices: InvoiceX[]; entries: JEntry[]; onOpenEntry?: (ref: string) => void; onAdd: (r: Receipt) => PostResult; cash: string; onCash: (id: string) => void;
}) {
  const [find, setFind] = useState('');
  const [cust, setCust] = useState(CUSTOMERS[0]?.id ?? '');
  const [date, setDate] = useState(TODAY);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [errs, setErrs] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const mine = invoices.filter(i => i.customer === cust);
  const open = mine.filter(i => invoiceBalance(i, receipts) > 0.004);
  const total = open.reduce((a, i) => a + (Number(amounts[i.id]) || 0), 0);
  function payFull(id: string, due: number) { setAmounts(m => ({ ...m, [id]: due.toFixed(2) })); }
  function save() {
    const e: string[] = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(date); if (why) e.push(why); }
    if (!open.length) e.push('No open invoices for this customer in this session.');
    let sum = 0;
    for (const i of open) {
      const raw = amounts[i.id];
      const a = raw === undefined || raw === '' ? 0 : Number(raw);
      const due = invoiceBalance(i, receipts);
      if (!Number.isFinite(a) || a < 0) e.push(`Amount for ${i.id} must be zero or more.`);
      else if (a - due > 0.004) e.push(`Overpayment on ${i.id}: ${due.toFixed(2)} is due. Any overage stays unapplied.`);
      else sum += a;
    }
    if (sum <= 0) e.push('Enter an amount against at least one invoice.');
    setErrs(e);
    if (e.length) { setSaved(''); return; }
    const seen: { id: string }[][] = [salesDocLists().flat()];
    const failures: string[] = [];
    for (const i of open) {
      const a = Number(amounts[i.id] || 0);
      if (a > 0.004) {
        const id = nextDocNo('R', ...seen); seen.push([{ id }]);
        const out = onAdd({ id, customer: cust, invoice: i.id, date, amount: roundMoney(a) });
        if (!out.ok) failures.push(out.reason);
      }
    }
    // A refused receipt keeps the amounts typed; only accepted rows are on the list.
    if (failures.length) { setErrs(failures); setSaved(''); return; }
    setAmounts({}); setErrs([]);
    setSaved(`Receipt recorded for ${sum.toFixed(2)} across ${open.filter(i => Number(amounts[i.id] || 0) > 0).length} invoice(s). Posted to the general journal; no bank transaction is created.`);
  }
  const shown = receipts.filter(r => !find || `${r.id} ${r.customer} ${r.invoice} ${custName(r.customer)}`.toLowerCase().includes(find.toLowerCase()));
  // Split receipts post under '<applyId>-<invoiceId>', which is the receipt id itself.
  const newest = receipts[receipts.length - 1];
  const posted = newest ? documentEntryFor(entries, newest.id) : undefined;
  return (
    <div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('receipts.csv', receiptListCsv(shown))}>Export CSV</button>
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {saved && <p className="ok" role="status">{saved}</p>}
      <div className="entry-card">
        <h2 className="h2">Receive Money</h2>
        {cashAccounts().length > 1 && <div className="form"><label className="fld"><span>Cash Account</span>
          <select id="receipt-cash-account" name="cashAccount" aria-label="Cash Account" value={cash} onChange={e => onCash(e.target.value)}>
            {cashAccounts().map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
          </select></label></div>}
        <div className="form">
          <label className="fld"><span>Customer ID</span>
            <select id="receipt-customer" name="customer" value={cust} onChange={e => { setCust(e.target.value); setAmounts({}); }}>
              {CUSTOMERS.map(c => <option key={c.id} value={c.id}>{c.id} — {c.name}</option>)}
            </select>
          </label>
          <label className="fld"><span>Date</span><input id="receipt-date" name="date" type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} /></label>
        </div>
        {open.length === 0 ? (
          <p className="muted">No open invoices for {custName(cust)}. Create or convert an invoice first.</p>
        ) : (
          <table className="grid">
            <thead><tr><th scope="col">Invoice #</th><th scope="col">Date</th><th scope="col" className="num">Total</th><th scope="col" className="num">Balance due</th><th scope="col" className="num">Pay</th><th scope="col"><span className="vh">Pay full</span></th></tr></thead>
            <tbody>
              {open.map(i => {
                const due = invoiceBalance(i, receipts);
                return (
                  <tr key={i.id}>
                    <td>{i.id}</td><td>{fmtDate(i.date)}</td><td className="num">{invoiceTotal(i).toFixed(2)}</td><td className="num">{due.toFixed(2)}</td>
                    <td><input id={`receipt-amount-${i.id}`} name={`receipt-amount-${i.id}`} className="num" type="number" min="0" step="0.01" max={due.toFixed(2)} value={amounts[i.id] ?? ''} onChange={e => setAmounts(m => ({ ...m, [i.id]: e.target.value }))} aria-label={`Receipt amount for ${i.id}`} /></td>
                    <td><button className="btn sm" onClick={() => payFull(i.id, due)}>Pay</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="row-end wrap">
          <span aria-live="polite"><strong>Total {total.toFixed(2)}</strong> (each line caps at its invoice due; check and reference numbers are not stored)</span>
          <span className="spacer" />
          <button className="btn" disabled={!posted} onClick={() => newest && onOpenEntry?.(newest.id)} title={posted ? `Journal: show the posted entry for receipt ${newest?.id}` : 'This document has no journal entry'}>Journal</button>
          <button className="btn primary" onClick={save} disabled={open.length === 0}>Record receipt</button>
        </div>
        <p className="muted">Receipts reduce the invoice balance and post to the journal against the chosen cash account. Overpayments stay unapplied; no bank deposit is created.</p>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Receipt #</th><th scope="col">Customer</th><th scope="col">Invoice</th><th scope="col">Date</th><th scope="col" className="num">Amount</th><th scope="col" className="num">Remaining</th><th scope="col">Applied as</th></tr></thead>
        <tbody>
          {shown.map(r => {
            const inv = invoices.find(i => i.id === r.invoice);
            return <tr key={r.id}><td>{r.id}</td><td>{custName(r.customer)}</td><td>{r.invoice}</td><td>{fmtDate(r.date)}</td><td className="num">{r.amount.toFixed(2)}</td><td className="num">{inv ? invoiceBalance(inv, receipts).toFixed(2) : '—'}</td><td>{r.applyId ? <span title={`Split ${r.applyId}`}>{r.applyId}</span> : '—'}</td></tr>;
          })}
          {shown.length === 0 && <tr><td colSpan={7}>No receipts yet this session. Record one above or split one on Apply Receipts.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function ApplyReceiptPane({ invoices, receipts, cash, onAdd }: { invoices: InvoiceX[]; receipts: Receipt[]; cash: string; onAdd: (r: Receipt) => PostResult }) {
  const [cust, setCust] = useState(CUSTOMERS[0]?.id ?? '');
  const [date, setDate] = useState(TODAY);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [errs, setErrs] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const open = invoices.filter(i => i.customer === cust && invoiceBalance(i, receipts) > 0.004);
  const total = open.reduce((a, i) => a + (Number(amounts[i.id]) || 0), 0);
  function set(id: string, v: string) { setAmounts(m => ({ ...m, [id]: v })); }
  function save() {
    const e: string[] = [];
    if (!open.length) e.push('No open invoices for this customer in this session.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(date); if (why) e.push(why); }
    let sum = 0;
    for (const i of open) {
      const a = amounts[i.id] === undefined || amounts[i.id] === '' ? 0 : Number(amounts[i.id]);
      const due = invoiceBalance(i, receipts);
      if (!Number.isFinite(a) || a < 0) e.push(`Amount for ${i.id} must be zero or more.`);
      else if (a - due > 0.004) e.push(`Over-apply on ${i.id}: ${due.toFixed(2)} is due. Applied amount is capped at due.`);
      else sum += a;
    }
    if (sum <= 0) e.push('Enter an amount against at least one invoice.');
    setErrs(e);
    if (e.length) { setSaved(''); return; }
    const applyId = nextDocNo('A', ...salesDocLists());
    const hit = open.filter(i => Number(amounts[i.id] || 0) > 0.004).length;
    const failures: string[] = [];
    for (const i of open) {
      const a = Number(amounts[i.id] || 0);
      if (a > 0.004) {
        const posted = onAdd({ id: `${applyId}-${i.id}`, customer: cust, invoice: i.id, date, amount: roundMoney(a), applyId });
        if (!posted.ok) failures.push(posted.reason);
      }
    }
    if (failures.length) { setErrs(failures); setSaved(''); return; }
    setAmounts({}); setErrs([]);
    setSaved(`Applied ${sum.toFixed(2)} as ${applyId} across ${hit} invoice(s). Posted to the general journal.`);
  }
  return (
    <div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {saved && <p className="ok" role="status">{saved}</p>}
      <div className="entry-card">
        <h2 className="h2">Apply Receipts (split payment)</h2>
        <div className="form">
          <label className="fld"><span>Customer ID</span><select id="apply-customer" name="customer" value={cust} onChange={e => { setCust(e.target.value); setAmounts({}); }}>
            {CUSTOMERS.map(c => <option key={c.id} value={c.id}>{c.id} — {c.name}</option>)}
          </select></label>
          <label className="fld"><span>Date</span><input id="apply-date" name="date" type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} /></label>
        </div>
        {open.length === 0 ? (
          <p className="muted">No open invoices for {custName(cust)}. Create or convert an invoice first.</p>
        ) : (
          <table className="grid">
            <thead><tr><th scope="col">Invoice #</th><th scope="col">Date</th><th scope="col" className="num">Total</th><th scope="col" className="num">Paid</th><th scope="col" className="num">Balance due</th><th scope="col" className="num">Apply</th></tr></thead>
            <tbody>
              {open.map(i => {
                const due = invoiceBalance(i, receipts);
                return (
                  <tr key={i.id}>
                    <td>{i.id}</td><td>{fmtDate(i.date)}</td><td className="num">{invoiceTotal(i).toFixed(2)}</td><td className="num">{(invoiceTotal(i) - due).toFixed(2)}</td><td className="num">{due.toFixed(2)}</td>
                    <td><input id={`apply-amount-${i.id}`} name={`apply-amount-${i.id}`} className="num" type="number" min="0" step="0.01" max={due.toFixed(2)} value={amounts[i.id] ?? ''} onChange={e => set(i.id, e.target.value)} aria-label={`Apply amount for ${i.id}`} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="row-end wrap">
          <span aria-live="polite"><strong>Total {total.toFixed(2)}</strong> (each line caps at its invoice due; recording posts to the general journal)</span>
          <span className="spacer" />
          <button className="btn primary" onClick={save} disabled={open.length === 0}>Record split receipt</button>
        </div>
      </div>
    </div>
  );
}

/* Credit Memos: the captured Credit Memo form. Customer, bill-to, date and credit
   number first, then the return lines, then the sales tax, the amount applied and
   the net credit due. Apply to Invoice caps at the invoice's open balance; Apply to
   Sales leaves the whole credit unapplied. */
type CreditDraft = { item: string; qty: string; price: string; job: string };
const blankCreditLine = (): CreditDraft => ({ item: ITEMS[0]?.id ?? '', qty: '1', price: ITEMS[0] ? String(ITEMS[0].price) : '', job: '' });

function parseCreditLines(drafts: CreditDraft[]): { lines: DocLine[]; errs: string[] } {
  const lines: DocLine[] = [];
  const errs: string[] = [];
  drafts.forEach((l, i) => {
    const q = Number(l.qty), p = Number(l.price);
    if (!(q > 0) || !(p >= 0)) errs.push(`Line ${i + 1}: quantity must exceed zero; unit price zero or more.`);
    else lines.push({ item: l.item, qty: q, price: roundMoney(p) });
  });
  if (!lines.length) errs.push('Add at least one line.');
  return { lines, errs };
}

function CreditMemoPane({ credits, invoices, receipts, entries, onOpenEntry, onAdd, onApply }: {
  credits: CreditMemo[]; invoices: InvoiceX[]; receipts: Receipt[]; entries: JEntry[];
  onOpenEntry?: (ref: string) => void;
  onAdd: (m: CreditMemo, appliedTo?: string, applied?: number) => boolean;
  onApply: (memoId: string, invoiceId: string) => void;
}) {
  const [find, setFind] = useState('');
  const [cust, setCust] = useState(CUSTOMERS[0]?.id ?? '');
  const [date, setDate] = useState(TODAY);
  const [po, setPo] = useState('');
  const [terms, setTerms] = useState(CUSTOMER_DETAILS[0]?.terms ?? 'Net 30');
  const [rep, setRep] = useState(EMPLOYEES.find(isActiveSalesRep)?.id ?? '');
  const [returnAuth, setReturnAuth] = useState('');
  const [reason, setReason] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [mode, setMode] = useState<'invoice' | 'sales'>('invoice');
  const [invoiceId, setInvoiceId] = useState('');
  const [lines, setLines] = useState<CreditDraft[]>([blankCreditLine()]);
  const [errs, setErrs] = useState<string[]>([]);
  const [apply, setApply] = useState<Record<string, string>>({});

  const det = CUSTOMER_DETAILS.find(d => d.id === cust);
  const taxRec = SALES_TAXES.find(t => t.id === taxCode && !t.inactive);
  const net = docTotal(lines.map(l => ({ item: l.item, qty: Number(l.qty) || 0, price: Number(l.price) || 0 })));
  const tax = taxRec ? taxAmount(net, taxRec.rate) : 0;
  const total = fromCents(toCents(net) + toCents(tax));
  const openInvoices = invoices.filter(i => i.customer === cust && invoiceBalance(i, receipts) > 0.004);
  const target = openInvoices.find(i => i.id === invoiceId);
  const applied = mode === 'invoice' && target ? creditApplyAmount(total, invoiceBalance(target, receipts)) : 0;
  const netDue = total - applied;
  const newest = credits[credits.length - 1];
  const posted = newest ? documentEntryFor(entries, newest.id) : undefined;
  const shown = credits.filter(m => !find || `${m.id} ${m.customer} ${custName(m.customer)} ${m.reason ?? ''} ${m.appliedTo ?? ''}`.toLowerCase().includes(find.toLowerCase()));

  function pickCustomer(id: string) {
    setCust(id); setTerms(CUSTOMER_DETAILS.find(d => d.id === id)?.terms ?? 'Net 30'); setInvoiceId('');
  }
  function setLine(i: number, patch: Partial<CreditDraft>) {
    setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }
  function save() {
    const parsed = parseCreditLines(lines);
    const e = [...parsed.errs];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(date); if (why) e.push(why); }
    if (total - 0.004 <= 0) e.push('Credit total must be more than zero.');
    setErrs(e);
    if (e.length) return;
    const id = nextDocNo('CM', ...salesDocLists());
    const memo: CreditMemo = {
      id, customer: cust, date, creditNo: id, reason: reason.trim() || undefined,
      lines: parsed.lines, tax, taxCode: taxRec?.id,
      appliedTo: applied > 0 && target ? target.id : undefined,
    };
    if (!onAdd(memo, memo.appliedTo, applied)) return;
    setLines([blankCreditLine()]); setReason(''); setReturnAuth(''); setPo(''); setErrs([]);
  }
  function applyNow(memo: CreditMemo) {
    const id = apply[memo.id];
    if (!id) { setErrs([`Choose an invoice for credit memo ${memo.id}.`]); return; }
    onApply(memo.id, id);
    setApply(a => ({ ...a, [memo.id]: '' })); setErrs([]);
  }

  return (
    <div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('credit-memos.csv', creditMemoListCsv(shown, invoices))}>Export CSV</button>
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <div className="entry-card">
        <h2 className="h2">Credit Memo</h2>
        <div className="form">
          <label className="fld"><span>Customer ID</span>
            <select id="credit-customer" name="customer" value={cust} onChange={e => pickCustomer(e.target.value)}>
              {CUSTOMERS.map(c => <option key={c.id} value={c.id}>{c.id} — {c.name}</option>)}
            </select>
          </label>
          <label className="fld"><span>Bill to</span><input id="credit-bill-address" name="billTo" value={det?.address ?? ''} readOnly title="Bill to comes from the customer record; read-only here" /></label>
          <label className="fld"><span>Date</span><input id="credit-date" name="date" type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} /></label>
          <label className="fld"><span>Credit No.</span><input id="credit-number" name="docNo" value={nextDocNo('CM', ...salesDocLists())} readOnly /></label>
          <label className="fld"><span>Customer PO</span><input id="credit-po" name="po" value={po} placeholder="Client PO (optional)" onChange={e => setPo(e.target.value)} /></label>
          <label className="fld"><span>Terms</span>
            <select id="credit-terms" name="terms" value={terms} onChange={e => setTerms(e.target.value)}><option>Net 30</option><option>Net 15</option><option>Due on receipt</option></select>
          </label>
          <label className="fld"><span>Sales rep</span>
            <select id="credit-rep" name="rep" value={rep} onChange={e => setRep(e.target.value)}>
              {EMPLOYEES.filter(isActiveSalesRep).map(e => <option key={e.id} value={e.id}>{e.id} — {e.name}</option>)}
              {EMPLOYEES.some(isActiveSalesRep) === false && !rep && <option value="">— none —</option>}
            </select>
          </label>
          <label className="fld"><span>Return authorization</span><input id="credit-return-auth" name="returnAuth" value={returnAuth} onChange={e => setReturnAuth(e.target.value)} /></label>
          <label className="fld"><span>Reason</span><input id="credit-reason" name="reason" value={reason} placeholder="Reason for the credit (optional)" onChange={e => setReason(e.target.value)} /></label>
        </div>
        <table className="grid">
          <thead><tr><th scope="col" className="num">Quantity</th><th scope="col">Item</th><th scope="col">Description</th><th scope="col" className="num">Unit Price</th><th scope="col">Tax</th><th scope="col" className="num">Amount</th><th scope="col">Job</th><th scope="col"><span className="vh">Remove</span></th></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td><input id={`credit-line-${i + 1}-qty`} name={`credit-line-${i + 1}-qty`} className="num" type="number" min="0" step="1" value={l.qty} onChange={e => setLine(i, { qty: e.target.value })} aria-label={`Credit line ${i + 1} quantity`} /></td>
                <td><select id={`credit-line-${i + 1}-item`} name={`credit-line-${i + 1}-item`} value={l.item} onChange={e => { const it = ITEMS.find(x => x.id === e.target.value); setLine(i, { item: e.target.value, price: it ? String(it.price) : l.price }); }} aria-label={`Credit line ${i + 1} item`}>
                  {!ITEMS.some(x => x.id === l.item) && <option value={l.item}>{l.item || '— none —'}</option>}
                  {ITEMS.map(x => <option key={x.id} value={x.id}>{x.id}</option>)}
                </select></td>
                <td>{ITEMS.find(x => x.id === l.item)?.desc ?? '—'}</td>
                <td><input id={`credit-line-${i + 1}-price`} name={`credit-line-${i + 1}-price`} className="num" type="number" min="0" step="0.01" value={l.price} onChange={e => setLine(i, { price: e.target.value })} aria-label={`Credit line ${i + 1} unit price`} /></td>
                <td>{taxRec ? `${taxRec.rate}%` : '—'}</td>
                <td className="num">{((Number(l.qty) || 0) * (Number(l.price) || 0)).toFixed(2)}</td>
                <td><select id={`credit-line-${i + 1}-job`} name={`credit-line-${i + 1}-job`} value={l.job} onChange={e => setLine(i, { job: e.target.value })} aria-label={`Credit line ${i + 1} job`}><option value=""></option>{JOBS.map(j => <option key={j.id} value={j.id}>{j.id}</option>)}</select></td>
                <td><button className="btn sm" onClick={() => setLines(ls => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blankCreditLine()]))} aria-label={`Remove credit line ${i + 1}`}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row-end wrap">
          <button className="btn sm" onClick={() => setLines(ls => [...ls, blankCreditLine()])}>Add line</button>
          <span className="spacer" />
          <span aria-live="polite"><strong>Total {net.toFixed(2)}</strong> before sales tax</span>
        </div>
        <div className="form">
          <label className="fld"><span>Sales tax</span>
            <select id="credit-tax-code" name="taxCode" value={taxCode} onChange={e => setTaxCode(e.target.value)} aria-label="Sales tax">
              <option value="">No sales tax</option>
              {SALES_TAXES.filter(t => !t.inactive).map(t => <option key={t.id} value={t.id}>{t.id} — {t.name} ({t.rate}%)</option>)}
            </select>
          </label>
          <label className="fld"><span>Sales tax amount</span><input id="credit-tax-amount" name="taxAmount" className="num" readOnly value={tax.toFixed(2)} aria-label="Sales tax amount" /></label>
          <label className="fld"><span>Freight</span><input id="credit-freight" name="freight" className="num" readOnly value="0.00" title="Freight is shown for layout parity; no freight line is added to the credit" /></label>
          <label className="fld"><span>Other applied receipts</span><input id="credit-other-applied" name="otherApplied" className="num" readOnly value="0.00" title="Other receipts already applied are not tracked" /></label>
        </div>
        <div className="strip" style={{ display: 'grid', gap: 6, padding: 8 }}>
          <div role="radiogroup" aria-label="Apply credit to" style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>Apply to Invoice: {applied.toFixed(2)}</span>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" id="credit-apply-invoice" name="credit-apply" checked={mode === 'invoice'} onChange={() => setMode('invoice')} /> Apply to Invoice
            </label>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" id="credit-apply-sales" name="credit-apply" checked={mode === 'sales'} onChange={() => { setMode('sales'); setInvoiceId(''); }} /> Apply to Sales
            </label>
            {mode === 'invoice' && (
              <label className="fld"><span>Invoice</span>
                <select id="credit-apply-invoice" name="applyInvoice" value={invoiceId} onChange={e => setInvoiceId(e.target.value)} aria-label="Invoice to apply the credit to">
                  <option value="">— none —</option>
                  {openInvoices.map(i => <option key={i.id} value={i.id}>{i.id} — open {invoiceBalance(i, receipts).toFixed(2)}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="row-end wrap">
            <span>Credit applied to invoice <strong>{applied.toFixed(2)}</strong></span>
            <span className="spacer" />
            <span>Credit total <strong>{total.toFixed(2)}</strong></span>
            <span style={{ marginLeft: 18 }}>Net credit due <strong>{netDue.toFixed(2)}</strong></span>
          </div>
        </div>
        <div className="row-end">
          <button className="btn" disabled={!posted} onClick={() => newest && onOpenEntry?.(newest.id)} title={posted ? `Journal: show the posted entry for credit memo ${newest?.id}` : 'This document has no journal entry'}>Journal</button>
          <button className="btn primary" onClick={save}>Save credit memo</button>
        </div>
        <p className="muted">Save credits A/R and debits income plus the sales tax at its agency accounts. Apply to Invoice caps the credit at the invoice's open balance; any excess stays unapplied. Freight and other applied receipts are layout-only.</p>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Credit No.</th><th scope="col">Customer</th><th scope="col">Name</th><th scope="col">Date</th><th scope="col" className="num">Total</th><th scope="col" className="num">Applied</th><th scope="col" className="num">Unapplied</th><th scope="col">Applied to</th><th scope="col">Apply</th><th scope="col"><span className="vh">Print</span></th></tr></thead>
        <tbody>
          {shown.map(m => {
            const to = invoices.find(i => i.id === m.appliedTo);
            const done = creditMemoApplied(m, to);
            return (
              <tr key={m.id}>
                <td>{m.id}</td><td>{m.customer}</td><td>{custName(m.customer)}</td><td>{fmtDate(m.date)}</td>
                <td className="num">{creditMemoTotal(m).toFixed(2)}</td>
                <td className="num">{done.toFixed(2)}</td>
                <td className="num">{(creditMemoTotal(m) - done).toFixed(2)}</td>
                <td>{m.appliedTo || '—'}</td>
                <td>{m.appliedTo ? <span className="muted">Applied</span> : (
                  <span className="row-end">
                    <select id={`credit-apply-${m.id}`} name={`credit-apply-${m.id}`} value={apply[m.id] ?? ''} onChange={e => setApply(a => ({ ...a, [m.id]: e.target.value }))} aria-label={`Invoice for credit memo ${m.id}`}>
                      <option value="">— invoice —</option>
                      {invoices.filter(i => i.customer === m.customer && invoiceBalance(i, receipts) > 0.004).map(i => <option key={i.id} value={i.id}>{i.id}</option>)}
                    </select>
                    <button className="btn sm" onClick={() => applyNow(m)}>Apply</button>
                  </span>
                )}</td>
                <td><button className="btn sm" onClick={() => showForm(creditPage(m, formContext({ docs: { invoices, receipts, credits } })))} aria-label={`Print ${m.id}`} title="Print: opens a print preview of this credit memo">Print</button></td>
              </tr>
            );
          })}
          {shown.length === 0 && <tr><td colSpan={10}>No credit memos match. Save one above or clear the Find box.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
