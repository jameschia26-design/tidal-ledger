/* Inventory & Services: item list, then the captured Maintain Inventory Items window.
   Look, feel, placement and navigation only (capture p-14-maintain-item). Saved companies
   keep their items, stock adjustments, assembly builds and serials in the company file. */

import { useEffect, useState } from 'react';
import {
  EMPLOYEES, ITEM_CLASSES, ITEMS, VENDORS, bomProblem, deleteRecord, inventoryRecords, itemDeleteProblem, liveChart, renameReferences,
  adjustmentCsv, buildCsv, download, fmtDate, itemCsv, serialCsv, setInventoryRecords, setItemRecords,
} from '../demo';
import type { AssemblyBuild, BillComponent, Item, SerialEntry, StockAdjustment } from '../demo';
import { FindBox } from '../ui/common';
import { roundMoney } from '../money';
import { missingAccountNote, usableAccount, useCompanyDefaults } from '../defaults';
import { isPersisting } from '../session';
import { openHelp } from '../ui/help';
import { WIN } from '../ui/win-theme';

/* ---------- captured chrome (inline: this file owns no stylesheet) ---------- */

const S: Record<string, React.CSSProperties> = {
  ...WIN,
  head: { display: 'grid', gridTemplateColumns: '110px 190px auto 1fr', columnGap: 8, rowGap: 8, alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--line)', background: 'var(--surface-quiet)' },
  panel: { border: '1px solid var(--line)', borderRadius: 10, background: 'var(--surface-quiet)', padding: '14px 16px', minHeight: 300 },
  lk: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 24, height: 28, border: '1px solid var(--line-strong)', borderRadius: 6, background: 'var(--surface-quiet)', fontSize: 11, lineHeight: 1 },
  chk: { display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5 },
  hdr: { padding: '12px 16px', borderBottom: '1px solid var(--line)', background: 'var(--surface-quiet)' },
  grp: { display: 'inline-block', border: '1px solid var(--line-strong)', borderRadius: 7, background: 'var(--surface)', padding: '3px 14px 3px 8px', fontSize: 12 },
  arrow: WIN.btn20,
  rb: { gridColumn: '1 / -1', borderTop: '1px solid var(--line)', margin: '4px 0' },
};

function TBtn({ icon, label, onClick, disabled, caret, title }: {
  icon?: string; label: string; onClick?: () => void; disabled?: boolean; caret?: boolean; title?: string;
}) {
  return (
    <button type="button" style={{ ...S.tbtn, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }} onClick={onClick} disabled={disabled}
      title={title ?? (onClick ? label : `${label}: Not available yet.`)}>
      {icon && <span style={S.tglyph} aria-hidden="true">{icon}</span>}
      <span>{label}{caret ? ' ▾' : ''}</span>
    </button>
  );
}

function Win({ title, bar, foot, children }: {
  title: string; bar: React.ReactNode; foot?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section style={S.win} aria-label={title}>
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>{title}</span>
        <span style={{ flex: 1 }} />
        <button data-window="min" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" style={S.tbBtn} aria-label="Maximize" >▢</button>
        <button data-window="close" style={S.tbBtn} aria-label="Close" >✕</button>
      </div>
      <div style={S.menu} aria-hidden="true">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m}>{m}</span>)}
      </div>
      <div style={S.bar} role="toolbar" aria-label={`${title} toolbar`}>{bar}</div>
      {children}
      {foot && <div style={S.foot}>{foot}</div>}
    </section>
  );
}

/* ---------- module task tabs ---------- */

export function ItemWorkspace({ initialTab }: { initialTab?: string } = {}) {
  const [companyDefaults] = useCompanyDefaults();
  const [tab, setTab] = useState(initialTab ?? 'Item List');
  const [items, setItems] = useState<Item[]>(ITEMS);
  // Keep the company document array in step with the screen so a save carries new rows.
  // Keep the company document array in step with the screen so a save carries new rows.
  useEffect(() => { setItemRecords(items); }, [items]);
  const [adjustments, setAdjustments] = useState<StockAdjustment[]>(() => inventoryRecords<StockAdjustment>('inventory.adjustments'));
  const [builds, setBuilds] = useState<AssemblyBuild[]>(() => inventoryRecords<AssemblyBuild>('inventory.builds'));
  const [serials, setSerials] = useState<SerialEntry[]>(() => inventoryRecords<SerialEntry>('inventory.serials'));
  const [sel, setSel] = useState(ITEMS[0]?.id ?? '');
  const [find, setFind] = useState('');
  const [draft, setDraft] = useState(false);
  const shown = items.filter(i => !find || `${i.id} ${i.desc} ${i.cls}`.toLowerCase().includes(find.toLowerCase()));
  const item = items.find(i => i.id === sel) ?? items[0];
  const idx = item ? items.findIndex(i => i.id === item.id) : -1;
  function addAdjustment(a: StockAdjustment) {
    // The item's on-hand is the ledger of effect; the adjustment list is its audit row.
    const posted = postStockAdjustment(adjustments, items, a);
    setAdjustments(posted.adjustments);
    setInventoryRecords('inventory.adjustments', posted.adjustments);
    setItems(posted.items);
  }
  function addBuild(b: AssemblyBuild): string {
    const posted = postAssemblyBuild(builds, items, b);
    if (posted.reason) return posted.reason;
    setBuilds(posted.builds);
    setInventoryRecords('inventory.builds', posted.builds);
    setItems(posted.items);
    return '';
  }
  function addSerial(s: SerialEntry) {
    const next = [...serials, s];
    setSerials(next);
    setInventoryRecords('inventory.serials', next);
  }
  function save(patch: Item, isNew: boolean, previousId?: string) {
    // Change ID renames the record in place; without the previous id the row would vanish.
    const prior = previousId ?? patch.id;
    setItems(ls => (isNew ? [...ls, patch] : ls.map(i => (i.id === prior ? patch : i))));
    setSel(patch.id); setDraft(false);
  }
  /** Refuses a blank, duplicate or used-elsewhere ID. Returns a reason, or '' when renamed. */
  function renameItem(from: string, to: string): string {
    if (to !== from && items.some(i => i.id.toUpperCase() === to.toUpperCase())) return `That Item ID already exists (IDs are not case-sensitive). Nothing changed.`;
    renameReferences('item', from, to);
    setItems(ls => ls.map(i => {
      const row = i.id === from ? { ...i, id: to } : i;
      return row.components ? { ...row, components: row.components.map(c => (c.item === from ? { ...c, item: to } : c)) } : row;
    }));
    setBuilds(bs => bs.map(b => (b.assembly === from ? { ...b, assembly: to } : b)));
    setSel(to);
    return '';
  }
  function deleteItem(id: string): string {
    const why = itemDeleteProblem(id);
    if (why) return why;
    deleteRecord('item', id);
    setItems(ls => ls.filter(i => i.id !== id));
    setSel(items.find(i => i.id !== id)?.id ?? '');
    setDraft(false);
    return '';
  }
  return (
    <div>
      <div className="page-heading"><div className="eyebrow">Inventory &amp; Services</div><h1>Item List</h1><p>Items, stock adjustments, assembly builds and serial numbers.</p></div>
      <div className="tabs" role="tablist" aria-label="Inventory views">
        {['Item List', 'Adjustments', 'Build Assemblies', 'Serial Numbers'].map(t => <button key={t} role="tab" aria-selected={t === tab} className={t === tab ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === 'Item List' && (
        <div>
          <div className="rtoolbar">
            <FindBox find={find} onFind={setFind} />
            <span className="spacer" />
            <button className="btn" onClick={() => download('item-list.csv', itemCsv(shown))}>Export CSV</button>
            <button className="btn" onClick={() => setDraft(true)}>New Item</button>
          </div>
          <table className="grid">
            <thead><tr><th scope="col">Item ID</th><th scope="col">Description</th><th scope="col">Class</th><th scope="col" className="num">On Hand</th><th scope="col" className="num">Price</th><th scope="col" className="num">Cost</th><th scope="col">Status</th><th scope="col"><span className="vh">Actions</span></th></tr></thead>
            <tbody>
              {shown.map(i => <tr key={i.id} className={i.id === sel && !draft ? 'group-row' : undefined} onDoubleClick={() => { setSel(i.id); setDraft(false); }}><td>{i.id}</td><td>{i.desc}</td><td>{i.cls}</td><td className="num">{i.onHand}</td><td className="num">{i.price.toFixed(2)}</td><td className="num">{i.cost.toFixed(2)}</td><td>{i.inactive ? 'Inactive' : 'Active'}</td><td><button className="btn sm" onClick={() => { setSel(i.id); setDraft(false); }}>Open</button></td></tr>)}
              {shown.length === 0 && <tr><td colSpan={8}>No inventory items match. Clear the Find box or add a new item.</td></tr>}
            </tbody>
          </table>
          {(draft || item) ? <ItemMaintain key={draft ? 'new' : item!.id} item={draft ? { id: '', desc: '', cls: companyDefaults.items.defaultClass || 'Stock', price: 0, cost: 0, onHand: 0, reorder: 0, inactive: false } : item!}
            defaults={companyDefaults}
            isNew={draft} existingIds={items.map(i => i.id)} items={items} onSave={save} onRename={renameItem} onDelete={deleteItem}
            onNew={() => setDraft(true)}
            onPrev={idx > 0 ? () => { setSel(items[idx - 1].id); setDraft(false); } : undefined}
            onNext={idx >= 0 && idx < items.length - 1 ? () => { setSel(items[idx + 1].id); setDraft(false); } : undefined} /> : <p className="muted">No inventory items in this company yet. Use New Item to add the first one.</p>}
        </div>
      )}
      {tab === 'Adjustments' && <AdjustmentPane adjustments={adjustments} onAdd={addAdjustment} items={items} />}
      {tab === 'Build Assemblies' && <BuildPane builds={builds} onAdd={addBuild} items={items} />}
      {tab === 'Serial Numbers' && <SerialPane serials={serials} onAdd={addSerial} />}
    </div>
  );
}

const SESSION_ONLY = 'Kept on this form only; not saved with the company';

/** One adjustment changes the item's on-hand and leaves an audit row beside it. */
export function postStockAdjustment(adjustments: StockAdjustment[], items: Item[], entry: StockAdjustment): {
  adjustments: StockAdjustment[]; items: Item[];
} {
  return {
    adjustments: [...adjustments, entry],
    items: items.map(i => (i.id === entry.item ? { ...i, onHand: i.onHand + entry.change } : i)),
  };
}

/** The next unused build number, so a reload or a gap cannot reuse an ID. */
export function nextBuildId(builds: AssemblyBuild[]): string {
  const n = builds.reduce((max, b) => {
    const m = /^BLD-(\d+)$/.exec(b.id);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  return `BLD-${String(n + 1).padStart(3, '0')}`;
}

const roundQty = (n: number) => Math.round(n * 10000) / 10000;

/** One path for build and unbuild: refuse with a plain reason and change nothing,
 *  or move every component and the assembly on hand in one item list plus one build
 *  row. The row's ID is the idempotency key, so the same build is never recorded
 *  twice; a reload reads the stored quantities instead of replaying builds. */
export function postAssemblyBuild(builds: AssemblyBuild[], items: Item[], entry: AssemblyBuild): {
  builds: AssemblyBuild[]; items: Item[]; reason?: string;
} {
  const same = { builds, items };
  const action = entry.action ?? 'build';
  const unit = items.find(i => i.id === entry.assembly);
  if (!unit) return { ...same, reason: 'Pick an assembly.' };
  if (unit.cls !== 'Assembly') return { ...same, reason: `${unit.id} is not an Assembly item.` };
  const comps = unit.components ?? [];
  if (!comps.length) return { ...same, reason: `${unit.id} has no bill of materials. Add one on its Bill of Materials tab first.` };
  if (!Number.isInteger(entry.qty) || entry.qty <= 0) return { ...same, reason: 'Quantity must be a whole number above zero.' };
  if (builds.some(b => b.id === entry.id)) return { ...same, reason: `Build ${entry.id} is already recorded.` };
  if (action === 'unbuild') {
    if (unit.onHand < entry.qty) return { ...same, reason: `Cannot unbuild ${entry.qty} × ${unit.id}: only ${roundQty(unit.onHand)} on hand.` };
  } else {
    for (const c of comps) {
      const ci = items.find(i => i.id === c.item);
      const need = roundQty(c.qty * entry.qty);
      if (!ci) return { ...same, reason: `Cannot build ${entry.qty} × ${unit.id}: component ${c.item} is not in this company.` };
      if (ci.onHand < need) return { ...same, reason: `Cannot build ${entry.qty} × ${unit.id}: ${c.item} has ${roundQty(ci.onHand)} on hand, ${need} required.` };
    }
  }
  const sign = action === 'build' ? 1 : -1;
  const delta = new Map<string, number>();
  for (const c of comps) delta.set(c.item, (delta.get(c.item) ?? 0) - sign * roundQty(c.qty * entry.qty));
  delta.set(unit.id, (delta.get(unit.id) ?? 0) + sign * entry.qty);
  return {
    builds: [...builds, { ...entry, action }],
    items: items.map(i => (delta.has(i.id) ? { ...i, onHand: roundQty(i.onHand + (delta.get(i.id) ?? 0)) } : i)),
  };
}

function AdjustmentPane({ adjustments, onAdd, items = ITEMS }: {
  adjustments: StockAdjustment[]; onAdd: (a: StockAdjustment) => void; items?: Item[];
}) {
  const [date, setDate] = useState('2026-12-05');
  const [item, setItem] = useState(items[0]?.id ?? '');
  const [change, setChange] = useState('');
  const [ref, setRef] = useState('');
  const [reason, setReason] = useState('');
  const [errs, setErrs] = useState<string[]>([]);
  const idx = items.findIndex(i => i.id === item);
  const cur = items[idx] ?? items[0];
  const onHand = cur?.onHand ?? 0;
  const newQty = onHand + (Number(change) || 0);
  function reset() { setChange(''); setRef(''); setReason(''); setErrs([]); }
  function step(d: number) { const t = items[idx + d]; if (t) setItem(t.id); }
  function save() {
    const e: string[] = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    if (!items.some(i => i.id === item)) e.push('Pick an item.');
    const c = Number(change);
    if (!Number.isInteger(c) || c === 0) e.push('Quantity adjustment must be a nonzero whole number (negative counts down).');
    const r = ref.trim() || `ADJ-${String(adjustments.length + 1).padStart(3, '0')}`;
    if (adjustments.some(a => a.id === r)) e.push('That reference is already used in this company.');
    setErrs(e);
    if (e.length) return;
    onAdd({ id: r, date, item, change: c, reason: reason.trim() });
    reset();
  }
  return (
    <div>
      <div className="rtoolbar">
        <span className="muted">{adjustments.length === 0 ? 'No adjustments in this company yet.' : `${adjustments.length} adjustment${adjustments.length === 1 ? '' : 's'} saved with this company.`} The on-hand quantity already includes every recorded adjustment.</span>
        <span className="spacer" />
        {adjustments.length > 0 && <button className="btn" onClick={() => download('stock-adjustments.csv', adjustmentCsv(adjustments))}>Export CSV</button>}
      </div>
      <Win title="Inventory Adjustments" bar={<>
        <TBtn icon="✕" label="Close" onClick={reset} title="Clear the adjustment form (nothing is recorded until Save)" />
        <TBtn icon="✚" label="New" onClick={reset} title="Start a blank adjustment" />
        <TBtn icon="☰" label="List" disabled title="Adjustment list window is not available yet; recorded adjustments are listed below" />
        <TBtn icon="▣" label="Save" onClick={save} title="Record this adjustment with the company (validates item, date, quantity, reference)" />
        <TBtn icon="✗" label="Delete" disabled title="Recorded adjustments cannot be deleted; they stay with the company" />
        <TBtn icon="⇄" label="Serial No" disabled title="Serial tracking for adjustments is not available yet." />
        <TBtn icon="?" label="Help" onClick={() => openHelp('inventory-adjustments')} title="Help: how this window works" />
      </>}
        foot="Saved with the company. No costing or G/L posting.">
        <div style={S.hdr}>
          <div style={{ display: 'grid', gridTemplateColumns: '108px 190px 110px 1fr', columnGap: 6, rowGap: 5, alignItems: 'center' }}>
            <L>Item ID:</L>
            <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
              <select id="inv-adjust-item" name="item" style={{ ...S.inp, width: 150 }} value={item} onChange={e => setItem(e.target.value)} aria-label="Item ID" title="Item lookup: pick the item to adjust">
                {items.map(i => <option key={i.id} value={i.id}>{i.id}</option>)}
              </select>
              <button type="button" style={S.arrow} onClick={() => step(-1)} disabled={idx <= 0} aria-label="Previous item" title={idx <= 0 ? 'Start of the item list' : 'Previous item in the list'}>◄</button>
              <button type="button" style={S.arrow} onClick={() => step(1)} disabled={idx < 0 || idx >= items.length - 1} aria-label="Next item" title={idx < 0 || idx >= items.length - 1 ? 'End of the item list' : 'Next item in the list'}>►</button>
            </div>
            <L>Reference:</L>
            <div><input id="inv-adjust-reference" name="reference" style={{ ...S.inp, width: 150 }} value={ref} onChange={e => setRef(e.target.value)} placeholder="Optional; defaults to ADJ-001" maxLength={20} aria-label="Reference" /></div>

            <L>Name:</L>
            <div><input id="inv-adjust-item-name" name="itemName" style={{ ...S.ro, width: 150 }} readOnly value={cur?.desc ?? ''} aria-label="Item name" title="From the selected item; edit it in Maintain Inventory Items" /></div>
            <L>Date:</L>
            <div style={{ display: 'flex', gap: 3 }}>
              <input id="inv-adjust-date" name="date" style={{ ...S.inp, width: 118 }} type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} aria-label="Date" />
            </div>

            <L>Job:</L>
            <div style={{ display: 'flex', gap: 3 }}>
              <input id="inv-adjust-job" name="job" style={{ ...S.ro, width: 150 }} readOnly value="" aria-label="Job" title={`Job: ${SESSION_ONLY}`} />
            </div>
            <span /><span />

            <L>GL Source acct:</L>
            <div style={{ display: 'flex', gap: 3 }}>
              <input id="inv-adjust-gl-source" name="glSource" style={{ ...S.ro, width: 150 }} readOnly value="" aria-label="GL source account" title={`GL source account: ${SESSION_ONLY}`} />
            </div>
            <span style={{ gridColumn: '3 / -1', ...S.hint }}>(Account from which adjustment is taken)</span>

            <L>Unit cost:</L>
            <div><input id="inv-adjust-unit-cost" name="unitCost" style={{ ...S.ro, width: 150, textAlign: 'right' }} readOnly value={(cur?.cost ?? 0).toFixed(2)} aria-label="Unit cost" title="Last unit cost of the item; adjustments here are not costed" /></div>
            <span /><span />

            <L>Quantity on-hand:</L>
            <div><input id="inv-adjust-qty-on-hand" name="qtyOnHand" style={{ ...S.ro, width: 150, textAlign: 'right' }} readOnly value={onHand.toFixed(2)} aria-label="Quantity on-hand" title="On hand includes every recorded adjustment for this item" /></div>
            <L>Adjust quantity by:</L>
            <div><input id="inv-adjust-qty-change" name="change" style={{ ...S.inp, width: 150, textAlign: 'right' }} type="number" step="1" value={change} onChange={e => setChange(e.target.value)} placeholder="-2" aria-label="Adjust quantity by" /></div>

            <L>New quantity:</L>
            <div><input id="inv-adjust-new-qty" name="newQty" style={{ ...S.ro, width: 150, textAlign: 'right' }} readOnly value={newQty.toFixed(2)} aria-label="New quantity" title="Quantity on-hand + the adjustment typed above" /></div>
            <L>Reason to adjust:</L>
            <div><input id="inv-adjust-reason" name="reason" style={{ ...S.inp, width: 150 }} value={reason} onChange={e => setReason(e.target.value)} placeholder="Count correction" maxLength={30} aria-label="Reason to adjust" /></div>
          </div>
        </div>
        <div style={S.body}>
          {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
          <p className="muted">Adjustments are saved with the company. No costing or G/L posting.</p>
        </div>
      </Win>
      <table className="grid">
        <thead><tr><th scope="col">Reference</th><th scope="col">Date</th><th scope="col">Item ID</th><th scope="col" className="num">Quantity</th><th scope="col">Reason</th></tr></thead>
        <tbody>
          {adjustments.map(a => <tr key={a.id}><td>{a.id}</td><td>{fmtDate(a.date)}</td><td>{a.item}</td><td className="num">{a.change}</td><td>{a.reason}</td></tr>)}
          {adjustments.length === 0 && <tr><td colSpan={5}>No adjustments in this company yet. Record one above.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function BuildPane({ builds, onAdd, items = ITEMS }: {
  builds: AssemblyBuild[]; onAdd: (b: AssemblyBuild) => string; items?: Item[];
}) {
  const assemblies = items.filter(i => i.cls === 'Assembly' && (i.components?.length ?? 0) > 0);
  const keys = assemblies.map(i => i.id);
  const [date, setDate] = useState('2026-12-05');
  const [assembly, setAssembly] = useState(keys[0] ?? '');
  const [action, setAction] = useState<'build' | 'unbuild'>('build');
  const [qty, setQty] = useState('1');
  const [supervisor, setSupervisor] = useState('');
  const [reason, setReason] = useState('');
  const [errs, setErrs] = useState<string[]>([]);
  const unit = items.find(i => i.id === assembly);
  const comps = unit?.components ?? [];
  const onHand = unit?.onHand ?? 0;
  const need = Number(qty) || 0;
  const idx = keys.indexOf(assembly);
  function reset() { setQty('1'); setSupervisor(''); setReason(''); setErrs([]); }
  function step(d: number) { const t = keys[idx + d]; if (t) setAssembly(t); }
  function save() {
    const e: string[] = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push('Date must be YYYY-MM-DD.');
    if (!keys.includes(assembly)) e.push('Pick an assembly with a bill of materials.');
    const q = Number(qty);
    if (!Number.isInteger(q) || q <= 0) e.push('Quantity must be a whole number above zero.');
    setErrs(e);
    if (e.length) return;
    const why = onAdd({ id: nextBuildId(builds), date, assembly, qty: q, action });
    if (why) { setErrs([why]); return; }
    reset();
  }
  const roNum = { ...S.ro, width: 104, textAlign: 'right' as const, color: '#1c2733' };
  return (
    <div>
      <div className="rtoolbar">
        <span className="muted">{builds.length === 0 ? 'No builds in this company yet.' : `${builds.length} build${builds.length === 1 ? '' : 's'} saved with this company.`}</span>
        <span className="spacer" />
        {builds.length > 0 && <button className="btn" onClick={() => download('assembly-builds.csv', buildCsv(builds))}>Export CSV</button>}
      </div>
      <Win title="Build/Unbuild Assemblies" bar={<>
        <TBtn icon="✕" label="Close" onClick={reset} title="Clear the build form (nothing is recorded until Save)" />
        <TBtn icon="✚" label="New" onClick={reset} title="Start a blank build" />
        <TBtn icon="▤" label="Open" disabled title="Opening a build is not available yet; builds are listed below" />
        <TBtn icon="▣" label="Save" onClick={save} title="Record this build with the company (validates assembly, date and quantity)" />
        <TBtn icon="✗" label="Delete" disabled title="Recorded builds cannot be deleted; they stay with the company" />
        <TBtn icon="⇄" label="Serial No" disabled title={`Serial numbers: ${SESSION_ONLY}`} />
        <TBtn icon="▤" label="Reports" caret disabled title="Assembly reports are not available yet." />
        <TBtn icon="?" label="Help" onClick={() => openHelp('assemblies')} title="Help: how this window works" />
      </>}
        foot="Saved with the company. A build relieves each component and adds the assembly; a quantity-only movement, no costing or G/L posting.">
        <div style={S.hdr}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <strong style={{ fontSize: 14 }}>Build/Unbuild Assembly</strong>
              <button type="button" style={S.arrow} onClick={() => step(-1)} disabled={idx <= 0} aria-label="Previous assembly" title={idx <= 0 ? 'Start of the assembly list' : 'Previous assembly in the list'}>◄</button>
              <button type="button" style={S.arrow} onClick={() => step(1)} disabled={idx < 0 || idx >= keys.length - 1} aria-label="Next assembly" title={idx < 0 || idx >= keys.length - 1 ? 'End of the assembly list' : 'Next assembly in the list'}>►</button>
            </div>
            <span style={S.hint}>Quantity figures use base on hand; stock adjustments are not applied.</span>
          </div>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginTop: 6 }}>
            <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '78px 1fr', columnGap: 6, rowGap: 5, alignItems: 'center', flex: '1 1 320px' }}>
              <L>Item ID:</L>
              <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
                <select id="inv-build-item" name="assembly" style={{ ...S.inp, width: 132 }} value={assembly} onChange={e => setAssembly(e.target.value)} aria-label="Item ID" title="Item lookup: only assembly items with a bill of materials can be built">
                  {assemblies.map(i => <option key={i.id} value={i.id}>{i.id}</option>)}
                </select>
              </div>

              <L>Description:</L>
              <input id="inv-build-description" name="description" style={{ ...S.ro, width: 132 }} readOnly value={unit?.desc ?? ''} aria-label="Description" title="From the selected item; edit it in Maintain Inventory Items" />

              <L>Date:</L>
              <div style={{ display: 'flex', gap: 3 }}>
                <input id="inv-build-date" name="date" style={{ ...S.inp, width: 104 }} type="date" value={date} min="2026-01-01" max="2026-12-31" onChange={e => setDate(e.target.value)} aria-label="Date" />
                </div>

              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={S.label}>Action:</span>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <label style={S.chk}><input type="radio" name="build-action" checked={action === 'build'} onChange={() => setAction('build')} />Build</label>
                  <label style={S.chk}><input type="radio" name="build-action" checked={action === 'unbuild'} onChange={() => setAction('unbuild')} />Unbuild</label>
                </div>
                <span style={{ ...S.label, marginLeft: 12 }}>Reference:</span>
                <input id="inv-build-reference" name="reference" style={{ ...S.ro, width: 132 }} readOnly value="" placeholder="BLD-###" aria-label="Reference" title="The company build number (BLD-001, BLD-002 …) is assigned on Save" />
              </div>

              <L>Qty:</L>
              <input id="inv-build-quantity" name="qty" style={{ ...S.inp, width: 76, textAlign: 'right' }} type="number" min="1" step="1" value={qty} onChange={e => setQty(e.target.value)} aria-label="Quantity" />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '104px 112px', columnGap: 6, rowGap: 4, alignItems: 'center' }}>
              <L>Qty Available:</L><input id="inv-build-qty-available" name="qtyAvailable" style={roNum} readOnly value={onHand.toFixed(2)} aria-label="Qty Available" title="Base on hand of the assembly item" />
              <L>Qty on Hand:</L><input id="inv-build-qty-on-hand" name="qtyOnHand" style={roNum} readOnly value={onHand.toFixed(2)} aria-label="Qty on Hand" title="Base on hand of the assembly item" />
              <L>{action === 'build' ? 'Qty to Build: +' : 'Qty to Unbuild: -'}</L><input id="inv-build-qty-to-build" name="qtyToBuild" style={roNum} readOnly value={need.toFixed(2)} aria-label={action === 'build' ? 'Qty to Build' : 'Qty to Unbuild'} title="Mirrors the Qty field" />
              <L>New Qty on Hand:</L><input id="inv-build-new-qty-on-hand" name="newQtyOnHand" style={roNum} readOnly value={((action === 'build' ? onHand + need : onHand - need)).toFixed(2)} aria-label="New Qty on Hand" title={action === 'build' ? 'Base on hand plus Qty to Build' : 'Base on hand less Qty to Unbuild'} />
            </div>
          </div>
        </div>
        <div style={S.body}>
          {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
          <div style={{ fontWeight: 700, margin: '2px 0 4px' }}>{action === 'build' ? 'Components Used in Build' : 'Components Returned by Unbuild'}</div>
          {comps.length > 0 ? (
            <table className="grid">
              <thead><tr><th scope="col">Item ID</th><th scope="col">Description</th><th scope="col" className="num">Qty Required</th><th scope="col" className="num">Qty on Hand</th></tr></thead>
              <tbody>{comps.map(c => {
                const ci = items.find(i => i.id === c.item);
                return <tr key={c.item}><td>{c.item}</td><td>{ci?.desc ?? ''}</td><td className="num">{roundQty(c.qty * need)}</td><td className="num">{(ci?.onHand ?? 0).toFixed(2)}</td></tr>;
              })}</tbody>
            </table>
          ) : <p className="muted">No component list for this assembly.</p>}
          <p className="muted">Builds are saved with the company. A build relieves each component and adds the assembly; an unbuild reverses it. Quantity only: no costing or G/L posting.</p>
        </div>
        <div style={{ ...S.foot, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '6px 12px' }}>
          <span>Supervisor:</span>
          <select id="inv-build-supervisor" name="supervisor" style={{ ...S.inp, width: 150 }} value={supervisor} onChange={e => setSupervisor(e.target.value)} aria-label="Supervisor" title={`Supervisor is kept on this form only; ${SESSION_ONLY}`}>
            <option value=""> </option>
            {EMPLOYEES.map(e => <option key={e.id} value={e.id}>{e.id} — {e.name}</option>)}
          </select>
          <span style={{ marginLeft: 12 }}>Reason:</span>
          <input id="inv-build-reason" name="reason" style={{ ...S.inp, flex: 1, minWidth: 160 }} value={reason} onChange={e => setReason(e.target.value)} aria-label="Reason" title={`Reason is kept on this form only; ${SESSION_ONLY}`} />
        </div>
      </Win>
      <table className="grid">
        <thead><tr><th scope="col">Build</th><th scope="col">Date</th><th scope="col">Action</th><th scope="col">Assembly</th><th scope="col" className="num">Qty</th></tr></thead>
        <tbody>
          {builds.map(b => <tr key={b.id}><td>{b.id}</td><td>{fmtDate(b.date)}</td><td>{b.action === 'unbuild' ? 'Unbuild' : 'Build'}</td><td>{b.assembly}</td><td className="num">{b.qty}</td></tr>)}
          {builds.length === 0 && <tr><td colSpan={5}>No builds in this company yet. Record one above.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function SerialPane({ serials, onAdd }: { serials: SerialEntry[]; onAdd: (s: SerialEntry) => void }) {
  const [item, setItem] = useState(ITEMS[0]?.id ?? '');
  const [serial, setSerial] = useState('');
  const [errs, setErrs] = useState<string[]>([]);
  function save() {
    const e: string[] = [];
    const s = serial.trim();
    if (!ITEMS.some(i => i.id === item)) e.push('Pick an item.');
    if (!s) e.push('Serial number is required.');
    else if (serials.some(x => x.item === item && x.serial.toLowerCase() === s.toLowerCase())) e.push('That serial is already listed for this item in this company.');
    setErrs(e);
    if (e.length) return;
    onAdd({ item, serial: s });
    setSerial(''); setErrs([]);
  }
  return (
    <div>
      <div className="rtoolbar">
        <span className="muted">{serials.length === 0 ? 'No serials in this company yet.' : `${serials.length} serial${serials.length === 1 ? '' : 's'} saved with this company.`}</span>
        <span className="spacer" />
        {serials.length > 0 && <button className="btn" onClick={() => download('serials.csv', serialCsv(serials))}>Export CSV</button>}
      </div>
      {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <div className="entry-card">
        <h2 className="h2">Serial Number List</h2>
        <div className="form">
          <label className="fld"><span>Item</span><select id="inv-serial-item" name="item" value={item} onChange={e => setItem(e.target.value)}>{ITEMS.map(i => <option key={i.id} value={i.id}>{i.id} — {i.desc}</option>)}</select></label>
          <label className="fld"><span>Serial number</span><input id="inv-serial-number" name="serial" value={serial} onChange={e => setSerial(e.target.value)} placeholder="SN-001" /></label>
        </div>
        <div className="row-end"><button className="btn primary" onClick={save}>Record serial</button></div>
        <p className="muted">Serial numbers are saved with the company. No costing, warranty or transaction tracking.</p>
      </div>
      <table className="grid">
        <thead><tr><th scope="col">Item</th><th scope="col">Serial</th></tr></thead>
        <tbody>
          {serials.map((s, i) => <tr key={`${s.item}-${s.serial}-${i}`}><td>{s.item}</td><td>{s.serial}</td></tr>)}
          {serials.length === 0 && <tr><td colSpan={2}>No serials in this company yet. Record one above.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
/* ---------- maintain window (p-14-maintain-item) ---------- */

const GL_HINT = '<Undefined Account>';
const PRICE_LEVELS = ['Price Level 1', 'Price Level 2', 'Price Level 3'];
const COST_METHODS = ['FIFO', 'LIFO', 'Average Cost', 'Specific Unit'];
const LOCATIONS = ['', 'Warehouse 1', 'Warehouse 2'];
const STOCKING_UM = ['', 'Each', 'Case', 'Pound', 'Hour'];
export const ITEM_TABS = ['General', 'Custom Fields', 'History', 'Bill of Materials', 'Item Attributes', 'Serial Numbers'];
// Conditional tabs: Bill of Materials works for an Assembly item; the other two
// are captured but not built, so they stay disabled and say so in visible text.
export const ITEM_TAB_REASONS: Record<string, string> = {
  'Bill of Materials': 'Bill of Materials is available for Assembly items only.',
  'Item Attributes': 'Item Attributes is not available yet.',
  'Serial Numbers': 'Serial Numbers is not available yet.',
};
const ITEM_PANES = new Set(['General', 'Custom Fields', 'History', 'Bill of Materials']);
/** A conditional tab has a pane only for the class it belongs to. */
export function itemTabDisabled(cls: string, tab: string) {
  if (tab === 'Bill of Materials') return cls !== 'Assembly';
  return Boolean(ITEM_TAB_REASONS[tab]);
}
/** The visible sentence beside the tab strip. Empty for a tab that works. */
export function itemTabUnavailable(tab: string): string {
  return ITEM_TAB_REASONS[tab] ?? '';
}
/** Whether this tab has a panel to show. An empty pane must never open. */
export function itemTabHasPane(tab: string): boolean {
  return ITEM_PANES.has(tab);
}

function L({ children }: { children: React.ReactNode }) { return <div style={S.label}>{children}</div>; }

function Qty({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ textAlign: 'right' }}>
      <div>{label}</div>
      <div aria-label={`${label} ${value}`}>{value}</div>
    </div>
  );
}


export function ItemMaintain({ item, isNew, existingIds, items, onSave, onPrev, onNext, onNew, defaults, onRename, onDelete }: {
  item: Item; isNew: boolean; existingIds: string[]; items: Item[]; onSave: (p: Item, isNew: boolean, previousId?: string) => void; defaults?: import('../company').CompanyDefaults;
  onPrev?: () => void; onNext?: () => void; onNew?: () => void;
  onRename?: (from: string, to: string) => string; onDelete?: (id: string) => string;
}) {
  const [delMsg, setDelMsg] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [tab, setTab] = useState('General');
  const [id, setId] = useState(item.id);
  const [changingId, setChangingId] = useState(false);
  const [newId, setNewId] = useState(item.id);
  const [idErr, setIdErr] = useState('');
  const [desc, setDesc] = useState(item.desc);
  const [cls, setCls] = useState(item.cls);
  const [price, setPrice] = useState(item.price.toFixed(2));
  const [cost, setCost] = useState(item.cost.toFixed(2));
  const [reorder, setReorder] = useState(item.reorder.toFixed(2));
  const [inactive, setInactive] = useState(item.inactive);
  const [commission, setCommission] = useState(Boolean(item.commission));
  const [components, setComponents] = useState<BillComponent[]>(() => (item.components ?? []).map(c => ({ ...c })));
  const [level, setLevel] = useState(PRICE_LEVELS[0]);
  const classDefault = isNew ? defaults?.items.gl[item.cls] : undefined;
  const baseAccount = (id?: string) => (id ? usableAccount(id) : '');
  const missingDefaults = isNew
    ? [classDefault?.sales, classDefault?.inventory, classDefault?.cogs].filter((id): id is string => !!id && !usableAccount(id))
    : [];
  const [method, setMethod] = useState(classDefault?.costing || COST_METHODS[0]);
  const [glSales, setGlSales] = useState(baseAccount(classDefault?.sales));
  const [glInv, setGlInv] = useState(baseAccount(classDefault?.inventory));
  const [glCogs, setGlCogs] = useState(baseAccount(classDefault?.cogs));
  const [taxType, setTaxType] = useState('1');
  const [vendor, setVendor] = useState('');
  const [buyer, setBuyer] = useState('');
  const [bb, setBb] = useState(false);
  const [bqty, setBQty] = useState('');
  const [bunit, setBUnit] = useState('');
  const [btotal, setBTotal] = useState('');
  const [errs, setErrs] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const later = (what: string) => setMsg(`${what} is not available yet. Nothing changed.`);

  function reset() {
    setId(item.id); setDesc(item.desc); setCls(item.cls);
    setPrice(item.price.toFixed(2)); setCost(item.cost.toFixed(2)); setReorder(item.reorder.toFixed(2));
    setInactive(item.inactive); setCommission(false); setErrs([]); setMsg('');
    setComponents((item.components ?? []).map(c => ({ ...c })));
  }

  function save() {
    const e: string[] = [];
    const nid = id.trim();
    if (!nid) e.push('Item ID is required.');
    else if (nid.length > 20) e.push('Item ID is limited to 20 characters in this demo.');
    else if (/[*?+]/.test(nid)) e.push('Item ID cannot contain * ? or +.');
    else if (isNew && existingIds.some(x => x.toUpperCase() === nid.toUpperCase())) e.push('That Item ID already exists (IDs are not case-sensitive).');
    if (!desc.trim()) e.push('Description is required.');
    const p = Number(price), c = Number(cost), r = Number(reorder);
    if (![p, c, r].every(Number.isFinite) || p < 0 || c < 0 || r < 0) e.push('Price, last unit cost and reorder quantity must be zero or more.');
    const bill = components.map(row => ({ item: (row.item ?? '').trim(), qty: Number(row.qty) }));
    if (cls === 'Assembly') {
      const why = bomProblem(items, nid, bill);
      if (why) e.push(why);
    }
    setErrs(e);
    if (e.length) return;
    onSave({
      id: nid, desc: desc.trim(), cls, price: roundMoney(p), cost: roundMoney(c), onHand: item.onHand, reorder: r, inactive, commission,
      ...(cls === 'Assembly' ? (bill.length ? { components: bill } : {}) : (item.components?.length ? { components: item.components } : {})),
    }, isNew, item.id);
    setMsg(`Saved ${nid}. Items are saved with a saved company; demo changes are kept in this browser and are not saved to an account.`);
  }

  function calcTotal() {
    const q = Number(bqty), u = Number(bunit), t = Number(btotal);
    if (bqty !== '' && bunit !== '' && (btotal === '' || Number.isNaN(t))) { setBTotal((q * u).toFixed(2)); return; }
    if (bqty !== '' && btotal !== '' && (bunit === '' || Number.isNaN(u)) && q !== 0) { setBUnit((t / q).toFixed(4)); return; }
    if (bunit !== '' && btotal !== '' && (bqty === '' || Number.isNaN(q)) && u !== 0) { setBQty(String(t / u)); }
  }

  const account = (value: string, set: (v: string) => void, label: string) => {
    // Stable id/name per account field, derived from its visible label.
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return (
    <>
      <L>{label}</L>
      <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
        <select id={`inv-item-${key}`} name={key} style={{ ...S.inp, width: 112 }} value={value} onChange={e => set(e.target.value)} aria-label={label}>
          <option value=""> </option>
          {liveChart().filter(a => !a.inactive).map(a => <option key={a.id} value={a.id}>{a.id} — {a.desc}</option>)}
        </select>
      </div>
      <span style={S.hint}>{value ? '' : GL_HINT}</span>
    </>
    );
  };

  const general = (
    <>
      {missingDefaults.map(id => <div key={id} role="note" style={S.hint}>{missingAccountNote(id)}</div>)}
      <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '92px 1fr', columnGap: 8, alignItems: 'start' }}>
        <L>Description:</L>
        <textarea id="inv-item-long-description" name="longDescription" rows={2} aria-label="Long item description" defaultValue="" style={{ ...S.inp, width: '100%', height: 32, resize: 'vertical', padding: 3 }} />
      </div>
      <div style={{ margin: '4px 0 8px' }}>
        <span style={S.grp} title="Collapsible For Sales section header">For Sales</span>
      </div>
      <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '260px 1fr', columnGap: 20 }}>
        <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: '100px 1fr', columnGap: 6, rowGap: 4, alignItems: 'center' }}>
          <L>Price Level:</L>
          <div style={{ display: 'flex', gap: 3 }}>
            <select id="inv-item-price-level" name="priceLevel" style={{ ...S.inp, width: 96 }} value={level} onChange={e => setLevel(e.target.value)} aria-label="Price level">{PRICE_LEVELS.map(p => <option key={p}>{p}</option>)}</select>
            <input id="inv-item-price" name="price" style={{ ...S.inp, width: 66, textAlign: 'right' }} value={price} onChange={e => setPrice(e.target.value)} aria-label="Price level 1 amount" />
          </div>
          <div style={S.rb} />
          <L>Last Unit Cost:</L>
          <input id="inv-item-cost" name="lastUnitCost" style={{ ...S.inp, textAlign: 'right' }} value={cost} onChange={e => setCost(e.target.value)} aria-label="Last unit cost" />
          <L>Cost Method:</L>
          <select id="inv-item-cost-method" name="costMethod" style={S.inp} value={method} onChange={e => setMethod(e.target.value)} aria-label="Cost method">{COST_METHODS.map(m => <option key={m}>{m}</option>)}</select>
          <div style={S.rb} />
          <L>UPC / SKU:</L>
          <input id="inv-item-upc" name="upc" style={S.inp} defaultValue="" aria-label="UPC or SKU" />
          <L>Part Number:</L>
          <input id="inv-item-part-number" name="partNumber" style={S.inp} defaultValue="" aria-label="Part number" />
          <L>Item Type:</L>
          <select id="inv-item-type" name="itemType" style={S.inp} defaultValue="" aria-label="Item type"><option value=""> </option>{ITEM_CLASSES.map(c => <option key={c}>{c}</option>)}</select>
          <L>Location:</L>
          <select id="inv-item-location" name="location" style={S.inp} defaultValue="" aria-label="Location">{LOCATIONS.map(l => <option key={l} value={l}>{l}</option>)}</select>
          <L>Stocking U/M:</L>
          <select id="inv-item-stocking-um" name="stockingUm" style={S.inp} defaultValue="" aria-label="Stocking unit of measure">{STOCKING_UM.map(u => <option key={u} value={u}>{u}</option>)}</select>
          <L>Weight:</L>
          <input id="inv-item-weight" name="weight" style={{ ...S.inp, textAlign: 'right' }} defaultValue="0.00" aria-label="Weight" />
        </div>
        <div>
          <div className="ph-lbl3" style={{ display: 'grid', gridTemplateColumns: '140px auto 1fr', columnGap: 6, rowGap: 5, alignItems: 'center' }}>
            {account(glSales, setGlSales, 'GL Sales Acct:')}
            {account(glInv, setGlInv, 'GL Inventory Acct:')}
            {account(glCogs, setGlCogs, 'GL Cost of Sales Acct:')}
            <L>Item Tax Type:</L>
            <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
              <select id="inv-item-tax-type" name="taxType" style={{ ...S.inp, width: 112 }} value={taxType} onChange={e => setTaxType(e.target.value)} aria-label="Item tax type">{['1', '2', '3'].map(t => <option key={t}>{t}</option>)}</select>
            </div>
            <span />
          </div>
          <div style={{ borderTop: '1px solid #b9b3a0', margin: '8px 0 6px' }} />
          <div className="ph-qty" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 116px', columnGap: 12, rowGap: 6, alignItems: 'start' }}>
            <Qty label="Qty on Hand:" value={item.onHand.toFixed(4)} />
            <Qty label="Qty Available:" value={item.onHand.toFixed(4)} />
            <div style={{ textAlign: 'right' }}>
              <div>Minimum Stock:</div>
              <input id="inv-item-minimum-stock" name="minimumStock" style={{ ...S.inp, width: '100%', textAlign: 'right' }} defaultValue="0.00" aria-label="Minimum stock" />
            </div>
            <Qty label="Qty on SOs:" value="0.0000" />
            <Qty label="Qty on POs:" value="0.0000" />
            <div style={{ textAlign: 'right' }}>
              <div>Reorder Quantity:</div>
              <input id="inv-item-reorder-quantity" name="reorderQuantity" style={{ ...S.inp, width: '100%', textAlign: 'right' }} value={reorder} onChange={e => setReorder(e.target.value)} aria-label="Reorder quantity" />
            </div>
          </div>
          <div className="ph-lbl" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 6, rowGap: 4, alignItems: 'center', marginTop: 10 }}>
            <L>Preferred Vendor ID:</L>
            <select id="inv-item-preferred-vendor" name="preferredVendor" style={S.inp} value={vendor} onChange={e => setVendor(e.target.value)} aria-label="Preferred vendor">
              <option value=""> </option>
              {VENDORS.map(v => <option key={v.id} value={v.id}>{v.id} — {v.name}</option>)}
            </select>
            <L>Buyer ID:</L>
            <select id="inv-item-buyer" name="buyer" style={S.inp} value={buyer} onChange={e => setBuyer(e.target.value)} aria-label="Buyer">
              <option value=""> </option>
              {EMPLOYEES.map(e => <option key={e.id} value={e.id}>{e.id} — {e.name}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center', marginTop: 10 }}>
            <span>Beginning Balances:</span>
            <button type="button" style={S.arrow} onClick={() => setBb(v => !v)} aria-expanded={bb} title="Open the Beginning Balances pane">▶</button>
          </div>
        </div>
      </div>
    </>
  );

  const customFields = (
    <div style={{ marginTop: 6 }}>
      {['Custom Field 1:', 'Custom Field 2:', 'Custom Field 3:', 'Custom Field Description:'].map((c, i) => (
        <div key={c} style={{ display: 'grid', gridTemplateColumns: '150px 1fr', columnGap: 8, alignItems: 'center', maxWidth: 440, marginBottom: 6 }}>
          <L>{c}</L>
          <input id={`inv-item-custom-field-${i + 1}`} name={`customField${i + 1}`} style={S.inp} defaultValue="" aria-label={c} />
        </div>
      ))}
      <p style={{ fontSize: 11, color: '#7a7666', margin: '8px 0 0' }}>Custom fields are kept on this screen only.</p>
    </div>
  );

  const history = (
    <div style={{ marginTop: 6 }}>
      <p style={{ margin: '0 0 6px' }}>No transactions are shown here.</p>
      <p style={{ fontSize: 11, color: '#7a7666', margin: 0 }}>Sales history, receipt history and costing layers are not available yet.</p>
    </div>
  );

  const billOfMaterials = (
    <div style={{ marginTop: 6 }}>
      <p style={{ margin: '0 0 6px' }}>One unit of {desc.trim() || id || 'this assembly'} is built from:</p>
      <table className="grid">
        <thead><tr><th scope="col">Component Item ID</th><th scope="col">Description</th><th scope="col">Quantity per Assembly</th><th scope="col"><span className="vh">Actions</span></th></tr></thead>
        <tbody>
          {components.map((row, i) => {
            const ci = items.find(x => x.id === row.item);
            return (
              <tr key={`${i}-${row.item}`}>
                <td>
                  <select id={`inv-item-component-${i + 1}`} name={`componentItem${i + 1}`} aria-label="Component Item ID" value={row.item} onChange={e => setComponents(cs => cs.map((r, j) => (j === i ? { ...r, item: e.target.value } : r)))} style={{ ...S.inp, width: 160 }}>
                    <option value=""> </option>
                    {items.filter(x => x.id !== id).map(x => <option key={x.id} value={x.id}>{x.id} — {x.desc}</option>)}
                  </select>
                </td>
                <td>{ci?.desc ?? ''}</td>
                <td><input id={`inv-item-component-qty-${i + 1}`} name={`componentQty${i + 1}`} aria-label="Quantity per Assembly" type="number" min="0" step="any" value={row.qty} onChange={e => setComponents(cs => cs.map((r, j) => (j === i ? { ...r, qty: Number(e.target.value) } : r)))} style={{ ...S.inp, width: 90, textAlign: 'right' }} /></td>
                <td><button type="button" className="btn sm" aria-label={`Remove component ${i + 1}`} onClick={() => setComponents(cs => cs.filter((_, j) => j !== i))}>Remove</button></td>
              </tr>
            );
          })}
          {components.length === 0 && <tr><td colSpan={4}>No components yet. Use Add Component to list what one assembly needs.</td></tr>}
        </tbody>
      </table>
      <div className="row-end"><button type="button" className="btn sm" onClick={() => setComponents(cs => [...cs, { item: '', qty: 1 }])}>Add Component</button></div>
      <p style={{ fontSize: 11, color: '#7a7666', margin: '8px 0 0' }}>The bill of materials is saved with the item when you use Save. A build uses these rows to relieve components.</p>
    </div>
  );

  // A conditional tab can never leave an empty pane on screen.
  const shownTab = itemTabDisabled(cls, tab) || !itemTabHasPane(tab) ? 'General' : tab;
  return (
    <Win
      title="Maintain Inventory Items"
      bar={<>
        <TBtn icon="✕" label="Close" onClick={reset} title="Discard unsaved edits on this form" />
        <TBtn icon="☰" label="List" onClick={() => later('the List window')} />
        <TBtn icon="▣" label="Save" onClick={save} />
        <TBtn icon="✗" label="Delete" onClick={() => { setDelMsg(''); if (isNew) { reset(); return; } setConfirmDel(true); }} title="Delete this item if nothing refers to it" />
        <TBtn icon="⇄" label="Change ID" onClick={() => { setNewId(id); setIdErr(''); setChangingId(true); }} title="Give this item a new ID" />
        <TBtn icon="✚" label="New" onClick={onNew ?? (() => later('creating a new item from here'))} />
        <TBtn icon="⌕" label="Detail" onClick={() => later('the detail drill-down')} />
        <TBtn icon="▤" label="Reports" caret onClick={() => later('item reports')} />
        <TBtn icon="?" label="Help" onClick={() => openHelp('items')} title="Help: how this window works" />
      </>}
      foot={delMsg || msg || 'Item details are saved with a saved company. Cost method, G/L accounts, lookups and beginning balances on this form are kept on this screen only.'}
    >
      {confirmDel && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Delete Item">
          <div className="dialog">
            <div className="dialog-title"><span>Delete Item</span></div>
            <p>Delete {item.id}{item.desc ? ` ${item.desc}` : ''}?</p>
            <div className="row-end">
              <button className="btn" onClick={() => setConfirmDel(false)}>Cancel</button>
              <button className="btn primary" onClick={() => { setConfirmDel(false); setDelMsg(onDelete?.(item.id) ?? ''); }}>Delete</button>
            </div>
          </div>
        </div>
      )}
      {changingId && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Change Item ID">
          <div className="dialog">
            <div className="dialog-title"><span>Change Item ID</span><button className="x" onClick={() => setChangingId(false)} aria-label="Close Change Item ID">✕</button></div>
            <p>Records that refer to {item.id} follow the new ID.</p>
            <div className="form">
              <label className="fld"><span>New Item ID</span><input id="inv-item-new-id" name="newItemId" value={newId} onChange={e => setNewId(e.target.value)} aria-label="New Item ID" /></label>
              {idErr && <p className="alert" role="alert">{idErr}</p>}
            </div>
            <div className="row-end">
              <button className="btn" onClick={() => setChangingId(false)}>Cancel</button>
              <button className="btn primary" onClick={() => {
                const next = newId.trim();
                if (!next) { setIdErr('Item ID is required.'); return; }
                if (next.length > 20) { setIdErr('Item ID is limited to 20 characters in this demo.'); return; }
                if (/[*?+]/.test(next)) { setIdErr('Item ID cannot contain * ? or +.'); return; }
                if (next !== item.id && existingIds.some(x => x.toUpperCase() === next.toUpperCase())) { setIdErr('That Item ID already exists (IDs are not case-sensitive).'); return; }
                const e = onRename?.(item.id, next) ?? '';
                if (e) { setIdErr(e); return; }
                setId(next); setChangingId(false); setMsg(`Renamed ${item.id} to ${next}. Every record that uses it follows the new ID.`);
              }}>OK</button>
            </div>
          </div>
        </div>
      )}
      {delMsg && <p role="alert" style={{ margin: '0 0 8px', color: '#8a1f11', fontWeight: 600 }}>{delMsg}</p>}
      <div className="ph-head" style={S.head}>
        <L>Item ID:</L>
        <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
          <input id="inv-item-id" name="itemId" style={{ ...S.inp, width: 140, background: isNew ? '#fff' : '#e3dfd0' }} value={id} readOnly={!isNew} onChange={e => setId(e.target.value)} aria-label="Item ID" title={isNew ? undefined : 'Use Change ID to change a saved item ID'} />
        </div>
        <div style={{ display: 'flex', gap: 3 }}>
          <button type="button" style={S.arrow} onClick={onPrev} disabled={!onPrev} title={onPrev ? 'Previous item in the list' : 'Start of the list'} aria-label="Previous item">◄</button>
          <button type="button" style={S.arrow} onClick={onNext} disabled={!onNext} title={onNext ? 'Next item in the list' : 'End of the list'} aria-label="Next item">►</button>
        </div>
        <div style={{ display: 'grid', gap: 3, alignContent: 'center' }}>
          <label style={S.chk}><input id="inv-item-inactive" name="inactive" type="checkbox" aria-label="Inactive" checked={inactive} onChange={e => setInactive(e.target.checked)} />Inactive</label>
          <label style={S.chk}><input id="inv-item-commission" name="commission" type="checkbox" aria-label="Subject to commission" checked={commission} onChange={e => setCommission(e.target.checked)} />Subject to Commission</label>
        </div>

        <L>Description:</L>
        <div><input id="inv-item-description" name="description" style={{ ...S.inp, width: 190 }} value={desc} maxLength={30} onChange={e => setDesc(e.target.value)} aria-label="Item description" /></div>
        <span /><span />

        <L>Item Class:</L>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <select id="inv-item-class" name="itemClass" style={{ ...S.inp, width: 127 }} value={cls} onChange={e => setCls(e.target.value)} disabled={!isNew}
            title={isNew ? undefined : 'Saved item class cannot change (reference behavior).'} aria-label="Item class">{ITEM_CLASSES.map(c => <option key={c}>{c}</option>)}</select>
          <button type="button" style={{ ...S.link, whiteSpace: 'nowrap' }} onClick={() => later('item default settings')}>Set defaults</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 1, padding: '8px 12px 0' }} role="tablist" aria-label="Item sections">
        {ITEM_TABS.map(t => {
          const limit = itemTabDisabled(cls, t);
          const active = t === shownTab;
          return (
            <button key={t} type="button" role="tab" aria-selected={active} disabled={limit}
              style={{
                flex: 1, border: '1px solid #8b94a1', borderBottom: active ? '1px solid #f7f5ea' : '1px solid #8b94a1',
                background: active ? '#f7f5ea' : '#e9e4d2', padding: '4px 6px', fontSize: 11, marginRight: 1,
                fontWeight: active ? 700 : 400, color: limit ? '#9a958a' : '#1c2733', fontStyle: limit ? 'italic' : 'normal',
                cursor: limit ? 'default' : 'pointer', position: 'relative', top: 1,
              }}
              onClick={() => { if (!limit) setTab(t); }}>{t}</button>
          );
        })}
      </div>
      <p role="note" style={{ margin: '4px 12px 0', fontSize: 11, color: '#7a7666' }}>
        {ITEM_TABS.filter(t => itemTabDisabled(cls, t)).map(t => <span key={t}>{ITEM_TAB_REASONS[t]} </span>)}
      </p>

      <div style={{ padding: '0 12px 12px' }}>
        <div style={S.panel} role="tabpanel" aria-label={`${shownTab} tab`}>
          {errs.length > 0 && <div className="alert" role="alert"><ul>{errs.map(e => <li key={e}>{e}</li>)}</ul></div>}
          {shownTab === 'General' && general}
          {shownTab === 'Custom Fields' && customFields}
          {shownTab === 'History' && history}
          {shownTab === 'Bill of Materials' && billOfMaterials}
        </div>
        {bb && (
          <div style={{ border: '1px solid #8b94a1', marginTop: 8, background: '#f4f1e6' }}>
            <div style={S.title}>
              <span aria-hidden="true">❖</span><span>Beginning Balances</span>
              <span style={{ flex: 1 }} />
              <button style={S.tbBtn} onClick={() => setBb(false)} aria-label="Close beginning balances">✕</button>
            </div>
            <div style={{ padding: '8px 12px 4px' }}>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ display: 'grid', gap: 2 }}><span>Quantity</span><input id="inv-item-begin-qty" name="beginningQuantity" style={{ ...S.inp, width: 110, textAlign: 'right' }} value={bqty} onChange={e => setBQty(e.target.value)} /></label>
                <label style={{ display: 'grid', gap: 2 }}><span>Unit cost</span><input id="inv-item-begin-unit-cost" name="beginningUnitCost" style={{ ...S.inp, width: 110, textAlign: 'right' }} value={bunit} onChange={e => setBUnit(e.target.value)} /></label>
                <label style={{ display: 'grid', gap: 2 }}><span>Total cost</span><input id="inv-item-begin-total-cost" name="beginningTotalCost" style={{ ...S.inp, width: 110, textAlign: 'right' }} value={btotal} onChange={e => setBTotal(e.target.value)} /></label>
                <button className="btn sm" onClick={calcTotal}>Calculate</button>
              </div>
              <div style={{ color: '#7a7666', fontSize: 11, padding: '6px 0' }}>Enter any two of quantity, unit cost and total cost; Calculate fills the third. Kept on this screen only.</div>
            </div>
          </div>
        )}
      </div>
    </Win>
  );
}

/* ---------- payroll: employee list + pay entry ---------- */
