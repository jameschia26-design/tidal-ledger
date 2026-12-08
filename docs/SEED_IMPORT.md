# Local seed company from a Peachtree backup

The preview ships with an invented demo company. Locally, you can swap in the
real company from a Peachtree `.ptb` backup so the same screens, menus,
workflow order and report layouts run against that company's chart and parties.

Workflow parity is unchanged by seeding: the seed only replaces data behind the
same screens. The one visible addition is a banner that names the seeded company
and states what was and was not imported.

## What is imported, and what is not

Recovered from the backup (read-only, from a copy):

- company name, taken from the backup's own file name;
- chart of accounts: account number plus its heading. The type comes from the
  supplied chart export when it spells the type out; otherwise it is inferred from
  heading keywords, so the balance sheet and income statement can group accounts
  without inventing a type it cannot read;
- customer and vendor names.

**Not** recovered: dates, transactions, addresses, tax details and anything else
inside the record bodies. Record decoding for these files is not solved (the DDF
byte layout is not confirmed against vendor documentation), so the importer reads
only the printable runs the files carry. Account types that the keyword rules
cannot place are shown as `Unclassified` rather than guessed.

Dated journal rows come from `--journal-csv`, a General Journal export: each row is one
distribution with a signed amount, rows group by transaction number (or reference plus
date), and a group that does not sum to zero aborts the import. Because list-export
balances already include those transactions, the importer subtracts the imported
movements to leave a balance forward, so a trial balance as of the export date matches
the export instead of double counting.

Items come from `--items-csv`: id, description, class, price and cost. Quantities,
serials, costing layers and G/L links are not imported.

Employees come from `--employees-csv`: id, name and pay method only. Rates, taxes,
direct deposit and payroll forms are not imported, so pay entry cannot run for a
seeded company yet, and the payroll home says so.

Customer and vendor balances are optional too: `--customers-csv` and `--vendors-csv`
take a list export and keep each party's id and balance, so the customer and vendor
lists and the aged reports show that party's real figure. A party row without an id
is skipped rather than given an invented one.

Account balances are optional and come from a list export rather than the backup: pass
`--balances-csv` with a chart export that has a balance column, or a trial balance
with debit and credit columns (net = debit - credit). The export can be produced
from the company while it is open, so the figures are the company's own; nothing
is inferred. Without that file every figure stays at zero and the banner says so.

Accounts keep the numbers the chart already carries. Parties fall back to generated
ids (`C001`, `V001`) because the backup files do not pair their records with a
readable identifier; pass a customer or vendor list export to keep the real ids and
balances instead.

## Run it

```sh
python3 seed_import.py /path/to/a/copy/of/COMPANY.ptb --out public/seed.local.json
# optional: account balances from a chart or trial balance export, plus party balances
python3 seed_import.py /path/to/a/copy/of/COMPANY.ptb --out public/seed.local.json \
  --balances-csv /path/to/chart-of-accounts.csv \
  --customers-csv /path/to/customer-list.csv --vendors-csv /path/to/vendor-list.csv \
  --employees-csv /path/to/employee-list.csv --items-csv /path/to/item-list.csv \
  --journal-csv /path/to/general-journal.csv
npm run build
```

Then open the preview with `?seed=1` and choose the demo. The banner names the seeded company
and the chart of accounts shows its accounts.

The importer prints counts only — never account numbers, headings or names or
amounts — so a terminal log or commit message cannot leak the company's data. When
both a control account and party balances are present it also prints one line per
control: whether accounts receivable (or payable) agrees with the sum of the party
balances. That line says `yes` or `no` without showing either total.

## Privacy rules

This file contains real company data. It is excluded in `.gitignore` as
`public/seed.local.json` (and `public/seed*.json`). Never commit it, never publish
it, never attach it to a report, and delete it when finished:

```sh
rm -f public/seed.local.json dist/seed.local.json
npm run build
```

Any published build without that file falls back to the synthetic demo company.

The seed loads only when the demo URL carries `?seed=1`, so a seed file left in a
build cannot quietly replace the synthetic fixtures during a parity run or a
screenshot review.

## Tests

`tests/test_seed_import.py` covers the pairing, type inference, party de-duplication
and identity rules with synthetic strings only; no real company data is used.


## Seeded screen smoke check

`tests/test_seeded_smoke.py` serves a fully synthetic seed in a temporary copy of
`dist/`, opens the demo, visits all seven module homes and six report groups, and
fails on browser page errors. It does not load real company data. A local auth
endpoint 404 is expected when no backend is running; the smoke test filters only
that browser resource warning, not JavaScript exceptions.
