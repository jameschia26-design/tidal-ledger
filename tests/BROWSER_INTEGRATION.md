# Isolated browser integration test

Linux only: Go, Node and the repository's installed npm packages, Python 3 with Playwright, and Playwright's installed Chromium are required. No package installation occurs in this test. Run from the repository root. The test makes no intentional connection to port 8765; its network controls are not an OS-level sandbox.

Build provenance matters: the test serves exactly the directory passed in `SAGE_BROWSER_DIST`; it does not verify what produced that directory. Build current trusted working-tree source into a fresh temporary directory, not the existing `dist` or an untrusted build:

```sh
D=$(mktemp -d)
trap 'rm -rf "$D"' EXIT
./node_modules/.bin/vite build --outDir "$D"
(cd server && GOPROXY=off SAGE_BROWSER_DIST="$D" go test ./internal/auth -run '^TestBrowserIntegration$' -count=1 -v)
```

The Go test skips unless `SAGE_BROWSER_DIST` is set. Python optimization (`-O` or `PYTHONOPTIMIZE`) is rejected because assertions are required. Fixture binds an ephemeral loopback HTTPS port; synthetic credentials, in-memory store and mail only. Local Chromium debugging uses another ephemeral loopback port and a temporary profile. Browser routes permit only the fixture origin; a fixture-only proxy, host resolution blocking and disabled background networking add protection. No OS network namespace is used, so these measures are not a security sandbox for malicious builds or hostile local processes. Browser runs with `--no-sandbox`; use only trusted local code and browser. The loopback fixture and debugging endpoint are not protected from other local processes while running.

The test covers browser password login, code, cookie attributes, missing and stale CSRF tokens, session reload and logout; it also exercises the Google button, authorization parameters, loopback token exchange with PKCE, signed tokens, denied authorization, invalid signatures and session reload/logout. Browser interception fulfills Google authorization navigation locally; backend exchange has a loopback-only transport and static test signing keys. demo inspector picker is disabled on the fixture origin and its handler rejects a synthetic file if enabled manually. It does not start or test the local inspector, send any file to port 8765, test PostgreSQL, real mail, Google discovery or remote signing-key retrieval, real Google interoperability, production web server middleware, TLS trust, or prove that every possible browser/network path is blocked. The session cookie is intentionally retained after server-side revocation. Test-runner timeout is 90 seconds, then process-group termination and kill fallback; Chromium is launched directly in the same group to avoid Playwright's detached browser launcher. Processes that deliberately escape the group and abrupt termination of the Go runner are outside that cleanup guarantee.
