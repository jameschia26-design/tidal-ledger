import { useState } from 'react';
import type { SessionUser } from './auth';
import * as auth from './auth';
import { BrandMark, HeroArtwork, Wordmark } from './ui/common';

export default function SignIn({ onEnter, onDemo, onRecheck, onOperation, message: externalMessage }: {
  onEnter: (user: SessionUser) => void;
  onDemo: () => void;
  onRecheck: () => void;
  onOperation: (active: boolean) => void;
  message: string;
}) {
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');

  async function run(action: () => Promise<void>) {
    onOperation(true); setBusy(true); setMessage('');
    try { await action(); } catch (err) { setMessage(err instanceof Error ? err.message : 'Sign-in failed. Please try again.'); }
    finally { onOperation(false); setBusy(false); }
  }

  return (
    <main className="auth-page">
      <div className="auth-layout">
        <section className="auth-hero" aria-label="Fig Tree Overview">
          <div className="auth-hero-top">
            <div className="startup-brand">
              <BrandMark size={44} framed />
              <Wordmark />
            </div>
            <h2 className="auth-hero-title">Precision bookkeeping built for clarity.</h2>
            <p className="auth-hero-lead">
              Keep your chart of accounts, invoicing, purchasing, payroll, banking, and financial statements aligned in one calm workspace.
            </p>
          </div>
          <div className="auth-hero-visual">
            <HeroArtwork variant="auth" />
          </div>
          <ul className="auth-hero-points">
            <li><span>General Ledger</span><strong>Double-entry journal &amp; trial balance</strong></li>
            <li><span>Receivables &amp; Payables</span><strong>Invoices, bills, payments &amp; aging</strong></li>
            <li><span>Banking &amp; Payroll</span><strong>Reconciliation, checks &amp; pay runs</strong></li>
          </ul>
        </section>

        <section className="auth-card" aria-labelledby="auth-title">
          <div className="auth-card-brand">
            <BrandMark size={36} framed />
            <Wordmark />
          </div>
          <h1 id="auth-title">{step === 'password' ? 'Sign in' : 'Enter verification code'}</h1>
          <p className="auth-notice">
            Signed-in companies are saved to the server. Local sample mode stays in your browser; the sample company is not saved.
          </p>

          {step === 'password' ? (
            <>
              <form className="auth-form" onSubmit={e => {
                e.preventDefault();
                void run(async () => {
                  try {
                    const user = await auth.login(email, password);
                    if (user) onEnter(user);
                    else setStep('code');
                  } finally { setPassword(''); }
                });
              }}>
                <label className="fld">
                  <span>Email</span>
                  <input type="email" required maxLength={254} autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@company.com" />
                </label>
                <label className="fld">
                  <span>Password</span>
                  <input type="password" required maxLength={1024} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" />
                </label>
                <button className="btn primary" type="submit" disabled={busy}>Continue</button>
              </form>
              <div className="auth-divider">or</div>
              <button className="btn auth-google" type="button" disabled={busy} onClick={() => void run(async () => { window.location.assign(await auth.googleStart()); })}>
                Continue with Google
              </button>
            </>
          ) : (
            <>
              <p>Enter the 6-digit code sent to your email.</p>
              <form className="auth-form" onSubmit={e => {
                e.preventDefault();
                void run(async () => {
                  try {
                    const user = await auth.verify(code);
                    setCode('');
                    onEnter(user);
                  } catch (err) {
                    setCode('');
                    throw new Error(`${err instanceof Error ? err.message : 'Verification failed.'} Recheck session before retrying; verification may have succeeded.`);
                  }
                });
              }}>
                <label className="fld">
                  <span>Verification code</span>
                  <input type="text" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} placeholder="000000" />
                </label>
                <button className="btn primary" type="submit" disabled={busy}>Verify and continue</button>
              </form>
              <button className="link auth-back" type="button" disabled={busy} onClick={() => { setStep('password'); setCode(''); setMessage(''); }}>Back to sign in</button>
            </>
          )}

          {(message || externalMessage) && <p className="alert" role="alert">{message || externalMessage}</p>}

          <div className="auth-meta-row">
            <button className="link" type="button" disabled={busy} onClick={() => { setMessage(''); onRecheck(); }}>Recheck session</button>
          </div>
          <p className="auth-invite">Accounts and invitations require separate setup. Sign-in does not accept an invitation.</p>

          <div className="auth-divider">Explore without sign-in</div>
          <div className="auth-demo-box">
            <p>Demo only: synthetic data, no sign-in required. An existing server session is not signed out. Do not enter real data.</p>
            <button className="btn" type="button" disabled={busy} onClick={onDemo}>Enter demo only</button>
          </div>
        </section>
      </div>
    </main>
  );
}
