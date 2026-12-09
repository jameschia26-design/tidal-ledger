import type { FormPage } from './modules/forms';

// One print preview at a time. A document calls showForm(); the lazily loaded
// PrintHost subscribes when it mounts. Holding the last page means a print requested
// before the host chunk arrived is still shown instead of being lost.
type Listener = (page: FormPage | null) => void;

const listeners = new Set<Listener>();
let last: FormPage | null = null;

export function showForm(page: FormPage | null) {
  last = page;
  listeners.forEach(listener => listener(page));
}

export function subscribePrint(listener: Listener): () => void {
  listeners.add(listener);
  if (last) listener(last);
  return () => { listeners.delete(listener); };
}
