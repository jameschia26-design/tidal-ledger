# Sage server — auth slice

Go 1.26. `go vet ./... && go test -race ./...` (offline; no network, no listening sockets).
Built to `docs/AUTH_DESIGN.md`. Library only: no `main`, no Postgres store, no mail transport yet.
Config via env (`internal/auth.LoadConfig`): `SAGE_ORIGIN`, `SAGE_CSRF_KEY` (base64, 32+ bytes),
`SAGE_GOOGLE_CLIENT_ID`/`SECRET`, `SAGE_TRUSTED_PROXIES`, `SAGE_PASSWORD_LOGIN`, `SAGE_MAX_HASHING`.
