import { strict as assert } from 'node:assert';
import { test, afterEach } from 'node:test';
import { build } from 'esbuild';

const built = await build({ entryPoints: ['src/auth.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const auth = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
function mock(replies) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    const next = replies.shift();
    assert.ok(next, `Unexpected request: ${url}`);
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status ?? 200, headers: next.headers });
  };
  return calls;
}

test('login and verify use fresh CSRF and confirm session', async () => {
  const calls = mock([{ body: { csrf: 'pre' } }, { status: 202, body: { status: 'code_sent' } },
    { body: { csrf: 'pre2' } }, { body: { status: 'signed_in' } }, { body: { email: 'a@example.test', session_binding: 'binding-a' } },
    { body: { csrf: 'session' } }, { body: { status: 'signed_out' } }]);
  await auth.login('a@example.test', 'password');
  assert.deepEqual(await auth.verify('123456'), { email: 'a@example.test', sessionBinding: 'binding-a', memberships: [] });
  await auth.logout('binding-a');
  assert.deepEqual(calls.map(c => c.url), ['/api/v1/auth/csrf', '/api/v1/auth/login', '/api/v1/auth/csrf', '/api/v1/auth/login/verify', '/api/v1/auth/me', '/api/v1/auth/csrf', '/api/v1/auth/logout']);
  assert.equal(calls[1].options.headers['X-CSRF-Token'], 'pre');
  assert.equal(calls[3].options.headers['X-CSRF-Token'], 'pre2');
  assert.equal(calls[6].options.headers['X-CSRF-Token'], 'session');
  assert.equal(calls[6].options.headers['X-Session-Binding'], 'binding-a');
  assert.ok(calls.every(c => c.options.credentials === 'same-origin' && c.options.cache === 'no-store'));
  assert.deepEqual(JSON.parse(calls[1].options.body), { email: 'a@example.test', password: 'password' });
});

test('session distinguishes unauthenticated from service failure', async () => {
  mock([{ status: 401 }, { status: 503 }, new Error('offline')]);
  assert.equal(await auth.session(), null);
  await assert.rejects(auth.session(), /unavailable/);
  await assert.rejects(auth.session(), /Network error/);
});

test('rate limit, invalid credentials and malformed responses fail', async () => {
  const calls = mock([{ body: { csrf: 'x' } }, { status: 429, headers: { 'Retry-After': '30' } },
    { body: { csrf: 'x' } }, { status: 401, body: { error: 'invalid_credentials' } },
    { body: { csrf: 'session' } }, { body: {} }]);
  await assert.rejects(auth.login('a@b.test', 'x'), /30 seconds/);
  await assert.rejects(auth.verify('123456'), /Invalid credentials/);
  await assert.rejects(auth.logout('binding-a'), /Unexpected/);
  assert.equal(calls[5].url, '/api/v1/auth/logout');
  assert.equal(calls[5].options.headers['X-CSRF-Token'], 'session');
  assert.equal(calls[5].options.headers['X-Session-Binding'], 'binding-a');
});

test('Google start uses POST and rejects untrusted destinations', async () => {
  const calls = mock([{ body: { csrf: 'x' } }, { body: { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc' } },
    { body: { csrf: 'x' } }, { body: { url: 'https://accounts.google.com.evil.test/' } }]);
  assert.match(await auth.googleStart(), /^https:\/\/accounts\.google\.com\//);
  assert.equal(calls[1].options.method, 'POST');
  await assert.rejects(auth.googleStart(), /Unexpected Google/);
});

test('missing session binding and stale logout fail closed', async () => {
  const calls = mock([{ body: { email: 'a@example.test' } }, { body: { csrf: 'new-session-csrf' } }, { status: 403 }]);
  await assert.rejects(auth.session(), /Unexpected/);
  await assert.rejects(auth.logout(''), /recheck/);
  await assert.rejects(auth.logout('old-binding'), /rejected/);
  assert.equal(calls[2].options.headers['X-Session-Binding'], 'old-binding');
});


test('cookie-setting calls serialize across tabs through the origin-wide lock', async () => {
  const calls = mock([
    { body: { csrf: 'a' } }, { status: 202, body: { status: 'code_sent' } },
    { body: { csrf: 'b' } }, { status: 202, body: { status: 'code_sent' } },
  ]);
  const names = [];
  let tail = Promise.resolve();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request(name, run) { names.push(name); const next = tail.then(run); tail = next.catch(() => {}); return next; } } } });
  try {
    await Promise.all([auth.login('a@example.test', 'pw'), auth.login('b@example.test', 'pw')]);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  }
  assert.deepEqual(names, ['fig-tree-auth', 'fig-tree-auth']);
  // Serialized: each tab's CSRF fetch and login land together, never interleaved.
  assert.deepEqual(calls.map(c => c.url), ['/api/v1/auth/csrf', '/api/v1/auth/login', '/api/v1/auth/csrf', '/api/v1/auth/login']);
});

test('pending invitations use the absolute API path and accept sends the session binding', async () => {
  const calls = mock([
    { body: { invitations: [{ id: 'inv-1', tenant_id: 't1', role: 'admin' }] } },
    { body: { csrf: 'inv' } },
    { body: { tenant: 't1', role: 'admin' } },
    { body: { email: 'a@example.test', session_binding: 'binding-b' } },
    { body: { invitations: [] } },
  ]);
  assert.deepEqual(await auth.pendingInvitations(), [{ id: 'inv-1', role: 'admin' }]);
  assert.deepEqual(await auth.acceptInvitation('inv-1', 'binding-a'), { email: 'a@example.test', sessionBinding: 'binding-b', memberships: [] });
  assert.deepEqual(await auth.pendingInvitations(), []);
  assert.deepEqual(calls.map(c => c.url), [
    '/api/v1/invitations', '/api/v1/auth/csrf', '/api/v1/invitations/inv-1/accept', '/api/v1/auth/me', '/api/v1/invitations',
  ]);
  assert.equal(calls[2].options.headers['X-Session-Binding'], 'binding-a');
  assert.equal(calls[2].options.headers['X-CSRF-Token'], 'inv');
});

test('accept refuses without a confirmed session binding', async () => {
  const calls = mock([]);
  await assert.rejects(auth.acceptInvitation('inv-1', ''), /could not be confirmed/);
  assert.equal(calls.length, 0);
});

test('invite and revoke send the session binding and require a real id', async () => {
  const calls = mock([
    { body: { csrf: 'i' } }, { body: { id: 'inv-2' } },
    { body: { csrf: 'r' } }, { body: { status: 'revoked' } },
    { body: { csrf: 'i2' } }, { body: {} },
  ]);
  assert.equal(await auth.inviteMember('t1', 'new@example.test', 'member', 'binding-a'), 'inv-2');
  await auth.revokeInvitation('t1', 'inv-2', 'binding-a');
  await assert.rejects(auth.inviteMember('t1', 'new@example.test', 'member', 'binding-a'), /Unexpected/);
  assert.deepEqual(calls.map(c => c.url), [
    '/api/v1/auth/csrf', '/api/v1/tenants/t1/invitations',
    '/api/v1/auth/csrf', '/api/v1/tenants/t1/invitations/inv-2/revoke',
    '/api/v1/auth/csrf', '/api/v1/tenants/t1/invitations',
  ]);
  assert.equal(calls[1].options.headers['X-Session-Binding'], 'binding-a');
  assert.deepEqual(JSON.parse(calls[1].options.body), { email: 'new@example.test', role: 'member' });
  await assert.rejects(auth.inviteMember('t1', 'x@example.test', 'member', ''), /could not be confirmed/);
});
