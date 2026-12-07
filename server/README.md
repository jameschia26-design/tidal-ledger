# Fig Tree server — auth and saved companies

Go 1.26. `go vet ./... && go test -race ./...` (offline; no network, no listening sockets).
Built to `docs/AUTH_DESIGN.md`. Postgres store (`internal/pgstore`, pgx/v5, embedded SQL migrations), `cmd/server`, SMTP/Brevo mail. Signed-in companies live in `internal/company`: one JSONB document per company, owned by one user, with create/list/get and an idempotent import merge. Migration `0005_companies.sql` adds the table; merges run under `SELECT … FOR UPDATE`, match backup GUIDs or a content fingerprint, skip existing records, and return added/skipped counts.
Config via env (`internal/auth.LoadConfig`): `SAGE_ORIGIN`, `SAGE_CSRF_KEY` (base64, 32+ bytes),
`SAGE_GOOGLE_CLIENT_ID`/`SECRET`, `SAGE_TRUSTED_PROXIES`, `SAGE_PASSWORD_LOGIN`, `SAGE_MAX_HASHING`.

## Run

`docker build -t sage .` then `docker run -e PORT=8080 -e SAGE_DATABASE_URL=... -e SAGE_ORIGIN=https://... -e SAGE_CSRF_KEY=... sage`.
Migrations run at start. **Google callback security upgrade:** stop all old server instances before starting upgraded instances or relying on generation-based revocation. Old instances can create a stale callback session after a password change or disable/re-enable; migration alone does not protect against their writes. Do not run mixed versions. Migration 0002 accepts legacy session inserts, assigning each its own family; existing sessions also get separate families because earlier relationships cannot be reconstructed. **Security upgrade constraint:** old instances revoke only the presented token, not its family, and can overwrite a session on a duplicate token hash; they lack new session safeguards. Stop all old instances before relying on family-wide logout or other new guarantees; database write compatibility alone does not make a rolling security upgrade safe. Migration takes an exclusive table lock until its transaction commits, waiting for existing writers and blocking session access while backfill and indexing run; plan downtime and assess table size. If an earlier version of 0002 was already recorded, editing it will not apply the trigger: a separate corrective migration is needed. Extra env: `SAGE_STATIC_DIR`, `SAGE_MAIL_TRANSPORT` (`smtp`|`brevo`), `SAGE_MAIL_FROM`,
`SAGE_SMTP_HOST/PORT/USER/PASS/TLS`, `SAGE_BREVO_API_KEY`. Password sign-in needs `SAGE_PASSWORD_LOGIN=true` and a mail transport.
Operator CLI (needs the same env): `sage admin-create -email A -tenant T`; `printf '%s\n' "$PW" | sage password-enroll -email A` (stdin only).
Postgres tests start a throwaway container on 127.0.0.1 (image `postgres:16`, never pulled; override `SAGE_TEST_PG_IMAGE`) and skip if docker is missing.
