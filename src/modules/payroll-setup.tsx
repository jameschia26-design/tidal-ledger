import { useState } from 'react';
import { openHelp } from '../ui/help';

/* Captured layout from p-35-payroll-setup-wizard.png, with real content for
   Payroll Options (p-66/67/68) and Company Information (p-69/70/71). The three
   Payroll Options captures are three separate pages of one wizard. Every field
   is local state only: payroll setup is not stored and nothing is filed. */

const S: Record<string, React.CSSProperties> = {
  win: { border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'pointer', padding: 0 },
  head: { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px 10px', fontSize: 20, color: '#1f3325' },
  split: { display: 'grid', gridTemplateColumns: '200px minmax(0,1fr)', borderTop: '1px solid #b9b3a0', minHeight: 320 },
  steps: { borderRight: '1px solid #b9b3a0', background: '#f7f4e9', padding: '12px 8px', display: 'flex', flexDirection: 'column', gap: 2 },
  step: { display: 'flex', gap: 7, alignItems: 'center', border: '1px solid transparent', background: 'transparent', padding: '5px 7px', font: 'inherit', textAlign: 'left', cursor: 'pointer', color: '#2c4632' },
  subStep: { display: 'flex', gap: 7, alignItems: 'center', padding: '4px 7px 4px 22px', color: '#9a9384', cursor: 'default' },
  page: { padding: '10px 18px', background: '#fff', maxHeight: 420, overflowY: 'auto' },
  h2: { margin: '4px 0 14px', fontSize: 13, fontWeight: 700 },
  h3: { margin: '18px 0 10px', fontSize: 12, fontWeight: 700 },
  para: { lineHeight: '19px', margin: '0 0 14px' },
  phone: { display: 'flex', alignItems: 'center', gap: 5, lineHeight: '19px', margin: '0 0 14px' },
  list: { margin: '0 0 14px', paddingLeft: 22, lineHeight: '22px' },
  colList: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 18px', margin: '0 0 10px', paddingLeft: 22, lineHeight: '22px' },
  choice: { margin: '0 0 14px' },
  choiceHead: { display: 'flex', alignItems: 'baseline', gap: 14 },
  choiceBody: { paddingLeft: 22 },
  radioRow: { display: 'flex', alignItems: 'flex-start', gap: 6, margin: '0 0 8px' },
  link: { color: '#2c4632', textDecoration: 'underline', cursor: 'default', whiteSpace: 'nowrap' },
  row: { display: 'grid', gridTemplateColumns: '160px 220px', alignItems: 'center', gap: 8, margin: '0 0 8px' },
  rowLabel: { textAlign: 'right' },
  input: { fontSize: 12, padding: '2px 4px', border: '1px inset #b9b3a0', background: '#fff', font: 'inherit' },
  readonly: { fontSize: 12, padding: '2px 4px', border: '1px solid #b9b3a0', background: '#f0ede2', color: '#5b5748' },
  foot: { display: 'flex', alignItems: 'center', gap: 8, borderTop: '1px solid #b9b3a0', padding: '8px 10px', background: '#f4f1e6' },
  help: { border: 0, background: 'none', padding: 0, color: '#9a9384', textDecoration: 'none', cursor: 'default', font: 'inherit' },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
  dialog: { border: '1px solid #2c4632', background: '#f4f1e6', boxShadow: '2px 2px 6px rgba(0,0,0,0.35)', width: 380, font: '12px Tahoma, Verdana, sans-serif' },
  dialogTitle: { display: 'flex', alignItems: 'center', gap: 6, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '3px 6px', fontWeight: 700 },
  dialogBody: { display: 'flex', gap: 10, padding: '16px 14px' },
  dialogFoot: { display: 'flex', justifyContent: 'center', gap: 8, padding: '0 14px 14px' },
};

/* One entry per captured wizard page. The three Payroll Options captures keep
   the single "Payroll Options" rail entry highlighted (p-66/67/68), so the rail
   and the page sequence are separate lists. */
const PAGES = [
  { id: 'home', title: 'Home' },
  { id: 'options', title: 'Payroll Options' },
  { id: 'inhouse', title: 'Payroll Options — Do It Yourself In-House' },
  { id: 'other', title: 'Other Payroll Options' },
  { id: 'company', title: 'Company Information' },
  { id: 'benefits', title: 'Benefits' },
  { id: 'taxes', title: 'Taxes' },
  { id: 'complete', title: 'Setup Complete' },
] as const;

type PageId = (typeof PAGES)[number]['id'];

const NAV: { id: PageId; label: string; glyph: string; also?: PageId[] }[] = [
  { id: 'home', label: 'Home', glyph: '⌂' },
  { id: 'options', label: 'Payroll Options', glyph: '▤', also: ['inhouse', 'other'] },
  { id: 'company', label: 'Company Information', glyph: '▦' },
  { id: 'benefits', label: 'Benefits', glyph: '♡' },
  { id: 'taxes', label: 'Taxes', glyph: '%' },
  { id: 'complete', label: 'Setup Complete', glyph: '✓' },
];

const PLACEHOLDERS: Record<string, string> = {
  'benefits': 'This page is a placeholder for the captured Benefits step. Vacation, sick, insurance, retirement and flexible spending setup are not modelled, payroll setup is not stored, and nothing is filed.',
  'taxes': 'This page is a placeholder for the captured Taxes step. Tax accounts and local taxes are not collected, payroll setup is not stored, and nothing is filed.',
  'complete': 'This page is a placeholder for the captured Setup Complete step. Payroll setup is not stored and nothing is filed.',
};

const US_STATES = ['AL', 'AK', 'AZ', 'CA', 'CO', 'FL', 'GA', 'IL', 'NY', 'NC', 'OH', 'PA', 'TN', 'TX', 'VA', 'WA'] as const;

function TBtn({ label, onClick, disabled, title, primary }: {
  label: string; onClick?: () => void; disabled?: boolean; title?: string; primary?: boolean;
}) {
  return (
    <button type="button" className={primary ? 'btn sm primary' : 'btn sm'} style={{ whiteSpace: 'nowrap' }} onClick={onClick} disabled={disabled}
      title={title ?? (disabled ? `${label}: not available in this preview` : label)}>
      {label}
    </button>
  );
}

function Dialog({ children, footer, label }: { children: React.ReactNode; footer: React.ReactNode; label: string }) {
  return (
    <div style={S.overlay}>
      <div style={S.dialog} role="dialog" aria-modal="true" aria-label={label}>
        <div style={S.dialogTitle}>
          <span aria-hidden="true">❖</span><span>{label}</span><span style={{ flex: 1 }} />
          <span aria-hidden="true" style={{ border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '12px', fontSize: 9, textAlign: 'center' }}>✕</span>
        </div>
        <div style={S.dialogBody}>{children}</div>
        <div style={S.dialogFoot}>{footer}</div>
      </div>
    </div>
  );
}

function Link({ children, title, help }: { children: React.ReactNode; title: string; help?: boolean }) {
  if (help) return <button type="button" style={{ ...S.link, border: 0, background: 'none', padding: 0, font: 'inherit', cursor: 'pointer' }} onClick={() => openHelp('payroll-setup')} title={title}>{children}</button>;
  return <span style={S.link} title={title}>{children}</span>;
}

function LearnMore({ about }: { about: string }) {
  return <Link help title={`Learn more about ${about}: opens the Payroll Setup Wizard help`}>Learn more</Link>;
}

function OrderNow({ service }: { service: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 4 }}>
      <span aria-hidden="true">✦</span>
      <Link title={`Order ${service} online now: external service, not wired into this preview`}>Order online now</Link>
    </span>
  );
}

function Phone() {
  return (
    <p style={S.phone}>
      <span aria-hidden="true">☎</span>
      <span>Call 1-800-336-1420 for more information.</span>
    </p>
  );
}

function Choice({ name, label, checked, onChange, order, learn, children }: {
  name: string; label: string; checked: boolean; onChange: () => void;
  order?: string; learn?: string; children?: React.ReactNode;
}) {
  return (
    <div style={S.choice}>
      <div style={S.choiceHead}>
        <input type="radio" name={name} aria-label={label} checked={checked} onChange={onChange}
          title={`${label}: local to this preview; nothing is stored or filed`} />
        <strong>{label}</strong>
        {order && <OrderNow service={order} />}
        <span style={{ flex: 1 }} />
        {learn && <LearnMore about={learn} />}
      </div>
      {children && <div style={S.choiceBody}>{children}</div>}
    </div>
  );
}

export function PayrollSetupWizard({ onClose }: { onClose?: () => void } = {}) {
  const [step, setStep] = useState(0);
  const [closed, setClosed] = useState(false);
  const [options, setOptions] = useState<'full' | 'inhouse'>('full');
  const [taxChoice, setTaxChoice] = useState<'update' | 'diy'>('update');
  const [fedId, setFedId] = useState('');
  const [stateId, setStateId] = useState('');
  const [state, setState] = useState('');
  const [suiId, setSuiId] = useState('');
  const [mealsTips, setMealsTips] = useState<'yes' | 'no'>('no');
  const [cancelPrompt, setCancelPrompt] = useState(false);
  const [stateRequired, setStateRequired] = useState(false);

  // Cancel and Save for Later both leave the wizard the same way: back to the
  // payroll workspace when the parent supplies onClose, otherwise collapsed here.
  const close = () => { if (onClose) onClose(); else setClosed(true); };
  // Every page past Home carries captured setup choices or entered IDs, so the
  // captured "save for later?" prompt (p-71) is raised on all of them.
  const requestCancel = () => setCancelPrompt(true);

  const page = PAGES[step];
  const last = step === PAGES.length - 1;
  const next = () => {
    if (page.id === 'company' && !state) { setStateRequired(true); return; }
    setStep(i => Math.min(PAGES.length - 1, i + 1));
  };

  return (
    <section style={S.win} aria-label="Payroll Setup Wizard">
      <div style={S.title}>
        <span aria-hidden="true">❖</span><span>Payroll Setup Wizard</span><span style={{ flex: 1 }} />
        <button type="button" style={S.tbBtn} onClick={close} aria-label="Close"
          title="Close: return to the payroll workspace; payroll setup is not stored">✕</button>
      </div>
      {closed ? (
        <div style={{ padding: '18px 14px', color: '#7a7666', fontSize: 12 }}>
          Wizard closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> Payroll setup is not stored and nothing is filed.
        </div>
      ) : (
        <>
          <div style={S.head}><span aria-hidden="true">🖨</span><span>Payroll Setup Wizard</span></div>
          <div style={S.split}>
            <nav style={S.steps} aria-label="Payroll setup steps">
              {NAV.map(n => {
                const active = n.id === page.id || (n.also?.includes(page.id) ?? false);
                return (
                  <div key={n.label}>
                    <button type="button" style={{ ...S.step, fontWeight: active ? 700 : 400, background: active ? '#e3ebf7' : 'transparent', color: active ? '#1f3325' : '#9a9384' }}
                      onClick={() => setStep(PAGES.findIndex(p => p.id === n.id))} title={`Go to ${n.label}; this preview stores no payroll setup`}>
                      <span aria-hidden="true">{n.glyph}</span><span>{n.label}</span>
                    </button>
                    {active && n.id === 'company' && (
                      <span style={S.subStep} title="Pay Types: pay types are not captured in this preview">
                        <span aria-hidden="true">▸</span><span>Pay Types</span>
                      </span>
                    )}
                  </div>
                );
              })}
            </nav>
            <div style={S.page}>
              <h2 style={S.h2}>{page.title}</h2>
              {page.id === 'home' ? (
                <>
                  <p style={S.para}>The Payroll Setup Wizard walks you through entering the payroll information for your company.</p>
                  <p style={S.para}>From this wizard you can:</p>
                  <ul style={S.list}>
                    <li><strong>Choose Payroll Options</strong> (Choose between Full Service or In-House solutions)</li>
                    <li><strong>Enter Company Information</strong> (Federal &amp; State Employer IDs, Pay Types, etc.)</li>
                    <li><strong>Set Up Benefits</strong> (Vacation, Sick, Insurance Plans, Retirement, Flexible Spending Accounts, etc.)</li>
                    <li><strong>Set Up Taxes</strong> (Select GL accounts for taxes you collect, Create local taxes)</li>
                  </ul>
                  <p style={S.para}>Click Next to begin setting up the payroll options for your company.</p>
                </>
              ) : page.id === 'options' ? (
                <>
                  <p style={S.para}>Before you can begin setting up payroll, choose whether you want to use our <strong>Full Service Payroll</strong> solution or our <strong>Do It Yourself In-House</strong> payroll option.</p>
                  <Phone />
                  <Choice name="payroll-option" label="Full Service Payroll" order="Full Service Payroll" learn="Full Service Payroll"
                    checked={options === 'full'} onChange={() => setOptions('full')}>
                    <p style={S.para}>Managed Payroll powered by CompuPay is our full-service payroll solution. Experienced professionals process payroll for you. Simply approve your payroll online and we do the rest. This solution includes:</p>
                    <ul style={S.colList}>
                      <li>Accurate, on-time tax deposits &amp; filings</li>
                      <li>Employee withholding calculations</li>
                      <li>Direct Deposit</li>
                      <li>Paycheck delivery, or print from your PC</li>
                      <li>Penalty-free guarantee</li>
                      <li>W-2 processing</li>
                    </ul>
                  </Choice>
                  <Choice name="payroll-option" label="Do It Yourself In-House" learn="Do It Yourself In-House"
                    checked={options === 'inhouse'} onChange={() => setOptions('inhouse')}>
                    <p style={S.para}>Select this option if you want to run payroll yourself. With this solution you can:</p>
                    <ul style={S.colList}>
                      <li>Enter employee information</li>
                      <li>Calculate payroll tax withholdings</li>
                      <li>Print paychecks</li>
                      <li>Run payroll reports</li>
                    </ul>
                  </Choice>
                  <p style={S.para}>You can choose to have us update your tax calculations (including formulas, regulatory changes, and limits) and provide you with tax forms. Plus, you can add direct deposit and e-filing for tax forms, including W-2s.</p>
                </>
              ) : page.id === 'inhouse' ? (
                <>
                  <p style={S.para}>Choose between our two different Do It Yourself In-House payroll options.</p>
                  <Phone />
                  <Choice name="inhouse-option" label="Tax Update Service" order="the Tax Update Service" learn="the Tax Update Service"
                    checked={taxChoice === 'update'} onChange={() => setTaxChoice('update')}>
                    <p style={S.para}>Run your own payroll while we update your payroll and tax information for you. This option includes:</p>
                    <ul style={S.list}>
                      <li>Up-to-date tax formulas. This means less setup and ensures accurate tax calculations because we track tax changes for you.</li>
                      <li>Over 250 updated federal and state payroll forms that are printable and signature-ready for filing.</li>
                    </ul>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 12px' }}>
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                        <input type="checkbox" style={{ marginTop: 2 }} title="I have already ordered Fig Tree Select Payroll or Fig Tree Simple Payroll: nothing is ordered or stored in this preview" />
                        <span>I have already ordered Fig Tree Select Payroll or Fig Tree Simple Payroll</span>
                      </label>
                    </div>
                  </Choice>
                  <Choice name="inhouse-option" label="Do It Yourself" learn="Do It Yourself payroll"
                    checked={taxChoice === 'diy'} onChange={() => setTaxChoice('diy')}>
                    <p style={S.para}>Enter all payroll information yourself. Choosing this option will require you to:</p>
                    <ul style={S.list}>
                      <li>Keep track of changes to tax laws, limits, and calculations.</li>
                      <li>Manually enter and maintain all payroll tax formulas.</li>
                      <li>Manually complete your payroll tax forms.</li>
                    </ul>
                  </Choice>
                </>
              ) : page.id === 'other' ? (
                <>
                  <p style={S.para}>Did you know we also offer <strong>Direct Deposit</strong> and <strong>e-filing</strong> options?</p>
                  <Phone />
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '0 0 10px' }}>
                    <h3 style={{ ...S.h3, margin: 0 }}>Direct Deposit</h3>
                    <span style={{ flex: 1 }} />
                    <LearnMore about="Direct Deposit" />
                  </div>
                  <p style={S.para}>You can add direct deposit to any in-house solution to make paying your employees even easier. Our direct deposit solution seamlessly integrates with Fig Tree.</p>
                  <p style={S.para}>
                    <span aria-hidden="true">✦ </span>
                    <Link title="Order Direct Deposit online now: external service, not wired into this preview">Order Direct Deposit online now</Link>
                  </p>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '0 0 10px' }}>
                    <h3 style={{ ...S.h3, margin: 0 }}>E-filing (available only as a part of Fig Tree Select Payroll)</h3>
                    <span style={{ flex: 1 }} />
                    <LearnMore about="E-filing" />
                  </div>
                  <p style={S.para}>We'll handle your federal and state payroll tax form filing and deposits for you. We'll also file your company's W-2s to the federal and state agencies; this will help speed up your tax form processing.</p>
                  <p style={{ ...S.para, display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                    <span>
                      <span aria-hidden="true">✦ </span>
                      <Link title="Order Fig Tree Select Payroll online now: external service, not wired into this preview">Order Fig Tree Select Payroll online now</Link>
                    </span>
                    <Link title="How do I register?: external service, not wired into this preview">How do I register?</Link>
                  </p>
                </>
              ) : page.id === 'company' ? (
                <>
                  <div style={S.row}>
                    <span style={S.rowLabel}>Company name:</span>
                    <span>SYNTHETIC PARITY FIXTURE</span>
                  </div>
                  <div style={S.row}>
                    <span style={S.rowLabel}>Federal Employer ID:</span>
                    <input style={S.input} value={fedId} onChange={e => setFedId(e.target.value)}
                      title="Federal Employer ID: local to this preview; nothing is stored or filed" />
                  </div>
                  <div style={S.row}>
                    <span style={S.rowLabel}>State Employer ID:</span>
                    <input style={S.input} value={stateId} onChange={e => setStateId(e.target.value)}
                      title="State Employer ID: local to this preview; nothing is stored or filed" />
                  </div>
                  <div style={S.row}>
                    <span style={S.rowLabel}><span style={{ color: '#b03030' }}>*</span> State:</span>
                    <select style={S.input} value={state} onChange={e => setState(e.target.value)} required
                      title="State: required. Local to this preview; nothing is stored or filed">
                      <option value="">— Select —</option>
                      {US_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div style={S.row}>
                    <span style={S.rowLabel}>State Unemployment ID:</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input style={S.input} value={suiId} onChange={e => setSuiId(e.target.value)}
                        title="State Unemployment ID: local to this preview; nothing is stored or filed" />
                      <Link help title="What is this?: opens the Payroll Setup Wizard help">What is this?</Link>
                    </span>
                  </div>
                  <div style={S.row}>
                    <span style={S.rowLabel}>State Unemployment Rate:</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={S.readonly} title="State Unemployment Rate: read-only in this preview; nothing is stored or filed">0.00000 %</span>
                      <Link help title="What is this?: opens the Payroll Setup Wizard help">What is this?</Link>
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '20px 0 0' }}>
                    <span>Do you want to record employee meals and tips?</span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <input type="radio" name="meals-tips" checked={mealsTips === 'yes'} onChange={() => setMealsTips('yes')}
                        title="Yes: local to this preview; nothing is stored or filed" /> Yes
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <input type="radio" name="meals-tips" checked={mealsTips === 'no'} onChange={() => setMealsTips('no')}
                        title="No: local to this preview; nothing is stored or filed" /> No
                    </label>
                    <Link help title="What is this?: opens the Payroll Setup Wizard help">What is this?</Link>
                  </div>
                  <p style={{ textAlign: 'right', margin: '48px 0 0', color: '#7a7666' }}><span style={{ color: '#b03030' }}>*</span> = required field</p>
                </>
              ) : (
                <p style={S.para}>{PLACEHOLDERS[page.id]}</p>
              )}
            </div>
          </div>
          <div style={S.foot}>
            <button type="button" className="btn sm" onClick={() => openHelp('payroll-setup')} title="Help: how this window works">? Help</button>
            <span style={{ flex: 1 }} />
            <TBtn label="Cancel" onClick={requestCancel} title="Cancel: asks whether to save the information for later" />
            <TBtn label="Save for Later" onClick={close} title="Save for Later: payroll setup is not stored, so this returns to the payroll workspace" />
            <TBtn label="‹ Back" onClick={() => setStep(i => Math.max(0, i - 1))} disabled={step === 0}
              title={step === 0 ? 'Back: already on the first step' : 'Back to the previous step'} />
            <TBtn label="Next ›" primary onClick={next} disabled={last}
              title={last ? 'Next: this is the last captured step; payroll setup is not stored' : 'Next to the following step'} />
          </div>
        </>
      )}
      {cancelPrompt && (
        <Dialog label="Fig Tree Accounting" footer={
          <>
            <button type="button" className="btn sm" onClick={() => { setCancelPrompt(false); close(); }}
              title="Yes: payroll setup is not stored, so this leaves the wizard and nothing is saved">Yes</button>
            <button type="button" className="btn sm" onClick={() => { setCancelPrompt(false); close(); }}
              title="No: payroll setup is not stored, so this leaves the wizard and nothing is saved">No</button>
            <button type="button" className="btn sm" onClick={() => setCancelPrompt(false)}
              title="Cancel: dismiss this prompt and stay in the wizard">Cancel</button>
          </>
        }>
          <span aria-hidden="true" style={{ fontSize: 20, color: '#c8a200' }}>?</span>
          <span>Do you want to save this information for later?</span>
        </Dialog>
      )}
      {stateRequired && (
        <Dialog label="Fig Tree Accounting" footer={
          <button type="button" className="btn sm" onClick={() => setStateRequired(false)}>OK</button>
        }>
          <span aria-hidden="true" style={{ fontSize: 20, color: '#c8a200' }}>⚠</span>
          <span>You must specify a State before continuing with payroll setup.</span>
        </Dialog>
      )}
    </section>
  );
}
