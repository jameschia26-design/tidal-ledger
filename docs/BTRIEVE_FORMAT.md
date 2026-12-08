# Btrieve physical format — verified vs unverified

Working copies only (never original backups). Investigation output included private record bytes in local session logs; keep those logs private. No accounting-record decoder is verified.
All offsets below are **observed hypotheses**, not independently verified specifications.

## Observations (not proof of format)

- FCR magic `FC` at +0; page size u16 LE at +42; record length u32 LE at +24;
  record count u32 LE at +28. Checked: file size divisible by page size;
  header counts match structural scans (see below).
- Page type byte at +4 per page. `0x44` pages are the fixed-record area:
  pages of that type exist in every file (CHART 9, JRNLHDR 106,
  JRNLROW 755, FILE.DDF 6, FIELD.DDF 161, INDEX.DDF 8).
- Fixed-stride slots at offset 16, stride = record length:
  on FILE.DDF (R=107) slots hold sequential dictionary ids at fixed stride;
  distinct id values equal the header record count (96 = 96).
  Same check holds for FIELD.DDF (8816 = 8816).
- Some `0x56` pages contain readable text. Their framing, relationship to
  records, and live/stale status remain unknown.
- Per-page header word at +0 is NOT a live-record count
  (sums do not match header counts); its meaning is unverified.

- **Balances are not stored as plain numbers.** A synthetic company whose own
  chart export reports a 1,250.00 current balance for account 1000 contains no
  4- or 8-byte little- or big-endian integer, no 32/64-bit float, no packed-BCD
  window and no textual `1250` anywhere in its DAT files. The export therefore
  computes the figure from structures this investigation has not identified,
  which is why balances arrive today through a list export
  (`seed_import.py --balances-csv`) rather than the backup itself.
- A chart data page at the end of CHART.DAT shows the record text (account id,
  heading, 16-byte GUID) followed by long runs of repeating 6-byte groups. Those
  groups are presumably the per-period balance arrays, but their framing, scale
  and sign were not confirmed, so no decoder is claimed.

## Unverified (do not rely on)

- Meaning of the `4c e6`-style leading bytes on dictionary slots
  (record header vs data — unknown).
- Which copy of a repeated id is live (multiple physical copies exist per id;
  index resolution not decoded).
- Linkage between fixed slots and `0x56` variable pages.
- Amount/decimal/date encodings; deleted-record marking.
- Full X$File / X$Field / X$Index column maps (partial guesses only:
  id, 20-byte name, 64-byte location patterns observed but not proven).
- CHART/JRNLHDR/JRNLROW slot interpretation (their slots do not start
  with dictionary ids; no content decoded).

## Consequences

- `btrieve.py` `census()` reports values using inferred offsets, not a validated format.
- `btrieve.py` `iter_fixed_slots()` is an experimental splitter, not a live-record reader; synthetic tests check slicing only.
- **No backup import.** Nothing here decodes a single accounting record.
- Next steps need either vendor DDF/Btrieve docs or a live Pervasive engine
  against a synthetic company: post known entries, read back raw pages,
  derive encodings from known values (never from private data).


## Balance encoding probe (2026-12-06)

A read-only copy of the real backup was probed for balance encodings, using the
trial-balance figures printed by the reference program as the known answer. The
synthetic chart in the disposable clone is a 71-byte file (a pointer page, not the
records), while the real chart is 475,136 bytes.

Sixty accounts with nonzero balances were tested against little-endian integers,
packed BCD, 32- and 64-bit floats and plain formatted text. Matches were scattered
single occurrences with no consistent record stride or neighbouring structure, which
is what coincidental byte sequences look like, not a field array. No encoding matched
even half the accounts.

Conclusion unchanged: balances are not stored in a form this project can reliably
read, and the supported route stays the reference program's own list or trial-balance
export. A decoder built on those scattered hits would be guessing.
