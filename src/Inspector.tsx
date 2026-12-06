import { useState } from 'react';
import { inspectBackup, isInspectorOrigin } from './inspector-client';

type Result = { memberCount: number; categories: Record<string, number>; version: string | null; versionEvidence: string | null };

export default function Inspector() {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function inspect(file: File) {
    setResult(null); setError('');
    if (!isInspectorOrigin(window.location.origin)) { setError('Open the local inspector at http://127.0.0.1:8765 before selecting a backup.'); return; }
    setBusy(true);
    try {
      setResult(await inspectBackup(file));
    } catch (e) { setError(e instanceof Error ? e.message : 'Inspection failed'); }
    finally { setBusy(false); }
  }
  return <section className="quiet-card" style={{ display: 'block', marginTop: '24px' }}>
    <h2>Local backup inspector</h2>
    <p>Requires the local inspector server at http://127.0.0.1:8765; inspection does not work from the Vite server. Nothing is imported or extracted. Records and filenames are not displayed. Maximum upload: 100 MiB.</p>
    <label>Choose backup <input type="file" accept=".ptb,.zip" aria-label="Choose inspector backup" disabled={busy || !isInspectorOrigin(window.location.origin)} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void inspect(file); }} /></label>
    {busy && <p role="status">Inspecting…</p>}
    {error && <p role="alert">{error}</p>}
    {result && <div aria-live="polite"><p>Members: {result.memberCount}</p><p>Version evidence: {result.version ? `${result.versionEvidence} = ${result.version}` : 'Not found or ambiguous'}</p><ul>{Object.entries(result.categories).map(([name, count]) => <li key={name}>{name}: {count}</li>)}</ul><p>These are archive observations, not proof of compatibility or import support.</p></div>}
  </section>;
}
