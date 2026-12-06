import { useState } from 'react';
import type { CSSProperties } from 'react';

/* Captured layouts from p-78-calculate-finance-charges.png and
   p-79-void-existing-checks.png. Field placement, button order and the empty
   check grid follow the captures. Nothing is computed, posted or stored. */

const S: Record<string, CSSProperties> = {
  win: { width: 430, maxWidth: '100%', border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  wide: { width: 535 },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'pointer', padding: 0 },
  body: { padding: '10px 12px 12px' },
  layout: { display: 'flex', gap: 18, alignItems: 'flex-start' },
  left: { display: 'flex', flexDirection: 'column', gap: 6, width: 130 },
  btn: { border: '1px solid #7f8c9b', background: '#e4e0cf', color: '#1c2733', height: 22, padding: '0 14px', font: '11px Tahoma, Verdana, sans-serif', cursor: 'pointer' },
  fieldRow: { display: 'grid', gridTemplateColumns: '100px 130px 20px', gap: 4, alignItems: 'center', marginBottom: 6 },
  label: { fontSize: 11, textAlign: 'right' },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '1px 3px', height: 20, boxSizing: 'border-box', font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733', width: '100%' },
  lookup: { border: '1px solid #7f8c9b', background: '#e4e0cf', color: '#1c2733', width: 20, height: 20, padding: 0, font: '11px Tahoma, Verdana, sans-serif', cursor: 'pointer' },
  btnOff: { border: '1px solid #b9b3a0', background: '#eeeade', color: '#8f8a7a', height: 22, padding: '0 14px', font: '11px Tahoma, Verdana, sans-serif', cursor: 'default' },
  msg: { margin: '8px 0 0', fontSize: 11, lineHeight: '15px', color: '#7a2e23' },
  note: { margin: '8px 0 0', fontSize: 11, lineHeight: '15px', color: '#7a7666' },
  top: { display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', marginBottom: 8 },
  gridWrap: { border: '1px solid #7f8c9b', background: '#fff', minHeight: 120 },
  table: { width: '100%', borderCollapse: 'collapse', background: '#fff', font: '11px Tahoma, Verdana, sans-serif' },
  th: { border: '1px solid #9aa59a', background: '#dcd6c4', padding: '2px 4px', fontWeight: 400, textAlign: 'left', whiteSpace: 'nowrap' },
  foot: { display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 10 },
  closed: { padding: '6px 10px', fontSize: 11, color: '#3b3a33' },
};

const LOOKUP_TITLE = 'Lookup: the captured company has no customer or account list to look up in this preview';
const PICKER_TITLE = 'Date picker: enter the date directly; the calendar is not modelled in this preview';

function TitleBar({ title, onClose, closed }: { title: string; onClose?: () => void; closed: boolean }) {
  return (
    <div style={S.title}>
      <span>{title}</span><span style={{ flex: 1 }} />
      {!closed && (
        <button type="button" style={S.tbBtn} onClick={() => onClose?.()} aria-label="Close" title="Close this window; nothing is stored">✕</button>
      )}
    </div>
  );
}

export function FinanceChargeDialog({ onClose }: { onClose?: () => void } = {}) {
  const [closed, setClosed] = useState(false);
  const [starting, setStarting] = useState('');
  const [ending, setEnding] = useState('');
  const [mask, setMask] = useState('');
  const [date, setDate] = useState('2026-12-05');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  if (closed) {
    return (
      <section style={S.win} aria-label="Calculate Finance Charges">
        <TitleBar title="Calculate Finance Charges" closed />
        <div style={S.closed}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> No finance charges are calculated or posted.</div>
      </section>
    );
  }

  const ok = () => {
    setDone(false);
    if (starting && ending && starting.toLowerCase().localeCompare(ending.toLowerCase()) > 0) {
      setError('Starting Customer cannot be after Ending Customer.');
      return;
    }
    setError('');
    setDone(true);
  };

  return (
    <section style={S.win} aria-label="Calculate Finance Charges">
      <TitleBar title="Calculate Finance Charges" onClose={() => (onClose ? onClose() : setClosed(true))} closed={closed} />
      <div style={S.body}>
        <div style={S.layout}>
          <div style={S.left}>
            <button type="button" style={S.btn} onClick={ok} title="OK: validate the range; nothing is calculated or posted in this preview">OK</button>
            <button type="button" style={S.btn} title="Cancel: finance charges are not computed or posted in this preview, so there is nothing to cancel">Cancel</button>
            <button type="button" style={S.btnOff} disabled title="Help: captured help topics are not wired into this preview">Help</button>
            <button type="button" style={{ ...S.btn, marginTop: 12, padding: '0 4px', whiteSpace: 'nowrap' }} title="Starting Customer Only: selecting a single customer is not modelled in this preview">Starting Customer Only</button>
          </div>
          <div style={{ flex: 1 }}>
            <div style={S.fieldRow}>
              <label htmlFor="fc-start" style={S.label}>Starting Customer:</label>
              <input id="fc-start" style={S.inp} value={starting} onChange={e => setStarting(e.target.value)} aria-label="Starting Customer" />
              <button type="button" style={S.lookup} aria-label="Look up starting customer" title={LOOKUP_TITLE}>⌕</button>
            </div>
            <div style={S.fieldRow}>
              <label htmlFor="fc-end" style={S.label}>Ending Customer:</label>
              <input id="fc-end" style={S.inp} value={ending} onChange={e => setEnding(e.target.value)} aria-label="Ending Customer" />
              <button type="button" style={S.lookup} aria-label="Look up ending customer" title={LOOKUP_TITLE}>⌕</button>
            </div>
            <div style={S.fieldRow}>
              <label htmlFor="fc-mask" style={S.label}>Type Mask</label>
              <select id="fc-mask" style={{ ...S.inp, padding: 0 }} value={mask} onChange={e => setMask(e.target.value)} aria-label="Type Mask">
                <option value="">&nbsp;</option>
                <option value="all">All customers</option>
              </select>
              <span />
            </div>
            <div style={S.fieldRow}>
              <label htmlFor="fc-date" style={S.label}>Date</label>
              <input id="fc-date" type="date" style={S.inp} value={date} onChange={e => setDate(e.target.value)} aria-label="Date" />
              <button type="button" style={S.lookup} aria-label="Choose date" title={PICKER_TITLE}>▦</button>
            </div>
            {error && <p style={S.msg} role="alert">{error}</p>}
            {done && <p style={S.note}>Finance charges are not computed or posted in this preview; nothing is stored.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

export function VoidExistingChecks({ onClose }: { onClose?: () => void } = {}) {
  const [closed, setClosed] = useState(false);
  const [account, setAccount] = useState('');
  const [date, setDate] = useState('2026-12-05');

  const close = () => (onClose ? onClose() : setClosed(true));

  if (closed) {
    return (
      <section style={{ ...S.win, ...S.wide }} aria-label="Void Existing Checks">
        <TitleBar title="Void Existing Checks" closed />
        <div style={S.closed}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> No checks are voided.</div>
      </section>
    );
  }

  return (
    <section style={{ ...S.win, ...S.wide }} aria-label="Void Existing Checks">
      <TitleBar title="Void Existing Checks" onClose={close} closed={closed} />
      <div style={S.body}>
        <div style={S.top}>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <label htmlFor="vc-account" style={{ fontSize: 11 }}>Account ID:</label>
            <input id="vc-account" style={{ ...S.inp, width: 150 }} value={account} onChange={e => setAccount(e.target.value)} aria-label="Account ID" />
            <button type="button" style={S.lookup} aria-label="Look up account" title={LOOKUP_TITLE}>⌕</button>
          </div>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginLeft: 'auto' }}>
            <label htmlFor="vc-date" style={{ fontSize: 11 }}>Void Date:</label>
            <input id="vc-date" type="date" style={{ ...S.inp, width: 130 }} value={date} onChange={e => setDate(e.target.value)} aria-label="Void Date" />
            <button type="button" style={S.lookup} aria-label="Choose void date" title={PICKER_TITLE}>▦</button>
          </div>
        </div>
        <div style={S.gridWrap}>
          <table style={S.table}>
            <thead>
              <tr>
                {['Number', 'Date', 'Source', 'Amount', 'Payee'].map(h => <th key={h} style={S.th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr><td style={{ height: 110 }} colSpan={5}>&nbsp;</td></tr>
            </tbody>
          </table>
        </div>
        <div style={S.foot}>
          <button type="button" style={S.btnOff} disabled title="Void: no checks are available in this synthetic company, so there is nothing to void">Void</button>
          <button type="button" style={S.btn} onClick={close} title="Close this window; no checks are voided">Close</button>
          <button type="button" style={S.btnOff} disabled title="Help: captured help topics are not wired into this preview">Help</button>
        </div>
      </div>
    </section>
  );
}
