import { useState } from 'react';
import type { CSSProperties } from 'react';
import { CREDIT_MEMOS, GOODS_RECEIPTS, JOBS, PURCHASE_ORDERS, VENDOR_BILLS, VENDOR_DETAILS, VENDOR_PAYMENTS, VENDOR_CREDIT_MEMOS, VENDORS, ITEMS, addDays, referencesTo, deleteRecord, renameReferences, billBalance, billListCsv, creditApplyAmount, creditMemoApplied, docTotal, documentEntryFor, nextDocNo, download, fmtDate, goodsReceiptListCsv, liveChart, paymentListCsv, poListCsv, periodProblem, vendorCreditMemoListCsv, vendorCreditMemoTotal } from '../demo';
import type { DocLine, GoodsReceipt, JEntry, PostResult, PurchaseOrder, SalesPurchDocs, VendorBill, VendorCreditMemo, VendorPayment } from '../demo';
import { VendorLedgerView } from './ar';
import { LineDraft, LineEditor, blankDocLine, docLinesOf, postText } from './sales';
import { FindBox } from '../ui/common';
import { roundMoney } from '../money';
import { useSessionState } from '../session';
import { advanceDate, useMemorized } from './memorized';
import { openHelp } from '../ui/help';
import { WIN } from '../ui/win-theme';

/** The stored vendor's own terms; "Use default terms" means the document picks its own. */
const storedTerms = (id?: string): string => {
  const terms = VENDOR_DETAILS.find(v => v.id === id)?.terms ?? '';
  return terms === 'Use default terms' ? '' : terms;
};

/** The vendor's stored remit-to address, from the same record Maintain Vendors saves. */
const vendorRemitAddress = (id?: string): string => {
  const details = VENDORS.find(v => v.id === id)?.details ?? {};
  const addr1 = details.addr1 || VENDOR_DETAILS.find(v => v.id === id)?.address || '';
  return [addr1, details.addr2, [details.city, details.st, details.zip].filter(Boolean).join(' '), details.country]
    .filter(Boolean).join(', ');
};

// The bill record keeps the terms and remit-to address the form showed, like the
// PO form's ship-to block, without widening the shared demo document type.
type BillRecord = VendorBill & { terms?: string; remitTo?: string };

type PostFn = (kind: 'bill' | 'payment' | 'vendorCredit', doc: VendorBill | VendorPayment | VendorCreditMemo) => PostResult;

export function PurchaseWorkspace({ initialTab, onPost, entries, onOpenEntry, onReports }: {
  initialTab?: string; onPost?: PostFn; entries?: JEntry[]; onOpenEntry?: (ref: string) => void; onReports?: () => void;
} = {}) {
  const [tab, setTab] = useState(initialTab ?? 'Purchase Orders');
  const [pos, setPos] = useSessionState<PurchaseOrder[]>('purchase.orders', PURCHASE_ORDERS);
  const [grs, setGrs] = useSessionState<GoodsReceipt[]>('purchase.receipts', GOODS_RECEIPTS);
  const [bills, setBills] = useSessionState<VendorBill[]>('purchase.bills', VENDOR_BILLS);
  const [payments, setPayments] = useSessionState<VendorPayment[]>('purchase.payments', VENDOR_PAYMENTS);
  const [vendorCredits, setVendorCredits] = useSessionState<VendorCreditMemo[]>('purchase.vendorCredits', VENDOR_CREDIT_MEMOS);
  const [postMsg, setPostMsgState] = useState('');
  const [postBad, setPostBad] = useState(false);
  const setPostMsg = (text: string, bad = false) => { setPostMsgState(text); setPostBad(bad); };
  const docs: SalesPurchDocs = { quotes: [], orders: [], invoices: [], receipts: [], pos, grs, bills, payments, credits: CREDIT_MEMOS, vendorCredits };
  function receivedFor(poId: string, item: string) { return grs.filter(g => g.po === poId).flatMap(g => g.lines).filter(l => l.item === item).reduce((n, l) => n + l.qty, 0); }
  function convertPo(po: PurchaseOrder) {
    if (bills.some(b => b.po === po.id)) { setTab('Vendor Bills'); return; }
    const id = nextDocNo('BILL', bills);
    const lines = po.lines.map(l => ({ ...l }));
    const doc: BillRecord = { id, vendor: po.vendor, invoiceNo: `PO-${po.id}`, date: '2026-12-05', amount: docTotal(lines), po: po.id, lines, terms: storedTerms(po.vendor), remitTo: vendorRemitAddress(po.vendor) };
    const why = periodProblem(doc.date);
    if (why) { setPostMsg(why, true); return; }
    // Post first: a refused post leaves the purchase order and the bill list unchanged.
    const result = onPost?.('bill', doc);
    if (result && !result.ok) { setPostMsg(result.reason, true); return; }
    setBills(ls => [...ls, doc]);
    setPostMsg(postText(result));
    if (po.lines.every(l => receivedFor(po.id, l.item) >= l.qty)) setPos(ls => ls.map(x => (x.id === po.id ? { ...x, status: 'Received' } : x)));
    setTab('Vendor Bills');
  }
  // Saved purchase orders and receipts are deleted only when no bill, receipt or journal entry names them.
  function deletePo(id: string) {
    const uses = referencesTo('po', id, entries ?? []);
    if (uses.length) { setPostMsg(`${id} cannot be deleted: used by ${uses.map(u => `${u.count} ${u.where}`).join(', ')}.`); return; }
    deleteRecord('po', id);
    setPos(ls => ls.filter(p => p.id !== id));
    setPostMsg(`Deleted purchase order ${id}.`);
  }
  function deleteGr(id: string) {
    const uses = referencesTo('receipt', id, entries ?? []);
    if (uses.length) { setPostMsg(`${id} cannot be deleted: used by ${uses.map(u => `${u.count} ${u.where}`).join(', ')}.`); return; }
    deleteRecord('receipt', id);
    setGrs(ls => ls.filter(g => g.id !== id));
    setPostMsg(`Deleted receipt ${id}.`);
  }
  // Trims the new ID and refuses a blank, over-long or already used one. Returns the id to use.
  function checkId(rows: { id: string }[], from: string, to: string): { id: string } | { err: string } {
    const id = to.trim();
    if (!id) return { err: 'The new ID cannot be blank or spaces only. Nothing changed.' };
    if (id.length > 20) return { err: 'The new ID is limited to 20 characters in this demo. Nothing changed.' };
    if (id !== from && rows.some(r => r.id.toUpperCase() === id.toUpperCase())) return { err: `${id} already exists (IDs are not case-sensitive). Nothing changed.` };
    return { id };
  }
  // A PO number is named by its bills, its goods receipts and any journal row, so all follow.
  function renamePo(from: string, to: string): string {
    const next = checkId(pos, from, to);
    if ('err' in next) return next.err;
    if (next.id === from) return '';
    renameReferences('po', from, next.id);
    setPos(ls => ls.map(p => (p.id === from ? { ...p, id: next.id } : p)));
    setBills(ls => ls.map(b => (b.po === from ? { ...b, po: next.id } : b)));
    setGrs(ls => ls.map(g => (g.po === from ? { ...g, po: next.id } : g)));
    setPostMsg(`Renamed purchase order ${from} to ${next.id}. Bills, receipts and journal entries now use ${next.id}.`);
    return '';
  }
  function renameGr(from: string, to: string): string {
    const next = checkId(grs, from, to);
    if ('err' in next) return next.err;
    if (next.id === from) return '';
    renameReferences('receipt', from, next.id);
    setGrs(ls => ls.map(g => (g.id === from ? { ...g, id: next.id } : g)));
    setPostMsg(`Renamed goods receipt ${from} to ${next.id}. Journal entries now use ${next.id}.`);
    return '';
  }
  // A vendor credit reduces the bill it names; anything left stays unapplied.
  // Post first: a credit the chart cannot post is not saved and leaves the bill alone.
  function addVendorCredit(m: VendorCreditMemo, appliedTo?: string, applied = 0): boolean {
    const result = onPost?.('vendorCredit', m);
    if (result && !result.ok) { setPostMsg(`Vendor credit not saved. ${result.reason}`, true); return false; }
    setVendorCredits(ls => [...ls, m]);
    if (appliedTo && applied > 0) {
      setBills(ls => ls.map(b => (b.id === appliedTo ? { ...b, credits: [...(b.credits ?? []), { id: m.id, amount: applied }] } : b)));
    }
    setPostMsg(postText(result, ''));
    return true;
  }
  function applyVendorCredit(id: string, billId: string) {
    const memo = vendorCredits.find(x => x.id === id);
    const bill = bills.find(b => b.id === billId);
    if (!memo || !bill) return;
    const applied = creditApplyAmount(vendorCreditMemoTotal(memo), billBalance(bill, payments));
    if (applied <= 0) { setPostMsg(`Nothing is open on ${billId}, so vendor credit ${id} stays unapplied.`); return; }
    setVendorCredits(ls => ls.map(x => (x.id === id ? { ...x, appliedTo: billId } : x)));
    setBills(ls => ls.map(b => (b.id === billId ? { ...b, credits: [...(b.credits ?? []), { id, amount: applied }] } : b)));
    const left = vendorCreditMemoTotal(memo) - applied;
    setPostMsg(`Applied ${applied.toFixed(2)} of vendor credit ${id} to ${billId}.${left > 0.004 ? ` ${left.toFixed(2)} stays unapplied.` : ''}`);
  }
  return <div>
    <div className="page-heading"><div className="eyebrow">Tasks</div><h1>Vendors &amp; Purchases</h1><p>The sample company resets on reload. Bills and payments post to the general journal.</p></div>
    <div className="taskmap" aria-label="Vendors and purchases tasks">
      {[
        [['Purchase Orders', 'Enter a purchase order']],
        [['Receive Inventory', 'Receive inventory on a purchase order']],
        [['Vendor Bills', 'Enter bills and purchases'], ['Credit Memos', 'Enter vendor credit memos']],
        [['Pay Bills', 'Select invoices for payment'], ['Apply Payment', 'Apply payment to invoices']],
        [['Vendor Ledgers', 'Review vendor activity']],
      ].map((row, i) => <div className="taskrow" key={i}>
        {row.map(([label, sub]) => <button className="tile" key={label} aria-current={label === tab ? 'page' : undefined} onClick={() => setTab(label)}><span className="tile-label">{label}</span><span className="tile-sub">{sub}</span><span className="tile-arrow" aria-hidden="true">▾</span></button>)}
      </div>)}
    </div>
    <p className="muted" aria-live="polite">Current task: <strong>{tab}</strong></p>
    {tab === 'Purchase Orders' && <PurchaseOrderList pos={pos} grs={grs} bills={bills} entries={entries ?? []} onOpenEntry={onOpenEntry} onReports={onReports} onAdd={p => setPos(ls => [...ls, p])} onToBill={convertPo} onDelete={deletePo} onRename={renamePo} />}
    {tab === 'Receive Inventory' && <ReceiveGoodsList grs={grs} pos={pos} entries={entries ?? []} onOpenEntry={onOpenEntry} onReports={onReports} onAdd={g => setGrs(ls => [...ls, g])} onToBill={convertPo} onDelete={deleteGr} onRename={renameGr} />}
    {postMsg && <p className={postBad ? 'alert' : 'ok'} role={postBad ? 'alert' : 'status'}>{postMsg}</p>}
    {tab === 'Vendor Bills' && <VendorBillList bills={bills} payments={payments} onAdd={b => {
      // Post first: a refused post is not a saved bill, so its lines stay typed.
      const out = onPost?.('bill', b);
      if (out && !out.ok) { setPostMsg(out.reason, true); return false; }
      setBills(ls => [...ls, b]);
      setPostMsg(postText(out, ''));
      return true;
    }} />}
    {tab === 'Pay Bills' && <PayBillList payments={payments} bills={bills} onAdd={p => {
      const out = onPost?.('payment', p);
      if (out && !out.ok) return out;
      setPayments(ls => [...ls, p]);
      return out ?? { ok: true, message: '' };
    }} />}
    {tab === 'Apply Payment' && <ApplyPaymentPane bills={bills} payments={payments} onAdd={p => {
      const out = onPost?.('payment', p);
      if (out && !out.ok) return out;
      setPayments(ls => [...ls, p]);
      return out ?? { ok: true, message: '' };
    }} />}
    {tab === 'Credit Memos' && <VendorCreditPane credits={vendorCredits} bills={bills} payments={payments} entries={entries ?? []} onOpenEntry={onOpenEntry} onAdd={addVendorCredit} onApply={applyVendorCredit} />}
    {tab === 'Vendor Ledgers' && <VendorLedgerView docs={docs} />}
  </div>;
}

function PurchaseOrderList({ pos, grs, bills, entries, onOpenEntry, onReports, onAdd, onToBill, onDelete, onRename }: {
  pos: PurchaseOrder[]; grs: GoodsReceipt[]; bills: VendorBill[]; entries: JEntry[];
  onOpenEntry?: (ref: string) => void; onReports?: () => void;
  onAdd: (p: PurchaseOrder) => void; onToBill: (p: PurchaseOrder) => void; onDelete: (id: string) => void;
  onRename: (from: string, to: string) => string;
}) {
  const [find, setFind] = useState(''); const [listOpen, setListOpen] = useState(true); const [closed, setClosed] = useState(false);
  const [vendor, setVendor] = useState(VENDORS[0]?.id ?? ''); const [number, setNumber] = useState('');
  const [date, setDate] = useState('2026-12-05'); const [goodThru, setGoodThru] = useState(addDays('2026-12-05', 30));
  const [terms, setTerms] = useState(() => storedTerms(VENDORS[0]?.id)); const [shipVia, setShipVia] = useState(SHIP_VIA[0]);
  const [discount, setDiscount] = useState('0.00');
  // A/P shown on a new PO comes from the open company's chart, not the sample seed.
  const [ap, setAp] = useState(() => liveChart().find(a => a.type === 'Accounts Payable' && !a.inactive)?.id ?? '');
  const [soNo, setSoNo] = useState(''); const [custInvNo, setCustInvNo] = useState('');
  const [closePo, setClosePo] = useState(false); const [dropShip, setDropShip] = useState(false);
  const [shipSource, setShipSource] = useState('mail');
  const [ship, setShip] = useState(() => shipFor(vendor));
  const [lines, setLines] = useState<RcvLine[]>([blankRcv()]);
  const [errs, setErrs] = useState<string[]>([]); const [warn, setWarn] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null); const [newId, setNewId] = useState(''); const [idErr, setIdErr] = useState('');

  const vd = VENDOR_DETAILS.find(v => v.id === vendor); const vName = VENDORS.find(v => v.id === vendor)?.name ?? '';
  const receivedOn = (item: string) => grs.filter(g => g.po === number.trim()).flatMap(g => g.lines).filter(l => l.item === item).reduce((n, l) => n + l.qty, 0);
  const total = lines.reduce((n, l) => n + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
  const shown = pos.filter(p => !find || `${p.id} ${p.vendor}`.toLowerCase().includes(find.toLowerCase()));
  const billedFor = (poId: string) => bills.some(b => b.po === poId);
  // A purchase order posts nothing itself; converting it to a bill posts the entry.
  const billRef = bills.find(b => b.po === number.trim())?.id ?? '';
  const posted = documentEntryFor(entries, billRef);
  const idx = VENDORS.findIndex(v => v.id === vendor);
  const step = (n: number) => pickVendor(VENDORS[(idx + n + VENDORS.length) % VENDORS.length].id);

  function shipFor(id: string) {
    const d = VENDOR_DETAILS.find(v => v.id === id);
    return { name: VENDORS.find(v => v.id === id)?.name ?? '', line1: d?.address ?? '', line2: '', city: '', state: '', zip: '', country: 'United States' };
  }
  function pickVendor(id: string) { setVendor(id); setTerms(storedTerms(id)); setShip(shipFor(id)); setShipSource('mail'); setErrs([]); setWarn(''); }
  function setLine(i: number, patch: Partial<RcvLine>) { setLines(ls => ls.map((l, n) => (n === i ? { ...l, ...patch } : l))); }
  function pickItem(i: number, id: string) { const it = ITEMS.find(x => x.id === id); setLine(i, { item: id, desc: it?.desc ?? '', price: it ? String(it.cost || it.price) : '' }); }
  function reset() {
    setNumber(''); setDate('2026-12-05'); setGoodThru(addDays('2026-12-05', 30)); setDiscount('0.00'); setSoNo(''); setCustInvNo('');
    setClosePo(false); setDropShip(false); setLines([blankRcv()]); setErrs([]); setWarn('');
  }
  function save() {
    const e: string[] = []; const id = number.trim() || nextDocNo('PO', pos);
    if (pos.some(p => p.id.toUpperCase() === id.toUpperCase())) e.push(`Purchase order ${id} already exists (IDs are not case-sensitive).`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(date); if (why) e.push(why); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(goodThru)) e.push('Good thru must be YYYY-MM-DD.');
    if (!Number.isFinite(Number(discount)) || Number(discount) < 0) e.push('Discount must be zero or more.');
    const out: DocLine[] = [];
    lines.forEach((l, i) => {
      const q = Number(l.qty), price = Number(l.price);
      if (!l.item) { if (l.qty || l.price || l.desc) e.push(`Line ${i + 1}: choose an item or clear the row.`); return; }
      if (!Number.isFinite(q) || q <= 0) { e.push(`Line ${i + 1} (${l.item}): quantity must be more than zero.`); return; }
      if (!Number.isFinite(price) || price < 0) { e.push(`Line ${i + 1} (${l.item}): unit price must be zero or more.`); return; }
      out.push({ item: l.item, qty: q, price });
    });
    if (!out.length && !e.length) e.push('Enter a quantity on at least one line.');
    setErrs(e); if (e.length) { setWarn(''); return; }
    onAdd({ id, vendor, date, status: 'Open', lines: out });
    setNumber(''); setLines([blankRcv()]); setDiscount('0.00'); setErrs([]);
    setWarn(`Purchase order ${id} recorded. Inventory does not change.`);
  }

  return <div>
    {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
    {warn && <p className="ok" role="status">{warn}</p>}
    <section style={S.win} aria-label="Purchase Orders">
      <div style={S.title}>
        <span aria-hidden="true">▤</span><span>Purchase Orders</span><span style={{ flex: 1 }} />
        <button data-window="min" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={S.tbBtn} aria-label="Maximize" >▢</button>
        <button style={S.tbBtn} onClick={() => setClosed(c => !c)} aria-label={closed ? 'Restore' : 'Close'} title={closed ? 'Reopen the purchase order window' : 'Close the purchase order window; saved orders stay listed below'}>{closed ? '▣' : '✕'}</button>
      </div>
      <div style={S.menus} aria-label="Purchase order menus">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} style={S.menu} title="In-window menus are not available; use the menu bar above">{m}</span>)}
      </div>
      <div style={S.bar} role="toolbar" aria-label="Purchase Orders toolbar">
        <TBtn icon="✖" label="Close" onClick={() => setClosed(true)} title="Close the purchase order window; saved orders stay listed below" />
        <TBtn icon="▤" label="New" onClick={reset} title="Clear the form for a new purchase order" />
        <TBtn icon="▦" label="List" onClick={() => setListOpen(o => !o)} caret title={listOpen ? 'Hide the saved order list below the window' : 'Show the saved order list below the window'} />
        <TBtn icon="▣" label="Save" onClick={save} title="Record this purchase order in the session" />
        <TBtn icon="🖨" label="Print" onClick={() => window.print()} title="Print: opens the browser print dialog for this purchase order window" />
        <TBtn icon="🗑" label="Delete" disabled title="Delete a saved order with its Delete button in the list below" />
        <TBtn icon="✓" label="Row" onClick={() => setLines(ls => [...ls, blankRcv()])} title="Add a line to the order grid" />
        <TBtn icon="⇄" label="AutoFill" disabled title="AutoFill: filling the grid from another order is not available yet" />
        <TBtn icon="⚖" label="Journal" disabled={!posted} onClick={() => posted && onOpenEntry?.(billRef)} title={posted ? `Journal: show the posted entry for bill ${billRef}` : 'This document has no journal entry'} />
        <TBtn icon="🖨" label="Reports" caret disabled={!onReports} onClick={onReports} title={onReports ? 'Reports: open Reports & Forms at the purchase reports' : 'Reports: only available when this window is opened from the workspace'} />
        <TBtn icon="?" label="Help" onClick={() => openHelp('purchase-orders')} title="Help: how this window works" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 8, alignItems: 'center', padding: '4px 10px', borderBottom: '1px solid #b9b3a0', background: '#e9e4d2' }}>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <label htmlFor="po-vendor">Vendor ID:</label>
          <div style={{ display: 'grid', gridTemplateColumns: '110px 20px', gap: 2 }}>
            <select id="po-vendor" name="po-vendor" style={S.inp} value={vendor} onChange={e => pickVendor(e.target.value)}>{VENDORS.map(v => <option key={v.id} value={v.id}>{v.id}</option>)}</select>
          </div>
        </div>
        <span style={{ fontWeight: 700, fontSize: 13, padding: '0 10px', color: '#3b3a33' }}>Purchase Order</span>
        <div style={{ display: 'flex', gap: 2, marginLeft: 'auto' }}>
          <button type="button" style={{ ...S.inp, width: 16, height: 15, padding: 0 }} onClick={() => step(-1)} aria-label="Previous vendor record" title="Previous vendor record">‹</button>
          <button type="button" style={{ ...S.inp, width: 16, height: 15, padding: 0 }} onClick={() => step(1)} aria-label="Next vendor record" title="Next vendor record">›</button>
        </div>
      </div>
      {closed ? <div style={{ ...S.foot, padding: '14px 10px' }}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> Orders already saved in this session remain listed below.</div> : <div style={S.body}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) 200px', gap: 8, alignItems: 'start' }}>
          <fieldset style={S.box}>
            <legend style={S.legend}>Remit to:</legend>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 2 }}>
              <select id="po-remit-source" name="po-remit-source" aria-label="Remit to address source" style={{ ...S.inp, width: 110, height: 18 }} value="mail" disabled title="Remit to always uses the vendor's mailing address; edit the vendor in Maintain Vendors">
                <option value="mail">Mail To</option>
              </select>
            </div>
            {([['Name', vName], ['Address Line 1', vd?.address ?? ''], ['Address Line 2', '']] as const).map(([label, value]) => (
              <div key={label} style={{ display: 'grid', gridTemplateColumns: '74px 1fr', gap: 4, alignItems: 'center', marginBottom: 2 }}>
                <span style={S.cellLabel}>{label}</span>
                <input id={`po-remit-${fieldId(label)}`} name={`po-remit-${fieldId(label)}`} style={S.inp} value={value} readOnly title="Remit to comes from the vendor record; read-only here" aria-label={`Remit to ${label}`} />
              </div>
            ))}
            <div style={{ display: 'grid', gridTemplateColumns: '74px 1fr 22px 52px 26px 1fr', gap: 4, alignItems: 'center', marginBottom: 2 }}>
              <span style={S.cellLabel}>City</span><input id="po-remit-city" name="po-remit-city" style={S.inp} value="" readOnly title="Remit to comes from the vendor record; read-only here" aria-label="Remit to City" />
              <span style={{ ...S.cellLabel, paddingRight: 0 }}>St</span><input id="po-remit-state" name="po-remit-state" style={S.inp} value="" readOnly title="Remit to comes from the vendor record; read-only here" aria-label="Remit to State" />
              <span style={{ ...S.cellLabel, paddingRight: 0 }}>Zip</span><input id="po-remit-zip" name="po-remit-zip" style={S.inp} value="" readOnly title="Remit to comes from the vendor record; read-only here" aria-label="Remit to Zip" />
            </div>
            <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '74px 1fr', gap: 4, alignItems: 'center' }}>
              <span style={S.cellLabel}>Country</span><input id="po-remit-country" name="po-remit-country" style={S.inp} value="United States" readOnly title="Remit to comes from the vendor record; read-only here" aria-label="Remit to Country" />
            </div>
          </fieldset>

          <fieldset style={S.box}>
            <legend style={S.legend}>Ship to:</legend>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 2 }}>
              <select id="po-ship-source" name="po-ship-source" style={{ ...S.inp, width: 110, height: 18 }} value={shipSource} aria-label="Ship to address source" title="Choose whose address fills the Ship to block"
                onChange={e => { setShipSource(e.target.value); setShip(e.target.value === 'remit' ? { name: vName, line1: vd?.address ?? '', line2: '', city: '', state: '', zip: '', country: 'United States' } : e.target.value === 'blank' ? { name: '', line1: '', line2: '', city: '', state: '', zip: '', country: '' } : shipFor(vendor)); }}>
                <option value="mail">Mail To</option><option value="remit">Same as remit to</option><option value="blank">Blank</option>
              </select>
            </div>
            {([['name', 'Name'], ['line1', 'Address Line 1'], ['line2', 'Address Line 2']] as const).map(([k, label]) => (
              <div key={k} style={{ display: 'grid', gridTemplateColumns: '74px 1fr', gap: 4, alignItems: 'center', marginBottom: 2 }}>
                <span style={S.cellLabel}>{label}</span>
                <input id={`po-ship-${k}`} name={`po-ship-${k}`} style={S.inp} value={ship[k]} aria-label={`Ship to ${label}`} onChange={e => setShip(s => ({ ...s, [k]: e.target.value }))} />
              </div>
            ))}
            <div style={{ display: 'grid', gridTemplateColumns: '74px 1fr 22px 52px 26px 1fr', gap: 4, alignItems: 'center', marginBottom: 2 }}>
              <span style={S.cellLabel}>City</span><input id="po-ship-city" name="po-ship-city" style={S.inp} value={ship.city} aria-label="Ship to City" onChange={e => setShip(s => ({ ...s, city: e.target.value }))} />
              <span style={{ ...S.cellLabel, paddingRight: 0 }}>St</span><input id="po-ship-state" name="po-ship-state" style={S.inp} value={ship.state} aria-label="Ship to State" onChange={e => setShip(s => ({ ...s, state: e.target.value }))} />
              <span style={{ ...S.cellLabel, paddingRight: 0 }}>Zip</span><input id="po-ship-zip" name="po-ship-zip" style={S.inp} value={ship.zip} aria-label="Ship to Zip" onChange={e => setShip(s => ({ ...s, zip: e.target.value }))} />
            </div>
            <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '74px 1fr', gap: 4, alignItems: 'center' }}>
              <span style={S.cellLabel}>Country</span><input id="po-ship-country" name="po-ship-country" style={S.inp} value={ship.country} aria-label="Ship to Country" onChange={e => setShip(s => ({ ...s, country: e.target.value }))} />
            </div>
          </fieldset>

          <div style={{ display: 'grid', gap: 6 }}>
            <label style={{ display: 'grid', gridTemplateColumns: '56px 1fr 20px', gap: 4, alignItems: 'center' }}><span style={S.cellLabel}>Date:</span><input id="po-date" name="po-date" style={S.inp} type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Date" /><span aria-hidden="true" title="Use the native date picker">📅</span></label>
            <label style={{ display: 'grid', gridTemplateColumns: '56px 1fr 20px', gap: 4, alignItems: 'center' }}><span style={S.cellLabel}>Good thru:</span><input id="po-good-thru" name="po-good-thru" style={S.inp} type="date" value={goodThru} onChange={e => setGoodThru(e.target.value)} aria-label="Good thru" /><span aria-hidden="true" title="Use the native date picker">📅</span></label>
            <label className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '56px 1fr', gap: 4, alignItems: 'center' }}><span style={S.cellLabel}>PO No.:</span><input id="po-number" name="po-number" style={S.inp} value={number} onChange={e => setNumber(e.target.value)} aria-label="PO No." /></label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}><input id="po-close" name="po-close" type="checkbox" checked={closePo} onChange={e => setClosePo(e.target.checked)} />Close PO</label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input id="po-drop-ship" name="po-drop-ship" type="checkbox" checked={dropShip} onChange={e => setDropShip(e.target.checked)} />Drop ship</label>
          </div>
        </div>

        <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.8fr 0.9fr 1fr 1.1fr', gap: 8, marginTop: 8 }}>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Customer SO No.</span><input id="po-so-no" name="po-so-no" style={S.inp} value={soNo} onChange={e => setSoNo(e.target.value)} aria-label="Customer SO No." /></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Customer invoice No.</span><input id="po-cust-inv-no" name="po-cust-inv-no" style={S.inp} value={custInvNo} onChange={e => setCustInvNo(e.target.value)} aria-label="Customer Invoice No." /></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Discount amount</span><input id="po-discount" name="po-discount" className="num" style={S.inp} value={discount} onChange={e => setDiscount(e.target.value)} aria-label="Discount amount" /></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Terms</span><select id="po-terms" name="po-terms" style={S.inp} value={terms} onChange={e => setTerms(e.target.value)} aria-label="Terms">{[...new Set([terms, ...TERMS])].map(t => <option key={t}>{t}</option>)}</select></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Ship via</span><select id="po-ship-via" name="po-ship-via" style={S.inp} value={shipVia} onChange={e => setShipVia(e.target.value)} aria-label="Ship via">{SHIP_VIA.map(s => <option key={s}>{s}</option>)}</select></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>A/P account</span>
            <span style={{ display: 'grid', gridTemplateColumns: '1fr 20px', gap: 2 }}><input id="po-ap-account" name="po-ap-account" style={S.inp} value={ap} onChange={e => setAp(e.target.value)} placeholder="Account ID" aria-label="A/P account" /></span>
          </label>
        </div>

        <div style={{ maxHeight: 196, overflowY: 'auto', marginTop: 10 }}>
          <table className="grid" style={{ fontSize: 12 }}>
            <thead><tr><th>Quantity</th><th>Received</th><th>Item</th><th>Description</th><th>GL Account</th><th className="num">Unit Price</th><th className="num">Amount</th><th>Job</th></tr></thead>
            <tbody>{lines.map((l, i) => {
              const edge = (n: number): CSSProperties => i === 0
                ? { borderTop: '1px solid #c0392b', borderBottom: '1px solid #c0392b', ...(n === 0 ? { borderLeft: '1px solid #c0392b' } : {}), ...(n === 7 ? { borderRight: '1px solid #c0392b' } : {}) }
                : {};
              return <tr key={i}>
                <td style={{ width: 70, ...edge(0) }}><input id={`po-line-${i + 1}-qty`} name={`po-line-${i + 1}-qty`} className="num" type="number" min="0" step="1" value={l.qty} aria-label={`Quantity line ${i + 1}`} onChange={e => setLine(i, { qty: e.target.value })} /></td>
                <td className="num" style={{ width: 60, background: '#e2ded0', color: '#5c5950', ...edge(1) }}>{l.item ? receivedOn(l.item) : ''}</td>
                <td style={{ width: 110, ...edge(2) }}><select id={`po-line-${i + 1}-item`} name={`po-line-${i + 1}-item`} value={l.item} aria-label={`Item line ${i + 1}`} onChange={e => pickItem(i, e.target.value)}><option value=""></option>{ITEMS.filter(it => !it.inactive).map(it => <option key={it.id} value={it.id}>{it.id}</option>)}</select></td>
                <td style={edge(3)}><input id={`po-line-${i + 1}-description`} name={`po-line-${i + 1}-description`} value={l.desc} aria-label={`Description line ${i + 1}`} onChange={e => setLine(i, { desc: e.target.value })} /></td>
                <td style={{ width: 110, ...edge(4) }}><select id={`po-line-${i + 1}-gl-account`} name={`po-line-${i + 1}-gl-account`} value={l.gl} aria-label={`GL Account line ${i + 1}`} onChange={e => setLine(i, { gl: e.target.value })}><option value=""></option>{liveChart().map(a => <option key={a.id} value={a.id}>{a.id}</option>)}</select></td>
                <td style={{ width: 90, ...edge(5) }}><input id={`po-line-${i + 1}-unit-price`} name={`po-line-${i + 1}-unit-price`} className="num" type="number" min="0" step="0.01" value={l.price} aria-label={`Unit Price line ${i + 1}`} onChange={e => setLine(i, { price: e.target.value })} /></td>
                <td className="num" style={{ width: 90, ...edge(6) }}>{((Number(l.qty) || 0) * (Number(l.price) || 0)).toFixed(2)}</td>
                <td style={{ width: 90, ...edge(7) }}><select id={`po-line-${i + 1}-job`} name={`po-line-${i + 1}-job`} value={l.job} aria-label={`Job line ${i + 1}`} onChange={e => setLine(i, { job: e.target.value })}><option value=""></option>{JOBS.map(j => <option key={j.id} value={j.id}>{j.id}</option>)}</select></td>
              </tr>;
            })}{Array.from({ length: Math.max(0, 7 - lines.length) }, (_, e) => <tr key={`empty-${e}`} aria-hidden="true">
              <td>&nbsp;</td><td style={{ background: '#e2ded0' }} /><td /><td /><td /><td /><td /><td />
            </tr>)}</tbody>
          </table>
        </div>

        <div style={{ textAlign: 'right', padding: '6px 2px 0', fontWeight: 700 }}>Purchase order total: {total.toFixed(2)}</div>
      </div>}
      <div style={S.foot}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn primary sm" onClick={save} title="Saving records this order without reserving inventory or changing a vendor balance. Addresses, terms, ship via and the A/P account are display fields.">Save PO</button>
        </div>
      </div>
    </section>

    {listOpen && <div>
      <div className="rtoolbar"><FindBox find={find} onFind={setFind} /><span className="spacer" /><button className="btn" onClick={() => download('purchase-orders.csv', poListCsv(shown))}>Export CSV</button></div>
      <table className="grid"><thead><tr><th>PO</th><th>Vendor ID</th><th>Date</th><th>Status</th><th className="num">Amount</th><th>Actions</th></tr></thead><tbody>
        {shown.map(p => <tr key={p.id}><td>{p.id}</td><td>{p.vendor}</td><td>{fmtDate(p.date)}</td><td>{p.status}</td><td className="num">{docTotal(p.lines).toFixed(2)}</td><td><button className="btn sm" onClick={() => onToBill(p)} disabled={billedFor(p.id)} title={billedFor(p.id) ? 'A bill already references this PO' : undefined} aria-label={`Convert ${p.id} to bill`}>To bill</button> <button className="btn sm" onClick={() => onDelete(p.id)} aria-label={`Delete ${p.id}`} title={`Delete ${p.id} if no bill or receipt refers to it`}>Delete</button> <button className="btn sm" onClick={() => { setNewId(p.id); setIdErr(''); setRenaming(p.id); }} aria-label={`Change ${p.id} ID`} title={`Rename ${p.id}; bills, receipts and journal entries follow`}>Change ID</button></td></tr>)}
        {!shown.length && <tr><td colSpan={6}>No purchase orders match. Add one above or clear the Find box.</td></tr>}
      </tbody></table>
    </div>}
    {renaming !== null && (
      <div className="overlay" role="dialog" aria-modal="true" aria-label="Change PO ID">
        <div className="dialog">
          <div className="dialog-title"><span>Change PO ID</span><button className="x" onClick={() => setRenaming(null)} aria-label="Close Change PO ID">✕</button></div>
          <p>Bills, goods receipts and journal entries that name {renaming} follow the new ID.</p>
          <div className="form">
            <label className="fld"><span>New PO ID</span><input id="po-rename-id" name="po-rename-id" value={newId} onChange={e => setNewId(e.target.value)} aria-label="New PO ID" /></label>
            {idErr && <p className="alert" role="alert">{idErr}</p>}
          </div>
          <div className="row-end">
            <button className="btn" onClick={() => setRenaming(null)}>Cancel</button>
            <button className="btn primary" onClick={() => {
              const err = onRename(renaming, newId);
              if (err) { setIdErr(err); return; }
              setRenaming(null);
            }}>OK</button>
          </div>
        </div>
      </div>
    )}
  </div>;
}

/* ---------- p-33 window chrome (inline: this file owns no stylesheet) ---------- */

const S: Record<string, CSSProperties> = {
  ...WIN,
  tool: WIN.tbtn,
  glyph: WIN.tglyph,
  inp: { ...WIN.inp, width: '100%' },
  box: { ...WIN.card, margin: 0, minWidth: 0 },
  legend: { padding: '0 6px', fontSize: 12, fontWeight: 600, color: 'var(--green)' },
  cellLabel: { textAlign: 'right', paddingRight: 6, whiteSpace: 'nowrap', color: 'var(--ink-soft)' },
  strip: { display: 'grid', gridTemplateColumns: '1fr 1fr', background: 'var(--surface-quiet)', borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' },
  stripCap: { display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: 12.5, padding: '6px 8px', color: 'var(--green)' },
};

function TBtn({ icon, label, onClick, disabled, caret, title }: {
  icon: string; label: string; onClick?: () => void; disabled?: boolean; caret?: boolean; title?: string;
}) {
  return (
    <button type="button" style={{ ...S.tool, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }}
      onClick={onClick} disabled={disabled}
      title={title ?? (disabled ? `${label}: not available yet` : label)}>
      <span style={S.glyph} aria-hidden="true">{icon}</span>
      <span>{label}{caret ? ' ▾' : ''}</span>
    </button>
  );
}

type RcvLine = { qty: string; item: string; desc: string; gl: string; price: string; job: string };
const blankRcv = (): RcvLine => ({ qty: '', item: '', desc: '', gl: '', price: '', job: '' });
const SHIP_VIA = ['Airborne', 'FedEx', 'UPS', 'US Mail', 'Pickup'];
const TERMS = ['Net 30', 'Net 15', '2% 10 Net 30', 'Due on receipt'];
// Field ids must be stable and unique per form control; labels are plain text here, so slug them.
const fieldId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function ReceiveGoodsList({ grs, pos, entries, onOpenEntry, onReports, onAdd, onToBill, onDelete, onRename }: {
  grs: GoodsReceipt[]; pos: PurchaseOrder[]; entries: JEntry[];
  onOpenEntry?: (ref: string) => void; onReports?: () => void;
  onAdd: (g: GoodsReceipt) => void; onToBill: (p: PurchaseOrder) => void; onDelete: (id: string) => void;
  onRename: (from: string, to: string) => string;
}) {
  const [find, setFind] = useState(''); const [listOpen, setListOpen] = useState(true); const [closed, setClosed] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null); const [newId, setNewId] = useState(''); const [idErr, setIdErr] = useState('');
  const [vendor, setVendor] = useState(VENDORS[0]?.id ?? ''); const [invoiceNo, setInvoiceNo] = useState('');
  const firstPo = pos.find(p => p.status !== 'Received')?.id ?? pos[0]?.id ?? '';
  const [date, setDate] = useState('2026-12-05'); const [po, setPo] = useState(firstPo);
  const [soNo, setSoNo] = useState(''); const [custInvNo, setCustInvNo] = useState('');
  const [terms, setTerms] = useState(VENDOR_DETAILS.find(v => v.id === VENDORS[0]?.id)?.terms ?? 'Net 30');
  const [shipVia, setShipVia] = useState(SHIP_VIA[0]);
  // Fig Tree defaults A/P to the open company's payables account; blank when it has none.
  const [ap, setAp] = useState(() => liveChart().find(a => a.type === 'Accounts Payable' && !a.inactive)?.id ?? '');
  const [dropShip, setDropShip] = useState(false); const [waiting, setWaiting] = useState(false);
  const [ship, setShip] = useState({ name: VENDORS[0]?.name ?? '', line1: VENDOR_DETAILS[0]?.address ?? '', line2: '', city: '', state: '', zip: '', country: 'United States' });
  const [lines, setLines] = useState<RcvLine[]>(() => linesForPo(firstPo)); const [paid, setPaid] = useState('0');
  const [errs, setErrs] = useState<string[]>([]); const [warn, setWarn] = useState('');

  const target = pos.find(p => p.id === po);
  const vd = VENDOR_DETAILS.find(v => v.id === vendor);
  const vName = VENDORS.find(v => v.id === vendor)?.name ?? '';
  const total = lines.reduce((n, l) => n + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
  const paidNum = Number(paid || 0);
  const otherCredits = 0;
  const netDue = total - otherCredits - (Number.isFinite(paidNum) ? paidNum : 0);
  const receivedOn = (poId: string, item: string) => grs.filter(g => g.po === poId).flatMap(g => g.lines).filter(l => l.item === item).reduce((n, l) => n + l.qty, 0);
  const received = (item: string) => receivedOn(po, item);
  const poRemaining = target ? target.lines.reduce((n, l) => n + Math.max(0, l.qty - receivedOn(target.id, l.item)) * l.price, 0) : 0;

  function linesForPo(id: string): RcvLine[] {
    const t = pos.find(p => p.id === id);
    if (!t) return [blankRcv()];
    return t.lines.map(l => ({ qty: String(Math.max(0, l.qty - grs.filter(g => g.po === id).flatMap(g => g.lines).filter(x => x.item === l.item).reduce((n, x) => n + x.qty, 0))), item: l.item, desc: ITEMS.find(i => i.id === l.item)?.desc ?? '', gl: '', price: String(l.price), job: '' }));
  }
  function pickVendor(id: string) {
    const d = VENDOR_DETAILS.find(v => v.id === id);
    setVendor(id); setTerms(d?.terms ?? 'Net 30'); setInvoiceNo(''); setPo(''); setLines([blankRcv()]); setErrs([]); setWarn('');
    setShip({ name: VENDORS.find(v => v.id === id)?.name ?? '', line1: d?.address ?? '', line2: '', city: '', state: '', zip: '', country: 'United States' });
  }
  function applyPo(id: string) { setPo(id); setWarn(''); setLines(linesForPo(id)); }
  function setLine(i: number, patch: Partial<RcvLine>) { setLines(ls => ls.map((l, n) => (n === i ? { ...l, ...patch } : l))); }
  function pickItem(i: number, id: string) {
    const it = ITEMS.find(x => x.id === id); setLine(i, { item: id, desc: it?.desc ?? '', price: it ? String(it.cost || it.price) : '' });
  }
  function save() {
    const e: string[] = [];
    if (!vendor) e.push('Choose a vendor.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(date); if (why) e.push(why); }
    if (!Number.isFinite(paidNum) || paidNum < 0) e.push('Amount paid at purchase must be zero or more.');
    else if (paidNum - total > 0.004) e.push('Amount paid at purchase must not exceed the invoice total.');
    const out: DocLine[] = []; let over = false;
    lines.forEach((l, i) => {
      const q = Number(l.qty), price = Number(l.price);
      if (!l.item) { if (l.qty || l.price || l.desc) e.push(`Line ${i + 1}: choose an item or clear the row.`); return; }
      if (!Number.isFinite(q) || q <= 0) { e.push(`Line ${i + 1} (${l.item}): quantity must be more than zero.`); return; }
      if (!Number.isFinite(price) || price < 0) { e.push(`Line ${i + 1} (${l.item}): unit price must be zero or more.`); return; }
      if (target) {
        const ordered = target.lines.filter(x => x.item === l.item).reduce((n, x) => n + x.qty, 0);
        const remain = Math.max(0, ordered - received(l.item));
        if (q > remain * 1.1 + 1e-9) { e.push(`Line ${i + 1} (${l.item}): ${q} exceeds the remaining quantity plus 10% (${remain}).`); return; }
        if (q > remain) over = true;
      }
      out.push({ item: l.item, qty: q, price });
    });
    if (!out.length && !e.length) e.push('Enter a quantity on at least one line.');
    setErrs(e); if (e.length) { setWarn(''); return; }
    onAdd({ id: nextDocNo('GR', grs), po, date, lines: out });
    setWarn(`Receipt recorded${over ? ' within 10% of the remaining quantity' : ''}. Inventory does not change.`);
    setInvoiceNo(''); setLines(target ? [blankRcv()] : [blankRcv()]); setPaid('0');
  }
  const shown = grs.filter(g => !find || `${g.id} ${g.po}`.toLowerCase().includes(find.toLowerCase()));
  const idx = VENDORS.findIndex(v => v.id === vendor);
  const step = (n: number) => pickVendor(VENDORS[(idx + n + VENDORS.length) % VENDORS.length].id);

  return <div>
    {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
    {warn && <p className="ok" role="status">{warn}</p>}
    <section style={S.win} aria-label="Purchases/Receive Inventory">
      <div style={S.title}>
        <span aria-hidden="true">▤</span><span>Purchases/Receive Inventory</span><span style={{ flex: 1 }} />
        <button data-window="min" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={S.tbBtn} aria-label="Maximize" >▢</button>
        <button style={S.tbBtn} onClick={() => setClosed(c => !c)} aria-label={closed ? 'Restore' : 'Close'} title={closed ? 'Reopen the purchase window' : 'Close the purchase window; saved receipts stay listed below'}>{closed ? '▣' : '✕'}</button>
      </div>
      <div style={S.menus} aria-label="Purchase window menus">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} style={S.menu} title="In-window menus are not available; use the menu bar above">{m}</span>)}
      </div>
      <div style={S.bar} role="toolbar" aria-label="Purchases/Receive Inventory toolbar">
        <TBtn icon="✖" label="Close" onClick={() => setClosed(true)} title="Close the purchase window; saved receipts stay listed below" />
        <TBtn icon="▤" label="New" onClick={() => { setInvoiceNo(''); setSoNo(''); setCustInvNo(''); setLines([blankRcv()]); setPaid('0'); setErrs([]); setWarn(''); }} title="Blank purchase form for the selected vendor" />
        <TBtn icon="▦" label="List" onClick={() => setListOpen(o => !o)} title={listOpen ? 'Hide the session receipt list below the window' : 'Show the session receipt list below the window'} />
        <TBtn icon="▣" label="Save" onClick={save} title="Record this receipt in the session" />
        <TBtn icon="🗑" label="Delete" disabled title="Delete a saved receipt with its Delete button in the list below" />
        <TBtn icon="⊞" label="Row" onClick={() => setLines(ls => [...ls, blankRcv()])} caret title="Add a line to the purchase grid" />
        <TBtn icon="#" label="Serial No" disabled title="Serial No: serial numbers are not recorded for received lines" />
        <TBtn icon="⚖" label="Journal" disabled={!documentEntryFor(entries, invoiceNo.trim())} onClick={() => documentEntryFor(entries, invoiceNo.trim()) && onOpenEntry?.(invoiceNo.trim())} title={documentEntryFor(entries, invoiceNo.trim()) ? `Journal: show the posted entry for ${invoiceNo.trim()}` : 'This document has no journal entry'} />
        <TBtn icon="🖨" label="Reports" caret disabled={!onReports} onClick={onReports} title={onReports ? 'Reports: open Reports & Forms at the purchase reports' : 'Reports: only available when this window is opened from the workspace'} />
        <TBtn icon="?" label="Help" onClick={() => openHelp('receive-inventory')} title="Help: how this window works" />
      </div>
      <div style={{ ...S.caption, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
        <span>Purchase</span>
        <button type="button" style={{ ...S.inp, width: 16, height: 15, padding: 0, lineHeight: '11px' }} onClick={() => step(-1)} aria-label="Previous vendor record" title="Previous vendor record">‹</button>
        <button type="button" style={{ ...S.inp, width: 16, height: 15, padding: 0, lineHeight: '11px' }} onClick={() => step(1)} aria-label="Next vendor record" title="Next vendor record">›</button>
      </div>
      {closed ? <div style={{ ...S.foot, padding: '14px 10px' }}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> Receipts already recorded in this session remain listed below.</div> : <div style={S.body}>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 8 }}>
          <label htmlFor="rcv-vendor">Vendor ID:</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 20px 16px 16px', gap: 2, width: 300 }}>
            <select id="rcv-vendor" name="rcv-vendor" style={S.inp} value={vendor} onChange={e => pickVendor(e.target.value)}>
              {VENDORS.map(v => <option key={v.id} value={v.id}>{v.id}</option>)}
            </select>
            <button style={{ ...S.inp, width: 16, padding: 0 }} onClick={() => step(-1)} aria-label="Previous vendor" title="Previous vendor">‹</button>
            <button style={{ ...S.inp, width: 16, padding: 0 }} onClick={() => step(1)} aria-label="Next vendor" title="Next vendor">›</button>
          </div>
          <span style={{ ...S.caption, background: 'none', border: 0, padding: 0, fontWeight: 400, marginLeft: 6 }}>{vName}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.15fr) 210px', gap: 8, alignItems: 'start' }}>
          <fieldset style={S.box}>
            <legend style={S.legend}>Remit to:</legend>
            <div style={{ lineHeight: '16px', minHeight: 82 }}>{vName}<br />{vd?.address ?? '—'}<br />United States</div>
          </fieldset>

          <fieldset style={S.box}>
            <legend style={S.legend}>Ship to:</legend>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 2 }}>
              <select id="rcv-ship-source" name="rcv-ship-source" style={{ ...S.inp, width: 18, padding: 0 }} value="" aria-label="Ship to address source" title="Choose whose address fills the Ship to block"
                onChange={e => { const k = e.target.value; setShip(k === 'remit' ? { name: vName, line1: vd?.address ?? '', line2: '', city: '', state: '', zip: '', country: 'United States' } : { name: '', line1: '', line2: '', city: '', state: '', zip: '', country: '' }); }}>
                <option value="">▾</option><option value="remit">Same as remit to</option><option value="blank">Blank</option>
              </select>
            </div>
            {([['name', 'Name'], ['line1', 'Address Line 1'], ['line2', 'Address Line 2']] as const).map(([k, label]) => (
              <div key={k} style={{ display: 'grid', gridTemplateColumns: '74px 1fr', gap: 4, alignItems: 'center', marginBottom: 2 }}>
                <span style={S.cellLabel}>{label}</span>
                <input id={`rcv-ship-${k}`} name={`rcv-ship-${k}`} style={S.inp} value={ship[k]} aria-label={`Ship to ${label}`} onChange={e => setShip(s => ({ ...s, [k]: e.target.value }))} />
              </div>
            ))}
            <div style={{ display: 'grid', gridTemplateColumns: '74px 1fr 22px 52px 26px 1fr', gap: 4, alignItems: 'center', marginBottom: 2 }}>
              <span style={S.cellLabel}>City</span><input id="rcv-ship-city" name="rcv-ship-city" style={S.inp} value={ship.city} aria-label="Ship to City" onChange={e => setShip(s => ({ ...s, city: e.target.value }))} />
              <span style={{ ...S.cellLabel, paddingRight: 0 }}>St</span><input id="rcv-ship-state" name="rcv-ship-state" style={S.inp} value={ship.state} aria-label="Ship to State" onChange={e => setShip(s => ({ ...s, state: e.target.value }))} />
              <span style={{ ...S.cellLabel, paddingRight: 0 }}>Zip</span><input id="rcv-ship-zip" name="rcv-ship-zip" style={S.inp} value={ship.zip} aria-label="Ship to Zip" onChange={e => setShip(s => ({ ...s, zip: e.target.value }))} />
            </div>
            <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '74px 1fr', gap: 4, alignItems: 'center' }}>
              <span style={S.cellLabel}>Country</span><input id="rcv-ship-country" name="rcv-ship-country" style={S.inp} value={ship.country} aria-label="Ship to Country" onChange={e => setShip(s => ({ ...s, country: e.target.value }))} />
            </div>
          </fieldset>

          <div style={{ display: 'grid', gap: 6 }}>
            <label style={{ display: 'grid', gridTemplateColumns: '56px 1fr 20px', gap: 4, alignItems: 'center' }}><span style={S.cellLabel}>Date:</span><input id="rcv-date" name="rcv-date" style={S.inp} type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Date" /><span aria-hidden="true" title="Use the native date picker">📅</span></label>
            <label className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '70px 1fr', gap: 4, alignItems: 'center' }}><span style={S.cellLabel}>Invoice No.</span><input id="rcv-invoice-no" name="rcv-invoice-no" style={S.inp} value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} placeholder="Vendor invoice" aria-label="Invoice No." /></label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input id="rcv-drop-ship" name="rcv-drop-ship" type="checkbox" checked={dropShip} onChange={e => setDropShip(e.target.checked)} />Drop ship</label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input id="rcv-waiting" name="rcv-waiting" type="checkbox" checked={waiting} onChange={e => setWaiting(e.target.checked)} />Waiting on bill</label>
          </div>
        </div>

        <div className="ph-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1.1fr 1.2fr', gap: 8, marginTop: 8 }}>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Customer SO No.</span><input id="rcv-so-no" name="rcv-so-no" style={S.inp} value={soNo} onChange={e => setSoNo(e.target.value)} /></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Customer Invoice No.</span><input id="rcv-cust-inv-no" name="rcv-cust-inv-no" style={S.inp} value={custInvNo} onChange={e => setCustInvNo(e.target.value)} /></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Terms</span><select id="rcv-terms" name="rcv-terms" style={S.inp} value={terms} onChange={e => setTerms(e.target.value)} aria-label="Terms">{[...new Set([terms, ...TERMS])].map(t => <option key={t}>{t}</option>)}</select></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>Ship via</span><select id="rcv-ship-via" name="rcv-ship-via" style={S.inp} value={shipVia} onChange={e => setShipVia(e.target.value)}>{SHIP_VIA.map(s => <option key={s}>{s}</option>)}</select></label>
          <label style={{ display: 'grid', gap: 2 }}><span style={{ fontSize: 11 }}>A/P account</span>
            <span style={{ display: 'grid', gridTemplateColumns: '1fr 20px', gap: 2 }}><input id="rcv-ap-account" name="rcv-ap-account" style={S.inp} value={ap} onChange={e => setAp(e.target.value)} placeholder="Account ID" aria-label="A/P account" /></span>
          </label>
        </div>

        <div style={{ ...S.strip, marginTop: 10 }}>
          <div style={S.stripCap}>
            <span>Apply to Purchase Order: {poRemaining.toFixed(2)}</span>
            <select id="rcv-po" name="rcv-po" style={{ ...S.inp, width: 96, height: 18, fontWeight: 400 }} value={po} onChange={e => applyPo(e.target.value)} aria-label="Apply to purchase order" title="Choose the open purchase order this receipt applies to; quantities fill from its remaining amount">
              <option value="">— none —</option>{pos.map(p => <option key={p.id} value={p.id}>{p.id}</option>)}
            </select>
          </div>
          <div style={S.stripCap}>Apply to Purchases: {(po ? 0 : total).toFixed(2)}</div>
        </div>

        <table className="grid" style={{ fontSize: 12 }}>
          <thead><tr><th>Quantity</th><th>Item</th><th>Description</th><th>GL Account</th><th className="num">Unit Price</th><th className="num">Amount</th><th>Job</th></tr></thead>
          <tbody>{lines.map((l, i) => <tr key={i}>
            <td style={{ width: 70 }}><input id={`rcv-line-${i + 1}-qty`} name={`rcv-line-${i + 1}-qty`} className="num" type="number" min="0" step="1" value={l.qty} aria-label={`Quantity line ${i + 1}`} onChange={e => setLine(i, { qty: e.target.value })} /></td>
            <td style={{ width: 110 }}><select id={`rcv-line-${i + 1}-item`} name={`rcv-line-${i + 1}-item`} value={l.item} aria-label={`Item line ${i + 1}`} onChange={e => pickItem(i, e.target.value)}><option value=""></option>{ITEMS.filter(it => !it.inactive).map(it => <option key={it.id} value={it.id}>{it.id}</option>)}</select></td>
            <td><input id={`rcv-line-${i + 1}-description`} name={`rcv-line-${i + 1}-description`} value={l.desc} aria-label={`Description line ${i + 1}`} onChange={e => setLine(i, { desc: e.target.value })} /></td>
            <td style={{ width: 110 }}><select id={`rcv-line-${i + 1}-gl-account`} name={`rcv-line-${i + 1}-gl-account`} value={l.gl} aria-label={`GL Account line ${i + 1}`} onChange={e => setLine(i, { gl: e.target.value })}><option value=""></option>{liveChart().map(a => <option key={a.id} value={a.id}>{a.id}</option>)}</select></td>
            <td style={{ width: 90 }}><input id={`rcv-line-${i + 1}-unit-price`} name={`rcv-line-${i + 1}-unit-price`} className="num" type="number" min="0" step="0.01" value={l.price} aria-label={`Unit Price line ${i + 1}`} onChange={e => setLine(i, { price: e.target.value })} /></td>
            <td className="num" style={{ width: 90 }}>{((Number(l.qty) || 0) * (Number(l.price) || 0)).toFixed(2)}</td>
            <td style={{ width: 90 }}><select id={`rcv-line-${i + 1}-job`} name={`rcv-line-${i + 1}-job`} value={l.job} aria-label={`Job line ${i + 1}`} onChange={e => setLine(i, { job: e.target.value })}><option value=""></option>{JOBS.map(j => <option key={j.id} value={j.id}>{j.id}</option>)}</select></td>
          </tr>)}</tbody>
        </table>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 180px 96px auto 96px', gap: 6, marginTop: 8, alignItems: 'center', justifyItems: 'end' }}>
          <span /><span>Other payments and credits:</span><span>{otherCredits.toFixed(2)}</span><span /><span>Invoice total</span><span>{total.toFixed(2)}</span>
          <span /><span>Amount paid at purchase:</span><input id="rcv-amount-paid" name="rcv-amount-paid" className="num" style={{ ...S.inp, width: 96, textAlign: 'right' }} type="number" min="0" step="0.01" value={paid} aria-label="Amount paid at purchase" onChange={e => setPaid(e.target.value)} /><span /><span>Net due</span><span>{netDue.toFixed(2)}</span>
        </div>
      </div>}
      <div style={S.foot}>
        Saving records this receipt without a journal entry, inventory movement or vendor balance change. Invoice No., addresses, terms, ship via, A/P account and jobs are display fields.
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <button className="btn primary sm" onClick={save}>Record receipt</button>
          {target && <button className="btn sm" onClick={() => onToBill(target)}>Enter bill for this PO</button>}
        </div>
      </div>
    </section>

    {listOpen && <div>
      <div className="rtoolbar"><FindBox find={find} onFind={setFind} /><span className="spacer" /><button className="btn" onClick={() => download('goods-receipts.csv', goodsReceiptListCsv(shown))}>Export CSV</button></div>
      <table className="grid"><thead><tr><th>Receipt</th><th>PO</th><th>Date</th><th>Received</th><th className="num">Amount</th></tr></thead><tbody>
        {shown.map(g => <tr key={g.id}><td>{g.id}</td><td>{g.po || '—'}</td><td>{fmtDate(g.date)}</td><td>{g.lines.map(l => `${l.item}×${l.qty}`).join(', ')}</td><td className="num">{docTotal(g.lines).toFixed(2)}</td><td><button className="btn sm" onClick={() => onDelete(g.id)} aria-label={`Delete ${g.id}`} title={`Delete receipt ${g.id} if its journal entry does not exist`}>Delete</button> <button className="btn sm" onClick={() => { setNewId(g.id); setIdErr(''); setRenaming(g.id); }} aria-label={`Change ${g.id} ID`} title={`Rename ${g.id}; journal entries follow`}>Change ID</button></td></tr>)}{!shown.length && <tr><td colSpan={5}>No receipts match. Record one above or clear the Find box.</td></tr>}
      </tbody></table>
    </div>}
    {renaming !== null && (
      <div className="overlay" role="dialog" aria-modal="true" aria-label="Change Receipt ID">
        <div className="dialog">
          <div className="dialog-title"><span>Change Receipt ID</span><button className="x" onClick={() => setRenaming(null)} aria-label="Close Change Receipt ID">✕</button></div>
          <p>Every journal entry that names {renaming} follows the new ID.</p>
          <div className="form">
            <label className="fld"><span>New Receipt ID</span><input id="rcv-rename-id" name="rcv-rename-id" value={newId} onChange={e => setNewId(e.target.value)} aria-label="New Receipt ID" /></label>
            {idErr && <p className="alert" role="alert">{idErr}</p>}
          </div>
          <div className="row-end">
            <button className="btn" onClick={() => setRenaming(null)}>Cancel</button>
            <button className="btn primary" onClick={() => {
              const err = onRename(renaming, newId);
              if (err) { setIdErr(err); return; }
              setRenaming(null);
            }}>OK</button>
          </div>
        </div>
      </div>
    )}
  </div>;
}

function VendorBillList({ bills, payments, onAdd }: { bills: VendorBill[]; payments: VendorPayment[]; onAdd: (b: VendorBill) => boolean }) {
  const [find, setFind] = useState(''); const [vendor, setVendor] = useState(VENDORS[0]?.id ?? ''); const [invoiceNo, setInvoiceNo] = useState('');
  const [date, setDate] = useState('2026-12-05'); const [terms, setTerms] = useState(() => storedTerms(VENDORS[0]?.id)); const [termsEdited, setTermsEdited] = useState(false);
  const [shipVia, setShipVia] = useState(''); const [discount, setDiscount] = useState('0');
  const [lines, setLines] = useState<LineDraft[]>([blankDocLine()]); const [errs, setErrs] = useState<string[]>([]);
  const [memoMsg, setMemoMsg] = useState(''); const [, setMemorized] = useMemorized();
  const remitTo = vendorRemitAddress(vendor);
  const shown = bills.filter(b => !find || `${b.id} ${b.vendor} ${b.invoiceNo}`.toLowerCase().includes(find.toLowerCase()));
  function pickVendor(id: string) {
    setVendor(id);
    if (!termsEdited) setTerms(storedTerms(id));
  }
  function save() {
    const parsed = docLinesOf(lines); const e = [...parsed.errs]; if (!invoiceNo.trim()) e.push('Vendor invoice number is required.');
    const id = nextDocNo('BILL', bills);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(date); if (why) e.push(why); }
    const total = docTotal(parsed.lines), disc = Number(discount || 0);
    if (!Number.isFinite(disc) || disc < 0) e.push('Discount must be zero or more.'); else if (disc - total > .004) e.push('Discount must not exceed the line total.');
    setErrs(e); if (e.length) return;
    const bill: BillRecord = { id, vendor, invoiceNo: invoiceNo.trim(), date, amount: roundMoney(Math.max(0, total - disc)), lines: parsed.lines, terms: terms.trim(), remitTo };
    if (!onAdd(bill)) return;
    setInvoiceNo(''); setLines([blankDocLine()]); setDiscount('0'); setTerms(storedTerms(vendor)); setTermsEdited(false); setErrs([]); setMemoMsg('');
  }
  function memorize() {
    const parsed = docLinesOf(lines); const e = [...parsed.errs]; if (e.length) { setErrs(e); return; }
    const name = window.prompt('Name this memorized bill', 'Monthly bill');
    if (!name?.trim()) return;
    setMemorized(ls => [...ls, { id: nextDocNo('MEM', ls), name: name.trim(), kind: 'bill', frequency: 'monthly', nextDate: advanceDate(date, 'monthly'), body: { vendor, invoiceNo: invoiceNo.trim(), discount: Number(discount) || 0, lines: parsed.lines } }]);
    setErrs([]); setMemoMsg(`Memorized “${name.trim()}” for ${advanceDate(date, 'monthly')}. Template only; nothing posted.`);
  }
  return <div>
    <div className="rtoolbar"><FindBox find={find} onFind={setFind} /><span className="spacer" /><button className="btn" onClick={() => download('vendor-bills.csv', billListCsv(shown, payments))}>Export CSV</button></div>
    {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
    <div className="entry-card"><h2 className="h2">Enter Bill / Purchase</h2><div className="form">
      <label className="fld"><span>Vendor ID</span><select id="bill-vendor" name="bill-vendor" value={vendor} onChange={e => pickVendor(e.target.value)}>{VENDORS.map(v => <option key={v.id} value={v.id}>{v.id} — {v.name}</option>)}</select></label>
      <label className="fld"><span>Remit to</span><input id="bill-remit-to" name="bill-remit-to" value={remitTo} readOnly title="Remit to comes from the vendor record; read-only here" /></label>
      <label className="fld"><span>Date</span><input id="bill-date" name="bill-date" type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label className="fld"><span>Vendor invoice number</span><input id="bill-invoice-no" name="bill-invoice-no" value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} placeholder="VINV-103" /></label>
      <label className="fld"><span>Terms</span><input id="bill-terms" name="bill-terms" value={terms} onChange={e => { setTerms(e.target.value); setTermsEdited(true); }} /></label><label className="fld"><span>Ship via</span><input id="bill-ship-via" name="bill-ship-via" value={shipVia} onChange={e => setShipVia(e.target.value)} /></label>
      <label className="fld"><span>Discount</span><input id="bill-discount" name="bill-discount" className="num" type="number" min="0" step="0.01" value={discount} onChange={e => setDiscount(e.target.value)} /></label>
    </div><LineEditor lines={lines} onChange={setLines} />
    <p className="muted">Line tax is not calculated. Shipping and discount are layout fields; the discount reduces the saved bill amount.</p>{memoMsg && <p className="ok" role="status">{memoMsg}</p>}<div className="row-end"><button className="btn" onClick={memorize} title="Save this form as a template; no document is created or posted">Memorize</button><button className="btn primary" onClick={save}>Save bill</button></div>
    </div>
    <table className="grid"><thead><tr><th>Bill</th><th>Vendor ID</th><th>Vendor invoice</th><th>Date</th><th>Due date</th><th>From PO</th><th className="num">Amount</th><th className="num">Balance</th></tr></thead><tbody>
      {shown.map(b => <tr key={b.id}><td>{b.id}</td><td>{b.vendor}</td><td>{b.invoiceNo}</td><td>{fmtDate(b.date)}</td><td>{fmtDate(addDays(b.date, 30))}</td><td>{b.po || '—'}</td><td className="num">{b.amount.toFixed(2)}</td><td className="num">{billBalance(b, payments).toFixed(2)}</td></tr>)}{!shown.length && <tr><td colSpan={8}>No bills match. Convert a PO or add one above.</td></tr>}
    </tbody></table>
  </div>;
}

function PayBillList({ payments, bills, onAdd }: { payments: VendorPayment[]; bills: VendorBill[]; onAdd: (p: VendorPayment) => PostResult }) {
  const [find, setFind] = useState(''); const [vendor, setVendor] = useState(VENDORS[0]?.id ?? ''); const [amounts, setAmounts] = useState<Record<string, string>>({}); const [date, setDate] = useState('2026-12-05'); const [discounts, setDiscounts] = useState<Record<string, string>>({}); const [errs, setErrs] = useState<string[]>([]);
  const open = bills.filter(b => b.vendor === vendor && billBalance(b, payments) > 0.004); const total = open.reduce((n, b) => n + (Number(amounts[b.id]) || 0) + (Number(discounts[b.id]) || 0), 0);
  function save() { const e: string[] = []; if (!open.length) e.push('No open bills for this vendor.'); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.'); else { const why = periodProblem(date); if (why) e.push(why); }
    open.forEach(b => { const due = billBalance(b, payments), a = Number(amounts[b.id] || 0), d = Number(discounts[b.id] || 0); if (!Number.isFinite(a) || a < 0 || !Number.isFinite(d) || d < 0) e.push(`Payment and discount for ${b.id} must be zero or more.`); else if (a + d - due > .004) e.push(`Payment plus discount exceeds ${due.toFixed(2)} due on ${b.id}.`); });
    if (total <= 0) e.push('Enter a payment or discount against at least one bill.'); setErrs(e); if (e.length) return;
    const applyId = nextDocNo('PAY', payments); const failures: string[] = [];
    open.forEach(b => { const a = Number(amounts[b.id] || 0), d = Number(discounts[b.id] || 0); if (a + d > 0) { const out = onAdd({ id: `${applyId}-${b.id}`, vendor, bill: b.id, date, amount: roundMoney(a + d), applyId }); if (!out.ok) failures.push(out.reason); } });
    // A refused payment keeps the amounts typed; accepted rows are already on the list.
    if (failures.length) { setErrs(failures); return; }
    setAmounts({}); setDiscounts({}); setErrs([]);
  }
  const shown = payments.filter(p => !find || `${p.id} ${p.vendor} ${p.bill}`.toLowerCase().includes(find.toLowerCase()));
  function payAll() { setAmounts(Object.fromEntries(open.map(b => [b.id, billBalance(b, payments).toFixed(2)]))); }
  return <div><div className="rtoolbar"><FindBox find={find} onFind={setFind} /><span className="spacer" /><button className="btn" onClick={() => download('vendor-payments.csv', paymentListCsv(shown))}>Export CSV</button></div>
    {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
    <div className="entry-card"><h2 className="h2">Select Bills for Payment</h2><div className="form"><label className="fld"><span>Vendor ID</span><select id="pay-vendor" name="pay-vendor" value={vendor} onChange={e => { setVendor(e.target.value); setAmounts({}); setDiscounts({}); }}>{VENDORS.map(v => <option key={v.id} value={v.id}>{v.id} — {v.name}</option>)}</select></label><label className="fld"><span>Payment date</span><input id="pay-date" name="pay-date" type="date" value={date} onChange={e => setDate(e.target.value)} /></label></div>
      {open.length ? <table className="grid"><thead><tr><th>Bill</th><th>Vendor invoice</th><th>Date</th><th>Due date</th><th className="num">Amount due</th><th className="num">Discount</th><th className="num">Pay</th></tr></thead><tbody>{open.map(b => <tr key={b.id}><td>{b.id}</td><td>{b.invoiceNo}</td><td>{fmtDate(b.date)}</td><td>{fmtDate(addDays(b.date, 30))}</td><td className="num">{billBalance(b, payments).toFixed(2)}</td><td><input id={`pay-discount-${b.id}`} name={`pay-discount-${b.id}`} className="num" type="number" min="0" step="0.01" max={billBalance(b, payments).toFixed(2)} value={discounts[b.id] ?? ''} onChange={e => setDiscounts(m => ({ ...m, [b.id]: e.target.value }))} aria-label={`Discount for ${b.id}`} /></td><td><input id={`pay-amount-${b.id}`} name={`pay-amount-${b.id}`} className="num" type="number" min="0" step="0.01" max={billBalance(b, payments).toFixed(2)} placeholder={billBalance(b, payments).toFixed(2)} value={amounts[b.id] ?? ''} onChange={e => setAmounts(m => ({ ...m, [b.id]: e.target.value }))} aria-label={`Payment for ${b.id}`} /></td></tr>)}</tbody></table> : <p className="muted">No open bills for this vendor.</p>}
      <p className="muted">Selected payments reduce balances in this session. A discount entered here is added to the recorded payment so the bill clears; cash and discount are not stored separately. Payments post to the general journal; no check is printed.</p><div className="row-end wrap"><strong>Total selected {total.toFixed(2)}</strong><span className="spacer" /><button className="btn sm" onClick={payAll}>Pay all open bills</button><button className="btn primary" onClick={save} disabled={!open.length}>Record payment</button></div></div>
    <table className="grid"><thead><tr><th>Payment</th><th>Vendor</th><th>Bill</th><th>Date</th><th className="num">Amount</th><th>Apply</th></tr></thead><tbody>{shown.map(p => <tr key={p.id}><td>{p.id}</td><td>{p.vendor}</td><td>{p.bill}</td><td>{fmtDate(p.date)}</td><td className="num">{p.amount.toFixed(2)}</td><td>{p.applyId || '—'}</td></tr>)}{!shown.length && <tr><td colSpan={6}>No payments match.</td></tr>}</tbody></table>
  </div>;
}

function ApplyPaymentPane({ bills, payments, onAdd }: { bills: VendorBill[]; payments: VendorPayment[]; onAdd: (p: VendorPayment) => PostResult }) {
  const [vendor, setVendor] = useState(VENDORS[0]?.id ?? ''); const [date, setDate] = useState('2026-12-05'); const [amounts, setAmounts] = useState<Record<string, string>>({}); const [errs, setErrs] = useState<string[]>([]); const [saved, setSaved] = useState('');
  const open = bills.filter(b => b.vendor === vendor && billBalance(b, payments) > .004); const total = open.reduce((n, b) => n + (Number(amounts[b.id]) || 0), 0);
  function applyAll() { setAmounts(Object.fromEntries(open.map(b => [b.id, billBalance(b, payments).toFixed(2)]))); }
  function save() { const e: string[] = []; if (!open.length) e.push('No open bills for this vendor in this session.'); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.'); else { const why = periodProblem(date); if (why) e.push(why); } let sum = 0;
    open.forEach(b => { const a = amounts[b.id] === undefined || amounts[b.id] === '' ? 0 : Number(amounts[b.id]), due = billBalance(b, payments); if (!Number.isFinite(a) || a < 0) e.push(`Amount for ${b.id} must be zero or more.`); else if (a - due > .004) e.push(`Over-apply on ${b.id}: ${due.toFixed(2)} is due.`); else sum += a; });
    if (sum <= 0) e.push('Enter an amount against at least one bill.'); setErrs(e); if (e.length) { setSaved(''); return; } const applyId = nextDocNo('PA', payments); const failures: string[] = [];
    open.forEach(b => { const a = Number(amounts[b.id] || 0); if (a > .004) { const out = onAdd({ id: `${applyId}-${b.id}`, vendor, bill: b.id, date, amount: roundMoney(a), applyId }); if (!out.ok) failures.push(out.reason); } });
    // A refused row keeps the amounts typed; accepted rows are already on the list.
    if (failures.length) { setErrs(failures); setSaved(''); return; }
    setAmounts({}); setErrs([]); setSaved(`Applied ${sum.toFixed(2)} as ${applyId}.`);
  }
  return <div>{errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}{saved && <p className="ok" role="status">{saved}</p>}
    <div className="entry-card"><h2 className="h2">Apply Payment to Invoices</h2><div className="form"><label className="fld"><span>Vendor ID</span><select id="apply-vendor" name="apply-vendor" value={vendor} onChange={e => { setVendor(e.target.value); setAmounts({}); }}>{VENDORS.map(v => <option key={v.id} value={v.id}>{v.id} — {v.name}</option>)}</select></label><label className="fld"><span>Payment date</span><input id="apply-date" name="apply-date" type="date" value={date} onChange={e => setDate(e.target.value)} /></label></div>
      {open.length ? <table className="grid"><thead><tr><th>Bill</th><th>Vendor invoice</th><th>Date</th><th>Due date</th><th className="num">Amount due</th><th className="num">Apply</th></tr></thead><tbody>{open.map(b => <tr key={b.id}><td>{b.id}</td><td>{b.invoiceNo}</td><td>{fmtDate(b.date)}</td><td>{fmtDate(addDays(b.date, 30))}</td><td className="num">{billBalance(b, payments).toFixed(2)}</td><td><input id={`apply-amount-${b.id}`} name={`apply-amount-${b.id}`} className="num" type="number" min="0" step="0.01" max={billBalance(b, payments).toFixed(2)} placeholder={billBalance(b, payments).toFixed(2)} value={amounts[b.id] ?? ''} onChange={e => setAmounts(m => ({ ...m, [b.id]: e.target.value }))} aria-label={`Apply amount for ${b.id}`} /></td></tr>)}</tbody></table> : <p className="muted">No open bills for {vendor}. Enter or convert a bill first.</p>}
      <div className="row-end wrap"><span aria-live="polite"><strong>Total {total.toFixed(2)}</strong> </span><span className="spacer" /><button className="btn sm" onClick={applyAll}>Apply to all open bills</button><button className="btn primary" onClick={save} disabled={!open.length}>Record applied payment</button></div>
    </div>
  </div>;
}

/* Vendor Credit Memo: the captured form. Vendor, remit-to, date, credit number,
   terms, return authorization and A/P account, then return lines with their GL
   account, the amount applied to an invoice and the net credit due. */
type VCreditDraft = { item: string; qty: string; desc: string; gl: string; price: string; job: string };
const blankVCredit = (): VCreditDraft => ({ item: '', qty: '1', desc: '', gl: '', price: '', job: '' });

function parseVCreditLines(drafts: VCreditDraft[]): { lines: DocLine[]; errs: string[] } {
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

function VendorCreditPane({ credits, bills, payments, entries, onOpenEntry, onAdd, onApply }: {
  credits: VendorCreditMemo[]; bills: VendorBill[]; payments: VendorPayment[]; entries: JEntry[];
  onOpenEntry?: (ref: string) => void;
  onAdd: (m: VendorCreditMemo, appliedTo?: string, applied?: number) => boolean;
  onApply: (memoId: string, billId: string) => void;
}) {
  const [find, setFind] = useState('');
  const [vendor, setVendor] = useState(VENDORS[0]?.id ?? '');
  const [date, setDate] = useState('2026-12-05');
  const [terms, setTerms] = useState(VENDOR_DETAILS[0]?.terms ?? 'Net 30');
  const [returnAuth, setReturnAuth] = useState('');
  const [reason, setReason] = useState('');
  const [ap, setAp] = useState(() => liveChart().find(a => a.type === 'Accounts Payable')?.id ?? '');
  const [mode, setMode] = useState<'invoice' | 'purchases'>('invoice');
  const [billId, setBillId] = useState('');
  const [lines, setLines] = useState<VCreditDraft[]>([blankVCredit()]);
  const [errs, setErrs] = useState<string[]>([]);
  const [apply, setApply] = useState<Record<string, string>>({});

  const vd = VENDOR_DETAILS.find(v => v.id === vendor);
  const vName = VENDORS.find(v => v.id === vendor)?.name ?? '';
  const total = docTotal(lines.map(l => ({ item: l.item, qty: Number(l.qty) || 0, price: Number(l.price) || 0 })));
  const openBills = bills.filter(b => b.vendor === vendor && billBalance(b, payments) > 0.004);
  const target = openBills.find(b => b.id === billId);
  const applied = mode === 'invoice' && target ? creditApplyAmount(total, billBalance(target, payments)) : 0;
  const netDue = total - applied;
  const newest = credits[credits.length - 1];
  const posted = newest ? documentEntryFor(entries, newest.id) : undefined;
  const shown = credits.filter(m => !find || `${m.id} ${m.vendor} ${m.reason ?? ''} ${m.appliedTo ?? ''}`.toLowerCase().includes(find.toLowerCase()));

  function pickVendor(id: string) {
    setVendor(id); setTerms(VENDOR_DETAILS.find(v => v.id === id)?.terms ?? 'Net 30'); setBillId('');
  }
  function setLine(i: number, patch: Partial<VCreditDraft>) {
    setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }
  function save() {
    const parsed = parseVCreditLines(lines);
    const e = [...parsed.errs];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    else { const why = periodProblem(date); if (why) e.push(why); }
    if (total - 0.004 <= 0) e.push('Credit total must be more than zero.');
    setErrs(e);
    if (e.length) return;
    const id = nextDocNo('VCM', credits);
    const memo: VendorCreditMemo = {
      id, vendor, date, creditNo: id, reason: reason.trim() || undefined,
      lines: parsed.lines, appliedTo: applied > 0 && target ? target.id : undefined,
    };
    if (!onAdd(memo, memo.appliedTo, applied)) return;
    setLines([blankVCredit()]); setReason(''); setReturnAuth(''); setErrs([]);
  }
  function applyNow(memo: VendorCreditMemo) {
    const id = apply[memo.id];
    if (!id) { setErrs([`Choose a bill for vendor credit ${memo.id}.`]); return; }
    onApply(memo.id, id);
    setApply(a => ({ ...a, [memo.id]: '' })); setErrs([]);
  }

  return (
    <div>
      <div className="rtoolbar">
        <FindBox find={find} onFind={setFind} />
        <span className="spacer" />
        <button className="btn" onClick={() => download('vendor-credit-memos.csv', vendorCreditMemoListCsv(shown, bills))}>Export CSV</button>
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <div className="entry-card">
        <h2 className="h2">Vendor Credit Memo</h2>
        <div className="form">
          <label className="fld"><span>Vendor ID</span>
            <select id="vc-vendor" name="vc-vendor" value={vendor} onChange={e => pickVendor(e.target.value)}>
              {VENDORS.map(v => <option key={v.id} value={v.id}>{v.id} — {v.name}</option>)}
            </select>
          </label>
          <label className="fld"><span>Remit to</span><input id="vc-remit-to" name="vc-remit-to" value={`${vName}${vd?.address ? `, ${vd.address}` : ''}`} readOnly title="Remit to comes from the vendor record; read-only here" /></label>
          <label className="fld"><span>Date</span><input id="vc-date" name="vc-date" type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} /></label>
          <label className="fld"><span>Credit No.</span><input id="vc-credit-no" name="vc-credit-no" value={nextDocNo('VCM', credits)} readOnly /></label>
          <label className="fld"><span>Terms</span>
            <select id="vc-terms" name="vc-terms" value={terms} onChange={e => setTerms(e.target.value)}>{['Net 30', 'Net 15', '2% 10 Net 30', 'Due on receipt'].map(t => <option key={t}>{t}</option>)}</select>
          </label>
          <label className="fld"><span>Return authorization</span><input id="vc-return-auth" name="vc-return-auth" value={returnAuth} onChange={e => setReturnAuth(e.target.value)} /></label>
          <label className="fld"><span>A/P account</span><input id="vc-ap-account" name="vc-ap-account" value={ap} onChange={e => setAp(e.target.value)} placeholder="Account ID" title="Shown for parity; the post uses the chart's accounts payable account" /></label>
          <label className="fld"><span>Reason</span><input id="vc-reason" name="vc-reason" value={reason} placeholder="Reason for the credit (optional)" onChange={e => setReason(e.target.value)} /></label>
        </div>
        <table className="grid">
          <thead><tr><th scope="col" className="num">Quantity</th><th scope="col">Item</th><th scope="col">Description</th><th scope="col">GL Account</th><th scope="col" className="num">Unit Price</th><th scope="col" className="num">Amount</th><th scope="col">Job</th><th scope="col"><span className="vh">Remove</span></th></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td><input id={`vc-line-${i + 1}-qty`} name={`vc-line-${i + 1}-qty`} className="num" type="number" min="0" step="1" value={l.qty} onChange={e => setLine(i, { qty: e.target.value })} aria-label={`Vendor credit line ${i + 1} quantity`} /></td>
                <td><select id={`vc-line-${i + 1}-item`} name={`vc-line-${i + 1}-item`} value={l.item} onChange={e => { const it = ITEMS.find(x => x.id === e.target.value); setLine(i, { item: e.target.value, desc: it?.desc ?? l.desc, price: it ? String(it.cost || it.price) : l.price }); }} aria-label={`Vendor credit line ${i + 1} item`}>
                  <option value=""></option>
                  {ITEMS.filter(x => !x.inactive).map(x => <option key={x.id} value={x.id}>{x.id}</option>)}
                </select></td>
                <td><input id={`vc-line-${i + 1}-description`} name={`vc-line-${i + 1}-description`} value={l.desc} onChange={e => setLine(i, { desc: e.target.value })} aria-label={`Vendor credit line ${i + 1} description`} /></td>
                <td><select id={`vc-line-${i + 1}-gl-account`} name={`vc-line-${i + 1}-gl-account`} value={l.gl} onChange={e => setLine(i, { gl: e.target.value })} aria-label={`Vendor credit line ${i + 1} GL account`}><option value=""></option>{liveChart().map(a => <option key={a.id} value={a.id}>{a.id}</option>)}</select></td>
                <td><input id={`vc-line-${i + 1}-unit-price`} name={`vc-line-${i + 1}-unit-price`} className="num" type="number" min="0" step="0.01" value={l.price} onChange={e => setLine(i, { price: e.target.value })} aria-label={`Vendor credit line ${i + 1} unit price`} /></td>
                <td className="num">{((Number(l.qty) || 0) * (Number(l.price) || 0)).toFixed(2)}</td>
                <td><select id={`vc-line-${i + 1}-job`} name={`vc-line-${i + 1}-job`} value={l.job} onChange={e => setLine(i, { job: e.target.value })} aria-label={`Vendor credit line ${i + 1} job`}><option value=""></option>{JOBS.map(j => <option key={j.id} value={j.id}>{j.id}</option>)}</select></td>
                <td><button className="btn sm" onClick={() => setLines(ls => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blankVCredit()]))} aria-label={`Remove vendor credit line ${i + 1}`}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row-end wrap">
          <button className="btn sm" onClick={() => setLines(ls => [...ls, blankVCredit()])}>Add line</button>
          <span className="spacer" />
          <span aria-live="polite"><strong>Total {total.toFixed(2)}</strong></span>
        </div>
        <div className="strip" style={{ display: 'grid', gap: 6, padding: 8 }}>
          <div role="radiogroup" aria-label="Apply vendor credit to" style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>Apply to Invoice: {applied.toFixed(2)}</span>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" name="vendor-credit-apply" checked={mode === 'invoice'} onChange={() => setMode('invoice')} /> Apply to Invoice
            </label>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" name="vendor-credit-apply" checked={mode === 'purchases'} onChange={() => { setMode('purchases'); setBillId(''); }} /> Apply to Purchases
            </label>
            {mode === 'invoice' && (
              <label className="fld"><span>Bill</span>
                <select id="vc-bill" name="vc-bill" value={billId} onChange={e => setBillId(e.target.value)} aria-label="Bill to apply the vendor credit to">
                  <option value="">— none —</option>
                  {openBills.map(b => <option key={b.id} value={b.id}>{b.id} — open {billBalance(b, payments).toFixed(2)}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="row-end wrap">
            <span>Other applied payments <strong>0.00</strong></span>
            <span className="spacer" />
            <span>Credit applied to invoice <strong>{applied.toFixed(2)}</strong></span>
            <span style={{ marginLeft: 18 }}>Credit total <strong>{total.toFixed(2)}</strong></span>
            <span style={{ marginLeft: 18 }}>Net credit due <strong>{netDue.toFixed(2)}</strong></span>
          </div>
        </div>
        <div className="row-end">
          <button className="btn" disabled={!posted} onClick={() => newest && onOpenEntry?.(newest.id)} title={posted ? `Journal: show the posted entry for vendor credit ${newest?.id}` : 'This document has no journal entry'}>Journal</button>
          <button className="btn primary" onClick={save}>Save vendor credit</button>
        </div>
        <p className="muted">Save debits A/P and credits the chart's expense account. Apply to Invoice caps at the bill's open balance; excess stays unapplied. The A/P and line GL account fields are display fields: the post resolves accounts from the chart.</p>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Credit No.</th><th scope="col">Vendor</th><th scope="col">Date</th><th scope="col" className="num">Total</th><th scope="col" className="num">Applied</th><th scope="col" className="num">Unapplied</th><th scope="col">Applied to</th><th scope="col">Apply</th></tr></thead>
        <tbody>
          {shown.map(m => {
            const to = bills.find(b => b.id === m.appliedTo);
            const done = creditMemoApplied(m, to);
            return (
              <tr key={m.id}>
                <td>{m.id}</td><td>{m.vendor}</td><td>{fmtDate(m.date)}</td>
                <td className="num">{vendorCreditMemoTotal(m).toFixed(2)}</td>
                <td className="num">{done.toFixed(2)}</td>
                <td className="num">{(vendorCreditMemoTotal(m) - done).toFixed(2)}</td>
                <td>{m.appliedTo || '—'}</td>
                <td>{m.appliedTo ? <span className="muted">Applied</span> : (
                  <span className="row-end">
                    <select id={`vc-apply-${m.id}`} name={`vc-apply-${m.id}`} value={apply[m.id] ?? ''} onChange={e => setApply(a => ({ ...a, [m.id]: e.target.value }))} aria-label={`Bill for vendor credit ${m.id}`}>
                      <option value="">— bill —</option>
                      {bills.filter(b => b.vendor === m.vendor && billBalance(b, payments) > 0.004).map(b => <option key={b.id} value={b.id}>{b.id}</option>)}
                    </select>
                    <button className="btn sm" onClick={() => applyNow(m)}>Apply</button>
                  </span>
                )}</td>
              </tr>
            );
          })}
          {shown.length === 0 && <tr><td colSpan={8}>No vendor credit memos match. Save one above or clear the Find box.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
