# Deployment (Fig Tree on the Tencent VPS via Dokploy)

This records the deployment performed on 2026-12-06 and the checks that followed.
Each new production change still needs its own explicit go-ahead.

## What runs

- `app` — the Go server with the built frontend, port 8080, bound to `127.0.0.1`.
- `db` — PostgreSQL 16, not published, reachable only by `app`.
- Reverse proxy (Traefik, managed by Dokploy) terminates TLS for the domain.

## First deployment sequence (completed 2026-12-06)

1. Generate secrets locally: `openssl rand -base64 48` for `SAGE_CSRF_KEY`; invent a
   strong `POSTGRES_PASSWORD`. Keep them out of the repository and out of chat.
2. Create the Dokploy application from this repository, Compose type, branch `main`.
   Set the environment variables from `.env.example` in the Dokploy UI (not a committed
   file). `SAGE_ORIGIN` must be the final HTTPS origin.
3. Domain: point the Dokploy domain field at the domain, let Dokploy issue the TLS
   certificate. Do not publish the container port to the internet; keep the Traefik
   route as the only entry point. The app accepts a company document up to 32 MiB
   (`MaxDocument`), so the Traefik entry point must allow the same request body:
   set `client_max_body_size` to `32m` for this route in Dokploy. The default (1 MB)
   rejects larger saves with 413 before they reach the app.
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

These local checks used throwaway containers. The live deployment is recorded below.

## Production application (as deployed 2026-12-06)

- The existing Dokploy application was updated in place to build source image
  `registry.goodsoil.cc/fig-tree:latest`; its public name is Fig Tree.
- A PostgreSQL service was attached to it; it is not published publicly and is reachable
  only by the app.
- The application origin is `https://fig-tree.goodsoil.cc`, container port 8080, health
  path `/healthz`.
- Secrets live only in the mode-600 local secret file and Dokploy environment variables;
  none are in this repository.
- Google OAuth uses the exact redirect URI
  `https://fig-tree.goodsoil.cc/api/v1/auth/google/callback`.
- Mail uses the Brevo API transport with sender name `Fig Tree`; the sender address is
  supplied in the environment.

## Live deployment record (2026-12-06)

- The existing Dokploy application was updated in place to the image `registry.goodsoil.cc/fig-tree:latest`.
- PostgreSQL service `fig-tree-db-cqlvc3` (database `figtree`) created and attached; schema
  migrations ran on first start.
- Domain `fig-tree.goodsoil.cc` created in Dokploy (container port 8080) and an A record added
  through Cloudflare to `43.128.79.232`, DNS-only.
- `https://fig-tree.goodsoil.cc/` returns 200, `/healthz` returns 200, certificate issued by
  Let's Encrypt for `fig-tree.goodsoil.cc` (valid to 2027-03-06).
- The served page title is `Fig Tree`; the page contains neither old product name.
- Brevo accepted and delivered a sign-in code to the provisioned account (delivery event
  recorded in Brevo on 2026-12-06 21:16 +08:00).
- Google sign-in is registered and verified: the start endpoint returns the exact
  callback `https://fig-tree.goodsoil.cc/api/v1/auth/google/callback`, Google accepts the
  client and redirect, and the operator confirmed a successful live Google sign-in on
  2026-12-07.
- The full emailed-code flow was verified in a browser on 2026-12-07 with the bootstrap
  administrator account; `/healthz` and the saved-company Open dialog both responded.
