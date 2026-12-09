import { useState } from 'react';
import { FIXED_ASSETS, PERIODS, fmtDate, liveChart, periodProblem } from '../demo';
import type { Account, FixedAsset, JEntry, JLine } from '../demo';
import { useSessionState } from '../session';

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const money = (n: number) => n.toFixed(2);
const active = (a: FixedAsset) => !a.inactive && !a.disposed;
const nbv = (a: FixedAsset) => a.cost - a.accumulated;

// IDs compare trimmed and case-insensitively. Older saves can hold " FA001 " or "fa001"
// beside "FA001", so every duplicate check and key below goes through this.
export const canonId = (id: string) => id.trim().toUpperCase();
// A register row's own identity, kept on the row. It never changes when the ID is
// edited, so a rename cannot move the months already posted in the journal.
export const keyOf = (a: FixedAsset) => canonId(a.assetKey ?? '') || canonId(a.id);
// Give every row a key: the ID it is already posted under, and "#2", "#3"… for a
// legacy duplicate. A stored key is honoured, so this is safe on every load.
export function withAssetKeys(assets: FixedAsset[]): FixedAsset[] {
  const used = new Set<string>();
  return assets.map(a => {
    const base = keyOf(a);
    let key = base, n = 1;
    while (used.has(key)) key = `${base}#${++n}`;
    used.add(key);
    return a.assetKey === key ? a : { ...a, assetKey: key };
  });
}
// The entry key for one row in one month.
export const depKey = (a: FixedAsset, month: string) => `dep-${keyOf(a)}-${month}`;
// Tolerates stray spaces and any ID text: old journals wrote "dep- F1 -2026-12" from a raw ID.
const DEP_KEY = /^\s*dep-\s*(.*?)\s*-\s*(\d{4}-\d{2})\s*$/;
// A month is posted for a row when an entry carries its key. Older entries hold a raw
// ID, so the ID part is compared canonically rather than as a literal string.
export function depPosted(entries: { key?: string }[], a: FixedAsset, month: string): boolean {
  const want = keyOf(a);
  return entries.some(e => { const m = DEP_KEY.exec(e.key ?? ''); return !!m && m[2] === month && canonId(m[1]) === want; });
}
// A journal entry written from a raw ID cannot say which of two rows sharing that ID posted it.
// Such a month is held on every row that shares the ID, and stays held after a rename, so the
// old entry and amount are kept and neither row can post that month again. Nothing is handed
// to a row by register order. Running it again changes nothing.
export function holdSharedHistory(assets: FixedAsset[], entries: { key?: string }[]): FixedAsset[] {
  const shared = duplicateIds(assets);
  const held = new Map<string, Set<string>>();
  for (const e of entries) {
    const m = DEP_KEY.exec(e.key ?? '');
    if (!m || !shared.has(canonId(m[1]))) continue;
    const id = canonId(m[1]);
    held.set(id, new Set([...(held.get(id) ?? []), m[2]]));
  }
  if (!held.size) return assets;
  return assets.map(a => {
    const months = held.get(canonId(a.id));
    if (!months) return a;
    const merged = [...new Set([...(a.heldMonths ?? []), ...months])].sort();
    return merged.length === (a.heldMonths ?? []).length ? a : { ...a, heldMonths: merged };
  });
}
// A journal written before rows had keys uses the raw ID. A single row with that ID owns the entry,
// so its key is rewritten to the canonical form; the amount is kept. An ID shared by two rows is
// left alone (see holdSharedHistory). Running it again changes nothing.
export function reattributeDepKeys<T extends { key?: string }>(assets: FixedAsset[], entries: T[]): T[] {
  const groups = new Map<string, FixedAsset[]>();
  for (const a of assets) { const id = canonId(a.id); groups.set(id, [...(groups.get(id) ?? []), a]); }
  return entries.map(e => {
    const m = DEP_KEY.exec(e.key ?? '');
    if (!m) return e;
    const id = canonId(m[1]);
    const rows = groups.get(id);
    if (!rows || rows.length !== 1 || keyOf(rows[0]) !== id) return e;
    const key = `dep-${id}-${m[2]}`;
    return e.key === key ? e : { ...e, key };
  });
}
// Canonical IDs used by more than one row. Legacy data may hold them; the rows stay visible.
export function duplicateIds(assets: FixedAsset[]): Set<string> {
  const count = new Map<string, number>();
  for (const a of assets) { const k = canonId(a.id); count.set(k, (count.get(k) ?? 0) + 1); }
  return new Set([...count].filter(([, n]) => n > 1).map(([k]) => k));
}
const depFor = (a: FixedAsset) => {
  const monthly = (a.cost - a.salvage) / a.lifeMonths;
  return Math.max(0, Math.min(monthly, a.cost - a.salvage - a.accumulated));
};

// Save one row. target is the row's stable key (assetKey), never its position or ID: legacy data can
// hold two rows with one ID, and a register can be reordered while the editor is open.
// The stored accumulated figure is kept from the live row, so a run made while the editor was open is not overwritten.
export function saveAsset(assets: FixedAsset[], _entries: { key?: string }[], target: string | 'new', draft: FixedAsset):
  { ok: true; assets: FixedAsset[]; id: string } | { ok: false; reason: string } {
  const fail = (reason: string) => ({ ok: false as const, reason });
  const rows = withAssetKeys(assets);
  const id = draft.id.trim();
  if (!id || !draft.description.trim()) return fail('Asset ID and description are required.');
  if (draft.cost < 0 || draft.salvage < 0 || draft.lifeMonths <= 0) return fail('Cost and salvage must be non-negative; life must be more than zero months.');
  if (draft.salvage > draft.cost) return fail('Salvage cannot exceed cost.');
  const original = target === 'new' ? undefined : rows.find(a => a.assetKey === target);
  if (target !== 'new' && !original) return fail('That asset is no longer in the register, so nothing was saved.');
  // A new asset is an ID change too: it must not reuse an ID already in the register.
  const idChanged = !original || canonId(original.id) !== canonId(id);
  if (idChanged && rows.some(a => a !== original && canonId(a.id) === canonId(id))) return fail(`Asset ID ${id} is already used by another asset. Choose a different ID.`);
  // An existing row keeps its key through an ID change, so posted months stay posted.
  let assetKey = original ? keyOf(original) : canonId(id);
  if (!original) { let n = 1; while (rows.some(a => keyOf(a) === assetKey)) assetKey = `${canonId(id)}#${++n}`; }
  // Held months belong to the row's history, so an edit keeps them.
  const kept: FixedAsset = { ...draft, id, assetKey, accumulated: original?.accumulated ?? 0, ...(original?.heldMonths ? { heldMonths: original.heldMonths } : {}) };
  return { ok: true, assets: target === 'new' ? [...rows, kept] : rows.map(a => (a === original ? kept : a)), id };
}

// Decide what a run posts. Re-running a month is a no-op: a posted month is never reposted or re-amounted.
// The chart defaults to the open company's live chart at call time, so an account
// added or deleted on the Account List is honoured by the next run.
export function planRun(assetsIn: FixedAsset[], entries: { key?: string }[], month: string, chart: Account[] = liveChart()) {
  const assets = withAssetKeys(assetsIn);
  const dups = duplicateIds(assets);
  const posts: { index: number; asset: FixedAsset; key: string; amount: number }[] = [];
  const skipped: string[] = [];
  assets.forEach((a, index) => {
    if (!active(a)) return;
    if (dups.has(canonId(a.id))) { skipped.push(`${a.id}: asset ID is duplicated in this company, so nothing posted for it`); return; }
    if (!a.dateAcquired) { skipped.push(`${a.id}: no acquisition date, so not depreciated`); return; }
    const acquired = a.dateAcquired.slice(0, 7);
    if (acquired > month) { skipped.push(`${a.id}: acquired ${acquired}, not depreciated for ${month}`); return; }
    // A held month is checked first: its entry may belong to either row that shares the ID, so neither reports it as posted.
    if (a.heldMonths?.includes(month)) { skipped.push(`${a.id}: ${month} held, its journal history is shared with another row with the same ID`); return; }
    if (depPosted(entries, a, month)) { skipped.push(`${a.id}: ${month} already posted`); return; }
    const amount = Math.round(depFor(a) * 100) / 100;
    if (amount <= 0.004) { skipped.push(`${a.id}: fully depreciated`); return; }
    if (!a.expenseAccount || !a.accumDepAccount || !chart.some(x => x.id === a.expenseAccount) || !chart.some(x => x.id === a.accumDepAccount)) {
      skipped.push(`${a.id}: depreciation expense or accumulated-depreciation account is missing`); return;
    }
    if (a.assetAccount && !chart.some(x => x.id === a.assetAccount)) { skipped.push(`${a.id}: asset account is missing`); return; }
    posts.push({ index, asset: a, key: depKey(a, month), amount });
  });
  return { posts, skipped };
}

export function FixedAssets({ entries, onJournal, onClose }: {
  entries: JEntry[]; onJournal: (e: { key?: string; date: string; ref: string; memo: string; posted: boolean; lines: JLine[] }) => void; onClose?: () => void;
}) {
  // Every row carries its stable key from the start, including the sample register, which never loads through a saved company.
  const [assets, setAssets] = useSessionState<FixedAsset[]>('fixedAssets', withAssetKeys(FIXED_ASSETS));
  const [month, setMonth] = useState('2026-12');
  // Editing holds the row's stable key, never a position or an ID, so the second of two legacy duplicates opens its own row.
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [draft, setDraft] = useState<FixedAsset | null>(null);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const chart = liveChart();
  const assetAccounts = chart.filter(a => a.type === 'Fixed Assets');
  const accumAccounts = chart.filter(a => a.type === 'Accumulated Depreciation');
  const expenseAccounts = chart.filter(a => a.type === 'Expense');
  const dups = duplicateIds(assets);
  const editingRow = editing === null || editing === 'new' ? undefined : assets.find(a => a.assetKey === editing);

  function startNew() {
    setEditing('new');
    // Next FA number that is free in this register, so a suggested ID never collides with a stored one.
    let n = assets.length + 1;
    while (assets.some(a => canonId(a.id) === `FA${String(n).padStart(3, '0')}`)) n += 1;
    setDraft({ id: `FA${String(n).padStart(3, '0')}`, description: '', cls: '', dateAcquired: '2026-12-01', cost: 0, salvage: 0, lifeMonths: 60, method: 'Straight-line', assetAccount: assetAccounts[0]?.id ?? '', accumDepAccount: accumAccounts[0]?.id ?? '', expenseAccount: expenseAccounts[0]?.id ?? '', accumulated: 0 });
    setMsg(''); setBad(false);
  }
  function edit(a: FixedAsset) { setEditing(a.assetKey ?? ''); setDraft(structuredClone(a)); setMsg(''); setBad(false); }
  function save() {
    if (!draft || editing === null) return;
    const result = saveAsset(assets, entries, editing, draft);
    if (!result.ok) { setMsg(result.reason); setBad(true); return; }
    setAssets(result.assets);
    setEditing(null); setDraft(null); setBad(false); setMsg(`Saved ${result.id}. Nothing posted; depreciation posts when you run a period.`);
  }
  function run() {
    if (!/^\d{4}-\d{2}$/.test(month)) { setMsg('Choose a depreciation month.'); setBad(true); return; }
    const date = lastDay(month);
    // The shared closed-period check: a month whose end date is outside the fiscal
    // periods or in a Closed period posts nothing and changes no row.
    const why = periodProblem(date);
    if (why) { setMsg(why); setBad(true); return; }
    const currentMonth = PERIODS.find(p => p.status === 'Current')?.start.slice(0, 7) ?? '';
    const { posts, skipped } = planRun(assets, entries, month);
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
    const posted: string[] = [];
    for (const p of posts) {
      const { asset: a, key, amount } = p;
      onJournal({ key, date, ref: `DEP-${keyOf(a)}-${month}`, memo: `Depreciation ${keyOf(a)} ${month}`, posted: true, lines: [
        { account: a.expenseAccount, desc: `Depreciation ${keyOf(a)}`, debit: amount, credit: 0 },
        { account: a.accumDepAccount, desc: `Accumulated depreciation ${keyOf(a)}`, debit: 0, credit: amount },
      ] });
      posted.push(`${a.id.trim()} ${money(amount)}`);
    }
    // Applied by row key, not position: the register can change between planning and saving.
    const updates = new Map(posts.map(p => [p.asset.assetKey, p.amount]));
    setAssets(ls => withAssetKeys(ls).map(a => updates.has(a.assetKey) ? { ...a, accumulated: Math.round((a.accumulated + updates.get(a.assetKey)!) * 100) / 100 } : a));
    setBad(false);
    setMsg([`Posted depreciation for ${posted.join(', ')}.`, skipped.length ? `Skipped: ${skipped.join('; ')}.` : ''].filter(Boolean).join(' '));
  }

  return <div>
    <div className="page-heading"><div className="eyebrow">Maintain</div><h1>Fixed Assets</h1>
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
      <tbody>{assets.map((a, i) => <tr key={a.assetKey ?? i}>
        <td>{a.id}{dups.has(canonId(a.id)) && <span className="muted"> (duplicate ID)</span>}</td><td>{a.description}</td><td>{a.assetAccount} {chart.find(x => x.id === a.assetAccount)?.desc ?? ''}</td><td>{fmtDate(a.dateAcquired)}</td>
        <td className="num">{money(a.cost)}</td><td className="num">{money(a.accumulated)}</td><td className="num">{money(nbv(a))}</td>
        <td>{a.disposed ? 'Disposed' : a.inactive ? 'Inactive' : 'Active'}</td><td><button className="btn sm" aria-label={`Edit ${a.id} row ${i + 1}`} onClick={() => edit(a)}>Edit</button></td>
      </tr>)}{assets.length === 0 && <tr><td colSpan={9}>No fixed assets in this company yet. Use New asset.</td></tr>}</tbody>
    </table>

    {draft && editing !== null && <div className="entry-card" style={{ marginTop: 12 }}>
      <h2 className="h2">{editing === 'new' ? 'New Fixed Asset' : `Maintain ${editingRow?.id ?? draft.id}`}</h2>
      <div className="form">
        <label className="fld"><span>Asset ID</span><input value={draft.id} maxLength={64} onChange={e => setDraft({ ...draft, id: e.target.value })} /></label>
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
      {editing !== 'new' && editingRow && dups.has(canonId(editingRow.id)) && <p className="muted">This ID is shared with another asset. Give one of them a different ID to resolve it; this row is not changed by saving the other.</p>}
      {assetAccounts.length === 0 && <p className="muted">This company has no account typed Fixed Assets, so a run will skip until one is added in the chart.</p>}
      {accumAccounts.length === 0 && <p className="muted">This company has no account typed Accumulated Depreciation, so a run will skip.</p>}
      <div className="row-end"><button className="btn" onClick={() => { setEditing(null); setDraft(null); }}>Cancel</button><button className="btn primary" onClick={save}>Save asset</button></div>
    </div>}
    <h2 className="h2">Fixed Asset Register</h2>
    <table className="grid">
      <thead><tr><th scope="col">Asset ID</th><th scope="col">Description</th><th scope="col">Class</th><th className="num" scope="col">Cost</th><th className="num" scope="col">Accumulated depreciation</th><th className="num" scope="col">Net book value</th></tr></thead>
      <tbody>{assets.map((a, i) => <tr key={a.assetKey ?? i}><td>{a.id}{dups.has(canonId(a.id)) && <span className="muted"> (duplicate ID)</span>}</td><td>{a.description}</td><td>{a.cls || '—'}</td><td className="num">{money(a.cost)}</td><td className="num">{money(a.accumulated)}</td><td className="num">{money(nbv(a))}</td></tr>)}
        {assets.length === 0 && <tr><td colSpan={6}>No assets to report.</td></tr>}</tbody>
    </table>
    <p className="muted">A full month is charged in the acquisition month, so an asset is never depreciated for a month before it was acquired. Re-running a month is a no-op because the entry key is <code>dep-&lt;asset&gt;-&lt;yyyy-mm&gt;</code> on a key each asset keeps for life, so an edit to cost or ID never posts a second row for a posted month; a posted month keeps its amount. Assets sharing an ID are flagged and not depreciated until one is renamed. A month whose old journal entry could belong to either of two rows sharing an ID is held on both rows and is never posted for them, so renaming cannot post it again. A month before the current period is closed: Fig Tree asks before posting one.</p>
  </div>;
}
