import { useState } from 'react';
import type { CSSProperties } from 'react';

/* Captured layout from p-74-sales-tax-wizard.png: titlebar, large percent mark,
   intro copy, the five-choice radio list and the Cancel/Back/Next footer.
   Sales tax setup is not modelled, so Next explains that instead of opening a form. */

const S: Record<string, CSSProperties> = {
  win: { width: 690, maxWidth: '100%', border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'pointer', padding: 0 },
  body: { padding: '14px 18px 10px', minHeight: 400 },
  head: { display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 12px' },
  pct: { fontSize: 38, lineHeight: '40px', color: '#4d7a58', fontWeight: 700 },
  h1: { margin: 0, fontSize: 19, fontWeight: 700, color: '#1c2733' },
  para: { margin: '0 0 12px', fontSize: 11, lineHeight: '16px' },
  question: { margin: '18px 0 10px 44px', fontSize: 11 },
  radios: { margin: '0 0 0 84px', display: 'grid', gap: 9 },
  radioRow: { display: 'flex', alignItems: 'center', gap: 7, fontSize: 11 },
  note: { margin: '12px 0 0 84px', padding: '6px 8px', border: '1px solid #c2a75a', background: '#fbf3d8', fontSize: 11, color: '#4a4127' },
  foot: { display: 'flex', alignItems: 'center', gap: 6, borderTop: '1px solid #b9b3a0', padding: '8px 10px', background: '#f4f1e6' },
  btn: { border: '1px solid #7f8c9b', background: '#f7f6f1', padding: '2px 14px', height: 22, font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733', cursor: 'pointer' },
};

const CHOICES = [
  'Set up a new sales tax',
  'Edit an existing sales tax or sales tax agency',
  'Delete a sales tax or sales tax agency',
  'View all sales taxes and associated agencies',
  'Close the sales tax wizard',
];

export function SalesTaxWizard({ onClose }: { onClose?: () => void } = {}) {
  const [closed, setClosed] = useState(false);
  const [choice, setChoice] = useState(0);
  const [note, setNote] = useState(false);

  const close = () => { if (onClose) onClose(); else setClosed(true); };
  // Next can only continue the two setup routes and the explicit close route.
  const canNext = choice === 0 || choice === 1 || choice === 4;
  const next = () => {
    if (!canNext) return;
    if (choice === 4) { close(); return; }
    setNote(true);
  };

  if (closed) {
    return (
      <section style={S.win} aria-label="Set Up Sales Taxes">
        <div style={S.title}><span>Set Up Sales Taxes</span></div>
        <div style={{ padding: '16px 14px', fontSize: 12, color: '#3b3a33' }}>
          Window closed. <button className="btn sm" onClick={() => { setClosed(false); setNote(false); }}>Reopen</button> No sales tax was created, changed or deleted.
        </div>
      </section>
    );
  }

  return (
    <section style={S.win} aria-label="Set Up Sales Taxes">
      <div style={S.title}>
        <span aria-hidden="true">▦</span><span>Set Up Sales Taxes</span><span style={{ flex: 1 }} />
        <button type="button" style={S.tbBtn} disabled aria-label="Minimize" title="Preview: the window sits inside the page; there is nothing to minimise">_</button>
        <button type="button" style={S.tbBtn} disabled aria-label="Maximize" title="Preview: the window sits inside the page; there is nothing to maximise">▢</button>
        <button type="button" style={S.tbBtn} onClick={close} aria-label="Close" title="Close the sales tax wizard; nothing is stored">✕</button>
      </div>
      <div style={S.body}>
        <div style={S.head}>
          <span style={S.pct} aria-hidden="true">%</span>
          <h2 style={S.h1}>Sales Taxes</h2>
        </div>
        <p style={S.para}>Sales taxes are amounts charged by a state, county, locality or other agency on items that you sell to your customers. Most service-based businesses do not collect sales taxes.</p>
        <p style={S.para}>If you sell items, you will need to set up how these sales taxes are calculated.</p>
        <p style={S.question}>What would you like to do?</p>
        <div role="radiogroup" aria-label="Sales tax task" style={S.radios}>
          {CHOICES.map((label, i) => (
            <label key={label} style={S.radioRow}>
              <input type="radio" name="sales-tax-task" checked={choice === i}
                onChange={() => { setChoice(i); setNote(false); }} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {note && (
          <p style={S.note} role="status">
            Sales tax setup is not modelled in this preview, so this wizard cannot continue.
            Nothing was created, edited or deleted; no company file is touched.
          </p>
        )}
      </div>
      <div style={S.foot}>
        <button type="button" style={{ ...S.btn, opacity: 0.5 }} disabled title="Help: captured sales tax help is not wired into this window">? Help</button>
        <span style={{ flex: 1 }} />
        <button type="button" style={S.btn} onClick={close} title="Cancel: leave the wizard; nothing is stored">Cancel</button>
        <button type="button" style={{ ...S.btn, opacity: 0.5 }} disabled title="Back: this is the first page of the wizard">‹ Back</button>
        <button type="button" style={{ ...S.btn, opacity: canNext ? 1 : 0.5 }} disabled={!canNext} onClick={next}
          title={canNext ? undefined : 'Next: only setting up, editing or closing a sales tax can continue in this preview'}>Next ›</button>
      </div>
    </section>
  );
}
