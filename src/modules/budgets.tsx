import { useState } from 'react';
import type { CSSProperties } from 'react';
import { ACCOUNTS } from '../demo';

/* Captured layout from p-72-maintain-budgets.png and p-73-budgets-file-menu.png.
   The titlebar, in-window menu row, toolbar order, filter group and the budget
   grid follow the captures. Nothing is written to a company file. */

const S: Record<string, CSSProperties> = {
  win: { width: 980, maxWidth: '100%', border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'visible' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'pointer', padding: 0 },
  menus: { display: 'flex', gap: 10, padding: '2px 8px', borderBottom: '1px solid #b9b3a0', background: '#ece7d6', fontSize: 11, alignItems: 'center' },
  menu: { font: 'inherit', border: 0, background: 'none', padding: '1px 3px', cursor: 'default', color: '#1c2733', fontSize: 11 },
  menuBtn: { font: 'inherit', border: '1px solid transparent', background: 'none', padding: '1px 4px', cursor: 'pointer', color: '#1c2733', fontSize: 11 },
  menuWrap: { position: 'relative' },
  drop: { position: 'absolute', top: '100%', left: 0, zIndex: 20, listStyle: 'none', margin: 0, padding: '2px 0', minWidth: 168, background: '#fff', border: '1px solid #7f8c9b', boxShadow: '2px 2px 4px rgba(0,0,0,.25)' },
  dropItem: { display: 'block', width: '100%', textAlign: 'left', border: 0, background: 'none', padding: '3px 12px', font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733', cursor: 'pointer', whiteSpace: 'nowrap' },
  bar: { display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start', padding: '3px 6px', borderBottom: '1px solid #b9b3a0', background: '#e9e4d2' },
  tool: { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', minWidth: 40, border: '1px solid transparent', background: 'none', padding: '1px 3px', font: 'inherit', fontSize: 10, lineHeight: '12px', color: '#1c2733', cursor: 'pointer' },
  glyph: { fontSize: 14, lineHeight: '15px' },
  body: { padding: '10px 12px 12px' },
  h1: { margin: '0 0 8px', fontSize: 15, fontWeight: 400, textAlign: 'right', color: '#3b3a33' },
  label: { fontSize: 11 },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '1px 3px', height: 20, boxSizing: 'border-box', font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733' },
  box: { border: '1px solid #9aa59a', background: '#e9e4d2', padding: '6px 8px', margin: '4px 0 8px', fontSize: 11 },
  legend: { padding: '0 4px', fontSize: 11 },
  table: { width: 1530, tableLayout: 'fixed', borderCollapse: 'collapse', background: '#fff', font: '11px Tahoma, Verdana, sans-serif' },
  th: { border: '1px solid #9aa59a', background: '#dcd6c4', padding: '2px 4px', fontWeight: 400, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden' },
  td: { border: '1px solid #c7c1ae', padding: '1px 3px', height: 21, boxSizing: 'border-box', overflow: 'hidden' },
  cellInp: { width: '100%', boxSizing: 'border-box', border: '1px solid #c7c1ae', background: 'transparent', padding: '0 2px', height: 17, font: '11px Tahoma, Verdana, sans-serif', textAlign: 'right' },
  note: { margin: '0 12px 8px', padding: '4px 8px', border: '1px solid #b9b3a0', background: '#fbf8ec', fontSize: 11, color: '#3b3a33' },
};

// Captured month headers. Ten months are shown; the fiscal year runs Jan–Dec.
const MONTHS = ['1/31/26', '2/28/26', '3/31/26', '4/30/26', '5/31/26', '6/30/26', '7/31/26', '8/31/26', '9/30/26', '10/31/26'];
const BAND = ['#ffffff', '#eef6e2'];

// Income-statement types in the synthetic chart. The reference chart has no
// income-statement accounts, so the captured grid starts empty here too.
const INCOME_TYPES = new Set(['Income', 'Revenue', 'Expense', 'Cost of Sales', 'Other Income', 'Other Expense']);
const ACCOUNT_ROWS = ACCOUNTS.filter(a => INCOME_TYPES.has(a.type)).map(a => ({ id: a.id, name: a.desc }));

const NOT_SAVED = 'Budgets are not stored in this preview; nothing is written to a company file.';

function TBtn({ icon, label, onClick, disabled, caret, title }: { icon: string; label: string; onClick?: () => void; disabled?: boolean; caret?: boolean; title: string }) {
  return (
    <button type="button" style={{ ...S.tool, opacity: disabled ? 0.5 : 1 }} onClick={onClick} disabled={disabled} title={title}>
      <span style={S.glyph} aria-hidden="true">{icon}</span>
      <span>{label}{caret ? ' ▾' : ''}</span>
    </button>
  );
}

export function BudgetsWindow({ onClose }: { onClose?: () => void } = {}) {
  const [closed, setClosed] = useState(false);
  const [fileOpen, setFileOpen] = useState(false);
  const [note, setNote] = useState('');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [type, setType] = useState('Income Statement Accounts');
  const [deptMask, setDeptMask] = useState('');
  const [inactive, setInactive] = useState(false);
  const [fiscalYear, setFiscalYear] = useState('01/01/2026 - 12/31/2026');
  const [cells, setCells] = useState<Record<string, string[]>>({});

  // Enabled-but-unmodelled commands say so inline instead of doing nothing.
  const unmodelled = (label: string) => { setFileOpen(false); setNote(`${label} is not modelled in this preview.`); };

  const close = () => { setFileOpen(false); setNote(''); if (onClose) onClose(); else setClosed(true); };
  const reset = () => { setName(''); setDesc(''); setType('Income Statement Accounts'); setDeptMask(''); setInactive(false); setFileOpen(false); setNote(''); setCells({}); };
  const row = (id: string) => cells[id] ?? MONTHS.map(() => '');
  const total = (id: string) => row(id).reduce((n, v) => n + (Number(v) || 0), 0);
  const setCell = (id: string, i: number, v: string) => setCells(cs => {
    const next = [...(cs[id] ?? MONTHS.map(() => ''))];
    next[i] = v;
    return { ...cs, [id]: next };
  });

  // Captured File menu: Open Note, Import and Print work; saving and file
  // transfer commands are greyed, as captured.
  const fileItems: { label: string; go?: () => void; hint?: string; on?: boolean }[] = [
    { label: 'New', go: reset },
    { label: 'Open Note', on: true, go: () => unmodelled('Open Note') },
    { label: 'Save', hint: `Save: ${NOT_SAVED}` },
    { label: 'Save As', hint: `Save As: ${NOT_SAVED}` },
    { label: 'Import', on: true, go: () => unmodelled('Import') },
    { label: 'Export to Excel', hint: 'Export to Excel: file export is not available in this preview' },
    { label: 'Add Attachments', hint: 'Attachments: files are not attached in this preview' },
    { label: 'Print', on: true, go: () => unmodelled('Print') },
    { label: 'Delete Budget', hint: 'Delete Budget: no saved budget exists in this preview' },
    { label: 'Close', go: close },
  ];

  if (closed) {
    return (
      <section style={S.win} aria-label="Maintain Budgets">
        <div style={S.title}><span>Maintain Budgets</span></div>
        <div style={{ borderTop: '1px solid #b9b3a0', padding: '5px 10px', marginTop: 8, fontSize: 11, color: '#3b3a33' }}>
          Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> {NOT_SAVED}
        </div>
      </section>
    );
  }

  return (
    <section style={S.win} aria-label="Maintain Budgets">
      <div style={S.title}>
        <span aria-hidden="true">▦</span><span>Maintain Budgets</span><span style={{ flex: 1 }} />
        <button type="button" style={S.tbBtn} disabled aria-label="Minimize" title="Preview: the window sits inside the page; there is nothing to minimise">_</button>
        <button type="button" style={S.tbBtn} disabled aria-label="Maximize" title="Preview: the window sits inside the page; there is nothing to maximise">▢</button>
        <button type="button" style={S.tbBtn} onClick={close} aria-label="Close" title="Close the Maintain Budgets window; nothing is stored">✕</button>
      </div>
      <div style={S.menus} aria-label="Budget menus">
        <div style={S.menuWrap}>
          <button type="button" style={{ ...S.menuBtn, background: fileOpen ? '#1f3325' : 'none', color: fileOpen ? '#fff' : '#1c2733' }}
            aria-haspopup="menu" aria-expanded={fileOpen} onClick={() => setFileOpen(o => !o)}>File</button>
          {fileOpen && (
            <ul role="menu" aria-label="File" style={S.drop}>
              {fileItems.map(it => (
                <li key={it.label} role="none">
                  <button type="button" role="menuitem" style={{ ...S.dropItem, opacity: it.go ? 1 : 0.55 }}
                    disabled={!it.go} title={it.hint} onClick={it.go}>{it.label}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {['Edit', 'Go To', 'Window', 'Help'].map(m => (
          <span key={m} style={S.menu} title="In-window menus are shown for placement only; the app menu bar above carries the working commands">{m}</span>
        ))}
      </div>
      <div style={S.bar} role="toolbar" aria-label="Maintain Budgets toolbar">
        <TBtn icon="✖" label="Close" onClick={close} title="Close the Maintain Budgets window; nothing is stored" />
        <TBtn icon="▤" label="New" onClick={reset} title="Clear the form to start a new budget; nothing is stored" />
        <TBtn icon="▣" label="Save" disabled title={`Save: ${NOT_SAVED}`} />
        <TBtn icon="▣" label="Save As" disabled title={`Save As: ${NOT_SAVED}`} />
        <TBtn icon="🖨" label="Print" onClick={() => unmodelled('Print')} title="Print: weekly budget reports are not modelled in this preview" />
        <TBtn icon="🗑" label="Delete" disabled title="Delete: no saved budget exists in this preview" />
        <TBtn icon="✎" label="Rename" disabled title="Rename: budgets are not stored in this preview" />
        <TBtn icon="⇩" label="Import" onClick={() => unmodelled('Import')} title="Import: budgets are not loaded from a file in this preview" />
        <TBtn icon="⇄" label="AutoFill" disabled title="AutoFill: filling the grid from a prior year is not in scope in this preview" />
        <TBtn icon="▦" label="Excel" disabled title="Excel: export is not available in this preview" />
        <TBtn icon="✎" label="Note" onClick={() => unmodelled('Note')} title="Note: budget notes are not stored in this preview" />
        <TBtn icon="🖩" label="Calc" disabled title="Calc: the calculator is a system tool, not part of this preview" />
        <TBtn icon="🖨" label="Reports" disabled caret title="Reports: budget reports are not printable in this preview; use Reports & Forms" />
        <TBtn icon="📎" label="Attachments" disabled caret title="Attachments: files are not attached in this preview" />
        <TBtn icon="?" label="Help" disabled title="Help: captured help topics are not wired into this window" />
      </div>
      {note && (
        <p style={S.note} role="status">{note}</p>
      )}
      <div style={S.body}>
        <h2 style={S.h1}>Maintain Budgets</h2>
        <div style={{ display: 'grid', gridTemplateColumns: '92px 235px 22px 22px', gap: 4, alignItems: 'center', marginBottom: 4 }}>
          <label htmlFor="budget-name" style={S.label}>Budget Name:</label>
          <select id="budget-name" style={{ ...S.inp, width: '100%' }} value={name} onChange={e => setName(e.target.value)} aria-label="Budget Name"
            title="Lookup list: no saved budgets exist in this preview">
            <option value="">(no saved budgets in this preview)</option>
          </select>
          <button type="button" style={{ ...S.inp, width: 22, padding: 0 }} disabled title="Previous record: no saved budgets exist in this preview" aria-label="Previous budget record">◀</button>
          <button type="button" style={{ ...S.inp, width: 22, padding: 0 }} disabled title="Next record: no saved budgets exist in this preview" aria-label="Next budget record">▶</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '92px 235px', gap: 4, alignItems: 'center', marginBottom: 8 }}>
          <label htmlFor="budget-desc" style={S.label}>Description:</label>
          <input id="budget-desc" style={{ ...S.inp, width: '100%' }} value={desc} onChange={e => setDesc(e.target.value)} aria-label="Description" />
        </div>
        <fieldset style={S.box}>
          <legend style={S.legend}>Account Filters</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center' }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span style={S.label}>Type:</span>
              <select style={{ ...S.inp, width: 180 }} value={type} onChange={e => setType(e.target.value)} aria-label="Account type">
                <option>Income Statement Accounts</option>
                <option>Balance Sheet Accounts</option>
              </select>
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span style={S.label}>Department Mask:</span>
              <input style={{ ...S.inp, width: 150 }} value={deptMask} onChange={e => setDeptMask(e.target.value)} aria-label="Department Mask" />
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={inactive} onChange={e => setInactive(e.target.checked)} />Show Inactive
            </label>
          </div>
        </fieldset>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
          <label htmlFor="budget-year" style={S.label}>View Fiscal Year:</label>
          <select id="budget-year" style={{ ...S.inp, width: 190 }} value={fiscalYear} onChange={e => setFiscalYear(e.target.value)} aria-label="View Fiscal Year">
            <option>01/01/2026 - 12/31/2026</option>
          </select>
        </div>
        <div style={{ height: 330, overflow: 'scroll', border: '1px solid #7f8c9b' }}>
          <table style={S.table}>
            <colgroup>
              <col style={{ width: 190 }} />
              <col style={{ width: 180 }} />
              <col style={{ width: 100 }} />
              {MONTHS.map(m => <col key={m} style={{ width: 106 }} />)}
            </colgroup>
            <thead>
              <tr>
                <th style={S.th}>Account ID</th>
                <th style={S.th}>Account Name</th>
                <th style={{ ...S.th, textAlign: 'right' }}>Total</th>
                {MONTHS.map(m => <th key={m} style={{ ...S.th, textAlign: 'right' }}>{m}</th>)}
              </tr>
            </thead>
            <tbody>
              {ACCOUNT_ROWS.length === 0 ? (
                // The captured company has no income statement accounts either; blank ruled rows match it.
                Array.from({ length: 12 }, (_, i) => (
                  <tr key={`blank-${i}`} style={{ background: BAND[i % 2] }}>
                    {Array.from({ length: MONTHS.length + 3 }, (_, j) => (
                      <td key={j} style={S.td} />
                    ))}
                  </tr>
                ))
              ) : ACCOUNT_ROWS.map((a, i) => (
                <tr key={a.id} style={{ background: BAND[i % 2] }}>
                  <td style={S.td}>{a.id}</td>
                  <td style={S.td}>{a.name}</td>
                  <td style={{ ...S.td, textAlign: 'right' }}>{total(a.id).toFixed(2)}</td>
                  {MONTHS.map((m, j) => (
                    <td key={m} style={S.td}>
                      <input type="number" step="0.01" style={S.cellInp} value={row(a.id)[j]}
                        onChange={e => setCell(a.id, j, e.target.value)} aria-label={`${a.name} ${m}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
