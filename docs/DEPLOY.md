# Deployment (Fig Tree on the Tencent VPS via Dokploy)

Everything below is prepared but not executed. Each production action needs its own
explicit go-ahead: DNS, Google OAuth client creation, the Dokploy application, and the
first deploy.

## What runs

- `app` — the Go server with the built frontend, port 8080, bound to `127.0.0.1`.
- `db` — PostgreSQL 16, not published, reachable only by `app`.
- Reverse proxy (Traefik, managed by Dokploy) terminates TLS for the domain.

## Order of operations on the day

1. Generate secrets locally: `openssl rand -base64 48` for `SAGE_CSRF_KEY`; invent a
   strong `POSTGRES_PASSWORD`. Keep them out of the repository and out of chat.
2. Create the Dokploy application from this repository, Compose type, branch `main`.
   Set the environment variables from `.env.example` in the Dokploy UI (not a committed
   file). `SAGE_ORIGIN` must be the final HTTPS origin.
3. Domain: point the Dokploy domain field at the domain, let Dokploy issue the TLS
   certificate. Do not publish the container port to the internet; keep the Traefik
   route as the only entry point.
4. Google OAuth: create a Web application client, add the exact redirect URI
   `<SAGE_ORIGIN>/api/v1/auth/google/callback`, then paste the client ID and secret into
   Dokploy. Keep the client restricted to this redirect.
5. Deploy. Migrations run at container start; the first start creates the schema.
6. Create the first operator and invitation with the CLI (`server/README.md`), then
   verify.

## Verification after deploy

- `GET <origin>/healthz` returns 200.
- The startup screen renders with no console errors over HTTPS.
- Password sign-in: code arrives by mail, verification signs in, session survives reload.
- Google sign-in: completes and lands signed in; a cancelled Google consent returns a
  clean error, not a session.
- Logout clears the session; a stale tab's "recheck session" reports signed out.
- Two tabs signing in at once leave the newer session intact (client lock behaviour).
- `Cache-Control: no-store` on auth responses; `__Host-` cookie present with Secure,
  HttpOnly, SameSite=Lax.

## Rollback

- Previous image tag: redeploy it in Dokploy. Migrations are forward-only; a downgrade
  needs the matching older schema, so keep a database snapshot before each upgrade.
- Stop every old instance before relying on session-family or generation guarantees —
  mixed versions can revive revoked sessions (see `server/README.md`).

## Local dry run (no production change)

```sh
cp .env.example .env      # fill in local values, POSTGRES_PASSWORD required
docker compose config     # validates the composition
docker compose up -d --build
curl -fsS http://127.0.0.1:8080/healthz
```

Tear down with `docker compose down` (add `-v` to drop the local database volume).


## What was verified locally

- `docker build .` completes: one image with the Go server and the built frontend.
- Running that image against a local PostgreSQL: `/healthz` answers 200, `/` serves the
  app, `/api/v1/auth/me` answers 401 without a session.
- The server refuses a non-HTTPS origin at startup, so a local test needs an HTTPS
  origin string even though the container itself speaks plain HTTP behind the proxy.
- With `SAGE_PASSWORD_LOGIN=true` and no mail transport, the server logs a warning and
  keeps password sign-in disabled rather than failing open.

Nothing was deployed; these checks used throwaway containers on this machine.
