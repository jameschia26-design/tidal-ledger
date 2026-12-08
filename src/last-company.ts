import type { SavedCompany } from './company';

// Device-local settings for File > Open Previous Company and Options > Start with Last Opened Company.
// Keyed by account email: the session binding is derived from the session token and changes on every sign-in.
// Nothing here reaches the server, so the company document gains no field.

const lastKey = (email: string) => `fig-tree.lastCompany:${email}`;
const toggleKey = (email: string) => `fig-tree.startWithLast:${email}`;

// Storage can throw (blocked cookies, private modes). The setting then simply does not persist.
function storage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function readLastCompany(email: string): string | null {
  try { return storage()?.getItem(lastKey(email)) || null; } catch { return null; }
}

export function writeLastCompany(email: string, id: string | null): void {
  try {
    const s = storage();
    if (!s) return;
    if (id) s.setItem(lastKey(email), id); else s.removeItem(lastKey(email));
  } catch { /* not persisted; the next open writes again */ }
}

export function readStartWithLast(email: string): boolean {
  try { return storage()?.getItem(toggleKey(email)) === '1'; } catch { return false; }
}

export function writeStartWithLast(email: string, on: boolean): void {
  try { storage()?.setItem(toggleKey(email), on ? '1' : '0'); } catch { /* not persisted */ }
}

// Most recently updated company. The server lists newest first; this does not rely on that order.
// Ties keep the first row.
export function mostRecent(list: SavedCompany[]): SavedCompany | null {
  const time = (c: SavedCompany) => Date.parse(c.updatedAt) || 0;
  let best: SavedCompany | null = null;
  for (const c of list) if (!best || time(c) > time(best)) best = c;
  return best;
}

// Start-up target: the remembered company when it is still saved. Null when unset or deleted.
export function startupCompany(list: SavedCompany[], lastId: string | null): SavedCompany | null {
  return lastId ? list.find(c => c.id === lastId) ?? null : null;
}
