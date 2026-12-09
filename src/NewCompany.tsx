import { useEffect, useState } from 'react';
import { listCompanies } from './company';
import { duplicateCompanyNote } from './company-label';
import type { DemoCompany } from './demo';

// New Company, first page: the minimum Peachtree asks before creating files.
// Signed-in operators get the company saved to their PostgreSQL account; the
// demo workspace keeps it in this session only and says so.
export function NewCompanyDialog({ onClose, onCreate, binding, memberships }: {
  onClose: () => void;
  onCreate: (company: DemoCompany, tenant?: string) => void;
  binding?: string;
  memberships?: { tenant: string; role: string }[];
}) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [start, setStart] = useState('2027-01-01');
  const [method, setMethod] = useState('Accrual');
  const [posting, setPosting] = useState('Real Time');
  const [error, setError] = useState('');
  const [tenant, setTenant] = useState('');
  const tenants = memberships ?? [];
  const defaultTenant = tenants.find(m => m.role === 'admin')?.tenant ?? tenants[0]?.tenant ?? '';
  const chosenTenant = tenant || defaultTenant;
  const [existingNames, setExistingNames] = useState<string[]>([]);
  useEffect(() => {
    if (!binding) return;
    let live = true;
    listCompanies(binding)
      .then(rows => { if (live) setExistingNames(rows.map(c => c.name)); })
      .catch(() => { /* the duplicate note is a hint; a failed list must not block creation */ });
    return () => { live = false; };
  }, [binding]);
  const duplicateNote = duplicateCompanyNote(name, existingNames);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError('Company name is required.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { setError('Fiscal year start must be YYYY-MM-DD.'); return; }
    if (binding && tenants.length > 1 && !chosenTenant) { setError('Choose a workspace for this company.'); return; }
    const [y, m, d] = start.split('-').map(Number);
    const fiscalYear = `${m}/${d}/${y}`;
    onCreate({ name: name.trim(), address: address.trim(), phone: phone.trim(), fiscalYear, method, posting, fiscalYearStart: start }, binding && tenants.length > 1 ? chosenTenant : undefined);
  };
  return (
    <div className="overlay" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="new-co-title" onSubmit={submit}>
        <div className="dialog-title" id="new-co-title"><span aria-hidden="true">▦</span>New Company<button type="button" className="x" onClick={onClose} aria-label="Close New Company">✕</button></div>
        <p><strong>Enter the company details.</strong> Signed-in companies are saved to your Fig Tree account, and everyone in that workspace can open them. The sample workspace keeps this company open only until you leave it.</p>
        {binding && tenants.length > 1 && <label className="fld"><span>Workspace</span>
          <select id="new-company-workspace" name="workspace" value={chosenTenant} onChange={e => setTenant(e.target.value)}>
            {tenants.map(m => <option key={m.tenant} value={m.tenant}>Workspace {m.tenant.slice(0, 8)} — {m.role}</option>)}
          </select>
        </label>}
        <label className="fld"><span>Company name</span><input value={name} onChange={e => setName(e.target.value)} maxLength={80} autoFocus required /></label>
        {duplicateNote && <p className="muted" role="status">{duplicateNote}</p>}
        <label className="fld"><span>Address</span><input value={address} onChange={e => setAddress(e.target.value)} maxLength={120} /></label>
        <label className="fld"><span>Phone</span><input value={phone} onChange={e => setPhone(e.target.value)} maxLength={40} /></label>
        <label className="fld"><span>Fiscal year start</span><input type="date" value={start} onChange={e => setStart(e.target.value)} required /></label>
        <label className="fld"><span>Accounting method</span>
          <select value={method} onChange={e => setMethod(e.target.value)}><option>Accrual</option><option>Cash</option></select>
        </label>
        <label className="fld"><span>Posting method</span>
          <select value={posting} onChange={e => setPosting(e.target.value)}><option>Real Time</option><option>Batch</option></select>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="row-end">
          <button className="btn primary" type="submit">Create Company</button>
          <button className="btn" type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
