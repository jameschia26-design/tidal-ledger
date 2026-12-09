import type { SavedCompany } from './company';

// The Open dialog, Import target list and Delete dialog all name a company the
// same way: duplicates are common, so the date and entry count are the only way
// to tell two companies apart. Pure so it can be checked without a browser.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function updatedLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function companyLabel(c: Pick<SavedCompany, 'name' | 'entries' | 'updatedAt'>, tenant?: string): string {
  const count = `${c.entries} ${c.entries === 1 ? 'entry' : 'entries'}`;
  const at = updatedLabel(c.updatedAt);
  const base = at ? `${c.name} — ${count}, updated ${at}` : `${c.name} — ${count}`;
  // With several workspaces two companies can share a name; the short workspace id is
  // enough to tell them apart. Callers pass it only when the account has more than one.
  return tenant ? `${base} — workspace ${tenant.slice(0, 8)}` : base;
}

// Names stay non-unique on the server, so a new company may keep a clashing name.
// The note only suggests a free numbered name to make the two rows distinguishable.
export function duplicateCompanyNote(name: string, existing: string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const taken = existing.map(n => n.trim().toLowerCase());
  if (!taken.includes(trimmed.toLowerCase())) return null;
  let n = 2;
  while (taken.includes(`${trimmed} (${n})`.toLowerCase())) n++;
  return `You already have a company called ${trimmed}. Suggested name: “${trimmed} (${n})” — or keep this name.`;
}

export const SAMPLE_CHOICE = 'sample';

// Preselect the remembered company when it is still saved, otherwise the most
// recently updated one. The sample is only the fallback for an empty account.
export function openCompanyChoice(saved: Pick<SavedCompany, 'id' | 'updatedAt'>[], lastId: string | null): string {
  if (saved.length === 0) return SAMPLE_CHOICE;
  if (lastId && saved.some(c => c.id === lastId)) return `saved:${lastId}`;
  let best = saved[0];
  for (const c of saved) if ((Date.parse(c.updatedAt) || 0) > (Date.parse(best.updatedAt) || 0)) best = c;
  return `saved:${best.id}`;
}
