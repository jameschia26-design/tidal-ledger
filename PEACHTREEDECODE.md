# Peachtree .ptb decode reference

Status: `JRNLHDR` and `JRNLROW` are proven and internally exact. `CHART`
period movements match the journal for every fully decoded account. CHART
multi-fragment chaining remains unsolved, so CHART period values are not
imported from split records.

All integers are little-endian. Offsets below were confirmed against a real
backup with arithmetic checks; no company values belong in this file.

## Container

`.ptb` is a ZIP. Relevant members: `CHART.DAT`, `JRNLHDR.DAT`, `JRNLROW.DAT`,
plus DDF schema files. Each is a Btrieve file.

## File header

| Offset | Meaning |
| --- | --- |
| `u32@0` | signature `46 43 00 00` ("FC") |
| `u32@28` | record count |
| `u32@42` | page size |

Page sizes seen: CHART 4096, JRNLROW 4096, JRNLHDR 8192.

## Page format

Data pages start at `index * page_size`; the header is 16 bytes.

| Offset | Meaning |
| --- | --- |
| `u32@0` | logical page id |
| `u8@4` | page type; `0x56` = variable-length data page |
| `u16@6` | page version (upper `u16@8` is `0xFFFF`) |
| `u16@14` | fragment count |
| `u16@16` | fragment data |

The offset table sits at the page end: `count + 1` `u16` entries stored
descending.

- entry 0 = free-space start (not a record)
- entries 1.. = fragment starts; reverse them for ascending offsets
- `0xFFFF` = deleted slot

The same logical page id can appear in several physical pages (page versions).
For rows and headers keep the maximum version per logical id. For CHART keep
the highest-version fragment per `AccountID`, tie-break longest.

## Fragment and RLE

Each fragment is a 6-byte prefix followed by an RLE payload.

```text
out = []
i = 0
while i + 4 <= len(payload):
    lit_len = u16(payload, i); i += 2
    if lit_len == 0xFFFF: break
    if i + lit_len + 3 > len(payload): break   # truncated fragment
    out += payload[i:i+lit_len]; i += lit_len
    run = u16(payload, i); i += 2
    out += fill_byte * run; i += 1
pad out with 0x00 to the DDF record extent if the stream stopped early
```

RLE omits trailing zero bytes. A short decode is not automatically invalid.

## Decimal

12 bytes: 11 bytes packed BCD (two digits per byte, big-endian), then one sign
byte. `0x0F` is positive, `0x0D` negative, scale `1e-9`. Reject any nibble > 9.

## JRNLROW (456 bytes)

| Field | Offset |
| --- | --- |
| `GLAcntNumber` | `u32@0` |
| `PostOrder` (transaction id) | `u32@4` |
| `RowNumber` | `u16@8` |
| `Journal` | `u32@32` |
| date | day `u8@36`, month `u8@37`, year `u16@38` |
| `Amount` | 12 B @53 |
| `RowDescription` | ZString @139 |
| `rGUID` | 16 B @312 |

Deduplicate by `rGUID`. Expected: 23,110 rows in 4,979 transactions. The file
header reports 23,108; the +2 difference is an allocated/stale count, not
missing rows.

## JRNLHDR (~6,199–6,207 bytes)

| Field | Offset |
| --- | --- |
| date | day `u8@15`, month `u8@16`, year `u16@17` |
| `GUID` | 16 B @19 |
| transaction id | `u32@35` |
| source/journal name | ZString @39 |
| reference | ZString @82 |

A duplicate header section begins at `u8@174` / ZString `@182`. Reject records
with an implausible date or a transaction id outside `1..999999`. Deduplicate
by transaction id. Expected: 4,980 headers.

## CHART (2,227 bytes; some records 2,228)

| Field | Offset |
| --- | --- |
| `AccountID` | ZString @0 |
| `AccountType` | `u16@16` |
| `Description` | ZString @18 |
| `Inactive` | `u8@49` |
| `GUID` | 16 B @50 |
| `GLAcntNumber` | `u32@66` |
| period slots | 42 × 36 B from @70 |

Each 36-byte slot is `Dr` 12 B, `Cr` 12 B, `Net` 12 B. Invariant:
`Net = Dr + Cr`.

CHART holds **3 fiscal years × 14 slots**:

- slot 0 / 14 / 28: opening balance
- slots 1–12 / 15–26 / 29–40: monthly movement
- slots 13 / 27 / 41: unused

Monthly movement equals the journal movement for the aligned calendar month.
Discover the fiscal-year window by matching CHART slots to aggregated journal
months; do not hardcode a year.

## Dedupe rules

| Table | Key | Rule |
| --- | --- | --- |
| `JRNLROW` | `rGUID@312` | one row per GUID |
| `JRNLHDR` | transaction id `@35` | one header per id |
| `CHART` | `AccountID@0` | highest page version, then longest record |

## Verification

| Check | Result |
| --- | --- |
| Every transaction debits − credits = 0 | 4,979 / 4,979 |
| CHART `Net = Dr + Cr` | all decoded triples |
| CHART monthly Net vs journal movement | 1,584 / 1,584 exact, largest difference 0.00 |
| Journal accounts with no CHART entry | 0 |
| CHART accounts with no journal rows | 30 |
| Headers grouped to rows | 4,979 / 4,979, all dates match |

## Unresolved: CHART fragment prefix

Some CHART records span several fragments. The 6-byte prefix is not a record
id or a simple page/slot pointer:

- grouping by prefix id gives 38 groups for 524 fragments, with totals from
  477 to 278,159 bytes; no group totals 2,227
- terminal fragments use `FF FF FF FF FF FF`
- a few non-terminal prefixes match `(logical page id, live slot index)`; most
  do not

Until this is solved, do not import CHART period values from split records.
Derive period movements from `JRNLROW` instead. Opening balances need a
separate source: they are not recoverable from the journal alone for most
accounts.

## Browser porting checklist

1. Unzip the `.ptb` in the browser; `src/ptb.ts` does this with
   `DecompressionStream('deflate-raw')`.
2. Parse little-endian fields with `DataView` and keep offsets explicit.
3. Parse BCD nibble by nibble. Use integer arithmetic for totals; JavaScript
   `number` is adequate at this company's magnitudes but rounding must happen
   once, at presentation.
4. Iterate pages by `page_size` from `u32@42`; accept only `u8@4 === 0x56`.
5. Build the offset table from the page end, reverse entries 1.. for ascending
   fragment starts, skip `0xFFFF`.
6. Implement the RLE loop exactly, including early stop and zero padding.
7. Sign byte `0x0F` = positive, `0x0D` = negative.
8. Select max page version per logical id for `JRNLROW` / `JRNLHDR`.
9. For CHART, select the highest-version fragment per `AccountID` across all
   page versions.
10. Deduplicate by `rGUID` / transaction id / `AccountID` before summing.
11. Validate before showing figures: every transaction must sum to zero.
12. Do not emit CHART balances from incomplete records; fall back to journal
    movements and say that opening balances are not imported.
13. Keep real company data out of fixtures, logs and commits.
