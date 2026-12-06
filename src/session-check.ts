// Explicit checks take precedence over automatic checks; focus events during an operation are replayed.
export function sessionChecks(run: (explicit: boolean, preserveMessage: boolean, current: () => boolean) => Promise<void>) {
  let generation = 0;
  let busy = false;
  let explicitInFlight = false;
  let autoInFlight = false;
  let pendingAuto = false;
  let disposed = false;
  function request(explicit = false, preserveMessage = false) {
    if (disposed) return;
    if (busy || (!explicit && explicitInFlight)) {
      if (!explicit) pendingAuto = true;
      return;
    }
    const id = ++generation;
    explicitInFlight = explicit;
    autoInFlight = !explicit;
    void run(explicit, preserveMessage, () => !disposed && id === generation).finally(() => {
      if (disposed || id !== generation) return;
      explicitInFlight = false;
      autoInFlight = false;
      if (pendingAuto && !busy) { pendingAuto = false; request(); }
    });
  }
  return {
    request,
    begin() { busy = true; if (autoInFlight) pendingAuto = true; generation++; explicitInFlight = false; autoInFlight = false; },
    end() { busy = false; if (pendingAuto) { pendingAuto = false; request(); } },
    invalidate() { generation++; explicitInFlight = false; autoInFlight = false; },
    dispose() { disposed = true; generation++; pendingAuto = false; },
  };
}
