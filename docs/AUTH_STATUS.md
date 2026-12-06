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

## Not proven locally

Google's real endpoints, HTTPS, mail delivery and PostgreSQL behaviour on the server are
not exercised by offline tests. The offline suite injects OIDC and mail fixtures. Live
sign-in must be verified after an approved deployment, which is tracked as the deployment
task, not claimed here.

## Reproduce

    cd server && go test -count=1 ./...
    node --test tests/auth-client.mjs tests/frontend-safety.mjs tests/auth-preview.mjs


## Live deployment checks (2026-12-06)

- Password step on `https://fig-tree.goodsoil.cc` accepted the provisioned credential and
  moved the browser to the verification-code step.
- Brevo delivered the six-digit code (Brevo event `delivered`, subject `Your Fig Tree
  sign-in code`); the code itself is not recorded anywhere.
- Google button starts the authorization request with the exact callback
  `https://fig-tree.goodsoil.cc/api/v1/auth/google/callback`, but Google rejects it with
  `Error 400: redirect_uri_mismatch` until that URI is registered on the OAuth client.
- Completing the emailed-code step needs access to the account's mailbox, and completing
  Google needs a signed-in Google account; neither was available in this environment.
  Both remain unverified rather than claimed.

- A live login request for the provisioned account completed the full server flow:
  password accepted (202), the six-digit code was read from Brevo's own delivered-email
  record, verification returned 200 `signed_in`, and `GET /api/v1/auth/me` returned 200.
  The browser also reached the verification-code screen with the same account; the final
  browser entry was not repeated because the per-IP code limit was exhausted by retries.
