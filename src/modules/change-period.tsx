import { useState } from 'react';
import { PERIODS, openFiscalYears, setCurrentPeriod } from '../demo';
import { openHelp } from '../ui/help';
import { WIN } from '../ui/win-theme';

/* Captured layout from p-58-change-accounting-period.png. The titlebar, button
   row, instructional paragraph and the three right-hand boxes follow the
   capture. The period rows come from the open company's own fiscal calendar, and
   the current period comes from the shared list the shell and journal read. */

const S: Record<string, React.CSSProperties> = {
  ...WIN,
  win: { ...WIN.win, width: 520, maxWidth: '100%' },
  toolRow: { display: 'flex', gap: 12, alignItems: 'flex-start', margin: '2px 0 12px' },
  tool: WIN.tbtn,
  glyph: WIN.tglyph,
  para: { margin: '0 0 12px', lineHeight: '17px', fontSize: 12.5, color: 'var(--ink-soft)' },
  cols: { display: 'grid', gridTemplateColumns: '220px minmax(0,1fr)', gap: 24 },
  label: { margin: '0 0 4px', fontSize: 12, fontWeight: 600, color: 'var(--ink-soft)' },
  list: { height: 360, overflowY: 'auto', border: '1px solid var(--line-strong)', borderRadius: 8, background: '#fff', padding: 4 },
  row: { display: 'block', width: '100%', textAlign: 'left', border: 0, background: 'transparent', padding: '4px 6px', borderRadius: 5, font: 'inherit', fontSize: 12, color: 'var(--ink)', cursor: 'pointer', whiteSpace: 'nowrap' },
  box: { border: '1px solid var(--line)', borderRadius: 9, background: 'var(--surface-quiet)', padding: '10px 12px', margin: '0 0 14px', fontSize: 12, lineHeight: '18px' },
  field: { ...WIN.inp, width: '100%' },
};

const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short' });
const day = (d: number) => String(d).padStart(2, '0');
const fmt = (d: Date) => `${monthFmt.format(d)} ${day(d.getDate())}, ${d.getFullYear()}`;

// One row per period of the open company, matching "01 - Jan 01, 2026 to Jan 31, 2026".
const rowsFor = () => PERIODS.map(p => ({
  n: p.n, start: new Date(`${p.start}T00:00:00Z`), end: new Date(`${p.end}T00:00:00Z`),
  status: p.status, label: `${String(p.n).padStart(2, '0')} - ${fmt(new Date(`${p.start}T00:00:00Z`))} to ${fmt(new Date(`${p.end}T00:00:00Z`))}`,
}));

function Glyph({ icon, color }: { icon: string; color: string }) {
  return <span aria-hidden="true" style={{ ...S.glyph, color, display: 'inline-block', width: 18, textAlign: 'center' }}>{icon}</span>;
}

export function ChangeAccountingPeriod({ onClose, onApply }: { onClose?: () => void; onApply?: (n: number) => void } = {}) {
  const current = PERIODS.find(p => p.status === 'Current')?.n ?? PERIODS[PERIODS.length - 1].n;
  const [pick, setPick] = useState(current);
  const [applied, setApplied] = useState(current);
  const [closed, setClosed] = useState(false);
  const ROWS = rowsFor();
  const FISCAL_YEARS = openFiscalYears();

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
            title={`OK: set the current period to ${selected.label} until you leave this screen; closing a period is what is saved with the company`}>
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
            <input id="change-period-current" name="currentPeriod" style={S.field} readOnly value={selected.label} aria-label="Current Accounting Period" />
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
