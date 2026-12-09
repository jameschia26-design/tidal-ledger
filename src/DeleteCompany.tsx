import { useEffect, useRef, useState } from 'react';
import { canDeleteCompany, DELETE_WORD, deleteCompany, deleteWarning, listCompanies } from './company';
import type { SavedCompany } from './company';
import { companyLabel } from './company-label';

// File > Delete Company…: pick a saved company, then type DELETE to confirm. One short
// word, not the company name: the server checks it in the request's own query string.
// The company stays restorable for 30 days; a failed request keeps this dialog open.
export function DeleteCompanyDialog({ binding, memberships, onClose, onDeleted }: {
  binding: string;
  memberships?: { tenant: string; role: string }[];
  onClose: () => void;
  onDeleted: (id: string, name: string) => void;
}) {
  const [saved, setSaved] = useState<SavedCompany[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [pickId, setPickId] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Set synchronously so a double-click cannot send a second DELETE before React re-renders.
  const inFlight = useRef(false);

  useEffect(() => {
    let live = true;
    listCompanies(binding)
      .then(rows => { if (live) { setSaved(rows); setPickId(rows[0]?.id ?? ''); } })
      .catch(err => { if (live) setLoadError(err instanceof Error ? err.message : 'Saved companies could not be loaded.'); });
    return () => { live = false; };
  }, [binding]);

  const picked = saved?.find(c => c.id === pickId);
  const allowed = !!picked && canDeleteCompany(memberships, picked.tenantId);
  const matches = !!picked && allowed && typed.trim().toUpperCase() === DELETE_WORD;
  const showWorkspace = (memberships?.length ?? 0) > 1;

  const remove = async () => {
    if (!picked || !matches || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    try {
      await deleteCompany(binding, picked.id);
    } catch (err) {
      inFlight.current = false; setBusy(false);
      setError(err instanceof Error ? err.message : 'The company could not be deleted.');
      return;
    }
    onDeleted(picked.id, picked.name);
  };

  return (
    <div className="overlay" onKeyDown={e => { if (e.key === 'Escape' && !busy) onClose(); }}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title" onSubmit={e => { e.preventDefault(); void remove(); }}>
        <div className="dialog-title" id="delete-title"><span aria-hidden="true">▦</span>Delete Company<button type="button" className="x" onClick={onClose} disabled={busy} aria-label="Close delete">✕</button></div>
        {loadError && <p role="alert">{loadError}</p>}
        {!loadError && saved === null && <p className="muted">Loading saved companies…</p>}
        {saved && saved.length === 0 && <>
          <p><strong>No saved companies to delete.</strong></p>
          <div className="row-end"><button type="button" className="btn" onClick={onClose}>Close</button></div>
        </>}
        {saved && picked && <>
          <p><strong>{deleteWarning(picked)}</strong></p>
          {!allowed && <p role="alert">Only a workspace admin can do that. Ask an admin of this workspace to delete the company.</p>}
          <label className="fld"><span>Company</span>
            <select value={pickId} onChange={e => { setPickId(e.target.value); setTyped(''); setError(''); }}>
              {saved.map(c => <option key={c.id} value={c.id}>{companyLabel(c, showWorkspace ? c.tenantId : undefined)}</option>)}
            </select>
          </label>
          <label className="fld"><span>Type {DELETE_WORD}</span>
            <input value={typed} onChange={e => setTyped(e.target.value)} disabled={busy} autoFocus autoComplete="off" aria-label="Type DELETE to confirm" />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="row-end">
            <button type="submit" className="btn primary" disabled={!matches || busy}>{busy ? 'Deleting…' : 'Delete'}</button>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          </div>
        </>}
      </form>
    </div>
  );
}
