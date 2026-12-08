# Import reconciliation — synthetic exports only

Status: **no `.ptb` record import**. Btrieve record decoding is unsupported and its
offsets are uncorroborated, so no record contents are read or copied. Accounting
figures can come in through the reference program's own list exports instead: chart
balances, party balances and account types, with a control-account reconciliation
line. That is a list import, not a backup restore.

## What reconciles

- Synthetic chart export (3 accounts) parsed by `chart_of_accounts_csv.py`.
- Synthetic journal export (2 rows, Dec 5) parsed by `general_journal_csv.py`.
- `importer.py` groups by (date, description), builds posted entry,
  checks chart sums, builds trial balance.
- `reconcile.py` same checks, returns totals.
- Fixture: 1000 +1250.00, 3000 -1250.00, net zero.
  Trial balance as of Dec 31: debit 1250, credit 1250.
- Dec 1–4 range: no rows. Dec 5 range: both rows. Boundaries match.
- Seed balances (`seed_import.py --balances-csv`): chart export with a balance
  column, or trial balance with debit/credit columns (net = debit − credit).
  `tests/test_seed_import.py` covers money formats, both column shapes, and a
  header it cannot read (fails closed rather than importing zeros).
- Control-account reconciliation: with both a control account and party balances,
  the importer compares accounts receivable to the customer total and accounts
  payable to the vendor total, and prints only `yes` or `no`. A mismatch means the
  exports do not cover the same date range; it is never smoothed over.

## Matching a real company

To check a real company against its own figures, with the company open in the
reference program: export the chart of accounts (or the trial balance) to CSV,
then run the seed with `--balances-csv` and compare the numbers the preview shows
against that export. Nothing in that path reads the backup's record bodies, so
the comparison proves the list import, not the `.ptb` decode.

## What does not

- Dated transactions can come from a General Journal export (`--journal-csv`):
  grouped per transaction, rejected unless each group balances, and subtracted from
  the exported balances so the latest trial balance still equals the export.
- No `.ptb` restore. No DAT record import. No DDF field join.
- Grouping rule from one fixture, not general Peachtree rule.
- Transcribed text, not byte-level encoding proof.
- One company, one period. Other modules, periods, versions untested.

## Evidence

- `tests/test_importer.py`, `tests/test_reconcile.py`,
  `tests/test_synthetic_fixture.py` pass.
- Source observations: `docs/CSV_EXPORT_INVESTIGATION.md`.
- Census only: `btrieve.py`, `tests/test_btrieve.py`.

## Representative runs

### Synthetic parity fixture (offline clone)

- Backup copy: synthetic company created in the disposable clone.
- Exports: chart of accounts with balances (3 accounts) and a General Journal with
  two distributions on one date.
- Import: accounts, balances, one dated entry; entry grouped by transaction number
  and rejected unless it balances.
- Result: trial balance as of the export date equals the exported balances
  (1,250.00 debit / 1,250.00 credit, net zero); a range before the entry date is
  empty, and the entry's date shows in the journal list.
- Tests: `tests/test_seed_import.py`, `tests/test_seed_reconciliation.py`.

### Real company backup

- Backup copy only; the original stays untouched. Read-only extraction of
  `CHART.DAT`, `CUSTOMER.DAT` and `VENDOR.DAT` printable runs.
- Imported: 147 accounts, 126 customers, 213 vendors, with names and ids. No
  balances were exported from the reference program and none were invented; the
  seed reports that balances are not imported.
- Private values stay out of the repository, logs, tests and commit messages; only
  counts are recorded here.
- Not claimed: transaction import or a balance reconciliation for this company,
  because no export was taken from it. Exporting its trial balance and journal,
  then comparing, is the remaining step and needs the reference program.

### What a reviewer can rerun

    python3 seed_import.py COPY.ptb --out /tmp/seed.json \
      --balances-csv chart.csv --customers-csv customers.csv \
      --vendors-csv vendors.csv --journal-csv journal.csv
    python3 -m unittest tests.test_seed_import tests.test_seed_reconciliation

Only the counts and a `yes`/`no` control-account comparison are printed; no values.

### Real backup with a trial balance export (read-only run)

A copy-on-write boot of the real company's disk, with no network, was used to display
the General Ledger Trial Balance as of the company's own period end and save it as PDF
through the report window's own export button. Nothing was posted, edited or saved;
the original disk was not written to and its timestamp is unchanged.

- Report rows with a balance: 60. Rows mapped to the chart: 59.
- Trial balance total on the report: equal on the debit and credit side.
- Imported balances: 59, netting to zero, and every one equals the report figure to
  the cent. Result: `reconciles accounts receivable: yes` for the party totals.
- The one unmapped row is a currency variant of a receivable account that does not
  exist as a separate chart entry, so it is not imported; that is a gap, not a match.
- Values were never written to the repository, tests, logs or commit messages.

Reproduce without private data: open the report in the reference program, use its PDF
button, run `pdftotext -layout`, read the account id and the debit/credit columns, then
pass that CSV to `--balances-csv`. Only counts and a yes/no line are printed.
