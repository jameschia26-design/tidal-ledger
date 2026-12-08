# Authentication contract — not implemented

## Decision and boundary

Sage currently has a static preview and a loopback-only, in-memory backup inspector, not an account service, persistent identity store, mail delivery, HTTPS origin, or Google client. A complete secure sign-in cannot be locally verified here without building and operating those dependencies. This document is the initial authentication capability's design and test plan, not authentication. No login endpoint, mock login, seeded account, or access claim is provided. The inspector remains local-only and must not be exposed as an authenticated service. Authentication does not make its upload processing safe for remote use.

Scope of the eventual first slice: sign in an invited user via Google OIDC or password plus emailed code; view and explicitly accept an invitation; sign out. No company, accounting, backup, or sample data endpoints were part of the original auth slice. A later, separately reviewed slice adds owner-scoped company documents and import merge (`internal/company`, migration 0005); it does not change the auth model. The preview must not imply that sign-in protects existing screens or inspector access. Registration, self-service password recovery, account linking, and company creation are out of scope until separately designed; provision password credentials through a separately reviewed enrollment flow, never a shared or default password. Without such enrollment, password sign-in must stay disabled, not simulated.

Tidal source reference: `backend/auth.go`, `backend/google.go`, `backend/members.go`, and `backend/main.go` provide useful precedents: Argon2id, emailed one-use challenges, hashed session tokens, OIDC state/nonce/PKCE and browser binding, explicit invitation acceptance, and Origin checks. Tidal's code is not proof of security for Sage; do not copy its bootstrap, proxy assumptions, signup policy, or authorization without review. This contract deliberately specifies Sage rules rather than claiming existing behavior.

## Identity and access

- Default deny. A verified identity alone grants no application access. Bootstrap the first administrator through a separately reviewed, operator-controlled offline procedure; no email-domain shortcut, hard-coded address, public bootstrap endpoint, or automatic first-user admin. Until then nobody has admin access.
- Only an active administrator may create or revoke an invitation, specifying a verified-address target, allowed role, and seven-day expiry. Invite delivery alone grants nothing. Acceptance requires a live session, verified matching email, unexpired and unrevoked invitation, and explicit user action. Lock and atomically consume the invitation and create membership; concurrent acceptance cannot grant twice or change an existing role. Invite IDs are not credentials. Revocation, expiry, disabled users, and removed memberships take effect on every authorization check.
- Normalize and validate email consistently at creation, sign-in and acceptance; avoid provider-specific alias transformations. Enforce unique normalized addresses and unique issuer/subject bindings in storage. Require server-side role checks on every protected operation; never trust a client-supplied role or invitation status. Deny cross-tenant access and inactive membership. Audit administrator changes and acceptance without credentials or message contents.
- Google identity is keyed by validated issuer and stable `sub`, not email. Require Google `email_verified` and a matching invitation email for initial access. Never silently attach a new Google subject to an existing password account or replace a binding based on email; linking requires a separately designed, reauthenticated flow. Reject mismatches and disabled users. An authenticated user without an accepted invitation may only see and accept their own pending invitations and sign out.

## Sign-in protocols

### Google OIDC

Use a maintained OIDC library with pinned Google issuer and configured client ID and exact registered HTTPS callback. Authorization code flow requires fresh cryptographic state, nonce, and PKCE S256 verifier per attempt. Keep verifier, nonce, expiry and a hash of an independent browser-binding secret server-side; send the binding secret in a short-lived Secure, HttpOnly, SameSite=Lax cookie. Atomically consume state once, require matching browser binding, and reject expired, missing, reused, or concurrent callbacks. Clear binding on completion or failure. Permit only fixed local post-login destinations; never accept arbitrary redirect URLs.

Exchange the code server-side and validate signature using trusted issuer keys, algorithm, issuer, audience, authorized party where applicable, expiry, issued-at, nonce, nonempty subject and verified email before resolving access or issuing a session. Reject malformed responses and provider errors closed. Do not log tokens, authorization codes, cookies, or callback query strings. Provider or key-fetch failure must not create a session. Use injected local OIDC test fixtures; never contact Google in offline tests.

### Password and email code

For enrolled, enabled password accounts, verify a salted Argon2id password hash with a maintained library and bounded concurrent hashing. Apply comparable dummy work for unknown accounts; public responses and timing should not disclose account existence. Successful password verification starts a short-lived, purpose-bound, cryptographically random email challenge; it does not create a session. A code proves mailbox control only when paired with the original password-authenticated browser transaction: bind the challenge to a separate random HttpOnly browser secret, and store only its hash. Do not allow a code alone to complete a login from another browser.

Use an unbiased six-digit code, a ten-minute maximum lifetime, five attempts, one active challenge per user and purpose, and atomic consume plus session creation. Store codes with salted, slow password hashing; six-digit values have low entropy, so strict shared rate limits are essential. Invalidate prior challenges on reissue and all pending login challenges on success. No code in URL, logs, analytics, or responses. Email delivery failure must not create a session; make retry and invalidation behavior explicit and tested. Email code is not phishing-resistant MFA. No hard-coded or test-mode bypass in a runnable service.

## Sessions and browser defenses

After complete authentication, generate at least 256 random bits for a new opaque session token; store only its cryptographic hash, user ID, expiry and revocation state. Rotate on authentication and privilege change; reject expired, revoked, disabled-user and otherwise invalid sessions server-side. Maximum lifetime 12 hours; logout requires the session binding returned by /me, revokes server-side, and does not clear the cookie (a delayed response must not erase a newer session). Changes to credentials, account disablement or compromised membership revoke affected sessions. Storage errors fail closed.

Serve only over HTTPS outside isolated offline tests. Use host-only `__Host-` session cookie with `Secure`, `HttpOnly`, `Path=/`, no `Domain`, and `SameSite=Lax`; no tokens in local storage or URLs. Apply `Cache-Control: no-store` to auth responses. Guard every unsafe cookie-authenticated request, including login and logout, with exact configured Origin validation and a server-validated, unpredictable CSRF token bound to the browser's pre-auth or authenticated session. Reject missing or `null` Origin; do not use permissive CORS. OIDC callback is a cross-site top-level GET exception protected by single-use state, nonce, PKCE and browser binding, and must not perform unrelated changes. No other GET changes state. A same-origin XSS can defeat CSRF; use output escaping and a restrictive CSP as additional defenses.

## Abuse and operational requirements

Enforce atomic, persistent, shared limits across instances and restarts, before expensive work: per normalized account and trusted client IP for login failures and verification attempts; per account and IP for code issuance; per IP for OIDC starts and invitation operations; global concurrency and delivery caps. Initial ceilings, subject to deployment review: 10 password failures per account per 15 minutes, 60 per IP per hour, five codes per account per hour, 60-second resend cooldown, and five attempts per challenge. Add per-IP verification and global issuance ceilings chosen and load-tested before enabling; do not leave them unlimited. Throttled requests return generic 429 with bounded `Retry-After`, without revealing account state. Unknown accounts count too. Do not trust forwarded IP headers except from explicitly configured trusted proxies that overwrite them. If limiter or storage is unavailable, fail closed; monitor without logging passwords, codes, tokens or unnecessary personal information. Balance targeted lockout risks with IP/global controls and support procedures.

Configure origin, OIDC client, mail transport and secrets outside source control. No production defaults, credentials, real addresses, company data, or network access in tests. Before any deployment, separately review persistence, secret management, mail delivery and failure recovery, proxy trust, secure bootstrap, account recovery, retention, audit access, and threat model. Never enable password sign-in until secure enrollment exists; never claim email delivery until a real provider is configured and verified.

## Offline acceptance test plan

All tests use synthetic identities and fixtures, temporary isolated storage, a controllable clock and random source, fake mail transport, and a local injected OIDC verifier/exchange; no listening network service or external calls. Exercise actual handlers and storage transactions, not only mocks. Block unexpected network calls. Inspect responses, logs and persisted records for raw secrets. Local tests cannot establish real Google, HTTPS proxy, or email delivery behavior; verify those separately only with explicit approval.

1. **OIDC:** valid signed fixture completes only with matching browser binding, state, nonce and PKCE. Reject wrong/expired/replayed state, binding, nonce, verifier, issuer, audience, authorized party, signature, algorithm, expiry, subject, unverified email, provider error and disabled user. Race two callbacks: at most one session. Reject open redirects and email-based silent linking.
2. **Password/code:** valid password alone yields no session; valid code plus bound browser creates one. Reject wrong password, unknown user, disabled user, expired, wrong-purpose, wrong-browser, replaced, exhausted and replayed codes. Race verification: at most one session. Assert invalid attempts persist, generic responses, dummy hash work, bounded concurrent hashing, delivery failure, and no raw code in storage/logs. Test sign-in cannot be enabled without enrollment.
3. **Invites/access:** only active admins invite/revoke; mismatched or unverified email, expired/revoked invite, disabled user and unauthorized role fail. Acceptance requires explicit unsafe request; race it and confirm one membership without role overwrite. Verify uninvited identity cannot access protected routes, cross-tenant access fails, revocation and membership removal are immediate, and no accounting or backup data is exposed.
4. **Session/CSRF:** verify cookie attributes, token hashing and rotation, expiry, logout revocation, disabled-user rejection, credential-change revocation, storage failure, and `no-store`. Reject missing/wrong/null Origin and missing/wrong CSRF token for every unsafe route, including login/logout and invitation acceptance. Test callback's narrowly scoped exception and malicious redirects.
5. **Limits/failures:** exercise account, IP, issuance, verification, OIDC and global limits, boundary times, concurrent requests, restart and multiple instances against shared test storage; assert unknown-account accounting and `Retry-After`. Limiter, database, mail, key lookup, randomness and transaction failures must fail closed. Spoof forwarded IP headers from untrusted clients. Check audit records contain no secrets.
6. Run Sage's existing local inspector tests and frontend build to detect regressions. Review dependency versions and security behavior before implementing; add focused automated tests with the implementation, then obtain independent security review before any live use.

## Cross-tab cookie ordering (client-side serialization)

The session lives in one shared `__Host-` cookie, so a `Set-Cookie` that arrives late
from an older tab can replace a newer session. `src/auth.ts` now serializes every
cookie-setting call (password login, code verification, logout, Google start) on the
origin-wide Web Locks lock `fig-tree-auth`, so two tabs cannot have those
exchanges in flight at the same time. `verify()` still re-reads `/me` inside the lock
and fails closed when the issued cookie does not establish a session.

What this does not cover:

- Browsers without `navigator.locks` run unguarded; the server-side auth-generation and
  security-epoch checks still bound what a stale callback can revive, but they cannot
  order two live browser responses.
- A response already in flight when a tab is closed or suspended is outside the lock.
- The lock is per origin, not per user, so it serializes unrelated tabs too; that is
  acceptable because these calls are rare and short.

Invitation acceptance is wired in the Settings screen: the list is read for the live
session, acceptance runs inside the same origin-wide lock and sends the session
binding, and the returned session is re-read rather than assumed, because acceptance
rotates it. No live backend has exercised that path yet, so the run remains unproven
until the deployment checks in "Verification" pass. The server-side session-binding
check (`server/internal/auth/invites.go`) stays the authoritative guard.

## Dev password-only mode (staging only)

`SAGE_DEV_PASSWORD_ONLY=true` with `SAGE_DEV_ACCOUNTS=<addresses>` lets those accounts sign in with
the password alone, skipping the emailed code. It exists so a verification harness can drive a
staging deploy without reading a mailbox.

Guards, all enforced in `LoadConfig`:

- The account list is explicit; empty list refuses to start.
- `SAGE_ORIGIN` must not be a production origin. `fig-tree.goodsoil.cc` and
  `tidal-ledger.goodsoil.cc` (and their subdomains) are hard-coded refusals, so a copied
  environment file cannot weaken the live app.
- Startup logs a warning while it is on.
- With the switch off, a listed account still needs the emailed code (test:
  `TestDevAccountStillNeedsCodeWhenSwitchOff`).

Never enable it on the production deploy. Never point a staging instance at the production database.
