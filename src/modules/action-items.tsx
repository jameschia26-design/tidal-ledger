import { useState } from 'react';

/* Captured layout from p-34-action-items.png. The window chrome, toolbar order,
   date/filter row, status line, tabs and grid columns follow the capture. Every
   row below is synthetic: nothing is stored, scanned, mailed or printed. */

const S: Record<string, React.CSSProperties> = {
  win: { border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'default', padding: 0 },
  menu: { display: 'flex', gap: 14, padding: '2px 10px', borderBottom: '1px solid #b9b3a0', background: '#f4f1e6', fontSize: 12 },
  tool: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', border: '1px solid transparent', background: 'none', padding: '1px 6px', fontSize: 10, lineHeight: '11px', color: '#1c2733' },
  glyph: { fontSize: 14, lineHeight: '15px' },
  body: { padding: '8px 10px 10px' },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '1px 4px', height: 20, boxSizing: 'border-box', font: 'inherit' },
  status: { fontSize: 11, color: '#3b3a33', margin: '4px 0 10px' },
  caption: { background: '#e9e4d2', border: '1px solid #b9b3a0', borderBottom: 0, textAlign: 'center', fontWeight: 700, fontSize: 13, padding: '2px 0', color: '#3b3a33' },
  th: { background: '#2c4632', color: '#fff', border: '1px solid #2c4632', padding: '2px 6px', textAlign: 'left', fontWeight: 700 },
  td: { border: '1px solid #9aa59a', background: '#fff', padding: '2px 6px', height: 19 },
  foot: { borderTop: '1px solid #b9b3a0', padding: '6px 8px', background: '#f4f1e6', color: '#7a7666', fontSize: 11 },
};

const TABS = ['Alerts', 'To Do', 'Events'] as const;
type Tab = (typeof TABS)[number];

type Row = { kind: Tab; entered: string; forWhom: string; condition: string };

const ROWS: Row[] = [
  { kind: 'Alerts', entered: '12/05/2026', forWhom: 'Sample Customer 01', condition: 'Invoice SYN-1042 is past due' },
  { kind: 'Alerts', entered: '12/05/2026', forWhom: 'Sample Vendor 02', condition: 'Bill SYN-2088 is past due' },
  { kind: 'Alerts', entered: '12/04/2026', forWhom: 'Demo Employee 03', condition: 'Paycheck for period 12 is unprinted' },
  { kind: 'To Do', entered: '12/05/2026', forWhom: 'Sample Customer 04', condition: 'Call about quote SYN-Q-17' },
  { kind: 'To Do', entered: '12/04/2026', forWhom: 'Sample Vendor 05', condition: 'Reconcile receipt for PO SYN-31' },
  { kind: 'Events', entered: '12/05/2026', forWhom: 'Synthetic Company', condition: 'Month-end close reminder' },
  { kind: 'Events', entered: '12/06/2026', forWhom: 'Synthetic Company', condition: 'Scheduled data review' },
];

const FILTERS = [
  'All To Do\'s and Events',
  'All Alerts',
  'All To Do\'s',
  'All Events',
] as const;

const STATUS = 'Filtered to display event types of no activities, selected A/R transactions, selected A/P transactions, and paychecks.';

// Caption follows the editable date field (MM/DD/YYYY); the weekday is derived, not stored.
function captionFor(date: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date.trim());
  if (!m) return date;
  const d = new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
  if (Number.isNaN(d.getTime()) || d.getMonth() !== Number(m[1]) - 1 || d.getDate() !== Number(m[2])) return date;
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function TBtn({ icon, label, onClick, disabled, title }: {
  icon: string; label: string; onClick?: () => void; disabled?: boolean; title?: string;
}) {
  return (
    <button type="button" style={{ ...S.tool, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }}
      onClick={onClick} disabled={disabled}
      title={title ?? (disabled ? `${label}: not available in this preview` : label)}>
      <span style={S.glyph} aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

export function ActionItems() {
  const [closed, setClosed] = useState(false);
  const [date, setDate] = useState('12/05/2026');
  const [filter, setFilter] = useState<string>(FILTERS[0]);
  const [tab, setTab] = useState<Tab>('Alerts');

  const filterKind: Tab | null = filter === 'All Alerts' ? 'Alerts' : filter === 'All To Do\'s' ? 'To Do' : filter === 'All Events' ? 'Events' : null;
  const rows = ROWS.filter(r => r.kind === tab && (!filterKind || filterKind === tab));

  return (
    <section style={S.win} aria-label="Action Items">
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>Action Items</span><span style={{ flex: 1 }} />
        <button type="button" style={S.tbBtn} disabled aria-label="Minimize" title="Preview: windows sit inside the page; there is nothing to minimise">_</button>
        <button type="button" style={S.tbBtn} disabled aria-label="Maximize" title="Preview: windows sit inside the page; there is nothing to maximise">▢</button>
        <button type="button" style={S.tbBtn} onClick={() => setClosed(true)} aria-label="Close"
          title="Close: collapse this window on screen; nothing is stored">✕</button>
      </div>
      <div style={S.menu} aria-label="Action Items menus">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} title={`${m}: this in-window menu is inert; the app menu bar above carries the working commands`}>{m}</span>)}
      </div>
      <div role="toolbar" aria-label="Action Items toolbar"
        style={{ display: 'flex', gap: 2, alignItems: 'flex-start', padding: '3px 6px', borderBottom: '1px solid #b9b3a0', flexWrap: 'wrap' }}>
        <TBtn icon="✖" label="Close" onClick={() => setClosed(true)} title="Close: collapse this window on screen; nothing is stored" />
        <TBtn icon="🖨" label="Print" disabled title="Print: action items are not printable in this preview; no printer is connected" />
        <TBtn icon="🗑" label="Delete" disabled title="Delete: every row here is synthetic and read-only, so there is nothing to delete" />
        <TBtn icon="↻" label="Recur" disabled title="Recur: recurring to do's and events are not modelled in this preview" />
        <TBtn icon="⚙" label="Options" disabled title="Options: action item and event log options are not modelled in this preview" />
        <TBtn icon="✉" label="E-mail" disabled title="E-mail: no mail client or network access is used in this preview" />
        <TBtn icon="⚑" label="Event" disabled title="Event: new events are not stored in this preview" />
        <TBtn icon="🔔" label="Alert" disabled title="Alert: new alerts are not stored in this preview" />
        <TBtn icon="?" label="Help" disabled title="Help: captured help topics are not wired into this window" />
      </div>
      {closed ? (
        <div style={{ ...S.foot, padding: '14px 10px' }}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> Nothing on this window was saved or sent.</div>
      ) : (
        <div style={S.body}>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <label htmlFor="ai-date">Date:</label>
            <input id="ai-date" style={{ ...S.inp, width: 90 }} value={date} onChange={e => setDate(e.target.value)}
              title="Synthetic demo date for this window only; changing it saves nothing" />
          </div>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
            <select style={{ ...S.inp, width: 220 }} value={filter} onChange={e => setFilter(e.target.value)}
              aria-label="Filter action items" title="Session-only filter for the synthetic rows below">
              {FILTERS.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
            <p style={{ ...S.status, margin: 0 }}>{STATUS}</p>
          </div>

          <div role="tablist" aria-label="Action Items views" style={{ display: 'flex', gap: 2, paddingLeft: 2 }}>
            {TABS.map(t => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                style={{
                  border: '1px solid #9aa59a', borderBottom: 0, borderTopLeftRadius: 4, borderTopRightRadius: 4,
                  padding: '2px 26px', font: 'inherit', cursor: 'pointer',
                  background: tab === t ? '#fff' : '#e9e4d2', fontWeight: tab === t ? 700 : 400,
                }}>{t}</button>
            ))}
          </div>
          <div style={S.caption}>{captionFor(date)}</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', font: 'inherit' }}>
            <thead>
              <tr>
                <th scope="col" style={{ ...S.th, width: '22%' }}>Date Entered</th>
                <th scope="col" style={{ ...S.th, width: '31%' }}>Alert For</th>
                <th scope="col" style={S.th}>Alert Condition</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={`${r.kind}|${r.forWhom}|${r.condition}`}>
                  <td style={S.td}>{r.entered}</td>
                  <td style={S.td}>{r.forWhom}</td>
                  <td style={S.td}>{r.condition}</td>
                </tr>
              ))}
              {!rows.length && <tr><td style={S.td} colSpan={3}>No synthetic rows match the selected filter.</td></tr>}
            </tbody>
          </table>
          <p style={{ ...S.foot, border: 0, padding: '10px 0 0' }}>Rows above are synthetic and shown for workflow placement only. Nothing on this window is saved or sent.</p>
        </div>
      )}
    </section>
  );
}
