# Sage server — auth slice

Go 1.26. `go vet ./... && go test -race ./...` (offline; no network, no listening sockets).
Built to `docs/AUTH_DESIGN.md`. Postgres store (`internal/pgstore`, pgx/v5, embedded SQL migrations), `cmd/server`, SMTP/Brevo mail.
Config via env (`internal/auth.LoadConfig`): `SAGE_ORIGIN`, `SAGE_CSRF_KEY` (base64, 32+ bytes),
`SAGE_GOOGLE_CLIENT_ID`/`SECRET`, `SAGE_TRUSTED_PROXIES`, `SAGE_PASSWORD_LOGIN`, `SAGE_MAX_HASHING`.

## Run

`docker build -t sage .` then `docker run -e PORT=8080 -e SAGE_DATABASE_URL=... -e SAGE_ORIGIN=https://... -e SAGE_CSRF_KEY=... sage`.
Migrations run at start. Extra env: `SAGE_STATIC_DIR`, `SAGE_MAIL_TRANSPORT` (`smtp`|`brevo`), `SAGE_MAIL_FROM`,
`SAGE_SMTP_HOST/PORT/USER/PASS/TLS`, `SAGE_BREVO_API_KEY`. Password sign-in needs `SAGE_PASSWORD_LOGIN=true` and a mail transport.
Operator CLI (needs the same env): `sage admin-create -email A -tenant T`; `printf '%s\n' "$PW" | sage password-enroll -email A` (stdin only).
Postgres tests start a throwaway container on 127.0.0.1 (image `postgres:16`, never pulled; override `SAGE_TEST_PG_IMAGE`) and skip if docker is missing.
