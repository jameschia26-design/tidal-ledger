export class AuthError extends Error {
  constructor(message: string, public status = 0, public code = '') { super(message); }
}

// The server's membership refusals mean nothing to an operator by their code, so
// every caller shows these same plain sentences.
export const ADMIN_REQUIRED_MESSAGE = 'Only a workspace admin can do that.';
export const LAST_ADMIN_MESSAGE = 'A workspace needs at least one admin. Make someone else an admin first.';
export const BAD_TENANT_MESSAGE = 'That workspace is not available to this account.';

async function request(path: string, options: RequestInit = {}) {
  let response: Response;
  try {
    const target = path.startsWith('/') ? `/api/v1${path}` : `/api/v1/auth/${path}`;
    response = await fetch(target, { ...options, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new AuthError('Network error. Check your connection and try again.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const retry = response.headers.get('Retry-After');
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : 0;
    const code = typeof body.error === 'string' ? body.error : '';
    const detail = typeof body.message === 'string' ? body.message : '';
    const message = response.status === 429 ? `Too many requests. ${seconds > 0 && seconds <= 3600 ? `Try again in ${seconds} seconds.` : 'Please try again later.'}`
      : body.error === 'invalid_credentials' ? 'Invalid credentials or code, or code expired. Try again.'
      : body.error === 'last_admin' ? LAST_ADMIN_MESSAGE
      : body.error === 'admin_required' ? ADMIN_REQUIRED_MESSAGE
      : body.error === 'bad_tenant' ? BAD_TENANT_MESSAGE
      : body.error === 'password_login_disabled' ? 'Password sign-in is unavailable.'
      : body.error === 'google_unavailable' ? 'Google sign-in is unavailable.'
      : response.status === 403 ? 'Sign-in request rejected. Please try again.'
      : detail || 'Authentication service unavailable or request failed. Please try again.';
    throw new AuthError(message, response.status, code);
  }
  try { return await response.json(); } catch { throw new AuthError('Unexpected authentication response. Please try again.'); }
}

// Sign-in responses set the one shared session cookie. Two tabs finishing at once can
// overwrite each other's newer session, so every cookie-setting call is serialized
// across tabs with the origin-wide Web Locks API. Browsers without it fall back to
// running directly; the server-side generation checks still bound what can be revived.
const AUTH_LOCK = 'fig-tree-auth';
type AuthLocks = { request<T>(name: string, run: () => Promise<T>): Promise<T> };

async function serialized<T>(run: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as { locks?: AuthLocks } | undefined)?.locks;
  if (!locks?.request) return run();
  return locks.request(AUTH_LOCK, run);
}

// A normal unsafe request still reads a fresh token. The cache is primed while the page
// is alive so pagehide can send one keepalive PUT without a preflight that the browser
// is free to cancel. A cached token is only used for that keepalive request.
let csrfCache = '';
export function primeCsrf(): Promise<void> {
  return request('csrf').then(csrf => {
    if (typeof csrf.csrf !== 'string' || !csrf.csrf) throw new AuthError('Unexpected authentication response. Please try again.');
    csrfCache = csrf.csrf;
  });
}

async function post(path: string, body?: object, headers: Record<string, string> = {}, method = 'POST', keepalive = false) {
  let token: string;
  if (keepalive) {
    if (!csrfCache) throw new AuthError('No cached CSRF token. The page could not be saved on unload.');
    token = csrfCache;
  } else {
    // Fetch each time: session cookies can change in another tab or after a redirect.
    const csrf = await request('csrf');
    if (typeof csrf.csrf !== 'string' || !csrf.csrf) throw new AuthError('Unexpected authentication response. Please try again.');
    csrfCache = csrf.csrf;
    token = csrfCache;
  }
  return request(path, { method, keepalive, headers: { 'X-CSRF-Token': token, ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
}

// Low-level helpers for other authenticated APIs. Session binding is sent as a
// header so a stale cookie from another tab cannot act on a different session.
export function apiGet<T>(path: string, binding: string): Promise<T> {
  return request(path, { headers: { 'X-Session-Binding': binding } }) as Promise<T>;
}
export function apiPost<T>(path: string, body: object, binding: string): Promise<T> {
  return post(path, body, { 'X-Session-Binding': binding }) as Promise<T>;
}
export function apiPut<T>(path: string, body: object, binding: string, keepalive = false): Promise<T> {
  return post(path, body, { 'X-Session-Binding': binding }, 'PUT', keepalive) as Promise<T>;
}
export function apiDelete<T>(path: string, binding: string): Promise<T> {
  return post(path, undefined, { 'X-Session-Binding': binding }, 'DELETE') as Promise<T>;
}

export type Membership = { tenant: string; role: string };
export type SessionUser = { email: string; sessionBinding: string; memberships: Membership[] };

export async function session(): Promise<SessionUser | null> {
  try {
    const result = await request('me');
    if (typeof result.email !== 'string' || !result.email || typeof result.session_binding !== 'string' || !result.session_binding) throw new AuthError('Unexpected authentication response. Please try again.');
    const memberships: Membership[] = [];
    if (Array.isArray(result.memberships)) for (const row of result.memberships) {
      const m = row as { tenant?: unknown; role?: unknown };
      if (typeof m?.tenant === 'string' && m.tenant && typeof m.role === 'string' && m.role) memberships.push({ tenant: m.tenant, role: m.role });
    }
    return { email: result.email, sessionBinding: result.session_binding, memberships };
  } catch (err) {
    if (err instanceof AuthError && err.status === 401) return null;
    throw err;
  }
}
// Returns the signed-in user when the server skipped the emailed code (dev password-only
// staging), or null when a code was sent and the caller should show the code step.
export async function login(email: string, password: string): Promise<SessionUser | null> {
  return serialized(async () => {
    const result = await post('login', { email, password });
    if (result.status === 'signed_in') {
      const user = await session();
      if (!user) throw new AuthError('Session could not be confirmed. Please sign in again.');
      return user;
    }
    if (result.status !== 'code_sent') throw new AuthError('Unexpected authentication response. Please try again.');
    return null;
  });
}
export async function verify(code: string) {
  return serialized(async () => {
    const result = await post('login/verify', { code });
    if (result.status !== 'signed_in') throw new AuthError('Unexpected authentication response. Please try again.');
    // Check the newly issued cookie rather than assuming verification established a session.
    const user = await session();
    if (!user) throw new AuthError('Session could not be confirmed. Please sign in again.');
    return user;
  });
}
export async function logout(sessionBinding: string) {
  if (!sessionBinding) throw new AuthError('Session could not be confirmed. Please recheck it.');
  await serialized(async () => {
    const result = await post('logout', undefined, { 'X-Session-Binding': sessionBinding });
    if (result.status !== 'signed_out') throw new AuthError('Unexpected authentication response. Please try again.');
  });
}
export async function googleStart() {
  const result = await serialized(() => post('google/start'));
  let url: URL;
  try { url = new URL(result.url); } catch { throw new AuthError('Unexpected Google sign-in address.'); }
  if (url.protocol !== 'https:' || url.hostname !== 'accounts.google.com' || url.port || url.username || url.password) throw new AuthError('Unexpected Google sign-in address.');
  return url.href;
}

export type PendingInvitation = { id: string; role: string };
export type WorkspaceMember = { userId: string; email: string; role: string; active: boolean };
export type WorkspaceInvitation = { id: string; email: string; role: string; expiresAt: string };

const unexpected = () => new AuthError('Unexpected authentication response. Please try again.');

function requiredTenant(tenant: string): string {
  const clean = tenant.trim();
  if (!clean) throw unexpected();
  return encodeURIComponent(clean);
}

function requiredId(id: string): string {
  const clean = id.trim();
  if (!clean) throw unexpected();
  return encodeURIComponent(clean);
}

// The member list is a read: the session binding travels in its header, like every
// other authenticated read. A malformed row is refused rather than shown as a gap.
export async function listMembers(tenant: string, sessionBinding: string): Promise<{ members: WorkspaceMember[]; invitations: WorkspaceInvitation[] }> {
  const path = `/tenants/${requiredTenant(tenant)}/members`;
  if (!sessionBinding) throw new AuthError('Session could not be confirmed. Please recheck it.');
  const result = await apiGet<{ members?: unknown; invitations?: unknown }>(path, sessionBinding);
  if (!Array.isArray(result?.members) || !Array.isArray(result.invitations)) throw unexpected();
  const members = result.members.map((row: unknown) => {
    const m = row as Partial<WorkspaceMember>;
    if (typeof m?.userId !== 'string' || !m.userId || typeof m.email !== 'string' || typeof m.role !== 'string') throw unexpected();
    return { userId: m.userId, email: m.email, role: m.role, active: m.active !== false };
  });
  const invitations = result.invitations.map((row: unknown) => {
    const i = row as Partial<WorkspaceInvitation>;
    if (typeof i?.id !== 'string' || !i.id || typeof i.email !== 'string' || typeof i.role !== 'string') throw unexpected();
    return { id: i.id, email: i.email, role: i.role, expiresAt: typeof i.expiresAt === 'string' ? i.expiresAt : '' };
  });
  return { members, invitations };
}

export async function setMemberRole(tenant: string, userId: string, role: 'admin' | 'member', sessionBinding: string) {
  const path = `/tenants/${requiredTenant(tenant)}/members/${requiredId(userId)}/role`;
  if (!sessionBinding) throw new AuthError('Session could not be confirmed. Please recheck it.');
  if (role !== 'admin' && role !== 'member') throw unexpected();
  const result = await serialized(() => post(path, { role }, { 'X-Session-Binding': sessionBinding }));
  if (result?.status !== 'updated') throw unexpected();
}

export async function removeMember(tenant: string, userId: string, sessionBinding: string) {
  const path = `/tenants/${requiredTenant(tenant)}/members/${requiredId(userId)}/remove`;
  if (!sessionBinding) throw new AuthError('Session could not be confirmed. Please recheck it.');
  const result = await serialized(() => post(path, undefined, { 'X-Session-Binding': sessionBinding }));
  if (result?.status !== 'removed') throw unexpected();
}

// Invitation acceptance changes privileges, so the server rotates the session and
// requires the binding of the live session. Tabs race by nature; the rotation lock
// and the post-accept session re-check keep a stale tab from acting on a dead session.
export async function pendingInvitations(): Promise<PendingInvitation[]> {
  const result = await request('/invitations');
  if (!Array.isArray(result.invitations)) throw new AuthError('Unexpected authentication response. Please try again.');
  return result.invitations.map((row: unknown) => {
    const item = row as { id?: unknown; role?: unknown };
    if (typeof item?.id !== 'string' || !item.id) throw new AuthError('Unexpected authentication response. Please try again.');
    return { id: item.id, role: typeof item.role === 'string' ? item.role : '' };
  });
}

export async function inviteMember(tenant: string, email: string, role: 'admin' | 'member', sessionBinding: string) {
  if (!sessionBinding) throw new AuthError('Session could not be confirmed. Please recheck it.');
  const result = await serialized(() => post(`/tenants/${encodeURIComponent(tenant)}/invitations`, { email, role }, { 'X-Session-Binding': sessionBinding }));
  if (typeof result.id !== 'string' || !result.id) throw new AuthError('Unexpected authentication response. Please try again.');
  return result.id as string;
}

export async function revokeInvitation(tenant: string, id: string, sessionBinding: string) {
  if (!sessionBinding) throw new AuthError('Session could not be confirmed. Please recheck it.');
  await serialized(() => post(`/tenants/${encodeURIComponent(tenant)}/invitations/${encodeURIComponent(id)}/revoke`, undefined, { 'X-Session-Binding': sessionBinding }));
}

export async function acceptInvitation(id: string, sessionBinding: string) {
  if (!sessionBinding) throw new AuthError('Session could not be confirmed. Please recheck it.');
  await serialized(() => post(`/invitations/${encodeURIComponent(id)}/accept`, undefined, { 'X-Session-Binding': sessionBinding }));
  const user = await session();
  if (!user) throw new AuthError('Session could not be confirmed. Please sign in again.');
  return user;
}
