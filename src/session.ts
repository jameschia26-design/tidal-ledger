import { useCallback, useState } from 'react';

// Saved company documents outlive a route change. Screens unmount when the user
// opens another module, so component state alone would lose posted receipts and
// leave the journal disagreeing with the document list.
const store = new Map<string, unknown>();

export function useSessionState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (store.has(key) ? store.get(key) as T : initial));
  const set = useCallback((next: T | ((prev: T) => T)) => {
    setValue(prev => {
      const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      store.set(key, resolved);
      return resolved;
    });
  }, [key]);
  return [value, set] as const;
}

/** Read what another screen has already stored this session, without subscribing. */
export function sessionValue<T>(key: string, fallback: T): T {
  return store.has(key) ? store.get(key) as T : fallback;
}

/** Seed a screen's state after a company opens, for records the document carries. */
export function setSessionValue<T>(key: string, value: T): void { store.set(key, value); }

/** Called whenever the open company changes, so records never cross companies. */
export function clearSessionState(): void { store.clear(); }
