# Fig Tree

Workflow preview with synthetic data by default. Signed-in operators can import a `.ptb` backup into a PostgreSQL-backed company, create a blank company, and reopen saved companies; imports are per account and never upload during the demo. The local backup inspector remains separate. Workflow parity is recorded in [docs/WORKFLOW_PARITY.md](docs/WORKFLOW_PARITY.md); this is not a claim of calculation or outcome parity.

## Frontend and authentication server

Run `npm install`, then `npm run dev` for the Vite preview, or `npm run build` to type-check and build. Vite binds to localhost and does not provide the authentication API. Demo entry needs no sign-in; it does not sign out an existing server session.

The separate Go server serves the built frontend and same-origin authentication API; it does not provide `/inspect`. See [server/README.md](server/README.md) for its configuration. It needs PostgreSQL, an HTTPS origin matching `SAGE_ORIGIN`, a CSRF key and the built frontend directory (`SAGE_STATIC_DIR`). Its listener is plain HTTP and binds all interfaces; use an appropriately secured local HTTPS proxy and do not expose it unintentionally. Secure cookies and exact-origin checks mean plain Vite or inspector URLs are not a working replacement for that HTTPS setup. Password sign-in also requires an enrolled account and configured mail delivery; Google requires separate provider configuration. Server startup runs database migrations: use a dedicated local database, never production data.

## Local backup inspection

Run `npm run build`, then `python3 inspector.py` and open **http://127.0.0.1:8765** on this machine. This is a separate Python server, not the Go authentication server. It serves the built preview and inspector endpoint but not the authentication API; use demo entry to reach the inspector. The file picker is disabled on every other origin. Stop the server with Ctrl+C. Do not expose or proxy it to other machines.

The selected file is sent only to the local inspector, held in memory, and never extracted or changed. Inspection verifies ZIP integrity and limits upload (100 MiB), member count (2,000), member expansion (100 MiB), total expansion (500 MiB), and compression ratio (1,000:1); encrypted, unsafe, duplicate and unsupported entries are rejected. Results show counts and a numeric `DDFVersion` from `Details.ini` when unambiguous, not records or member names. Version evidence does not establish compatibility. This is not an import feature. Browser extensions and other local software remain outside this privacy boundary.

Run checks with `python3 tests/run_all.py` (the Python suite, a few files at a time, about 2 minutes; it fails on any leaked file or socket, which plain `python3 -m unittest discover -s tests` only warns about), `node --test tests/auth-client.mjs tests/auth-preview.mjs tests/frontend-safety.mjs`, and `npm run build`. `tests/test_workflow_parity.py` drives the built preview in headless Chromium and asserts the Peachtree layout elements recorded in [docs/CAPTURE_MATRIX.md](docs/CAPTURE_MATRIX.md); it skips when `dist/` is absent.

## Deploying

`compose.yaml` runs the app with its own PostgreSQL, and `docs/DEPLOY.md` lists the
Dokploy steps, the required environment variables, the Google redirect URI, the
post-deploy verification list and the rollback notes. Nothing in either file is secret;
values come from the environment. `docker compose config` validates the composition, and
a local `docker compose up --build` was smoke-tested (`/healthz` 200, app root 200,
`/api/v1/auth/me` 401 when signed out).

## Local seed company

`python3 seed_import.py COPY.ptb --out public/seed.local.json` swaps the synthetic
demo fixtures for a locally imported company's chart headings and party names. The
file holds real company data and is gitignored; see `docs/SEED_IMPORT.md` for what
is and is not imported. Add `--balances-csv FILE` to bring account balances in from
a chart or trial balance export, and `--customers-csv` / `--vendors-csv` for party
balances. The seed loads only in the demo at `?seed=1`.
