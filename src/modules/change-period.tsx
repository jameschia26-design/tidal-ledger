import { useState } from 'react';
import { PERIODS, setCurrentPeriod } from '../demo';
import { openHelp } from '../ui/help';

/* Captured layout from p-58-change-accounting-period.png. The titlebar, button
   row, instructional paragraph and the three right-hand boxes follow the
   capture. The 24 period rows are derived locally from the demo company's
   calendar (Jan 2026 – Dec 2027); the current period comes from demo data.
   Nothing here writes to a company file. */

const S: Record<string, React.CSSProperties> = {
  win: { width: 465, border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'default', padding: 0 },
  body: { padding: '8px 10px 10px' },
  toolRow: { display: 'flex', gap: 10, alignItems: 'flex-start', margin: '2px 0 10px' },
  tool: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', border: '1px solid transparent', background: 'none', padding: 0, font: 'inherit', fontSize: 11, lineHeight: '13px', color: '#1c2733', cursor: 'pointer' },
  glyph: { fontSize: 15, lineHeight: '17px' },
  para: { margin: '0 0 10px', lineHeight: '16px', fontSize: 11 },
  cols: { display: 'grid', gridTemplateColumns: '205px minmax(0,1fr)', gap: 26 },
  label: { margin: '0 0 2px', fontSize: 11 },
  list: { height: 360, overflowY: 'auto', border: '1px solid #7f8c9b', background: '#fff' },
  row: { display: 'block', width: '100%', textAlign: 'left', border: 0, background: 'transparent', padding: '0 2px', height: 15, font: '11px Tahoma, Verdana, sans-serif', fontWeight: 400, color: '#1c2733', cursor: 'pointer', whiteSpace: 'nowrap' },
  box: { border: '1px solid #9aa59a', background: '#fff', padding: '7px 8px', margin: '0 0 12px', fontSize: 11, lineHeight: '17px' },
  field: { border: '1px solid #7f8c9b', background: '#fff', padding: '2px 4px', height: 20, boxSizing: 'border-box', font: 'inherit', width: '100%' },
  foot: { borderTop: '1px solid #b9b3a0', padding: '6px 10px', marginTop: 10, fontSize: 11, color: '#3b3a33' },
};

const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short' });
const day = (d: number) => String(d).padStart(2, '0');
const fmt = (d: Date) => `${monthFmt.format(d)} ${day(d.getDate())}, ${d.getFullYear()}`;

// 24 calendar months, matching the reference list: "01 - Jan 01, 2026 to Jan 31, 2026".
const ROWS = Array.from({ length: 24 }, (_, i) => {
  const start = new Date(2026, i, 1);
  const end = new Date(2026, i + 1, 0);
  return { n: i + 1, start, end, label: `${String(i + 1).padStart(2, '0')} - ${fmt(start)} to ${fmt(end)}` };
});

const FISCAL_YEARS = ['January 1, 2026 to December 31, 2026', 'January 1, 2027 to December 31, 2027'];

function Glyph({ icon, color }: { icon: string; color: string }) {
  return <span aria-hidden="true" style={{ ...S.glyph, color, display: 'inline-block', width: 18, textAlign: 'center' }}>{icon}</span>;
}

export function ChangeAccountingPeriod({ onClose, onApply }: { onClose?: () => void; onApply?: (n: number) => void } = {}) {
  const current = PERIODS.find(p => p.status === 'Current')?.n ?? ROWS[11].n;
  const [pick, setPick] = useState(current);
  const [applied, setApplied] = useState(current);
  const [closed, setClosed] = useState(false);

  const selected = ROWS.find(r => r.n === pick) ?? ROWS[0];

  // Cancel discards the pending pick; the close box leaves the window.
  const cancel = () => setPick(applied);
  const close = () => { setPick(applied); if (onClose) onClose(); else setClosed(true); };
  const ok = () => {
    setApplied(pick);
    // The shell, journal and company screen all read the shared period list.
    setCurrentPeriod(pick);
    onApply?.(pick);
    onClose?.();
  };

  if (closed) {
    return (
      <section style={S.win} aria-label="Change Accounting Period">
        <div style={S.title}><span>Change Accounting Period</span></div>
        <div style={S.foot}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> Nothing was written to the company file.</div>
      </section>
    );
  }

  return (
    <section style={S.win} aria-label="Change Accounting Period">
      <div style={S.title}>
        <span>Change Accounting Period</span><span style={{ flex: 1 }} />
        <button type="button" style={S.tbBtn} onClick={close} aria-label="Close"
          title="Close: behaves like Cancel; nothing is written to the company file">✕</button>
      </div>
      <div style={S.body}>
        <div style={S.toolRow}>
          <button type="button" style={S.tool} onClick={cancel} title="Cancel: discard the selection">
            <Glyph icon="✖" color="#b3271e" /><span>Cancel</span>
          </button>
          <button type="button" style={S.tool} onClick={ok}
            title={`OK: set the current period to ${selected.label} until you leave this screen; the company file is not changed`}>
            <Glyph icon="✔" color="#2c7a2c" /><span>OK</span>
          </button>
          <button type="button" style={S.tool} onClick={() => openHelp('change-period')}
            title="Help: how this window works">
            <Glyph icon="?" color="#2c4632" /><span>Help</span>
          </button>
        </div>

        <p style={S.para}>To change your current accounting period, from the list select the period you want to operate in. Moving forward, you should do this at the beginning of each new accounting period. If a "lock" icon appears next to periods listed in the box, security has been turned on. This restricts certain Fig Tree users from working with transactions that fall in periods prior to the currently open one.</p>

        <div className="ph-stack" style={S.cols}>
          <div>
            <p style={S.label} id="open-periods-label">Open Accounting Periods:</p>
            <div style={S.list} role="listbox" aria-labelledby="open-periods-label">
              {ROWS.map(r => (
                <button key={r.n} type="button" role="option" aria-selected={pick === r.n}
                  style={{ ...S.row, background: pick === r.n ? '#1f3325' : 'transparent', color: pick === r.n ? '#fff' : '#1c2733' }}
                  onClick={() => setPick(r.n)}>
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p style={S.label}>Current Accounting Period:</p>
            <input style={S.field} readOnly value={selected.label} aria-label="Current Accounting Period" />
            {PERIODS.find(p => p.n === pick)?.status === 'Closed' && <p style={{ ...S.label, marginTop: 4, color: '#8a4b16' }} role="status">Period {pick} is Closed; OK makes it the current period for this session.</p>}

            <p style={{ ...S.label, marginTop: 26 }}>Open Fiscal Years:</p>
            <div style={S.box}>
              {FISCAL_YEARS.map(y => <div key={y}>{y}</div>)}
            </div>

            <p style={S.label}>Open Payroll Tax Years:</p>
            <div style={S.box}>
              {FISCAL_YEARS.map(y => <div key={y}>{y}</div>)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
