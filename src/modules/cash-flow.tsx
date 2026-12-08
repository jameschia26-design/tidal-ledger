import { useState } from 'react';
import type { CSSProperties } from 'react';
import { ACCOUNTS, CUSTOMERS, CUSTOMER_DETAILS, VENDORS, VENDOR_DETAILS, balances, cashFlowCsv, download, seedEntries } from '../demo';
import { openHelp } from '../ui/help';

/* Captured layout from p-84-cash-flow-manager.png: window chrome, in-window
   menu row, toolbar order, time frame row, tab strip, grid columns, totals
   panel and chart placement follow the capture. Wording and layout only; the
   rows and amounts come from this preview's synthetic demo fixtures.
   Nothing is stored and no cash flow is computed from a real company file. */

const DEMO_DATE = '2026-12-05';
const NOT_STORED = 'Nothing in this window is stored; closing it discards your changes.';
const DERIVED = 'The demo files record no unpaid invoices or bills, so incoming and outgoing rows are derived from the demo customer and vendor credit figures.';
const FOOTER = `${NOT_STORED} ${DERIVED}`;

const FRAMES = [
  ['7', 'Next 7 days'],
  ['14', 'Next 14 days'],
  ['30', 'Next 30 days'],
  ['60', 'Next 60 days'],
  ['90', 'Next 90 days'],
] as const;

// Shown once per browser session until dismissed; the flag never leaves memory.
let introSeen = false;

type TabName = 'Starting Cash' | 'Expected Incoming Cash' | 'Expected Outgoing Cash';
const TABS: TabName[] = ['Starting Cash', 'Expected Incoming Cash', 'Expected Outgoing Cash'];

type Row = { key: string; account: string; desc: string; amount: string; custom?: boolean };

const S: Record<string, CSSProperties> = {
  win: { position: 'relative', width: 900, maxWidth: '100%', border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'pointer', padding: 0 },
  menus: { display: 'flex', gap: 10, padding: '2px 8px', borderBottom: '1px solid #b9b3a0', background: '#ece7d6', fontSize: 11, alignItems: 'center' },
  menu: { padding: '1px 3px', fontSize: 11, cursor: 'default' },
  bar: { display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start', padding: '3px 6px', borderBottom: '1px solid #b9b3a0', background: '#e9e4d2' },
  tool: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', minWidth: 40, border: '1px solid transparent', background: 'none', padding: '1px 3px', font: 'inherit', fontSize: 10, lineHeight: '12px', color: '#1c2733', cursor: 'pointer' },
  glyph: { fontSize: 14, lineHeight: '15px' },
  body: { padding: '10px 12px 12px' },
  h1: { margin: '0 0 8px', fontSize: 15, fontWeight: 400, textAlign: 'right', color: '#3b3a33' },
  row: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 8 },
  label: { fontSize: 11 },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '1px 3px', height: 20, boxSizing: 'border-box', font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733' },
  range: { border: '1px solid #b9b3a0', background: '#ece7d6', padding: '1px 6px', font: '11px Tahoma, Verdana, sans-serif', color: '#3b3a33' },
  fieldset: { border: '1px solid #b9b3a0', margin: '0 0 8px', padding: '0 8px 8px', minWidth: 0 },
  btn: { border: '1px solid #7f8c9b', background: '#e4e0cf', color: '#1c2733', height: 22, padding: '0 12px', font: '11px Tahoma, Verdana, sans-serif', cursor: 'pointer' },
  tabStrip: { display: 'flex', gap: 2, margin: '6px 0 0', borderBottom: '1px solid #9aa59a' },
  tab: { border: '1px solid #9aa59a', borderBottom: 'none', background: '#e0dac8', padding: '3px 10px', font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733', cursor: 'pointer', borderRadius: '3px 3px 0 0' },
  tabOn: { background: '#fff', fontWeight: 700 },
  selRow: { display: 'flex', gap: 10, alignItems: 'center', padding: '6px 0 4px', fontSize: 11 },
  link: { border: 0, background: 'none', padding: 0, font: 'inherit', fontSize: 11, color: '#2c4632', textDecoration: 'underline', cursor: 'pointer' },
  gridWrap: { border: '1px solid #7f8c9b', background: '#fff', minHeight: 110 },
  table: { width: '100%', borderCollapse: 'collapse', background: '#fff', font: '11px Tahoma, Verdana, sans-serif' },
  th: { border: '1px solid #9aa59a', background: '#dcd6c4', padding: '2px 4px', fontWeight: 400, textAlign: 'left', whiteSpace: 'nowrap' },
  thNum: { border: '1px solid #9aa59a', background: '#dcd6c4', padding: '2px 4px', fontWeight: 400, textAlign: 'right', whiteSpace: 'nowrap' },
  td: { border: '1px solid #c7c1ae', padding: '1px 3px', height: 18 },
  tdNum: { border: '1px solid #c7c1ae', padding: '1px 3px', height: 18, textAlign: 'right', whiteSpace: 'nowrap' },
  detail: { border: '1px solid #7f8c9b', background: '#e4e0cf', color: '#1c2733', height: 16, padding: '0 5px', fontSize: 10, opacity: 0.5 },
  cellInp: { width: '100%', boxSizing: 'border-box', border: '1px solid #c7c1ae', background: '#fff', padding: '0 2px', height: 17, font: '11px Tahoma, Verdana, sans-serif' },
  cellNum: { width: '100%', boxSizing: 'border-box', border: '1px solid #c7c1ae', background: '#fff', padding: '0 2px', height: 17, font: '11px Tahoma, Verdana, sans-serif', textAlign: 'right' },
  below: { display: 'flex', gap: 14, alignItems: 'flex-start', marginTop: 10 },
  totals: { width: 210, border: '1px solid #9aa59a', background: '#ece7d6', padding: '6px 8px', fontSize: 11 },
  totalsTitle: { fontWeight: 700, marginBottom: 2 },
  totalsLine: { display: 'flex', justifyContent: 'space-between', gap: 6, padding: '1px 0' },
  totalsVal: { textAlign: 'right', minWidth: 84, fontVariantNumeric: 'tabular-nums' },
  legendItems: { display: 'flex', alignItems: 'center', gap: 12, marginLeft: 'auto', flexWrap: 'wrap', order: 2 },
  chartWrap: { flex: 1, minWidth: 0 },
  chartHead: { display: 'flex', alignItems: 'flex-end', gap: 6 },
  yAxis: { display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-end', height: 130, fontSize: 10, color: '#3b3a33', minWidth: 54 },
  bars: { flex: 1, display: 'flex', alignItems: 'flex-end', gap: 2, height: 130, borderLeft: '1px solid #9aa59a', borderBottom: '1px solid #9aa59a', padding: '0 4px', background: '#fbfaf5', backgroundImage: 'repeating-linear-gradient(to top, #c7c1ae 0 1px, transparent 1px 32px)' },
  group: { flex: 1, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 1, height: '100%' },
  xAxis: { display: 'flex', gap: 2, padding: '2px 4px 0 60px' },
  xLabel: { flex: 1, textAlign: 'center', fontSize: 10, color: '#3b3a33', whiteSpace: 'nowrap' },
  legendRow: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4, fontSize: 11, flexWrap: 'wrap' },
  introWrap: { position: 'absolute', inset: 6, background: '#f4f1e6', border: '1px solid #6b7d68', boxShadow: '2px 2px 8px rgba(0,0,0,.35)', display: 'flex', flexDirection: 'column', overflow: 'auto', zIndex: 2 },
  introBanner: { background: 'linear-gradient(#f0d37a,#e3b93f)', borderBottom: '1px solid #b9b3a0', padding: '10px 14px', fontWeight: 700, fontSize: 15, color: '#3b3a33' },
  introBody: { padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 },
  introBullet: { fontWeight: 700, fontSize: 13, color: '#1c2733' },
  introCallout: { border: '1px solid #7f8c9b', background: '#fbfaf5', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 },
  introShots: { display: 'flex', gap: 10 },
  introShot: { flex: 1, minHeight: 110, border: '2px solid #3c5c44', background: '#eef2f7', color: '#5f6f80', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 8, font: '11px Tahoma, Verdana, sans-serif' },
  introFoot: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', borderTop: '1px solid #b9b3a0' },
  closed: { padding: '6px 10px', fontSize: 11, color: '#3b3a33' },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = 86400000;
const startOf = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const longDate = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${d.getUTCFullYear()}`;
const shortDate = (d: Date) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
const money = (n: number, cents = true) => n.toLocaleString('en-US', {
  style: 'currency', currency: 'USD',
  minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0,
});

// Asset rows come from the synthetic chart: cash and receivable style accounts.
const ASSETS = ACCOUNTS.filter(a => /cash|receivable|asset|inventory/i.test(a.type));
const OPENING = balances(seedEntries(), DEMO_DATE, true);
const creditOf = (list: { id: string; credit: number }[], id: string) => list.find(d => d.id === id)?.credit ?? 0;

function baseRows(tab: TabName): Row[] {
  if (tab === 'Starting Cash') {
    return ASSETS.map(a => ({ key: a.id, account: a.id, desc: a.desc, amount: String(OPENING.get(a.id) ?? 0) }));
  }
  if (tab === 'Expected Incoming Cash') {
    return CUSTOMERS.map(c => ({ key: c.id, account: c.id, desc: c.name, amount: String(Math.round(creditOf(CUSTOMER_DETAILS, c.id) / 10)) }));
  }
  return VENDORS.map(v => ({ key: v.id, account: v.id, desc: v.name, amount: String(Math.round(creditOf(VENDOR_DETAILS, v.id) / 10)) }));
}

function TBtn({ icon, label, onClick, disabled, caret, title }: { icon: string; label: string; onClick?: () => void; disabled?: boolean; caret?: boolean; title: string }) {
  return (
    <button type="button" style={{ ...S.tool, opacity: disabled ? 0.5 : 1 }} onClick={onClick} disabled={disabled} title={title}>
      <span style={S.glyph} aria-hidden="true">{icon}</span>
      <span>{label}{caret ? ' ▾' : ''}</span>
    </button>
  );
}

export function CashFlowManager({ onClose, onReports }: { onClose?: () => void; onReports?: () => void } = {}) {
  const [closed, setClosed] = useState(false);
  const [tab, setTab] = useState<TabName>('Starting Cash');
  const [frame, setFrame] = useState('14');
  const [included, setIncluded] = useState<Record<string, boolean>>({});
  const [extra, setExtra] = useState<Record<string, Row[]>>({});
  const [series, setSeries] = useState({ balance: true, incoming: true, outgoing: true });
  const [tick, setTick] = useState(0);
  const [selected, setSelected] = useState('');
  const [intro, setIntro] = useState(() => { const show = !introSeen; introSeen = true; return show; });
  const [dontShow, setDontShow] = useState(false);

  const close = () => { if (onClose) onClose(); else setClosed(true); };
  const closeIntro = () => { if (dontShow) introSeen = true; setIntro(false); };
  const reset = () => { setIncluded({}); setExtra({}); setSelected(''); };
  const addRow = () => setExtra(x => ({
    ...x,
    [tab]: [...(x[tab] ?? []), { key: `r${Date.now()}`, account: '', desc: '', amount: '', custom: true }],
  }));
  const patchRow = (key: string, patch: Partial<Row>) => setExtra(x => ({
    ...x,
    [tab]: (x[tab] ?? []).map(r => (r.key === key ? { ...r, ...patch } : r)),
  }));

  const rowsFor = (t: TabName) => [...baseRows(t), ...(extra[t] ?? [])];
  const isIn = (t: TabName, r: Row) => included[`${t}|${r.key}`] !== false;
  const amountOf = (r: Row) => { const n = Number(r.amount); return Number.isFinite(n) ? n : 0; };
  const subtotal = (t: TabName) => rowsFor(t).reduce((n, r) => (isIn(t, r) ? n + amountOf(r) : n), 0);
  const setAll = (on: boolean) => setIncluded(included => {
    const next = { ...included };
    for (const t of TABS) for (const r of rowsFor(t)) next[`${t}|${r.key}`] = on;
    return next;
  });

  const days = Number(frame);
  const startDate = startOf(DEMO_DATE);
  const endDate = addDays(startDate, days);
  const rangeLabel = `${longDate(startDate)} to ${longDate(endDate)}`;

  const starting = subtotal('Starting Cash');
  const incoming = subtotal('Expected Incoming Cash');
  const outgoing = subtotal('Expected Outgoing Cash');
  const ending = starting + incoming - outgoing;

  // One bar per day across the chosen frame (capped so the chart stays
  // readable); cumulative so the three series share one scale.
  const barCount = Math.min(days, 20);
  const points = Array.from({ length: barCount }, (_, i) => {
    const f = (i + 1) / barCount;
    return {
      date: addDays(startDate, Math.round(((i + 1) * days) / barCount)),
      balance: starting + incoming * f - outgoing * f,
      incoming: incoming * f,
      outgoing: outgoing * f,
    };
  });
  const peak = Math.max(1, ...points.map(p => Math.max(p.balance, p.incoming, p.outgoing)));
  const niceMax = Math.max(500, Math.ceil(peak / 500) * 500);
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / niceMax) * 100))}%`;
  const seriesColor = { balance: '#9ab08f', incoming: '#b9c6b4', outgoing: '#6b7d68' };

  const rows = rowsFor(tab);
  const total = subtotal(tab);

  if (closed) {
    return (
      <section style={S.win} aria-label="Cash Flow Manager">
        <div style={S.title}><span>Cash Flow Manager</span></div>
        <div style={S.closed}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> {NOT_STORED}</div>
      </section>
    );
  }

  return (
    <section style={S.win} aria-label="Cash Flow Manager" data-refresh={tick}>
      <div style={S.title}>
        <span aria-hidden="true">▦</span><span>Cash Flow Manager</span><span style={{ flex: 1 }} />
        <button data-window="min" type="button" style={S.tbBtn} aria-label="Minimize" >_</button>
        <button data-window="max" type="button" style={S.tbBtn} aria-label="Maximize" >▢</button>
        <button type="button" style={S.tbBtn} onClick={close} aria-label="Close" title={`Close the Cash Flow Manager window; ${NOT_STORED}`}>✕</button>
      </div>
      <div style={S.menus} aria-label="Cash Flow Manager menus">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => (
          <span key={m} style={S.menu} title="In-window menus are shown for placement only; the app menu bar above carries the working commands">{m}</span>
        ))}
      </div>
      <div style={S.bar} role="toolbar" aria-label="Cash Flow Manager toolbar">
        <TBtn icon="✖" label="Close" onClick={close} title={`Close the Cash Flow Manager window; ${NOT_STORED}`} />
        <TBtn icon="▣" label="Save" disabled title={`Save: ${NOT_STORED}`} />
        <TBtn icon="🖨" label="Print" caret onClick={() => window.print()} title="Print: opens the browser print dialog for this window" />
        <TBtn icon="↺" label="Reset" caret onClick={reset} title="Reset: clear the Include ticks and any rows you added; the derived rows come back" />
        <TBtn icon="⇩" label="Excel" onClick={() => download('cash-flow.csv', cashFlowCsv(tab, rowsFor(tab).filter(r => isIn(tab, r)), subtotal(tab)))} title="Excel: writes the ticked rows of this tab to a CSV file that Excel opens" />
        <TBtn icon="↻" label="Refresh" onClick={() => setTick(t => t + 1)} title="Refresh: redraw the tracked rows from this session's synthetic demo data" />
        <TBtn icon="▦" label="Reports" caret disabled={!onReports} onClick={onReports} title={onReports ? 'Reports: open Reports & Forms at the Cash Flow report' : 'Reports: only available when this window is opened from the workspace'} />
        <TBtn icon="?" label="Help" onClick={() => openHelp('cash-flow')} title="Help: how this window works" />
      </div>
      <div style={S.body}>
        <h2 style={S.h1}>Cash Flow Manager</h2>
        <fieldset style={S.fieldset}>
          <legend style={S.legend}>Time frame</legend>
          <div style={S.row}>
            <label htmlFor="cf-frame" style={S.label}>Time frame:</label>
            <select id="cf-frame" style={{ ...S.inp, width: 140 }} value={frame} onChange={e => setFrame(e.target.value)} aria-label="Time frame (Cash Flow Manager)">
              {FRAMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <span style={S.range} aria-label="Date range">{rangeLabel}</span>
            <button type="button" style={{ ...S.btn, marginLeft: 'auto', opacity: 0.5 }} disabled title="Change Cash Flow Settings: the captured settings dialog is not modelled in this preview">Change Cash Flow Settings</button>
          </div>
          <div style={S.tabStrip} role="tablist" aria-label="Cash Flow Manager tabs">
            {TABS.map(t => (
              <button key={t} type="button" role="tab" aria-selected={tab === t}
                style={{ ...S.tab, ...(tab === t ? S.tabOn : {}) }} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <div style={S.selRow}>
            <span>Select:</span>
            <button type="button" style={S.link} onClick={() => setAll(true)} title="Tick every Include box in this grid">All</button>
            <button type="button" style={S.link} onClick={() => setAll(false)} title="Clear every Include box in this grid">None</button>
            <button type="button" style={{ ...S.link, marginLeft: 'auto' }} onClick={addRow} title="Append one blank editable row to this grid">+ Add new row</button>
          </div>
          <div style={S.gridWrap}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={{ ...S.th, width: 58 }}>Include</th>
                <th style={{ ...S.th, width: 62 }}>Details</th>
                <th style={{ ...S.th, width: 90 }}>Account ID</th>
                <th style={S.th}>Description</th>
                <th style={S.thNum}>Starting Balance</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key} onClick={() => setSelected(`${tab}|${r.key}`)}
                  style={{ background: selected === `${tab}|${r.key}` ? '#dfeade' : undefined }}>
                  <td style={S.td}>
                    <input type="checkbox" checked={isIn(tab, r)} aria-label={`Include ${r.desc || 'new row'}`}
                      onClick={e => e.stopPropagation()}
                      onChange={e => setIncluded(included => ({ ...included, [`${tab}|${r.key}`]: e.target.checked }))} />
                  </td>
                  <td style={S.td}>
                    <button type="button" style={S.detail} disabled title="Detail: drill-down to the transactions behind this row is not modelled in this preview">Detail</button>
                  </td>
                  <td style={S.td}>
                    {r.custom
                      ? <input style={S.cellInp} value={r.account} aria-label={`Account ID for ${r.key}`} onClick={e => e.stopPropagation()} onChange={e => patchRow(r.key, { account: e.target.value })} />
                      : r.account}
                  </td>
                  <td style={S.td}>
                    {r.custom
                      ? <input style={S.cellInp} value={r.desc} aria-label={`Description for ${r.key}`} onClick={e => e.stopPropagation()} onChange={e => patchRow(r.key, { desc: e.target.value })} />
                      : r.desc}
                  </td>
                  <td style={S.tdNum}>
                    {r.custom
                      ? <input style={S.cellNum} value={r.amount} inputMode="decimal" aria-label={`Starting Balance for ${r.key}`} onClick={e => e.stopPropagation()} onChange={e => patchRow(r.key, { amount: e.target.value })} />
                      : money(amountOf(r))}
                  </td>
                </tr>
              ))}
              <tr>
                <td style={{ ...S.td, textAlign: 'right' }} colSpan={4}>Total:</td>
                <td style={S.tdNum}>{money(total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        </fieldset>
        <div style={S.below}>
          <div style={S.totals}>
            <div style={S.totalsTitle}>Expected Cash Flow Totals</div>
            <div style={{ marginBottom: 4, color: '#3b3a33' }}>{rangeLabel}</div>
            <div style={S.totalsLine}><span>Starting cash:</span><span style={S.totalsVal}>{money(starting)}</span></div>
            <div style={S.totalsLine}><span>Incoming:</span><span style={S.totalsVal}>{money(incoming)}</span></div>
            <div style={S.totalsLine}><span>Outgoing:</span><span style={S.totalsVal}>{money(outgoing)}</span></div>
            <div style={S.totalsLine}><span>Ending cash:</span><span style={S.totalsVal}>{money(ending)}</span></div>
          </div>
          <div style={S.chartWrap} key={tick}>
            <div style={S.legendRow}>
              <span style={S.legendItems}>
                {([['balance', 'Balance'], ['incoming', 'Incoming'], ['outgoing', 'Outgoing']] as const).map(([k, label]) => (
                  <label key={k} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    <input type="checkbox" checked={series[k]} onChange={e => setSeries(s => ({ ...s, [k]: e.target.checked }))} />
                    {label}
                  </label>
                ))}
              </span>
              <button type="button" style={{ ...S.link, order: 1 }} onClick={() => openHelp('cash-flow')} title="Help: how this window works">How can I improve my cash flow?</button>
            </div>
            <div style={S.chartHead}>
              <div style={S.yAxis} aria-hidden="true"><span>{money(niceMax, false)}</span><span>$0</span></div>
              <div style={S.bars} role="img" aria-label={`Cash flow chart from ${rangeLabel}`}>
                {points.map(p => (
                  <div key={p.date.toISOString()} style={S.group}>
                    {series.balance && <div style={{ width: '22%', height: pct(p.balance), background: seriesColor.balance, border: '1px solid #3c5c44', boxSizing: 'border-box' }} title={`Balance ${money(p.balance)}`} />}
                    {series.incoming && <div style={{ width: '22%', height: pct(p.incoming), background: seriesColor.incoming, border: '1px solid #3c5c44', boxSizing: 'border-box' }} title={`Incoming ${money(p.incoming)}`} />}
                    {series.outgoing && <div style={{ width: '22%', height: pct(p.outgoing), background: seriesColor.outgoing, border: '1px solid #3c5c44', boxSizing: 'border-box' }} title={`Outgoing ${money(p.outgoing)}`} />}
                  </div>
                ))}
              </div>
            </div>
            <div style={S.xAxis} aria-hidden="true">
              {points.map(p => <span key={p.date.toISOString()} style={S.xLabel}>{shortDate(p.date)}</span>)}
            </div>
          </div>
        </div>
        <p style={S.foot}>{FOOTER}</p>
      </div>
      {intro && (
        <div style={S.introWrap} role="dialog" aria-modal="true" aria-labelledby="cf-intro-title" aria-label="Managing Your Cash Flow">
          <div style={S.title}>
            <span aria-hidden="true">▦</span><span>Managing Your Cash Flow</span><span style={{ flex: 1 }} />
            <button type="button" style={S.tbBtn} onClick={closeIntro} aria-label="Close" title="Close this introducing screen; the Cash Flow Manager stays open">✕</button>
          </div>
          <div id="cf-intro-title" style={S.introBanner}>Using the Cash Flow Manager</div>
          <div style={S.introBody}>
            <p style={{ margin: 0 }}>The Cash Flow Manager has been updated to help you better manage the cash coming in and going out of your business. This screen provides a brief overview of how you can use this tool to project your cash flow and make better business decisions.</p>
            <p style={S.introBullet}>▸ Know and anticipate your cash needs for now and the future</p>
            <div style={S.introCallout}>
              <div style={S.row}>
                <label htmlFor="cf-intro-frame" style={S.label}>Time frame:</label>
                <select id="cf-intro-frame" style={{ ...S.inp, width: 140 }} value={frame} onChange={e => setFrame(e.target.value)} aria-label="Time frame (introduction)">
                  {FRAMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <span style={S.range} aria-label="Date range (introduction)">{rangeLabel}</span>
              </div>
              <p style={{ margin: 0 }}>By simply changing the time frame, you can project your cash flow for as little as 7 days out to as long as 12 months out.</p>
            </div>
            <div style={S.introShots}>
              <div style={S.introShot}>Sample illustration</div>
              <div style={S.introShot}>Sample illustration</div>
            </div>
          </div>
          <div style={S.introFoot}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={dontShow} onChange={e => setDontShow(e.target.checked)} />
              Do not display this screen again
            </label>
            <button type="button" style={{ ...S.btn, marginLeft: 'auto' }} onClick={closeIntro} title="Close this introducing screen and show the Cash Flow Manager">Close</button>
          </div>
        </div>
      )}
    </section>
  );
}
