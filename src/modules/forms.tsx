import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BANK_TXNS, COMPANY_INFO, CREDIT_MEMOS, CUSTOMER_DETAILS, CUSTOMERS, GOODS_RECEIPTS, INVOICES, ITEMS, PURCHASE_ORDERS, QUOTES,
  RECEIPTS, SALES_ORDERS, SALES_TAXES, VENDOR_BILLS, VENDOR_CREDIT_MEMOS, VENDOR_PAYMENTS, creditMemoApplied, creditMemoTotal,
  customerLedgerRows, docTotal, fmtDate, invoiceBalance, invoiceTotal,
} from '../demo';
import type { BankTxn, CreditMemo, CustomerDetail, DemoCompany, Invoice, Item, Party, Receipt, SalesPurchDocs, SalesTax } from '../demo';
import type { CompanyInfo } from '../company';
import { sessionValue } from '../session';

/* Printed forms (card 255, phase 1): invoice, credit memo, customer statement and
   check. Each builder turns saved records into one page, so the on-screen totals and
   the printed totals come from the same functions. Synthetic data only. Nothing here
   posts or saves. Payroll tax forms and filings are phase 2 and are not built. */

export type FormName = 'invoice' | 'credit' | 'statement' | 'check';
export type FormGroup = { name: string; forms: { form: FormName; label: string }[] };

// The Forms menu and the Forms window are generated from this list, so a form with no
// layout cannot appear in the menu.
export const FORM_GROUPS: FormGroup[] = [
  { name: 'Accounts Receivable', forms: [{ form: 'invoice', label: 'Invoice' }, { form: 'credit', label: 'Credit Memo' }, { form: 'statement', label: 'Customer Statement' }] },
  { name: 'Accounts Payable', forms: [{ form: 'check', label: 'Check' }] },
];

type CompanyLike = Pick<DemoCompany, 'name' | 'address' | 'phone'> & { details?: CompanyInfo };
export type FormCtx = {
  company: CompanyLike; customers: Party[]; details: CustomerDetail[]; items: Item[]; taxes: SalesTax[];
  checks: BankTxn[]; docs: SalesPurchDocs;
};
type Hdr = { shipTo?: string; terms?: string; po?: string };
export type FormPage = {
  form: FormName; title: string; docNo: string;
  company: { name: string; address: string[]; phone: string };
  meta: [string, string][];
  billTo: string[]; shipTo?: string[];
  columns?: string[]; rows?: string[][];
  totals: { label: string; amount: number }[];
  payTo?: string; description?: string; voided?: boolean; footer?: string;
};

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = (n: number) => Math.round(n * 100) / 100;
const trim = (s: string | undefined) => (s ?? '').trim();

/** Company block for every form. Blank fields are dropped: no undefined, no empty labels. */
export function companyBlock(co: CompanyLike) {
  const d = co.details;
  const cityLine = d ? [[trim(d.city), trim(d.st)].filter(Boolean).join(', '), trim(d.zip)].filter(Boolean).join(' ') : '';
  const address = [trim(d?.address || co.address), cityLine, trim(d?.country)].filter(Boolean);
  return { name: trim(co.name), address, phone: trim(d?.phone || co.phone) };
}

function partyLines(id: string, ctx: FormCtx): string[] {
  const p = ctx.customers.find(c => c.id === id);
  if (!p) return [id];
  const d = ctx.details.find(x => x.id === id);
  return [trim(p.name), trim(d?.address)].filter(Boolean);
}
const partyName = (id: string, ctx: FormCtx) => ctx.customers.find(c => c.id === id)?.name ?? id;
const itemDesc = (id: string, ctx: FormCtx) => ctx.items.find(i => i.id === id)?.desc ?? '—';
const taxLabel = (code: string | undefined, ctx: FormCtx) => {
  const t = ctx.taxes.find(x => x.id === code);
  return t ? `Sales tax ${t.name} (${t.rate}%)` : 'Sales tax';
};
const LINE_COLUMNS = ['Item', 'Description', 'Qty', 'Price', 'Amount'];
const lineRows = (lines: { item: string; qty: number; price: number }[], ctx: FormCtx) =>
  lines.map(l => [l.item, itemDesc(l.item, ctx), String(l.qty), money(l.price), money(cents(l.qty * l.price))]);

export function invoicePage(inv: Invoice & Hdr, ctx: FormCtx): FormPage {
  const received = ctx.docs.receipts.filter(r => r.invoice === inv.id).reduce((a, r) => a + r.amount, 0);
  const credits = (inv.credits ?? []).reduce((a, c) => a + c.amount, 0);
  const totals = [
    { label: 'Subtotal', amount: docTotal(inv.lines) },
    { label: taxLabel(inv.taxCode, ctx), amount: inv.tax },
    { label: 'Invoice total', amount: invoiceTotal(inv) },
    { label: 'Less receipts', amount: received },
    ...(credits ? [{ label: 'Less credits applied', amount: credits }] : []),
    { label: 'Balance due', amount: invoiceBalance(inv, ctx.docs.receipts) },
  ];
  return {
    form: 'invoice', title: 'Invoice', docNo: inv.id, company: companyBlock(ctx.company),
    meta: ([['Invoice No.', inv.id], ['Date', fmtDate(inv.date)], ['Terms', inv.terms ?? ''], ['Customer PO', inv.po ?? '']] as [string, string][])
      .filter(([, v]) => v),
    billTo: partyLines(inv.customer, ctx),
    shipTo: inv.shipTo ? [inv.shipTo] : undefined,
    columns: LINE_COLUMNS, rows: lineRows(inv.lines, ctx), totals,
  };
}

export function creditPage(m: CreditMemo & Hdr, ctx: FormCtx): FormPage {
  const total = creditMemoTotal(m);
  const target = ctx.docs.invoices.find(i => i.id === m.appliedTo);
  const applied = target ? creditMemoApplied(m, target) : 0;
  const totals = [
    { label: 'Subtotal', amount: docTotal(m.lines) },
    { label: taxLabel(m.taxCode, ctx), amount: m.tax },
    { label: 'Credit total', amount: total },
    ...(target ? [{ label: `Applied to invoice ${target.id}`, amount: applied }] : []),
    { label: 'Net credit due', amount: cents(total - applied) },
  ];
  return {
    form: 'credit', title: 'Credit Memo', docNo: m.id, company: companyBlock(ctx.company),
    meta: [['Credit No.', m.creditNo || m.id], ['Date', fmtDate(m.date)]],
    billTo: partyLines(m.customer, ctx),
    columns: LINE_COLUMNS, rows: lineRows(m.lines, ctx), totals,
    footer: m.reason ? `Reason: ${m.reason}` : undefined,
  };
}

export function statementPage(customerId: string, ctx: FormCtx): FormPage {
  const rows = customerLedgerRows(ctx.docs).filter(r => r.party === customerId);
  const charges = cents(rows.reduce((a, r) => a + r.charge, 0));
  const payments = cents(rows.reduce((a, r) => a + r.payment, 0));
  return {
    form: 'statement', title: 'Customer Statement', docNo: customerId, company: companyBlock(ctx.company),
    meta: [['Customer ID', customerId]],
    billTo: partyLines(customerId, ctx),
    columns: ['Date', 'Type', 'Reference', 'Applied', 'Charges', 'Payments', 'Balance'],
    rows: rows.map(r => [fmtDate(r.date), r.type, r.ref, r.applied, money(r.charge), money(r.payment), money(r.balance)]),
    totals: [{ label: 'Total charges', amount: charges }, { label: 'Total payments', amount: payments }, { label: 'Balance due', amount: cents(charges - payments) }],
    footer: rows.length ? undefined : 'No activity for this customer.',
  };
}

/** A check is a numbered payment row in the Account Register. A voided check prints VOID and no amount. */
export function checkPage(row: BankTxn, ctx: FormCtx): FormPage | { error: string } {
  if (row.deposit !== 0) return { error: `Row ${row.ref} is a deposit, not a check, so nothing printed.` };
  if (!/^\d+$/.test(row.ref)) return { error: `Row ${row.ref} has no check number, so nothing printed.` };
  const amount = cents(row.payment);
  if (amount <= 0) return { error: `Check ${row.ref} amount is zero, so nothing printed.` };
  const voided = !!row.void;
  return {
    form: 'check', title: 'Check', docNo: row.ref, company: companyBlock(ctx.company),
    meta: [['Date', fmtDate(row.date)], ['Check No.', row.ref], ['Cash account', row.account ?? '1000']],
    billTo: [], payTo: trim(row.payee), description: trim(row.desc),
    totals: voided ? [] : [{ label: 'Amount', amount }],
    voided,
    footer: voided ? 'VOID: this check was voided and is not payable.' : undefined,
  };
}

/** Context for a print, read from the session store the screens write to. Callers may pass what they hold. */
export function formContext(over: Partial<Omit<FormCtx, 'docs'>> & { docs?: Partial<SalesPurchDocs> } = {}): FormCtx {
  const { docs, ...rest } = over;
  const session: SalesPurchDocs = {
    quotes: sessionValue('sales.quotes', QUOTES), orders: sessionValue('sales.orders', SALES_ORDERS),
    invoices: sessionValue('sales.invoices', INVOICES), receipts: sessionValue<Receipt[]>('sales.receipts', RECEIPTS),
    pos: sessionValue('purchase.orders', PURCHASE_ORDERS), grs: sessionValue('purchase.receipts', GOODS_RECEIPTS),
    bills: sessionValue('purchase.bills', VENDOR_BILLS), payments: sessionValue('purchase.payments', VENDOR_PAYMENTS),
    credits: sessionValue<CreditMemo[]>('sales.credits', CREDIT_MEMOS), vendorCredits: sessionValue('purchase.vendorCredits', VENDOR_CREDIT_MEMOS),
  };
  return {
    company: COMPANY_INFO, customers: CUSTOMERS, details: CUSTOMER_DETAILS, items: ITEMS, taxes: SALES_TAXES,
    checks: sessionValue<BankTxn[]>('bank.rows', BANK_TXNS),
    docs: { ...session, ...docs },
    ...rest,
  };
}

/* ---------- print view ---------- */

const NUMERIC = new Set(['Qty', 'Price', 'Amount', 'Charges', 'Payments', 'Balance']);
const STRONG = new Set(['Invoice total', 'Credit total', 'Balance due', 'Net credit due']);

export function PrintedForm({ page }: { page: FormPage }) {
  const amount = page.totals[0]?.amount;
  return (
    <article className="print-form" aria-label={`${page.title} ${page.docNo}`}>
      {page.voided && <div className="pf-void" aria-hidden="true">VOID</div>}
      <header className="pf-head">
        <div className="pf-company">
          <strong className="pf-name">{page.company.name}</strong>
          {page.company.address.map(a => <div key={a}>{a}</div>)}
          {page.company.phone && <div>Phone: {page.company.phone}</div>}
        </div>
        <div className="pf-title">
          <h1>{page.title}</h1>
          <dl>{page.meta.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
      </header>
      {page.form === 'check' ? (
        <section className="pf-check">
          <div className="pf-payto"><span>Pay to the order of</span><strong>{page.payTo}</strong></div>
          <div className="pf-amount">{page.voided ? 'VOID' : money(amount ?? 0)}</div>
          {page.description && <div className="pf-memo"><span>Description:</span> {page.description}</div>}
        </section>
      ) : (
        <section className="pf-parties">
          {page.billTo.length > 0 && <div><h2>{page.form === 'statement' ? 'Statement for' : 'Bill to'}</h2>{page.billTo.map(l => <div key={l}>{l}</div>)}</div>}
          {page.shipTo && <div><h2>Ship to</h2>{page.shipTo.map(l => <div key={l}>{l}</div>)}</div>}
        </section>
      )}
      {page.columns && page.rows && (
        <table className="pf-table">
          <thead><tr>{page.columns.map(c => <th key={c} className={NUMERIC.has(c) ? 'num' : undefined}>{c}</th>)}</tr></thead>
          <tbody>{page.rows.map((r, i) => <tr key={i}>{r.map((cell, j) => <td key={page.columns![j]} className={NUMERIC.has(page.columns![j]) ? 'num' : undefined}>{cell}</td>)}</tr>)}</tbody>
        </table>
      )}
      {page.totals.length > 0 && page.form !== 'check' && (
        <table className="pf-totals"><tbody>
          {page.totals.map(t => <tr key={t.label} className={STRONG.has(t.label) ? 'pf-strong' : undefined}><th scope="row">{t.label}</th><td className="num">{money(t.amount)}</td></tr>)}
        </tbody></table>
      )}
      {page.footer && <p className="pf-note">{page.footer}</p>}
      <footer className="pf-foot">{page.company.name} · {page.title} {page.docNo}</footer>
    </article>
  );
}

/* One print preview at a time. Documents call showForm(); PrintHost is mounted once in the app.
   The overlay sits outside the app root, and the print CSS hides the root, so only the form prints. */
type Listener = (p: FormPage | null) => void;
const listeners = new Set<Listener>();
export function showForm(page: FormPage | null) { listeners.forEach(l => l(page)); }

function PrintSheet({ page, onClose }: { page: FormPage; onClose: () => void }) {
  const [paper, setPaper] = useState<'letter' | 'a4'>('letter');
  useEffect(() => {
    document.body.classList.add('form-preview');
    return () => document.body.classList.remove('form-preview');
  }, []);
  useEffect(() => {
    // The CSP allows no inline <style>, so set the page size through CSSOM on our own stylesheet.
    const sheet = Array.from(document.styleSheets).find(sh => { try { return !!sh.cssRules; } catch { return false; } });
    if (!sheet) return;
    const index = sheet.insertRule(`@page { size: ${paper === 'a4' ? 'A4' : 'letter'}; }`, sheet.cssRules.length);
    return () => { try { sheet.deleteRule(index); } catch { /* sheet replaced */ } };
  }, [paper]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="print-overlay" role="dialog" aria-modal="true" aria-label={`Print preview: ${page.title} ${page.docNo}`}>
      <div className="print-toolbar">
        <label>Paper <select value={paper} onChange={e => setPaper(e.target.value as 'letter' | 'a4')} aria-label="Paper size">
          <option value="letter">Letter</option><option value="a4">A4</option>
        </select></label>
        <button className="btn primary" onClick={() => window.print()}>Print</button>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
      <PrintedForm page={page} />
    </div>
  );
}

export function PrintHost() {
  const [page, setPage] = useState<FormPage | null>(null);
  useEffect(() => {
    const l: Listener = p => setPage(p);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  if (!page) return null;
  return createPortal(<PrintSheet key={`${page.form}-${page.docNo}`} page={page} onClose={() => setPage(null)} />, document.body);
}

/* ---------- Reports & Forms > Forms > <group> ---------- */

function formChoices(form: FormName, ctx: FormCtx): { id: string; label: string }[] {
  if (form === 'invoice') return ctx.docs.invoices.map(i => ({ id: i.id, label: `${i.id} — ${partyName(i.customer, ctx)} — ${money(invoiceTotal(i))}` }));
  if (form === 'credit') return ctx.docs.credits.map(m => ({ id: m.id, label: `${m.id} — ${partyName(m.customer, ctx)} — ${money(creditMemoTotal(m))}` }));
  if (form === 'statement') return ctx.customers.map(c => ({ id: c.id, label: `${c.id} — ${c.name}` }));
  return ctx.checks.flatMap((r, i) => (r.deposit === 0 && /^\d+$/.test(r.ref) && r.payment > 0
    ? [{ id: String(i), label: `${r.ref} — ${fmtDate(r.date)} — ${money(r.payment)}${r.void ? ' (void)' : ''}` }] : []));
}

export function buildForm(form: FormName, id: string, ctx: FormCtx): FormPage | { error: string } {
  if (form === 'invoice') {
    const inv = ctx.docs.invoices.find(i => i.id === id);
    return inv ? invoicePage(inv, ctx) : { error: `Invoice ${id} is not in this company.` };
  }
  if (form === 'credit') {
    const m = ctx.docs.credits.find(x => x.id === id);
    return m ? creditPage(m, ctx) : { error: `Credit memo ${id} is not in this company.` };
  }
  if (form === 'statement') return statementPage(id, ctx);
  const row = ctx.checks[Number(id)];
  return row ? checkPage(row, ctx) : { error: 'Choose a check to print.' };
}

const PICK_LABEL: Record<FormName, string> = { invoice: 'Invoice', credit: 'Credit memo', statement: 'Customer', check: 'Check' };

export function FormsWindow({ group, onClose }: { group: string; onClose: () => void }) {
  const forms = FORM_GROUPS.find(g => g.name === group)?.forms ?? [];
  const [form, setForm] = useState<FormName>(forms[0]?.form ?? 'invoice');
  const [docId, setDocId] = useState('');
  const [msg, setMsg] = useState('');
  const ctx = formContext();
  const choices = formChoices(form, ctx);
  const pick = choices.some(c => c.id === docId) ? docId : (choices[0]?.id ?? '');
  function preview() {
    const r = buildForm(form, pick, ctx);
    if ('error' in r) { setMsg(r.error); return; }
    setMsg('');
    showForm(r);
  }
  return (
    <div>
      <div className="page-heading"><div className="eyebrow">Reports &amp; Forms</div><h1>{group} Forms</h1>
        <p>Printable forms for this company. Each one opens a print preview; nothing is written and nothing is saved.</p></div>
      {msg && <div className="alert" role="alert">{msg}</div>}
      <div className="entry-card">
        <div className="form">
          <label className="fld"><span>Form</span>
            <select value={form} onChange={e => { setForm(e.target.value as FormName); setDocId(''); setMsg(''); }} aria-label="Form">
              {forms.map(f => <option key={f.form} value={f.form}>{f.label}</option>)}
            </select>
          </label>
          <label className="fld"><span>{PICK_LABEL[form]}</span>
            <select value={pick} onChange={e => setDocId(e.target.value)} aria-label={`${PICK_LABEL[form]} to print`}>
              {choices.length === 0 && <option value="">None in this company yet</option>}
              {choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        </div>
        <div className="row-end">
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn primary" onClick={preview} disabled={!pick}>Preview and Print</button>
        </div>
      </div>
    </div>
  );
}
