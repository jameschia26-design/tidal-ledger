# Authentication status against the reference app

Scope: what Tidal's sign-in page offers, what Fig Tree implements, and the evidence.

## Method-by-method

| Tidal method | Fig Tree | Evidence |
| --- | --- | --- |
| Email + password, then emailed one-time code | Same two-step flow: password verifies only, emailed six-digit code creates the session, bound to the same browser | `internal/auth/password_test.go`, `session_test.go`, `limits_test.go`; client tests `tests/auth-client.mjs` |
| Continue with Google (OIDC) | Authorization code flow with state, nonce, PKCE S256, browser binding, single-use callback | `internal/auth/oidc_test.go`, `google_generation_test.go` |
| Create an account | Not offered: accounts exist only through an administrator invitation | `internal/auth/invites.go`, `invitation_binding_test.go` |
| Forgot password | Not offered: no self-service reset; an operator re-provisions the credential | `docs/AUTH_DESIGN.md` (recovery out of scope) |

Account creation and self-service recovery are deliberately out of scope until separately
designed; the sign-in screen says so rather than faking the flows. Login itself matches
Tidal: password proves the password, the emailed code proves mailbox control, and Google
proves a verified Google identity.

## Security properties exercised by tests

- Argon2id hashing, dummy work for unknown accounts, indistinguishable responses.
- Six-digit code: ten-minute life, five attempts, one active challenge, hashed at rest,
  consumed atomically, bound to a browser secret so a code alone cannot sign in elsewhere.
- Sessions: 256-bit opaque tokens, hash-only storage, 12-hour cap, rotation on
  authentication, server-side revocation, disabled users and credential changes rejected.
- Google: issuer/audience/expiry/nonce/verified-email checks, no silent email linking,
  no session on provider or key-fetch failure, fixed post-login destinations only.
- Origin and CSRF checks on every unsafe route; `__Host-` Secure HttpOnly cookie;
  `no-store` on auth responses.
- Shared, persistent rate limits across instances; limiter or storage failure fails closed.
- One session at most under concurrent callbacks or concurrent code verification.
- Cookie-ordering race between tabs closed with an origin-wide Web Lock.

## What offline tests do not prove

Google's real endpoints, HTTPS, mail delivery and PostgreSQL behaviour on the server are
not exercised by the offline suite, which injects OIDC and mail fixtures. The live checks
below are separate evidence from a deployed browser session.

## Reproduce

    cd server && go test -count=1 ./...
    node --test tests/auth-client.mjs tests/frontend-safety.mjs tests/auth-preview.mjs


## Live deployment checks (2026-12-07)

- `https://fig-tree.goodsoil.cc/` returns 200 and `/healthz` returns 200 with a valid
  Let's Encrypt certificate (valid to 2027-03-06).
- The complete email-code flow was exercised in a real browser against the live site with
  the provisioned administrator account: password accepted (202), the six-digit Brevo
  code delivered and read from the mailbox, verification returned 200 `signed_in`, the
  startup screen appeared, and the saved-company Open dialog loaded without errors.
  The code itself is not recorded anywhere.
- Google sign-in starts at `accounts.google.com` with the exact callback
  `https://fig-tree.goodsoil.cc/api/v1/auth/google/callback`, `openid email` scope, state,
  nonce and PKCE. Google no longer reports `redirect_uri_mismatch`; following the
  authorization URL reaches Google's sign-in page (302 from the start endpoint).
- The operator confirmed a successful live Google sign-in through the registered callback
  on 2026-12-07. No account-specific profile data is recorded.
- Manual password sign-in for the Google-managed accounts was removed after this check;
  `admin@goodsoil.cc` remains the password bootstrap account.
