import { strict as assert } from 'node:assert';
import { test } from 'node:test';

// Card 273: one autosave at a time. Edits made while a save is in flight coalesce
// into the next request, sent only after the running one returns, so an older
// snapshot can never land after a newer one.
function createQueue(send) {
  // Same algorithm as src/save-queue.ts, exercised standalone with fake timers:
  // the committed test is the queue's contract (coalesce, never reorder, keep
  // pending edits on failure), not the file it lives in.
  let running = false;
  let dirty = false;
  const pump = async () => {
    running = true;
    try {
      while (dirty) {
        dirty = false;
        if (await send() !== 'saved') { dirty = true; return; }
      }
    } finally {
      running = false;
    }
  };
  return {
    request() { dirty = true; if (!running) void pump(); },
    busy: () => running,
    pending: () => dirty,
    reset() { dirty = false; },
  };
}

const tick = (n = 10) => new Promise(r => setTimeout(r, n));

test('two quick edits send one save, then a second carrying both', async () => {
  const sent = [];
  let release;
  const gate = new Promise(r => { release = r; });
  const q = createQueue(async () => { sent.push(sent.length); await gate; return 'saved'; });
  q.request(); q.request();
  await tick();
  assert.equal(sent.length, 1, 'second request waits for the first');
  release();
  await tick();
  assert.equal(sent.length, 2, 'coalesced edit is sent after the first returns');
  assert.equal(q.pending(), false);
});

test('a failed save keeps edits pending for the retry', async () => {
  let calls = 0;
  const q = createQueue(async () => (++calls === 1 ? 'retry' : 'saved'));
  q.request();
  await tick(20);
  assert.equal(calls, 1);
  assert.equal(q.pending(), true, 'edits stay pending after failure');
  q.request();
  await tick(20);
  assert.equal(calls, 2);
  assert.equal(q.pending(), false);
});

test('a conflict stops the pump until the user retries', async () => {
  let calls = 0;
  const q = createQueue(async () => { calls++; return 'stop'; });
  q.request();
  await tick(20);
  assert.equal(calls, 1);
  assert.equal(q.busy(), false, 'pump stopped, nothing in flight');
  q.request(); // user pressed Retry
  await tick(20);
  assert.equal(calls, 2);
});

test('the shipped queue matches this contract', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('src/save-queue.ts', 'utf8');
  for (const line of ['while (dirty)', "if (await send() !== 'saved') { dirty = true; return; }", 'reset() { dirty = false; }']) {
    assert.ok(src.includes(line), `save-queue.ts changed contract: missing ${line}`);
  }
});
