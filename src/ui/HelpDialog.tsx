import { useEffect, useState } from 'react';
import { HELP, onHelp } from './help';

/* One Help dialog for the whole app. A Help button calls openHelp(key); the Help menu
   calls openHelp() for the topic list. Mounted once per app shell. */
export function HelpHost() {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    onHelp(k => { setKey(k && HELP[k] ? k : null); setOpen(true); });
    return () => onHelp(undefined);
  }, []);
  if (!open) return null;
  const entry = key ? HELP[key] : null;
  const close = () => setOpen(false);
  return (
    <div className="overlay" onKeyDown={e => { if (e.key === 'Escape') close(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div className="dialog-title" id="help-title"><span aria-hidden="true">?</span>{entry ? entry.title : 'Help Topics'}<button className="x" onClick={close} aria-label="Close help">✕</button></div>
        {entry
          ? entry.body.map((line, i) => <p key={i}>{line}</p>)
          : <ul className="help-list">{Object.entries(HELP).map(([k, v]) => <li key={k}><button className="link" onClick={() => setKey(k)}>{v.title}</button></li>)}</ul>}
        <div className="row-end">
          {entry && <button className="btn" onClick={() => setKey(null)}>All topics</button>}
          <button className="btn primary" onClick={close} autoFocus>Close</button>
        </div>
      </div>
    </div>
  );
}
