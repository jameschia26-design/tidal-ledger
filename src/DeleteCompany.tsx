import { useEffect, useRef, useState } from 'react';
import { deleteCompany, deleteWarning, listCompanies } from './company';
import type { SavedCompany } from './company';

// File > Delete Company…: pick a saved company, then type its exact name to confirm.
// The delete is permanent on the server; a failed request keeps this dialog open.
export function DeleteCompanyDialog({ binding, onClose, onDeleted }: {
  binding: string;
  onClose: () => void;
  onDeleted: (id: string, name: string) => void;
}) {
  const [saved, setSaved] = useState<SavedCompany[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [pickId, setPickId] = useState('');
  const [confirming, setConfirming] = useState(false);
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
  const matches = !!picked && typed === picked.name;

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
        {saved && saved.length > 0 && !confirming && <>
          <p><strong>Select the saved company to delete.</strong></p>
          <label className="fld"><span>Company</span>
            <select value={pickId} onChange={e => setPickId(e.target.value)}>
              {saved.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <div className="row-end">
            <button type="button" className="btn primary" disabled={!picked} onClick={() => { setTyped(''); setError(''); setConfirming(true); }}>Continue…</button>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
          </div>
        </>}
        {saved && picked && confirming && <>
          <p><strong>{deleteWarning(picked)}</strong></p>
          <label className="fld"><span>Company name</span>
            <input value={typed} onChange={e => setTyped(e.target.value)} disabled={busy} autoFocus autoComplete="off" aria-label="Type the company name to confirm" />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="row-end">
            <button type="submit" className="btn primary" disabled={!matches || busy}>{busy ? 'Deleting…' : 'Delete'}</button>
            <button type="button" className="btn" onClick={() => { setConfirming(false); setError(''); }} disabled={busy}>Back</button>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          </div>
        </>}
        {error && !confirming && <p role="alert">{error}</p>}
      </form>
    </div>
  );
}
