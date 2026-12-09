// Card 273: the questions a company switch and a completed save have to answer
// without touching the DOM, so the footer and the switch button agree.
import type { SaveStatus } from './save-queue';

export type SwitchCompanyState = {
  busy?: boolean;
  pending?: boolean;
  editsPending?: boolean;
  debounceArmed?: boolean;
  retryArmed?: boolean;
  status?: SaveStatus;
  resolving?: boolean;
};

const SAVING_REASON = 'Changes are still being saved. Wait until “All changes saved” before switching companies.';
const CONFLICT_REASON = 'This company has unsaved conflicting changes. Choose Retry before switching.';

export function canSwitchCompany(state: SwitchCompanyState): { ok: true } | { ok: false; reason: string } {
  if (state.resolving || state.status === 'conflict') return { ok: false, reason: CONFLICT_REASON };
  if (state.busy || state.pending || state.editsPending || state.debounceArmed || state.retryArmed
    || state.status === 'saving' || state.status === 'failed') {
    return { ok: false, reason: SAVING_REASON };
  }
  return { ok: true };
}

// A completed save records which revision it wrote and which edit sequence it
// covered, so a stale acknowledgement cannot mark a newer edit as saved.
export type SaveAck = { rev: number; editSeq: number };

export type AckStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const ACK_PREFIX = 'figtree.save-ack:';

export function saveAckKey(binding: string, companyId: string): string {
  return `${ACK_PREFIX}${encodeURIComponent(binding)}:${encodeURIComponent(companyId)}`;
}

export function writeSaveAck(
  storage: AckStorage | null | undefined,
  binding: string,
  companyId: string,
  rev: number,
  editSeq: number,
): void {
  if (!storage) return;
  try {
    storage.setItem(saveAckKey(binding, companyId), JSON.stringify({ rev, editSeq }));
  } catch {
    // Blocked or full storage only costs the fast path; the server remains the truth.
  }
}

export function readSaveAck(
  storage: AckStorage | null | undefined,
  binding: string,
  companyId: string,
): SaveAck | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(saveAckKey(binding, companyId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SaveAck> | null;
    if (!value || typeof value.rev !== 'number' || !Number.isFinite(value.rev)
      || typeof value.editSeq !== 'number' || !Number.isFinite(value.editSeq)) return null;
    return { rev: value.rev, editSeq: value.editSeq };
  } catch {
    return null;
  }
}
