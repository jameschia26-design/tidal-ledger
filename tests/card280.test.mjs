import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// Card 280 client half: workspace member list, role changes, removal, company
// workspace labels and the up-front admin gate for delete. Each module is bundled
// from the shipped TypeScript so the tests exercise the real code, not a copy.
async function load(entry, externals = []) {
  const result = await build({
    stdin: { contents: `export * from '../${entry}';`, resolveDir: 'tests', sourcefile: 'card280_test.ts', loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime', ...externals],
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/* ---------- auth helpers ---------- */

test('listMembers reads the workspace member and invitation lists', async () => {
  const auth = await load('src/auth.ts');
  const seen = [];
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    return response({
      members: [{ userId: 'u1', email: 'a@example.test', role: 'admin', active: true }],
      invitations: [{ id: 'i1', email: 'b@example.test', role: 'member', expiresAt: '2026-12-12T00:00:00Z' }],
    });
  };
  const out = await auth.listMembers('tenant-1', 'bind-1');
  assert.deepEqual(out, {
    members: [{ userId: 'u1', email: 'a@example.test', role: 'admin', active: true }],
    invitations: [{ id: 'i1', email: 'b@example.test', role: 'member', expiresAt: '2026-12-12T00:00:00Z' }],
  });
  assert.equal(seen[0].url, '/api/v1/tenants/tenant-1/members');
  assert.equal(seen[0].method, 'GET');
  assert.equal(seen[0].headers['X-Session-Binding'], 'bind-1');
});

test('listMembers refuses an incomplete member list instead of inventing members', async () => {
  const auth = await load('src/auth.ts');
  globalThis.fetch = async () => response({ members: [{ userId: 'u1' }] });
  await assert.rejects(auth.listMembers('tenant-1', 'bind-1'), /Unexpected authentication response/);
});

test('member helpers require a tenant, target and session binding before sending', async () => {
  const auth = await load('src/auth.ts');
  let sent = 0;
  globalThis.fetch = async () => { sent++; return response({}); };
  await assert.rejects(auth.listMembers('', 'bind-1'), /Unexpected authentication response/);
  await assert.rejects(auth.setMemberRole('', 'u1', 'admin', 'bind-1'), /Unexpected authentication response/);
  await assert.rejects(auth.setMemberRole('t', 'u1', 'owner', 'bind-1'), /Unexpected authentication response/);
  await assert.rejects(auth.setMemberRole('t', 'u1', 'admin', ''), /session/i);
  await assert.rejects(auth.removeMember('t', '', 'bind-1'), /Unexpected authentication response/);
  await assert.rejects(auth.removeMember('t', 'u1', ''), /session/i);
  assert.equal(sent, 0);
});

test('setMemberRole posts the role with CSRF and the session binding', async () => {
  const auth = await load('src/auth.ts');
  const seen = [];
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    return url === '/api/v1/auth/csrf' ? response({ csrf: 'tok' }) : response({ status: 'updated' });
  };
  await auth.setMemberRole('tenant-1', 'user-1', 'member', 'bind-1');
  const write = seen.find(c => c.method === 'POST');
  assert.equal(write.url, '/api/v1/tenants/tenant-1/members/user-1/role');
  assert.equal(write.headers['X-CSRF-Token'], 'tok');
  assert.equal(write.headers['X-Session-Binding'], 'bind-1');
  assert.deepEqual(JSON.parse(write.body), { role: 'member' });
});

test('removeMember and last_admin/admin_required refusals carry the server code and plain message', async () => {
  const auth = await load('src/auth.ts');
  const seen = [];
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url, method: init.method ?? 'GET' });
    if (url === '/api/v1/auth/csrf') return response({ csrf: 'tok' });
    if (url.endsWith('/remove')) return response({ status: 'removed' });
    return response({ error: 'last_admin' }, 409);
  };
  await auth.removeMember('tenant-1', 'user-1', 'bind-1');
  assert.equal(seen.find(c => c.method === 'POST').url, '/api/v1/tenants/tenant-1/members/user-1/remove');
  await assert.rejects(auth.setMemberRole('tenant-1', 'user-1', 'member', 'bind-1'), (err) => {
    assert.equal(err.code, 'last_admin');
    assert.equal(err.message, 'A workspace needs at least one admin. Make someone else an admin first.');
    return true;
  });
  globalThis.fetch = async (url) => url === '/api/v1/auth/csrf'
    ? response({ csrf: 'tok' }) : response({ error: 'admin_required' }, 403);
  await assert.rejects(auth.setMemberRole('tenant-1', 'user-1', 'member', 'bind-1'), (err) => {
    assert.equal(err.code, 'admin_required');
    assert.equal(err.message, 'Only a workspace admin can do that.');
    return true;
  });
});

test('a company create refusal names the workspace problem in plain words', async () => {
  const company = await load('src/company.ts');
  globalThis.fetch = async (url) => url === '/api/v1/auth/csrf'
    ? response({ csrf: 'tok' }) : response({ error: 'bad_tenant' }, 400);
  const doc = { company: 'Synthetic', accounts: [], customers: [], vendors: [], employees: [], items: [], entries: [] };
  await assert.rejects(company.createCompany('bind-1', doc, 'tenant-2'), /workspace/i);
  globalThis.fetch = async (url) => url === '/api/v1/auth/csrf'
    ? response({ csrf: 'tok' }) : response({ error: 'admin_required' }, 403);
  await assert.rejects(company.createCompany('bind-1', doc), /Only a workspace admin can do that\./);
});

/* ---------- labels and permission helper ---------- */

test('company labels show the workspace only when the caller has more than one', async () => {
  const { companyLabel } = await load('src/company-label.ts');
  const c = { name: 'Acme', entries: 3, updatedAt: '2026-12-09T16:05:00', tenantId: '0123456789abcdef0123456789abcdef' };
  assert.equal(companyLabel(c), 'Acme — 3 entries, updated 9 Dec 2026 16:05');
  assert.equal(companyLabel(c, c.tenantId), 'Acme — 3 entries, updated 9 Dec 2026 16:05 — workspace 01234567');
});

test('canDeleteCompany allows admins of that workspace and refuses a member or another workspace', async () => {
  const { canDeleteCompany } = await load('src/company.ts');
  const memberships = [{ tenant: 't1', role: 'admin' }, { tenant: 't2', role: 'member' }];
  assert.equal(canDeleteCompany(memberships, 't1'), true);
  assert.equal(canDeleteCompany(memberships, 't2'), false);
  assert.equal(canDeleteCompany(memberships, 't3'), false);
  assert.equal(canDeleteCompany([], 't1'), true, 'no membership information leaves the decision to the server');
  assert.equal(canDeleteCompany(undefined, 't1'), true);
  assert.equal(canDeleteCompany(memberships, undefined), true);
});

/* ---------- CompanyUsers ---------- */

test('a member sees a read-only line of their access and no role controls', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { CompanyUsers } = await load('src/modules/company.tsx');
  const html = renderToStaticMarkup(React.createElement(CompanyUsers, {
    api: { list: [], setRole() {} },
    memberships: [{ tenant: 'tenant-1', role: 'member' }],
    tenantId: 'tenant-1',
    binding: 'bind-1',
    currentEmail: 'member@example.test',
  }));
  assert.match(html, /Only admins can change roles or remove people\./);
  assert.doesNotMatch(html, /<select/);
  assert.doesNotMatch(html, /Remove/);
  assert.doesNotMatch(html, /does not expose a company-wide member list/);
});

test('an admin gets the real member table with a labelled role select and Remove button', () => {
  const source = readFileSync('src/modules/company.tsx', 'utf8');
  assert.match(source, /id=\{`member-role-\$\{m\.userId\}`\}/);
  assert.match(source, /name=\{`member-role-\$\{m\.userId\}`\}/);
  assert.match(source, /aria-label=\{`Remove \$\{m\.email\} from this workspace`\}/);
  assert.match(source, /Companies are shared by everyone in the workspace/);
  assert.match(source, /revokeInvitation/);
  assert.match(source, /window\.confirm/);
});

test('no company copy still claims the member list is unavailable', () => {
  for (const file of ['src/modules/company.tsx', 'src/ui/common.tsx', 'src/main.tsx']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /does not expose a company-wide member list/);
  }
});
