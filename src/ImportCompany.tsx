import { useEffect, useState } from 'react';
import { createCompany, listCompanies, mergeCompany, tooLargeMessage } from './company';
import type { CompanyDoc, MergeStats, SavedCompany } from './company';
import { companyLabel, duplicateCompanyNote } from './company-label';

function count(n: number, one: string, many = `${one}s`) { return `${n} ${n === 1 ? one : many}`; }

// The dialog opens the company it just created, so it must carry that company's revision.
// Without it the first edit is sent as revision 0 and the server answers 409.
export function savedImportDoc(doc: CompanyDoc, company: string, saved: SavedCompany): CompanyDoc {
  return { ...doc, company, rev: saved.rev };
}

// The server caps the list at 50; anything longer is not expected but is trimmed here anyway.
// A keyed backup row that matches a browser-made entry is added, not skipped, so the result has
// to say so: the user reviews the pair instead of money quietly doubling.
export function mergeResultMessage(st: MergeStats): string {
  const parts = [
    st.addedEntries ? `${count(st.addedEntries, 'new journal entry', 'new journal entries')} added` : '',
    st.skippedEntries ? `${count(st.skippedEntries, 'matching entry', 'matching entries')} skipped` : '',
    st.addedAccounts ? `${count(st.addedAccounts, 'account')} added` : '',
    st.addedCustomers ? `${count(st.addedCustomers, 'customer')} added` : '',
    st.addedVendors ? `${count(st.addedVendors, 'vendor')} added` : '',
  ].filter(Boolean);
  let message = `Import merged: ${parts.join(', ') || 'nothing new was found'}.`;
  const dups = (st.possibleDuplicates ?? []).slice(0, 50);
  if (dups.length) {
    const rows = dups.map(d => `${d.date} ${d.ref || 'no ref'} ${d.memo || 'no memo'} ${(d.amount ?? 0).toFixed(2)}`).join('; ');
    message += ` Possible duplicates added — please review: ${rows}.`;
  }
  return message;
}

export function ImportCompanyDialog({ doc, suggestedName, title = 'Import Company Backup', binding, memberships, createOnly = false, onClose, onDone }: {
  doc: CompanyDoc;
  suggestedName: string;
  // File > Restore opens this same dialog under its own title.
  title?: string;
  binding?: string;
  memberships?: { tenant: string; role: string }[];
  // A restored company file always becomes a new company; it never merges into an existing one.
  createOnly?: boolean;
  onClose: () => void;
  onDone: (doc: CompanyDoc, message: string, savedId?: string, tenantId?: string) => void;
}) {
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [name, setName] = useState(suggestedName);
  const [saved, setSaved] = useState<SavedCompany[]>([]);
  const [target, setTarget] = useState('');
  const [loading, setLoading] = useState(Boolean(binding));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const showWorkspace = (memberships?.length ?? 0) > 1;

  useEffect(() => {
    if (!binding) return;
    let live = true;
    listCompanies(binding)
      .then(rows => { if (live) { setSaved(rows); setTarget(rows[0]?.id ?? ''); } })
      .catch(err => { if (live) setError(err instanceof Error ? err.message : 'Saved companies could not be loaded.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [binding]);

  const ready = (mode === 'new' ? name.trim().length > 0 : target.length > 0) && !busy && !loading;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setError('');
    if (!binding) {
      onDone({ ...doc, company: name.trim() || suggestedName }, 'Opened in this browser. Sign in to save companies to your account.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'new' || createOnly) {
        const company = name.trim();
        const saved = await createCompany(binding, { ...doc, company });
        onDone(savedImportDoc(doc, company, saved), `Company “${company}” was saved with ${count(doc.entries.length, 'journal entry', 'journal entries')}.`, saved.id, saved.tenantId);
      } else {
        const result = await mergeCompany(binding, target, doc);
        onDone(result.company, mergeResultMessage(result.stats), target, saved.find(c => c.id === target)?.tenantId);
      }
    } catch (err) {
      setError(tooLargeMessage(err) || (err instanceof Error ? err.message : 'The import could not be saved. No company data was changed.'));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onKeyDown={e => { if (e.key === 'Escape' && !busy) onClose(); }}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="import-title" onSubmit={submit}>
        <div className="dialog-title" id="import-title"><span aria-hidden="true">▦</span>{title}<button type="button" className="x" onClick={onClose} disabled={busy} aria-label="Close import">✕</button></div>
        <p><strong>Choose where this backup should be saved.</strong> Existing records are matched by their backup identifiers or transaction content; matching entries are skipped, not duplicated.</p>
        <div className="entry-card">
          <p>Backup contains <strong>{count(doc.accounts.length, 'account')}</strong>, <strong>{count(doc.customers.length, 'customer')}</strong>, <strong>{count(doc.vendors.length, 'vendor')}</strong> and <strong>{count(doc.entries.length, 'journal entry', 'journal entries')}</strong>.</p>
        </div>
        {!binding && <p role="status">You are in the demo workspace. This import can be opened in this browser; sign in to save it to your account. <button type="button" className="link" onClick={onClose}>Cancel</button></p>}
        {binding && <>
          {!createOnly && <fieldset className="fld">
            <legend>Save as</legend>
            <label><input type="radio" name="import-mode" checked={mode === 'new'} onChange={() => setMode('new')} /> New company</label>
            <label><input type="radio" name="import-mode" checked={mode === 'existing'} onChange={() => setMode('existing')} disabled={saved.length === 0} /> Add to an existing company</label>
          </fieldset>}
          {mode === 'new' || createOnly
            ? <>
                <label className="fld"><span>Company name (from the backup file; edit if needed)</span><input value={name} onChange={e => setName(e.target.value)} maxLength={200} autoFocus required /></label>
                {(() => {
                  const note = duplicateCompanyNote(name, saved.map(c => c.name));
                  return note ? <p className="muted" role="status">{note}</p> : null;
                })()}
              </>
            : <label className="fld"><span>Existing company</span>
                <select value={target} onChange={e => setTarget(e.target.value)} disabled={loading}>
                  {saved.map(c => <option key={c.id} value={c.id}>{companyLabel(c, showWorkspace ? c.tenantId : undefined)}</option>)}
                </select>
                {(() => {
                  const picked = saved.find(c => c.id === target);
                  return picked ? <span className="muted">{count(picked.entries, 'journal entry', 'journal entries')} in this company</span> : null;
                })()}
              </label>}
          {loading && <p className="muted">Loading saved companies…</p>}
          {!loading && saved.length === 0 && <p className="muted">No saved company exists yet. Create a new one from this backup.</p>}
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="row-end">
          <button className="btn primary" type="submit" disabled={!ready}>{busy ? 'Saving…' : mode === 'existing' && binding && !createOnly ? 'Merge Backup' : binding ? 'Create & Import' : 'Open in This Session'}</button>
          <button className="btn" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
