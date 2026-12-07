import { useState } from 'react';
import { ACCOUNTS, FIXED_ASSETS, PERIODS, fmtDate } from '../demo';
import type { FixedAsset, JEntry, JLine } from '../demo';
import { useSessionState } from '../session';

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const money = (n: number) => n.toFixed(2);
const active = (a: FixedAsset) => !a.inactive && !a.disposed;
const nbv = (a: FixedAsset) => a.cost - a.accumulated;

export function FixedAssets({ entries, onJournal, onClose }: {
  entries: JEntry[]; onJournal: (e: { key?: string; date: string; ref: string; memo: string; posted: boolean; lines: JLine[] }) => void; onClose?: () => void;
}) {
  const [assets, setAssets] = useSessionState<FixedAsset[]>('fixedAssets', FIXED_ASSETS);
  const [month, setMonth] = useState('2026-12');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [draft, setDraft] = useState<FixedAsset | null>(null);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const assetAccounts = ACCOUNTS.filter(a => a.type === 'Fixed Assets');
  const accumAccounts = ACCOUNTS.filter(a => a.type === 'Accumulated Depreciation');
  const expenseAccounts = ACCOUNTS.filter(a => a.type === 'Expense');

  function startNew() {
    setEditing('new');
    setDraft({ id: `FA${String(assets.length + 1).padStart(3, '0')}`, description: '', cls: '', dateAcquired: '2026-12-01', cost: 0, salvage: 0, lifeMonths: 60, method: 'Straight-line', assetAccount: assetAccounts[0]?.id ?? '', accumDepAccount: accumAccounts[0]?.id ?? '', expenseAccount: expenseAccounts[0]?.id ?? '', accumulated: 0 });
    setMsg(''); setBad(false);
  }
  function edit(a: FixedAsset) { setEditing(a.id); setDraft(structuredClone(a)); setMsg(''); setBad(false); }
  function save() {
    if (!draft) return;
    const id = draft.id.trim();
    if (!id || !draft.description.trim()) { setMsg('Asset ID and description are required.'); setBad(true); return; }
    const original = editing === 'new' ? undefined : assets.find(a => a.id === editing);
    const idChanged = !original || original.id.trim() !== id;
    if (idChanged && assets.some(a => a !== original && a.id.trim().toUpperCase() === id.toUpperCase())) {
      setMsg(`Asset ID ${id} is already used by another asset. Choose a different ID.`); setBad(true); return;
    }
    if (draft.cost < 0 || draft.salvage < 0 || draft.lifeMonths <= 0) { setMsg('Cost and salvage must be non-negative; life must be more than zero months.'); setBad(true); return; }
    if (draft.salvage > draft.cost) { setMsg('Salvage cannot exceed cost.'); setBad(true); return; }
    const next = { ...draft, id };
    setAssets(ls => editing === 'new' ? [...ls, next] : ls.map(a => (a.id === editing ? next : a)));
    setEditing(null); setDraft(null); setBad(false); setMsg(`Saved ${id}. Nothing posted; depreciation posts when you run a period.`);
  }
  function depFor(a: FixedAsset) {
    const monthly = (a.cost - a.salvage) / a.lifeMonths;
    return Math.max(0, Math.min(monthly, a.cost - a.salvage - a.accumulated));
  }
  function run() {
    if (!/^\d{4}-\d{2}$/.test(month)) { setMsg('Choose a depreciation month.'); setBad(true); return; }
    const date = lastDay(month);
    const currentMonth = PERIODS.find(p => p.status === 'Current')?.start.slice(0, 7) ?? '';
    const idCount = new Map<string, number>();
    for (const a of assets) { const k = a.id.trim().toUpperCase(); idCount.set(k, (idCount.get(k) ?? 0) + 1); }
    const posted: string[] = [], skipped: string[] = [];
    const posts: { index: number; asset: FixedAsset; key: string; amount: number }[] = [];
    assets.forEach((a, index) => {
      if (!active(a)) return;
      if ((idCount.get(a.id.trim().toUpperCase()) ?? 0) > 1) { skipped.push(`${a.id}: asset ID is duplicated in this company, so nothing posted for it`); return; }
      const acquired = a.dateAcquired.slice(0, 7);
      if (acquired && acquired > month) { skipped.push(`${a.id}: acquired ${acquired}, not depreciated for ${month}`); return; }
      const key = `dep-${a.id}-${month}`;
      if (entries.some(e => e.key === key)) { skipped.push(`${a.id}: ${month} already posted`); return; }
      const amount = Math.round(depFor(a) * 100) / 100;
      if (amount <= 0.004) { skipped.push(`${a.id}: fully depreciated`); return; }
      if (!a.expenseAccount || !a.accumDepAccount || !ACCOUNTS.some(x => x.id === a.expenseAccount) || !ACCOUNTS.some(x => x.id === a.accumDepAccount)) {
        skipped.push(`${a.id}: depreciation expense or accumulated-depreciation account is missing`); return;
      }
      if (a.assetAccount && !ACCOUNTS.some(x => x.id === a.assetAccount)) { skipped.push(`${a.id}: asset account is missing`); return; }
      posts.push({ index, asset: a, key, amount });
    });
    if (!posts.length) {
      setBad(false);
      setMsg(['Nothing posted.', skipped.length ? `Skipped: ${skipped.join('; ')}.` : ''].filter(Boolean).join(' '));
      return;
    }
    if (currentMonth && month < currentMonth && !window.confirm(`Period ${month} is before the current period ${currentMonth}, so it is closed. Post depreciation for ${month} anyway?`)) {
      setBad(false);
      setMsg(`Nothing posted: ${month} is before the current period ${currentMonth} and you cancelled.`);
      return;
    }
    for (const p of posts) {
      const { asset: a, key, amount } = p;
      onJournal({ key, date, ref: `DEP-${a.id}-${month}`, memo: `Depreciation ${a.id} ${month}`, posted: true, lines: [
        { account: a.expenseAccount, desc: `Depreciation ${a.id}`, debit: amount, credit: 0 },
        { account: a.accumDepAccount, desc: `Accumulated depreciation ${a.id}`, debit: 0, credit: amount },
      ] });
      posted.push(`${a.id} ${money(amount)}`);
    }
    const updates = new Map(posts.map(p => [p.index, p.amount]));
    setAssets(ls => ls.map((a, i) => updates.has(i) ? { ...a, accumulated: Math.round((a.accumulated + updates.get(i)!) * 100) / 100 } : a));
    setBad(false);
    setMsg([`Posted depreciation for ${posted.join(', ')}.`, skipped.length ? `Skipped: ${skipped.join('; ')}.` : ''].filter(Boolean).join(' '));
  }

  return <div>
    <div className="page-heading"><div className="eyebrow">MAINTAIN</div><h1>Fixed Assets</h1>
      <p>Straight-line depreciation, one journal entry per asset per month. This is a Fig Tree addition; the reference greys the entry out in this edition.</p></div>
    <div className="rtoolbar">
      <label className="fld"><span>Depreciation month</span><input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>
      <button className="btn" onClick={run}>Run depreciation</button>
      <span className="spacer" />
      <button className="btn" onClick={startNew}>New asset</button>
      <button className="btn" disabled={!onClose} onClick={onClose}>Close</button>
    </div>
    {msg && <p className={bad ? 'alert' : 'ok'} role={bad ? 'alert' : 'status'}>{msg}</p>}
    <table className="grid">
      <thead><tr><th scope="col">Asset ID</th><th scope="col">Description</th><th scope="col">Account</th><th scope="col">Acquired</th><th scope="col" className="num">Cost</th><th scope="col" className="num">Accumulated</th><th scope="col" className="num">Net book value</th><th scope="col">Status</th><th scope="col">Maintain</th></tr></thead>
      <tbody>{assets.map(a => <tr key={a.id}>
        <td>{a.id}</td><td>{a.description}</td><td>{a.assetAccount} {ACCOUNTS.find(x => x.id === a.assetAccount)?.desc ?? ''}</td><td>{fmtDate(a.dateAcquired)}</td>
        <td className="num">{money(a.cost)}</td><td className="num">{money(a.accumulated)}</td><td className="num">{money(nbv(a))}</td>
        <td>{a.disposed ? 'Disposed' : a.inactive ? 'Inactive' : 'Active'}</td><td><button className="btn sm" onClick={() => edit(a)}>Edit</button></td>
      </tr>)}{assets.length === 0 && <tr><td colSpan={9}>No fixed assets in this company yet. Use New asset.</td></tr>}</tbody>
    </table>

    {draft && editing && <div className="entry-card" style={{ marginTop: 12 }}>
      <h2 className="h2">{editing === 'new' ? 'New Fixed Asset' : `Maintain ${draft.id}`}</h2>
      <div className="form">
        <label className="fld"><span>Asset ID</span><input value={draft.id} readOnly={editing !== 'new'} maxLength={64} onChange={e => setDraft({ ...draft, id: e.target.value })} /></label>
        <label className="fld"><span>Description</span><input value={draft.description} maxLength={200} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
        <label className="fld"><span>Class</span><input value={draft.cls} maxLength={60} onChange={e => setDraft({ ...draft, cls: e.target.value })} /></label>
        <label className="fld"><span>Date acquired</span><input type="date" value={draft.dateAcquired} onChange={e => setDraft({ ...draft, dateAcquired: e.target.value })} /></label>
        <label className="fld"><span>Cost</span><input className="num" type="number" min="0" step="0.01" value={draft.cost} onChange={e => setDraft({ ...draft, cost: Number(e.target.value) })} /></label>
        <label className="fld"><span>Salvage</span><input className="num" type="number" min="0" step="0.01" value={draft.salvage} onChange={e => setDraft({ ...draft, salvage: Number(e.target.value) })} /></label>
        <label className="fld"><span>Life (months)</span><input className="num" type="number" min="1" step="1" value={draft.lifeMonths} onChange={e => setDraft({ ...draft, lifeMonths: Number(e.target.value) })} /></label>
        <label className="fld"><span>Method</span><input value="Straight-line" readOnly /></label>
        <label className="fld"><span>Asset account</span><select value={draft.assetAccount} onChange={e => setDraft({ ...draft, assetAccount: e.target.value })}><option value="">— none —</option>{assetAccounts.map(a => <option key={a.id} value={a.id}>{a.id} · {a.desc}</option>)}</select></label>
        <label className="fld"><span>Accumulated depreciation</span><select value={draft.accumDepAccount} onChange={e => setDraft({ ...draft, accumDepAccount: e.target.value })}><option value="">— none —</option>{accumAccounts.map(a => <option key={a.id} value={a.id}>{a.id} · {a.desc}</option>)}</select></label>
        <label className="fld"><span>Depreciation expense</span><select value={draft.expenseAccount} onChange={e => setDraft({ ...draft, expenseAccount: e.target.value })}><option value="">— none —</option>{expenseAccounts.map(a => <option key={a.id} value={a.id}>{a.id} · {a.desc}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={Boolean(draft.inactive)} onChange={e => setDraft({ ...draft, inactive: e.target.checked })} />Inactive</label>
      </div>
      {assetAccounts.length === 0 && <p className="muted">This company has no account typed Fixed Assets, so a run will skip until one is added in the chart.</p>}
      {accumAccounts.length === 0 && <p className="muted">This company has no account typed Accumulated Depreciation, so a run will skip.</p>}
      <div className="row-end"><button className="btn" onClick={() => { setEditing(null); setDraft(null); }}>Cancel</button><button className="btn primary" onClick={save}>Save asset</button></div>
    </div>}
    <h2 className="h2">Fixed Asset Register</h2>
    <table className="grid">
      <thead><tr><th scope="col">Asset ID</th><th scope="col">Description</th><th scope="col">Class</th><th className="num" scope="col">Cost</th><th className="num" scope="col">Accumulated depreciation</th><th className="num" scope="col">Net book value</th></tr></thead>
      <tbody>{assets.map(a => <tr key={a.id}><td>{a.id}</td><td>{a.description}</td><td>{a.cls || '—'}</td><td className="num">{money(a.cost)}</td><td className="num">{money(a.accumulated)}</td><td className="num">{money(nbv(a))}</td></tr>)}
        {assets.length === 0 && <tr><td colSpan={6}>No assets to report.</td></tr>}</tbody>
    </table>
    <p className="muted">A full month is charged in the acquisition month, so an asset is never depreciated for a month before it was acquired. Re-running a month is a no-op because the entry key is <code>dep-&lt;asset&gt;-&lt;yyyy-mm&gt;</code>. A month before the current period is closed: Fig Tree asks before posting one.</p>
  </div>;
}
