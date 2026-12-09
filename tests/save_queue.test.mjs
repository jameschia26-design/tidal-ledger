import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

// Card 273: the queue's contract is tested against the shipped module, not a copy
// of its algorithm. Bundle it so node can run the TypeScript source directly.
async function load(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const { createSaveQueue } = await load('src/save-queue.ts');

async function waitFor(check, message) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  assert.ok(check(), message);
}

test('two quick edits send one save, then a second carrying both', async () => {
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const q = createSaveQueue(async () => { calls++; await gate; return 'saved'; });
  q.request(); q.request();
  await waitFor(() => calls === 1, 'second request waits for the first');
  assert.equal(calls, 1);
  assert.equal(q.pending(), true);
  release();
  await waitFor(() => calls === 2, 'coalesced edit is sent after the first returns');
  await waitFor(() => !q.busy(), 'pump drained');
  assert.equal(q.pending(), false);
});

test('a failed save keeps edits pending for the retry', async () => {
  let calls = 0;
  const q = createSaveQueue(async () => (++calls === 1 ? 'retry' : 'saved'));
  q.request();
  await waitFor(() => calls === 1);
  await waitFor(() => !q.busy(), 'failed save released the pump');
  assert.equal(q.pending(), true, 'edits stay pending after failure');
  q.request();
  await waitFor(() => calls === 2);
  await waitFor(() => !q.busy());
  assert.equal(q.pending(), false);
});

test('a conflict stops the pump until the user retries', async () => {
  let calls = 0;
  const q = createSaveQueue(async () => { calls++; return 'stop'; });
  q.request();
  await waitFor(() => calls === 1);
  await waitFor(() => !q.busy(), 'pump stopped, nothing in flight');
  assert.equal(q.pending(), true, 'conflicting edits stay pending');
  q.request(); // user pressed Retry
  await waitFor(() => calls === 2);
  await waitFor(() => !q.busy());
  assert.equal(q.pending(), true);
});

test('reset during an in-flight save does not swallow a later request', async () => {
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const q = createSaveQueue(async () => { calls++; await gate; return 'saved'; });
  q.request();
  await waitFor(() => calls === 1, 'first save in flight');
  q.reset();
  assert.equal(q.pending(), false);
  q.request();
  release();
  await waitFor(() => calls === 2, 'the request after reset is sent');
  await waitFor(() => !q.busy());
  assert.equal(q.pending(), false);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(calls, 2, 'nothing extra was sent');
});
