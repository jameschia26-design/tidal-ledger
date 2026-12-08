import { useState } from 'react';
import { ITEM_CLASSES, liveChart } from '../demo';
import type { CompanyDefaults } from '../company';
import { TYPES_1099, accountOptions, cloneDefaults, normalize1099, useCompanyDefaults } from '../defaults';
import { isPersisting } from '../session';
import { openHelp } from '../ui/help';

/* Maintain > Default Information. Tabs, labels and order follow captures p-197..200,
   p-279..284, p-287..289 and p-277/278. Values are per company; a blank company
   starts empty instead of borrowing the sample's numbers. */

const S: Record<string, React.CSSProperties> = {
  win: { border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  x: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, padding: 0 },
  body: { display: 'grid', gridTemplateColumns: '1fr 96px', background: '#fff' },
  tabs: { display: 'flex', flexWrap: 'wrap', gap: 1, padding: '8px 10px 0', borderBottom: '1px solid #8b94a1', background: '#e9e4d2' },
  tab: { border: '1px solid #8b94a1', borderBottom: 0, background: '#e9e4d2', padding: '3px 10px', fontSize: 11, cursor: 'pointer' },
  tabOn: { border: '1px solid #8b94a1', borderBottom: '1px solid #fff', background: '#fff', padding: '3px 10px', fontSize: 11, fontWeight: 700, cursor: 'default' },
  panel: { padding: '10px 12px 12px', minHeight: 320, border: '1px solid #8b94a1', margin: '0 10px 10px', background: '#f7f5ea' },
  side: { display: 'grid', alignContent: 'start', gap: 6, padding: '10px 8px', borderLeft: '1px solid #c9c2ab', background: '#f4f1e6' },
  group: { position: 'relative', border: '1px solid #9aa59a', background: '#f7f5ea', padding: '12px 10px 8px', marginTop: 10 },
  legend: { position: 'absolute', top: -8, left: 10, background: '#f7f5ea', padding: '0 4px', fontSize: 11 },
  foot: { borderTop: '1px solid #c9c2ab', background: '#f4f1e6', padding: '4px 8px', color: '#7a7666', fontSize: 11 },
  label: { textAlign: 'right', fontSize: 12, paddingRight: 6, alignSelf: 'center' },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '2px 4px', fontSize: 12, height: 20, boxSizing: 'border-box', font: 'inherit' },
  chk: { display: 'flex', gap: 5, alignItems: 'center', fontSize: 12 },
  hint: { color: '#6b6555', fontSize: 11, lineHeight: '15px' },
  grid: { display: 'grid', columnGap: 6, rowGap: 5, alignItems: 'center' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 11 },
  th: { background: '#f4d35e', border: '1px solid #8b8b78', padding: '2px 4px', textAlign: 'left', fontWeight: 700 },
  td: { border: '1px solid #b9b3a0', padding: '1px 3px', background: '#fff' },
};

const WARNINGS = ['Do not warn me', 'Warn if inventory item is out of stock, based on quantity on hand', 'Warn if inventory item is out of stock, based on quantity available'];
const AGING_BY = ['Invoice Date', 'Due Date'];
const STATEMENT_TYPES = ['Balance Forward', 'Open Item'];
const NEGATIVE = ['Always', 'Never', 'Only if activity'];
const ZERO = ['Always', 'Never', 'Only if activity'];
const TERMS = ['C.O.D.', 'Prepaid', 'Due in number of days', 'Due on day of next month', 'Due by end of month'];

function L({ children }: { children: React.ReactNode }) { return <span style={S.label}>{children}</span>; }
function Txt({ value, onChange, width = 120, label }: { value: string; onChange: (v: string) => void; width?: number | string; label: string }) {
  return <input style={{ ...S.inp, width }} value={value} onChange={e => onChange(e.target.value)} aria-label={label} />;
}
function Sel({ value, onChange, options, width = 160, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] | string[]; width?: number | string; label: string }) {
  return <select style={{ ...S.inp, width }} value={value} onChange={e => onChange(e.target.value)} aria-label={label}>
    {options.map(o => typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>;
}
function Chk({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return <label style={S.chk}><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />{children}</label>;
}
function Radios({ value, onChange, options, name }: { value: string; onChange: (v: string) => void; options: string[]; name: string }) {
  return <>{options.map(o => <label key={o} style={S.chk}><input type="radio" name={name} checked={value === o} onChange={() => onChange(o)} />{o}</label>)}</>;
}

function CustomFields({ value, onChange }: { value: { labels: string[]; enabled: boolean[] }; onChange: (next: { labels: string[]; enabled: boolean[] }) => void }) {
  return <>
    <div style={{ ...S.hint, marginBottom: 8 }}>Custom fields can be used to enter extra information. Use the fields above to label them on the record screens. The enabled box must be checked for text to be entered.</div>
    <div style={{ display: 'grid', gridTemplateColumns: 'auto 190px 70px', columnGap: 8, rowGap: 6, alignItems: 'center' }}>
      <span /><strong>Field Labels</strong><strong>Enabled</strong>
      {Array.from({ length: 5 }, (_, i) => <span key={i} style={{ display: 'contents' }}>
        <span>{i + 1}.</span>
        <input style={S.inp} value={value.labels[i] ?? ''} aria-label={`Custom field ${i + 1} label`}
          onChange={e => { const labels = [...value.labels]; labels[i] = e.target.value; onChange({ ...value, labels }); }} />
        <input type="checkbox" checked={!!value.enabled[i]} aria-label={`Enable custom field ${i + 1}`}
          onChange={e => { const enabled = [...value.enabled]; enabled[i] = e.target.checked; onChange({ ...value, enabled }); }} />
      </span>)}
    </div>
  </>;
}

function Frame({ title, help, tabs, tab, setTab, children, onOk, onCancel, message, onClose, open, onOpen, foot }: {
  title: string; help: string; tabs: string[]; tab: string; setTab: (t: string) => void; children: React.ReactNode;
  onOk: () => void; onCancel: () => void; message: string; onClose: () => void; open: boolean; onOpen: () => void; foot?: string;
}) {
  if (!open) return <section style={S.win} aria-label={`${title} (closed)`}>
    <div style={S.title}><span aria-hidden="true">❖</span><span>{title}</span></div>
    <div style={{ padding: '10px 12px', background: '#fff', display: 'flex', gap: 10, alignItems: 'center' }}>
      <span>{title} closed. Nothing was posted.</span><button className="btn sm" onClick={onOpen}>Open {title}</button>
    </div>
  </section>;
  return <section style={S.win} aria-label={title}>
    <div style={S.title}><span aria-hidden="true">❖</span><span>{title}</span><span style={{ flex: 1 }} /><button style={S.x} onClick={onClose} aria-label="Close">✕</button></div>
    <div style={S.body}>
      <div>
        <div style={S.tabs} role="tablist" aria-label={`${title} sections`}>
          {tabs.map(t => <button key={t} role="tab" aria-selected={t === tab} style={t === tab ? S.tabOn : S.tab} onClick={() => setTab(t)}>{t}</button>)}
        </div>
        <div style={S.panel} role="tabpanel">{children}</div>
      </div>
      <div style={S.side}>
        <button className="btn sm" onClick={onOk}>OK</button>
        <button className="btn sm" onClick={onCancel}>Cancel</button>
        <button className="btn sm" onClick={() => openHelp(help)} title="Help: how this window works">Help</button>
      </div>
    </div>
    <div style={S.foot}>{message || foot || 'OK keeps these defaults for this company. They are used when a new record opens; saved companies keep them with the company.'}</div>
  </section>;
}

function useDraft() {
  const [saved, setSaved] = useCompanyDefaults();
  const [draft, setDraft] = useState<CompanyDefaults>(() => cloneDefaults(saved));
  const [msg, setMsg] = useState('');
  const edit = (fn: (d: CompanyDefaults) => void) => setDraft(d => { const next = structuredClone(d); fn(next); return next; });
  const ok = () => { setSaved(cloneDefaults(draft)); setMsg(isPersisting() ? 'Defaults saved with this company.' : 'Defaults applied for this browser session. Open a saved company to keep them with the company.'); };
  const cancel = () => { setDraft(cloneDefaults(saved)); setMsg('Changes discarded. The last applied defaults are back.'); };
  return { draft, edit, ok, cancel, msg };
}

export function VendorDefaultsDialog() {
  const [tab, setTab] = useState('Payment Terms');
  const [open, setOpen] = useState(true);
  const { draft, edit, ok, cancel, msg } = useDraft();
  const v = draft.vendors;
  const accounts = accountOptions('<Undefined Account>');
  const chart = liveChart();
  const body = tab === 'Payment Terms' ? <>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      <div style={S.group}><span style={S.legend}>Standard Terms</span>
        <div style={{ ...S.hint, marginBottom: 6 }}>Sets Default Terms for Purchases, Default for Credit Limit</div>
        <Radios name="vendor-terms" value={v.terms} onChange={x => edit(d => { d.vendors.terms = x; })} options={TERMS} /></div>
      <div style={{ ...S.grid, gridTemplateColumns: 'auto 90px auto', marginTop: 12 }}>
        <L>Net due in</L><Txt value={v.netDays} onChange={x => edit(d => { d.vendors.netDays = x; })} label="Net due in days" /><span>days</span>
        <L>Discount in</L><Txt value={v.discDays} onChange={x => edit(d => { d.vendors.discDays = x; })} label="Discount in days" /><span>days</span>
        <L>Discount %</L><Txt value={v.discPct} onChange={x => edit(d => { d.vendors.discPct = x; })} label="Discount percent" /><span>%</span>
        <L>Credit Limit:</L><Txt value={v.creditLimit} onChange={x => edit(d => { d.vendors.creditLimit = x; })} label="Credit limit" /><span />
      </div>
      <div style={{ ...S.group, gridColumn: '1 / -1' }}><span style={S.legend}>GL Link Accounts</span>
        <div style={{ ...S.hint, textAlign: 'center' }}>Sets Default Accounts for new Vendor Records; the Expense Account can also be changed in each Vendor Record.</div>
        <div style={{ ...S.grid, gridTemplateColumns: '140px 230px', marginTop: 8 }}>
          <L>Expense Account</L><Sel label="Expense account" value={v.expenseAccount} onChange={x => edit(d => { d.vendors.expenseAccount = x; })} options={accounts} />
          <L>Discount GL Account</L><Sel label="Discount GL account" value={v.discountAccount} onChange={x => edit(d => { d.vendors.discountAccount = x; })} options={accounts} />
        </div>
        <div style={{ marginTop: 8 }}><Chk checked={v.purchaseDiscExpense} onChange={x => edit(d => { d.vendors.purchaseDiscExpense = x; })}>Purchase Disc-Expense Items</Chk></div>
        <div role="note" style={{ ...S.hint, marginTop: 6 }}>Discount GL Account and Purchase Disc-Expense Items are saved with this company, but not yet used by vendor records.</div>
      </div>
    </div>
  </> : tab === 'Account Aging' ? <>
    <div role="note" style={{ ...S.hint, marginBottom: 8 }}>Saved with this company, but not yet used: vendor aging columns are not modelled in this preview.</div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      <div style={S.group}><span style={S.legend}>Age Invoices by</span><Radios name="vendor-age" value={v.ageBy} onChange={x => edit(d => { d.vendors.ageBy = x; })} options={AGING_BY} /></div>
      <div style={S.group}><span style={S.legend}>Aging Categories</span>
        <div style={{ ...S.grid, gridTemplateColumns: 'auto 70px 130px' }}>
          <span /><strong># of days</strong><strong>Column Heading</strong>
          {['1st', '2nd', '3rd'].map((n, i) => <span key={n} style={{ display: 'contents' }}>
            <L>{n} Column</L>
            <Txt value={v.aging[i] ?? ''} onChange={x => edit(d => { d.vendors.aging[i] = x; })} label={`${n} aging column days`} />
            <span>{i === 0 ? `0 - ${v.aging[0] || ''}` : i === 1 ? `${Number(v.aging[0]) + 1} - ${v.aging[1] || ''}` : `${Number(v.aging[1]) + 1} - ${v.aging[2] || ''}`}</span>
          </span>)}
          <L>4th Column</L><span /><span>Over {v.aging[2] || ''} days</span>
        </div>
      </div>
    </div>
  </> : tab === 'Custom Fields' ? <CustomFields value={v.custom} onChange={x => edit(d => { d.vendors.custom = x; })} />
  : <>
    <div style={S.hint}>G/L accounts and the 1099 box used for new vendors. Every account currently in the chart is listed.</div>
    <table style={S.table}><thead><tr><th style={S.th}>G/L Account ID</th><th style={S.th}>G/L Account Description</th><th style={S.th}>1099 Settings</th></tr></thead>
      <tbody>{chart.map(a => <tr key={a.id}><td style={S.td}>{a.id}{a.inactive ? ' (inactive)' : ''}</td><td style={S.td}>{a.desc}</td><td style={S.td}>
        <select style={{ ...S.inp, width: '100%' }} aria-label={`1099 setting for ${a.id}`} value={normalize1099(v.type1099[a.id])} onChange={e => edit(d => { d.vendors.type1099[a.id] = e.target.value; })}>
          {TYPES_1099.map(o => <option key={o} value={o}>{o}</option>)}
        </select></td></tr>)}
        {chart.length === 0 && <tr><td style={S.td} colSpan={3}>This company has no chart accounts yet.</td></tr>}
      </tbody></table>
    <div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => edit(d => { d.vendors.type1099 = Object.fromEntries(chart.map(a => [a.id, 'MISC'])); })}>Reset Default</button></div>
  </>;
  return <Frame title="Vendor Defaults" help="vendor-defaults" tabs={['Payment Terms', 'Account Aging', 'Custom Fields', '1099 Settings']} tab={tab} setTab={setTab}
    onOk={ok} onCancel={cancel} message={msg} open={open} onOpen={() => setOpen(true)} onClose={() => { cancel(); setOpen(false); }}>{body}</Frame>;
}

export function EmployeeDefaultsDialog() {
  const { draft, edit, ok, cancel, msg } = useDraft();
  const [open, setOpen] = useState(true);
  return <Frame title="Employee Defaults" help="employee-defaults" tabs={['General']} tab="General" setTab={() => {}} onOk={ok} onCancel={cancel} message={msg}
    open={open} onOpen={() => setOpen(true)} onClose={() => { cancel(); setOpen(false); }}>
    <div style={S.hint}>The reference could not open Employee Defaults until Payroll Setup was complete, so its tabs were not captured. Only the two defaults this preview uses for a new employee are shown; no invented tabs or tax tables.</div>
    <div style={{ ...S.grid, gridTemplateColumns: 'auto 180px', marginTop: 14 }}>
      <L>Pay method</L><Sel label="Default pay method" value={draft.employees.payMethod} onChange={x => edit(d => { d.employees.payMethod = x; })} options={['', 'Hourly', 'Salary', 'Hourly - Time Ticket']} />
      <L>Pay frequency</L><Sel label="Default pay frequency" value={draft.employees.payFrequency} onChange={x => edit(d => { d.employees.payFrequency = x; })} options={['', 'Weekly', 'Biweekly', 'Semimonthly', 'Monthly']} />
    </div>
    <p style={{ ...S.hint, marginTop: 14 }}>Payroll setup has its own wizard under Maintain &gt; Payroll. Singapore statutory defaults (CPF, SDL, SHG) belong to the payroll phase, not this defaults window.</p>
  </Frame>;
}

const COSTINGS = ['', 'FIFO', 'LIFO', 'Average Cost', 'Specific Unit'];

export function InventoryDefaultsDialog() {
  const [tab, setTab] = useState('General');
  const [open, setOpen] = useState(true);
  const { draft, edit, ok, cancel, msg } = useDraft();
  const v = draft.items;
  const accounts = accountOptions();
  const storedNote = <div role="note" style={{ ...S.hint, marginBottom: 8 }}>Default Item Class and the item GL Accts defaults are used when a new item opens. Other settings on these tabs are saved with this company, but not yet used by item or sales screens.</div>;
  const body = tab === 'General' ? <>
    <div style={S.group}><span style={S.legend}>UPC / SKU</span><Chk checked={v.allowDuplicateSku} onChange={x => edit(d => { d.items.allowDuplicateSku = x; })}>Allow duplicate values in the UPC / SKU field</Chk></div>
    <div style={S.group}><span style={S.legend}>Part Number</span><Chk checked={v.allowDuplicatePart} onChange={x => edit(d => { d.items.allowDuplicatePart = x; })}>Allow duplicate values in the Part Number field when the items' Preferred Vendors are the same</Chk></div>
    <div style={S.group}><span style={S.legend}>Item Class</span><div style={{ ...S.grid, gridTemplateColumns: 'auto 180px', marginTop: 4 }}>
      <L>Default Item Class:</L><Sel label="Default item class" value={v.defaultClass} onChange={x => edit(d => { d.items.defaultClass = x; })} options={['', ...ITEM_CLASSES]} />
      <span /><span style={S.hint}>Used as the default item class for new inventory items. This setting can be changed when you enter new items in Maintain Inventory Items.</span>
    </div></div>
  </> : tab === 'Ordering' ? <>
    <div style={S.group}><span style={S.legend}>Quantity Available</span><Chk checked={v.includeOpenPOs} onChange={x => edit(d => { d.items.includeOpenPOs = x; })}>Include purchase orders when calculating quantity available</Chk></div>
    <div style={S.group}><span style={S.legend}>Sales Invoice / Receipt Out of Stock Warning Message</span><Radios name="invoice-warning" value={v.invoiceWarning} onChange={x => edit(d => { d.items.invoiceWarning = x; })} options={WARNINGS} /></div>
    <div style={S.group}><span style={S.legend}>Sales Order / Proposal Out of Stock Warning</span><Radios name="order-warning" value={v.orderWarning} onChange={x => edit(d => { d.items.orderWarning = x; })} options={WARNINGS} /></div>
    <div style={S.group}><span style={S.legend}>Auto Creation of Purchase Orders</span>
      <Chk checked={v.autoDropShip} onChange={x => edit(d => { d.items.autoDropShip = x; })}>Enable auto creation of purchase orders for drop ship transactions (excluding Proposals)</Chk>
      <Chk checked={v.autoNonDropShip} onChange={x => edit(d => { d.items.autoNonDropShip = x; })}>Enable auto creation of purchase orders for non-drop ship transactions (excluding Proposals)</Chk>
    </div>
  </> : tab === 'GL Accts/Costing' ? <>
    <div style={S.hint}>These defaults are used when creating new items. Click in the cells to change an entry. An account missing from this company's chart stays blank rather than being invented.</div>
    <table style={{ ...S.table, marginTop: 6 }}><thead><tr><th style={S.th}>Item Class</th><th style={S.th}>GL Sales/Inc</th><th style={S.th}>GL Inventory</th><th style={S.th}>GL Cost Sales</th><th style={S.th}>Costing</th></tr></thead>
      <tbody>{ITEM_CLASSES.map(cls => {
        const row = v.gl[cls] ?? { sales: '', inventory: '', cogs: '', costing: '' };
        const setRow = (patch: Partial<typeof row>) => edit(d => { d.items.gl[cls] = { ...row, ...patch }; });
        return <tr key={cls}><td style={S.td}>{cls}</td>
          <td style={S.td}><Sel label={`${cls} sales account`} width="100%" value={row.sales} onChange={x => setRow({ sales: x })} options={accounts} /></td>
          <td style={S.td}><Sel label={`${cls} inventory account`} width="100%" value={row.inventory} onChange={x => setRow({ inventory: x })} options={accounts} /></td>
          <td style={S.td}><Sel label={`${cls} cost of sales account`} width="100%" value={row.cogs} onChange={x => setRow({ cogs: x })} options={accounts} /></td>
          <td style={S.td}><Sel label={`${cls} costing method`} width="100%" value={row.costing} onChange={x => setRow({ costing: x })} options={COSTINGS} /></td></tr>;
      })}</tbody></table>
    <div style={{ ...S.grid, gridTemplateColumns: 'auto 180px', marginTop: 10 }}>
      <L>GL Freight Account</L><Sel label="GL freight account" value={v.freightAccount} onChange={x => edit(d => { d.items.freightAccount = x; })} options={accounts} />
      <span /><span style={S.hint}>This GL link is for freight charges in Sales/Invoicing.</span>
    </div>
  </> : tab === 'Taxes/Shipping' ? <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
    <table style={S.table}><thead><tr><th style={S.th}>#</th><th style={S.th}>Description</th><th style={S.th}>Tax</th></tr></thead><tbody>
      {v.taxTypes.map((t, i) => <tr key={i}><td style={S.td}>{i + 1}</td><td style={S.td}><input style={{ ...S.inp, width: '100%' }} aria-label={`Tax type ${i + 1} description`} value={t.desc} onChange={e => edit(d => { d.items.taxTypes[i].desc = e.target.value; })} /></td><td style={S.td}><input type="checkbox" aria-label={`Tax type ${i + 1} taxable`} checked={t.taxable} onChange={e => edit(d => { d.items.taxTypes[i].taxable = e.target.checked; })} /></td></tr>)}
    </tbody></table>
    <table style={S.table}><thead><tr><th style={S.th}>#</th><th style={S.th}>Ship Method</th></tr></thead><tbody>
      {v.shipMethods.map((m, i) => <tr key={i}><td style={S.td}>{i + 1}</td><td style={S.td}><input style={{ ...S.inp, width: '100%' }} aria-label={`Ship method ${i + 1}`} value={m} onChange={e => edit(d => { d.items.shipMethods[i] = e.target.value; })} /></td></tr>)}
    </tbody></table>
    <div style={{ ...S.hint, gridColumn: '1 / -1' }}>Tax Type is used to classify Sales Taxes for reporting. Ship Method is used for shipping on invoices; Field 1 is the default.</div>
  </div> : tab === 'Custom Fields' ? <CustomFields value={v.custom} onChange={x => edit(d => { d.items.custom = x; })} />
  : <>
    <div style={S.hint}>Price Levels are used in sales transactions to establish different item pricing categories. Field 1 is the default. Calculation editing is not captured, so every row starts at No Calculation.</div>
    <table style={{ ...S.table, marginTop: 6 }}><thead><tr><th style={S.th}>Price Level</th><th style={S.th}>Level Name</th><th style={S.th}>Enabled</th><th style={S.th}>Default Calculation</th><th style={S.th}><span className="vh">Edit</span></th></tr></thead><tbody>
      {v.priceLevels.map((p, i) => <tr key={i}><td style={S.td}>Level {i + 1}</td><td style={S.td}><input style={{ ...S.inp, width: '100%' }} aria-label={`Price level ${i + 1} name`} value={p.name} onChange={e => edit(d => { d.items.priceLevels[i].name = e.target.value; })} /></td><td style={S.td}><input type="checkbox" aria-label={`Price level ${i + 1} enabled`} checked={p.enabled} onChange={e => edit(d => { d.items.priceLevels[i].enabled = e.target.checked; })} /></td><td style={S.td}>{p.calc}</td><td style={S.td}><button className="btn sm" disabled title="Price-level calculation editing was not captured">Edit</button></td></tr>)}
    </tbody></table>
  </>;
  return <Frame title="Inventory Item Defaults" help="item-defaults" tabs={['General', 'Ordering', 'GL Accts/Costing', 'Taxes/Shipping', 'Custom Fields', 'Price Levels']} tab={tab} setTab={setTab}
    onOk={ok} onCancel={cancel} message={msg} open={open} onOpen={() => setOpen(true)} onClose={() => { cancel(); setOpen(false); }}>{storedNote}{body}</Frame>;
}

export function JobDefaultsDialog() {
  const { draft, edit, ok, cancel, msg } = useDraft();
  const [open, setOpen] = useState(true);
  return <Frame title="Job Defaults" help="job-defaults" tabs={['Custom Fields']} tab="Custom Fields" setTab={() => {}} onOk={ok} onCancel={cancel} message={msg}
    open={open} onOpen={() => setOpen(true)} onClose={() => { cancel(); setOpen(false); }}>
    <CustomFields value={draft.jobs.custom} onChange={x => edit(d => { d.jobs.custom = x; })} />
  </Frame>;
}

export function StatementDefaultsDialog() {
  const [tab, setTab] = useState('Statement Print Options');
  const [open, setOpen] = useState(true);
  const { draft, edit, ok, cancel, msg } = useDraft();
  const v = draft.statements;
  const notice = <div style={{ ...S.hint, marginBottom: 8 }} role="note">Saved with this company, but not yet used: printed statements and invoices are not modelled in this preview, so these options do not change any form or posting.</div>;
  const body = tab === 'Statement Print Options' ? <>
    <div style={S.group}><span style={S.legend}>Activity and Balance Print Options</span>
      <div style={{ ...S.hint, marginBottom: 6 }}>Print statements for customer accounts with:</div>
      <Chk checked={v.printActivity} onChange={x => edit(d => { d.statements.printActivity = x; })}>Any activity since the last statement was printed</Chk>
      <div style={{ ...S.chk, marginTop: 4 }}><input type="checkbox" checked readOnly disabled aria-label="Balances at least (always required)" />Balances at least: $<Txt value={v.balanceAtLeast} onChange={x => edit(d => { d.statements.balanceAtLeast = x; })} width={70} label="Balances at least" /></div>
      <div style={{ ...S.chk, marginTop: 4 }}><input type="checkbox" checked readOnly disabled aria-label="At least one invoice past due (always required)" />At least one invoice <Txt value={v.invoiceDaysPastDue} onChange={x => edit(d => { d.statements.invoiceDaysPastDue = x; })} width={50} label="Invoice days past due" /> days past due</div>
      <div style={{ marginTop: 8 }}>
        <div style={{ ...S.grid, gridTemplateColumns: '120px 150px' }}><L>Negative balances:</L><Sel label="Negative balances" value={v.negativeBalances} onChange={x => edit(d => { d.statements.negativeBalances = x; })} options={NEGATIVE} /><L>Zero balances:</L><Sel label="Zero balances" value={v.zeroBalances} onChange={x => edit(d => { d.statements.zeroBalances = x; })} options={ZERO} /></div>
      </div>
    </div>
    <div style={S.group}><span style={S.legend}>Set Default Statement Type to:</span><Radios name="statement-type" value={v.statementType} onChange={x => edit(d => { d.statements.statementType = x; })} options={STATEMENT_TYPES} /></div>
    <div style={S.group}><span style={S.legend}>Company Print Option</span><Chk checked={v.printCompany} onChange={x => edit(d => { d.statements.printCompany = x; })}>Print your company name, address, phone number and fax number on invoices and statements</Chk></div>
  </> : <>
    <div style={S.hint}>Dunning message is based on the customer's oldest invoice.</div>
    <div style={{ ...S.grid, gridTemplateColumns: 'auto 1fr', marginTop: 12 }}>
      {[0, 1, 2].map(i => <span key={i} style={{ display: 'contents' }}>
        <L>Invoices &lt; <Txt value={v.dunningDays[i] ?? ''} onChange={x => edit(d => { d.statements.dunningDays[i] = x; })} width={44} label={`Dunning threshold ${i + 1}`} /> days overdue:</L>
        <textarea style={{ ...S.inp, width: '100%', height: 36, resize: 'vertical' }} aria-label={`Dunning message ${i + 1}`} value={v.dunning[i] ?? ''} onChange={e => edit(d => { d.statements.dunning[i] = e.target.value; })} />
      </span>)}
      <L>All other invoices:</L>
      <textarea style={{ ...S.inp, width: '100%', height: 36, resize: 'vertical' }} aria-label="Dunning message 4" value={v.dunning[3] ?? ''} onChange={e => edit(d => { d.statements.dunning[3] = e.target.value; })} />
    </div>
  </>;
  return <Frame title="Statement/Invoices Defaults" help="statement-defaults" tabs={['Statement Print Options', 'Dunning Messages']} tab={tab} setTab={setTab}
    foot="Saved with this company. These options do not change forms, printed statements or posting in this preview."
    onOk={ok} onCancel={cancel} message={msg} open={open} onOpen={() => setOpen(true)} onClose={() => { cancel(); setOpen(false); }}>{notice}{body}</Frame>;
}

export function GLDefaultsDialog() {
  const [tab, setTab] = useState('Rounding Account');
  const [open, setOpen] = useState(true);
  const { draft, edit, ok, cancel, msg } = useDraft();
  const v = draft.gl;
  const accounts = accountOptions('<Undefined Account>');
  const total = v.segments.reduce((n, s) => n + (Number(s.length) || 0), 0);
  const notice = <div style={{ ...S.hint, marginBottom: 8 }} role="note">Saved with this company, but not yet used: posting-date rules and retained-earnings defaults are not modelled in this preview, so the rounding account and account segments are stored for reference only.</div>;
  const body = tab === 'Rounding Account' ? <>
    <div style={{ ...S.hint, marginBottom: 8 }}>Rounding Account</div>
    <div style={{ ...S.grid, gridTemplateColumns: '80px 260px 1fr' }}>
      <L>Number</L><Sel label="Rounding account" value={v.roundingAccount} onChange={x => edit(d => { d.gl.roundingAccount = x; })} options={accounts} /><span>{liveChart().find(a => a.id === v.roundingAccount)?.desc ?? ''}</span>
    </div>
  </> : <>
    <div style={S.hint}>Account Structure: total includes the sum of the lengths plus the segment separators. Maximum account length is 15.</div>
    <table style={{ ...S.table, marginTop: 8 }}><thead><tr><th style={S.th} /><th style={S.th}>Segment Description</th><th style={S.th}>Length</th><th style={S.th}>Separator</th></tr></thead><tbody>
      {v.segments.map((s, i) => <tr key={i}><td style={S.td}>{i + 1}</td>
        <td style={S.td}><input style={{ ...S.inp, width: '100%' }} aria-label={`Segment ${i + 1} description`} value={s.desc} onChange={e => edit(d => { d.gl.segments[i].desc = e.target.value; })} /></td>
        <td style={S.td}><input style={{ ...S.inp, width: 55 }} aria-label={`Segment ${i + 1} length`} value={s.length} onChange={e => edit(d => { d.gl.segments[i].length = e.target.value.replace(/\D/g, '').slice(0, 2); })} /></td>
        <td style={S.td}><select style={S.inp} aria-label={`Segment ${i + 1} separator`} value={s.separator} onChange={e => edit(d => { d.gl.segments[i].separator = e.target.value; })}>{['', '-', '/', '.', ' '].map(o => <option key={o} value={o}>{o || ' '}</option>)}</select></td></tr>)}
    </tbody></table>
    <div style={{ marginTop: 8, textAlign: 'right' }}>Total Account Length: <strong>{total}</strong>{total > 15 && <> — over the 15-character maximum</>}</div>
  </>;
  return <Frame title="General Ledger Defaults" help="gl-defaults" tabs={['Rounding Account', 'Account Segments']} tab={tab} setTab={setTab}
    foot="Saved with this company. These options do not change forms, printed statements or posting in this preview."
    onOk={ok} onCancel={cancel} message={msg} open={open} onOpen={() => setOpen(true)} onClose={() => { cancel(); setOpen(false); }}>{notice}{body}</Frame>;
}
