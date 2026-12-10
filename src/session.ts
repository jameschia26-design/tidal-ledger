import { useCallback, useState } from 'react';

// Saved company documents outlive a route change. Screens unmount when the user
// opens another module, so component state alone would lose posted receipts and
// leave the journal disagreeing with the document list.
const store = new Map<string, unknown>();

// The records a signed-in company keeps on the server. Screens report edits here so
// one autosave can write them; sample and demo companies simply have no listener.
export const PERSISTED_KEYS = [
  'sales.quotes', 'sales.orders', 'sales.invoices', 'sales.receipts', 'sales.credits',
  'purchase.orders', 'purchase.receipts', 'purchase.bills', 'purchase.payments', 'purchase.vendorCredits',
  'memorized', 'fixedAssets', 'payrollTaxes', 'payChecks', 'bank.deposits', 'bank.checks', 'bank.reconciliations',
] as const;
let onChange: (() => void) | undefined;
let persisting = false;
export function onRecordsChanged(fn: (() => void) | undefined) { onChange = fn; }
export function notifyRecordsChanged() { onChange?.(); }
/** True while the open company is a saved one, so screens can say where edits go. */
export function setPersisting(on: boolean) { persisting = on; }
export function isPersisting() { return persisting; }
export function sessionSnapshot(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of PERSISTED_KEYS) if (store.has(k)) out[k] = store.get(k);
  return out;
}

/** notify=false keeps unsaved drafts and session-only lists from triggering a company autosave. */
export function useSessionState<T>(key: string, initial: T, notify = true) {
  const [value, setValue] = useState<T>(() => (store.has(key) ? store.get(key) as T : initial));
  const set = useCallback((next: T | ((prev: T) => T)) => {
    setValue(prev => {
      const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      store.set(key, resolved);
      if (notify) queueMicrotask(notifyRecordsChanged);
      return resolved;
    });
  }, [key, notify]);
  return [value, set] as const;
}

/** Read what another screen has already stored this session, without subscribing. */
export function sessionValue<T>(key: string, fallback: T): T {
  return store.has(key) ? store.get(key) as T : fallback;
}

/** Seed a screen's state after a company opens, for records the document carries. */
export function setSessionValue<T>(key: string, value: T): void { store.set(key, value); }

/** Called whenever the open company changes, so records never cross companies. */
export function clearSessionState(): void { beforeClear?.(); store.clear(); }
let beforeClear: (() => void) | undefined;
/** Lets the app write pending edits for the company being left, before its records are cleared. */
export function setBeforeClear(fn: (() => void) | undefined) { beforeClear = fn; }
