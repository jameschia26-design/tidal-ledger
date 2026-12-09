// One autosave at a time. Edits made while a save runs coalesce into the next
// request, sent only after the running one returns with its new revision, so an
// older snapshot can never land after a newer one.
export type SaveOutcome = 'saved' | 'retry' | 'stop';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed' | 'conflict';

export type SaveQueue = {
  request(): void;
  busy(): boolean;
  pending(): boolean;
  reset(): void;
};

export function createSaveQueue(send: () => Promise<SaveOutcome>): SaveQueue {
  let running = false;
  let dirty = false;
  const pump = async () => {
    running = true;
    try {
      while (dirty) {
        dirty = false;
        // A failed save keeps the edits pending so a retry, or the next edit,
        // sends the newest screen state. A stop keeps them for a manual retry.
        if (await send() !== 'saved') { dirty = true; return; }
      }
    } finally {
      running = false;
    }
  };
  return {
    request() {
      dirty = true;
      if (!running) void pump();
    },
    busy: () => running,
    pending: () => dirty,
    reset() { dirty = false; },
  };
}
