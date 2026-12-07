# Pre-publication scan (repository contents)

Run before any push, and re-run after new work.

- No backup or data files are tracked: `git ls-files | grep -Ei '\.(ptb|dat|ddf|csv|zip|xlsx?|png|jpg|pdf)$'` returns nothing.
- No capture images are tracked; they live outside the repository.
- No credentials: a grep for `api[_-]?key`, `secret`, `password=` and mail settings finds only environment-variable *names* in `server/cmd/server/env.go` and tests, never values.
- No private company names or account identifiers in code, tests or docs; tests use `example.test` addresses and synthetic amounts.
- Local absolute paths appear only in research notes that describe the offline setup, never as shipped configuration.
- Known non-public evidence: the real-company captures (`cw2`, `rf1`, `rf3`, `rf4`, `p-49`) must never be added to the repository.

## Last scan

Re-run on 2026-12-07:

- `git ls-files` matched no data, backup, image or document files.
- No environment value is committed; only variable names appear, plus obviously fake test addresses (`a@b.test`, `x.test`, `example.invalid`).
- No private company names, account identifiers or balances in code, tests or docs.
- Local paths in the research notes were genericised to `~/projects/...` so the public copy does not carry a home-directory path.
- `origin/main` is at `1c475fc`; any later commit still needs the user's explicit approval before a push. New verification docs and screenshots are not pushed automatically.

## Local seed data

`seed_import.py` can write a real company's chart headings and party names to
`public/seed.local.json` for local previewing. That path is gitignored on purpose:
it must never be committed, published or attached to a report. Confirm with
`git check-ignore -v public/seed.local.json` before any push (the same guards run
as tests: `tests/test_repo_hygiene.py` fails if a seed or backup file is tracked, if
the seed paths stop being ignored, or if a tracked file names the real company), and delete the file
plus `dist/seed.local.json` when done.
