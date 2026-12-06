import { useState } from 'react';
import type { CSSProperties } from 'react';
import { EMPLOYEES } from '../demo';

/* Captured layout from p-81-weekly-timesheet.png: title bar, inert in-window
   menus, toolbar, right-aligned caption, the two group boxes, the weekly grid
   and the footer info bar. Everything is synthetic and session-only. */

const S: Record<string, CSSProperties> = {
  win: { width: '100%', maxWidth: 860, border: '1px solid #2c4632', background: '#f4f1e6', margin: '12px 0', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '3px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 3, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, padding: 0 },
  menus: { display: 'flex', gap: 2, padding: '1px 6px', borderBottom: '1px solid #b9b3a0' },
  menu: { padding: '1px 9px', cursor: 'default' },
  bar: { display: 'flex', gap: 2, alignItems: 'flex-start', padding: '3px 6px', borderBottom: '1px solid #b9b3a0', flexWrap: 'wrap' },
  tool: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', border: '1px solid transparent', background: 'none', padding: '1px 5px', fontSize: 10, lineHeight: '11px', color: '#1c2733' },
  glyph: { fontSize: 14, lineHeight: '15px' },
  caption: { textAlign: 'right', fontWeight: 700, fontSize: 14, padding: '2px 12px', color: '#3b3a33', background: '#e9e4d2', borderBottom: '1px solid #b9b3a0' },
  body: { padding: '8px 10px 10px' },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '1px 4px', height: 20, boxSizing: 'border-box', font: 'inherit' },
  box: { border: '1px solid #9aa59a', background: '#f7f5ea', padding: '6px 8px 8px', margin: 0, minWidth: 0 },
  legend: { padding: '0 4px', fontSize: 12 },
  link: { color: '#2c4632', textDecoration: 'underline', cursor: 'default' },
  foot: { borderTop: '1px solid #b9b3a0', padding: '6px 8px', background: '#f4f1e6', color: '#7a7666', fontSize: 11 },
  info: { display: 'flex', gap: 6, alignItems: 'flex-start', border: '1px solid #b9b3a0', background: '#fff', padding: '5px 7px', marginTop: 8, fontSize: 11, lineHeight: '15px' },
};

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TEXT_COLS = 7;

function weekStart(iso: string): Date {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const mdy = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
const num = (v: string) => (Number(v) || 0);

type Row = { cust: string; custId: string; activity: string; status: string; type: string; rate: string; level: string; days: string[] };
const blankRow = (): Row => ({ cust: '', custId: '', activity: '', status: '', type: '', rate: '', level: '', days: ['', '', '', '', '', '', ''] });

const HEADERS = ['Customer / Job / Administrative?', 'Customer / Job ID', 'Activity Item ID', 'Billing status',
  'Billing type', 'Billing rate / amount', 'Pay level', ...WEEK_DAYS, 'Total hours'];

function TBtn({ icon, label, onClick, disabled, caret, title }: {
  icon: string; label: string; onClick?: () => void; disabled?: boolean; caret?: boolean; title?: string;
}) {
  return (
    <button type="button" style={{ ...S.tool, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer' }}
      onClick={onClick} disabled={disabled}
      title={title ?? (disabled ? `${label}: not available in this preview` : label)}>
      <span style={S.glyph} aria-hidden="true">{icon}</span>
      <span>{label}{caret ? ' ▾' : ''}</span>
    </button>
  );
}

export function WeeklyTimesheetWindow({ onClose }: { onClose?: () => void } = {}) {
  const [closed, setClosed] = useState(false);
  const [whose, setWhose] = useState('employee');
  const [employee, setEmployee] = useState(EMPLOYEES[0]?.id ?? '');
  const [week, setWeek] = useState('2026-12-05');
  const [rows, setRows] = useState<Row[]>(Array.from({ length: 7 }, blankRow));

  const start = weekStart(week);
  const days = WEEK_DAYS.map((_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const employeeName = EMPLOYEES.find(e => e.id === employee)?.name ?? '';

  const close = () => { if (onClose) onClose(); else setClosed(true); };
  const shiftWeek = (n: number) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + n * 7);
    setWeek(isoOf(d));
  };
  const setCell = (r: number, key: 'days', i: number, v: string) =>
    setRows(rs => rs.map((row, n) => (n === r ? { ...row, days: row.days.map((x, k) => (k === i ? v : x)) } : row)));
  const setField = (r: number, key: Exclude<keyof Row, 'days'>, v: string) =>
    setRows(rs => rs.map((row, n) => (n === r ? { ...row, [key]: v } : row)));

  const rowTotal = (r: Row) => r.days.reduce((n, v) => n + num(v), 0);
  const dayTotal = (i: number) => rows.reduce((n, r) => n + num(r.days[i]), 0);
  const grandTotal = rows.reduce((n, r) => n + rowTotal(r), 0);

  if (closed) {
    return (
      <section style={S.win} aria-label="Time Ticket Weekly Timesheet">
        <div style={S.title}><span>Time Ticket Weekly Timesheet Entry</span></div>
        <div style={S.foot}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> Nothing on this timesheet was saved.</div>
      </section>
    );
  }

  // Short rows: about seven weekly lines fit the captured grid height.
  const cellStyle: CSSProperties = { ...S.inp, width: '100%', height: 16, padding: '0 2px', fontSize: 11 };
  const employeeDisabled = whose === 'vendor';

  return (
    <section style={S.win} aria-label="Time Ticket Weekly Timesheet">
      <div style={S.title}>
        <span aria-hidden="true">◷</span><span>Time Ticket Weekly Timesheet Entry</span><span style={{ flex: 1 }} />
        <button type="button" style={S.tbBtn} disabled aria-label="Minimize" title="Preview: windows sit inside the page; there is nothing to minimise">_</button>
        <button type="button" style={S.tbBtn} disabled aria-label="Maximize" title="Preview: windows sit inside the page; there is nothing to maximise">▢</button>
        <button type="button" style={S.tbBtn} onClick={close} aria-label="Close"
          title="Close: leave the weekly timesheet; nothing is stored">✕</button>
      </div>
      <div style={S.menus} aria-label="Weekly timesheet menus">
        {['File', 'Edit', 'Go To', 'Window', 'Help'].map(m => <span key={m} style={S.menu} title={`${m}: this in-window menu is inert; the app menu bar above carries the working commands`}>{m}</span>)}
      </div>
      <div style={S.bar} role="toolbar" aria-label="Weekly timesheet toolbar">
        <TBtn icon="✖" label="Close" onClick={close} title="Close: leave the weekly timesheet; nothing is stored" />
        <TBtn icon="▤" label="New" disabled title="New: the timesheet is entered in the grid below and nothing is saved" />
        <TBtn icon="▦" label="List" disabled title="List: no time ticket has been saved in this session, so the list is empty" />
        <TBtn icon="▣" label="Save" disabled title="Save: saved time tickets are not modelled in this preview" />
        <TBtn icon="▣＋" label="Save & New" disabled title="Save & New: saved time tickets are not modelled in this preview" />
        <TBtn icon="🖨" label="Print" disabled title="Print: weekly timesheets are not printable in this preview" />
        <TBtn icon="⚙" label="Settings" disabled title="Settings: timesheet settings are not saved in this preview" />
        <TBtn icon="▷" label="Row" onClick={() => setRows(rs => [...rs, blankRow()])} caret title="Add another weekly timesheet row" />
        <TBtn icon="▭" label="Description" disabled title="Description: row descriptions are not stored in this preview" />
        <TBtn icon="🖨" label="Reports" disabled caret title="Reports: weekly timesheet reports are not printable in this preview" />
        <TBtn icon="?" label="Help" disabled title="Help: captured help topics are not wired into this window" />
      </div>
      <div style={S.caption}>Time Ticket Weekly Timesheet</div>

      <div style={S.body}>
        <fieldset style={{ ...S.box, width: 360, maxWidth: '100%' }}>
          <legend style={S.legend}>Whose Time Is To Be Billed?</legend>
          <div style={{ display: 'flex', gap: 24, marginBottom: 4 }}>
            <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" name="ts-whose" checked={whose === 'employee'} onChange={() => setWhose('employee')}
                title="Bill this weekly timesheet to an employee" /> Employee
            </label>
            <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" name="ts-whose" checked={whose === 'vendor'} onChange={() => setWhose('vendor')}
                title="Bill this weekly timesheet to a vendor instead of an employee" /> Vendor
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: 3, alignItems: 'center' }}>
            <label htmlFor="ts-employee">Employee ID:</label>
            <select id="ts-employee" style={{ ...S.inp, width: '100%', opacity: employeeDisabled ? 0.5 : 1 }} value={employee}
              disabled={employeeDisabled} onChange={e => setEmployee(e.target.value)}
              title={employeeDisabled ? 'Disabled while Vendor is chosen: vendor time tickets are not modelled in this preview' : 'Employee IDs come from the session employee list'}
              aria-describedby={employeeDisabled ? 'ts-vendor-why' : undefined}>
              {EMPLOYEES.length === 0 && <option value="">No employees</option>}
              {EMPLOYEES.map(e => <option key={e.id} value={e.id}>{e.id}</option>)}
            </select>
            <label htmlFor="ts-name">Employee name:</label>
            <input id="ts-name" style={{ ...S.inp, width: '100%', opacity: employeeDisabled ? 0.5 : 1 }} readOnly
              disabled={employeeDisabled} value={employeeName}
              title={employeeDisabled ? 'Disabled while Vendor is chosen: vendor time tickets are not modelled in this preview' : 'Read-only: the name follows the chosen employee ID'} />
            {employeeDisabled && (
              <span id="ts-vendor-why" style={{ gridColumn: '1 / -1', fontSize: 10.5, color: '#5a5648' }}>
                Vendor time tickets are not modelled in this preview; choose Employee to enter an employee timesheet.
              </span>
            )}
          </div>
          <button type="button" className="btn sm" style={{ marginTop: 8 }} disabled
            title="Copy Last Week: no week has been saved in this session, so there is nothing to copy">Copy Last Week</button>
        </fieldset>

        <fieldset style={{ ...S.box, marginTop: 8 }}>
          <legend style={S.legend}>Timesheet Entry</legend>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <label htmlFor="ts-week">Week including:</label>
            <input id="ts-week" type="date" style={{ ...S.inp, width: 130 }} value={week} onChange={e => setWeek(e.target.value || '2026-12-05')}
              title="Pick any day; the seven columns show the work week containing it" />
            <button type="button" className="btn sm" onClick={() => shiftWeek(-1)}
              title="Show the seven days of the previous week">&lt;&lt; Previous Week</button>
            <button type="button" className="btn sm" onClick={() => shiftWeek(1)}
              title="Show the seven days of the next week">Next Week &gt;&gt;</button>
            <span style={{ ...S.link, marginLeft: 'auto' }}
              title="How do I change the first day of my work week?: the reference opens its help topic; help is not wired into this preview">How do I change the first day of my work week?</span>
          </div>
        </fieldset>

        <div style={{ border: '1px solid #9aa59a', background: '#fff', marginTop: 8, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', font: '11px Tahoma, Verdana, sans-serif' }}>
            <thead>
              <tr>
                {HEADERS.map((h, i) => (
                  <th key={i} scope="col" style={{ borderRight: '1px solid #c9c3b0', borderBottom: '1px solid #7f8c9b', background: '#e9e4d2', padding: '2px 3px', fontSize: 10.5, fontWeight: 400, textAlign: 'left', verticalAlign: 'bottom', lineHeight: '12px' }}>
                    {i >= TEXT_COLS && i < TEXT_COLS + 7 ? `${WEEK_DAYS[i - TEXT_COLS]} ${mdy(days[i - TEXT_COLS])}` : h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {(['cust', 'custId', 'activity', 'status', 'type', 'rate', 'level'] as const).map(k => (
                    <td key={k} style={{ borderRight: '1px solid #e2ddcb', borderBottom: '1px solid #e2ddcb', padding: 0 }}>
                      <input style={cellStyle} value={r[k]} onChange={e => setField(ri, k, e.target.value)} aria-label={k === 'cust' ? 'Customer / Job / Administrative?' : k}
                        title="Editable text; kept in this session only" />
                    </td>
                  ))}
                  {r.days.map((v, i) => (
                    <td key={i} style={{ borderRight: '1px solid #e2ddcb', borderBottom: '1px solid #e2ddcb', padding: 0 }}>
                      <input style={{ ...cellStyle, textAlign: 'right' }} inputMode="decimal" value={v}
                        onChange={e => setCell(ri, 'days', i, e.target.value)} aria-label={`${WEEK_DAYS[i]} hours`}
                        title="Editable hours for this day; kept in this session only" />
                    </td>
                  ))}
                  <td style={{ borderBottom: '1px solid #e2ddcb', padding: 0 }}>
                    <input style={{ ...cellStyle, textAlign: 'right', background: '#f4f1e6' }} readOnly value={rowTotal(r).toFixed(2)}
                      aria-label="Total hours" title="Total hours: recomputed from the seven day cells" />
                  </td>
                </tr>
              ))}
              <tr>
                <th colSpan={TEXT_COLS} scope="row" style={{ textAlign: 'right', padding: '2px 6px', borderTop: '1px solid #7f8c9b', background: '#f7f5ea', fontWeight: 400 }}>Daily Hours</th>
                {days.map((_, i) => (
                  <td key={i} style={{ textAlign: 'right', padding: '2px 3px', borderTop: '1px solid #7f8c9b', borderLeft: '1px solid #e2ddcb', background: '#f7f5ea' }}>{dayTotal(i).toFixed(2)}</td>
                ))}
                <td style={{ textAlign: 'right', padding: '2px 3px', borderTop: '1px solid #7f8c9b', borderLeft: '1px solid #e2ddcb', background: '#f7f5ea' }}>{grandTotal.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style={S.info}>
          <span aria-hidden="true" style={{ color: '#2c4632', fontSize: 13, lineHeight: '15px' }}>ⓘ</span>
          <span>Each row in the Weekly Timesheet represents a week of daily tickets. To see the detail of a particular saved time ticket, use the List button to display all saved time tickets, and then open the ticket you wish to view from there.</span>
        </div>
      </div>
    </section>
  );
}
