# Import reconciliation — synthetic exports only

Status: **no backup import**. `.ptb` Btrieve record decoding unsupported.
Offsets uncorroborated. No record contents read or copied.

## What reconciles

- Synthetic chart export (3 accounts) parsed by `chart_of_accounts_csv.py`.
- Synthetic journal export (2 rows, Dec 5) parsed by `general_journal_csv.py`.
- `importer.py` groups by (date, description), builds posted entry,
  checks chart sums, builds trial balance.
- `reconcile.py` same checks, returns totals.
- Fixture: 1000 +1250.00, 3000 -1250.00, net zero.
  Trial balance as of Dec 31: debit 1250, credit 1250.
- Dec 1–4 range: no rows. Dec 5 range: both rows. Boundaries match.

## What does not

- No `.ptb` restore. No DAT record import. No DDF field join.
- Grouping rule from one fixture, not general Peachtree rule.
- Transcribed text, not byte-level encoding proof.
- One company, one period. Other modules, periods, versions untested.

## Evidence

- `tests/test_importer.py`, `tests/test_reconcile.py`,
  `tests/test_synthetic_fixture.py` pass.
- Source observations: `docs/CSV_EXPORT_INVESTIGATION.md`.
- Census only: `btrieve.py`, `tests/test_btrieve.py`.
