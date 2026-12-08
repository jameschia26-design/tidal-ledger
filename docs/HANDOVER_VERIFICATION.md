# Verification handover — Fig Tree (figtree_web)

Copy everything below the line into the other harness.

---

You are an independent verifier for **Fig Tree**, a small-business accounting app. Your job is to
find defects, not to fix them. Report only what you can prove with a command, a screenshot, or a
quoted line of code.

## Environment

- Live app: `https://fig-tree.goodsoil.cc` (bundle `index-qSF5DahR.js` or later; confirm the hash in
  `script[src]` and put it in your report).
- Source (read-only for you): `https://github.com/jameschia26-design/tidal-ledger`, branch `main`.
- The app is a React + Go app. Saved companies live in Postgres behind `/api/v1`.

## Rules

1. **Synthetic data only.** Never enter real customer, vendor, employee or company data.
2. **No production changes.** Do not change environment variables, settings, accounts, memberships,
   or server config. Do not deploy. Do not push.
3. **Never delete a real company.** `File > Delete Company…` is permanent and has no undo. If you
   test it, create a throwaway company first and delete only that one.
4. Do not read or copy credential files, tokens, or `.env` contents.
5. If you find a defect, stop short of "fixing" it. Report steps to reproduce.

## Signing in

Two options:

- **Demo mode (no account):** click `Enter demo only`, then `Explore a sample company`. Covers most
  checks. Nothing is saved.
- **Signed in (needed for anything about saved companies):** email `admin@goodsoil.cc` with the
  password from `~/.pi/secrets/figtree-admin.json`, then a 6-digit code emailed to that address. The
  human operator will read the code out to you. This account is an **admin**: treat it as
  destructive-capable.
- If a staging instance is provided instead, it may run `SAGE_DEV_PASSWORD_ONLY`, in which case the
  password alone signs in. Confirm which environment you are on before acting.

## What to verify (all four are claimed done)

### 251 — File menu
- `File > Open Previous Company` opens the most recently updated saved company; disabled with a
  reason for demo identity or zero saved companies.
- `Options > Start with Last Opened Company`: tick it, sign out, sign in again. The last company
  opens. Then delete that company and sign in: you should land on the start page with a note, not an
  error.
- `File > Restore…` opens a dialog titled "Restore from backup" and imports a `.ptb` backup.

### 258 — Delete and Change ID
- `Customers & Sales > Customers`: Delete on a used customer (C001 in the sample) must refuse and
  name the documents. Delete on an unused one must remove it.
- Change ID must trim spaces, refuse blank and duplicate IDs, and every invoice, ledger and report
  must follow the new ID.
- Repeat for vendors, items, employees, purchase orders and goods receipts.
- **Saved company:** a rename must survive a reload, not only the session. This was broken twice;
  test it explicitly.
- A record named only by a manual journal row must not be deletable.

### 250 — Delete Company
- `File > Delete Company…` lists saved companies, requires typing the exact name, and closes the
  open company after deletion.
- Demo identity must show the entry disabled with an explanation, not a dead click.
- Deleting a company must not leave it in `Open Previous Company` or auto-open it next sign-in.

### 255 — Printable forms
- Print buttons on Sales Invoices, Credit Memos, Write Checks; and `Reports & Forms > Forms`.
- Totals must match the screen **to the cent** for: a taxed multi-line invoice, a credit memo, a
  customer statement.
- A voided check must print `VOID` and no amount.
- Every entry in the Forms menu must actually print something (no dead entries).
- Check both A4 and Letter; one page each.

## Known limits — do not report these as new defects

- Jobs cannot be renamed or deleted on a saved company: jobs are not stored with the company yet.
- `Start with Last Opened Company` is device-local, not synced across devices.
- Payroll tax forms and filings are deliberately not built (jurisdiction-specific, later phase).
- Sample-company demo state is session-only and resets on reload.

## How to report

For each card: **PASS**, **FAIL**, or **BLOCKED (why)**, with:

1. The exact steps you clicked.
2. What you expected and what happened.
3. A screenshot path or the console/page error text.
4. For a code claim, the file and line you read.

Put anything you could not test in a separate "Not covered" list. Do not summarise away a failure
because other checks passed.
