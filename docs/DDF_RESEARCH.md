# Offline DDF research

## Decision

Do not implement a FILE.DDF parser yet. The available Crystal help describes reporting tables, not the physical Btrieve system dictionary or its on-disk pages and records. A logical field list alone cannot establish record offsets, byte order, page layout, deleted records, indexes, version differences or string encoding. Synthetic bytes based on guesses would only test those guesses. No company data, VM, network, production changes or application execution were used in this investigation.

## Evidence

Source: offline Peachtree 2010 Crystal help `pcrystal.chm`, SHA-256 `dbd7cebf06ce22497474d5a94ef00ec99e15b2d78e9866b06c6a04ffc9ad1a80`; previously extracted help topics under `/tmp/sage-chm-pcrystal`. CD version attribution and extraction caveats are in [CHM_INVENTORY.md](CHM_INVENTORY.md). This investigation searched the extracted help for `FILE.DDF`, `FIELD.DDF`, `INDEX.DDF` and `data dictionary`: no topic body matched; the help index matched the generic phrase. This is not evidence that no external documentation exists.

`DDFs/A_List_of_Data_Files.htm` says its list contains only data tables accessible through `crystalreports.udl`, specifically designed for Crystal Reports, not every company-directory file. It notes that not all database information appears in those tables and that some fields need custom formulas. Therefore these reporting descriptions are neither a complete dictionary nor a physical layout specification.

### Exact documented example: CHART.DAT reporting fields

`DDFs/Chart_of_Accounts_Fields.htm` identifies CHART.DAT as the chart of accounts file and labels its table columns Field Name, Type and Size, with size in bytes. Blank below means help leaves size blank, not zero or an inferred size. Names, capitalization and array notation follow the source.

| Field Name | Type | Size (bytes) |
|---|---|---:|
| GLAcntNumber | Integer | 4 |
| AccountID | ZString | 15 |
| AccountType | UBinary | — |
| AccountDescription | ZString | 30 |
| AccountIsActive | Logical | — |
| GUID | UBinary | 16 |
| Balance0Dr [0-41] | Decimal | 12 |
| Balance0Cr [0-41] | Float | — |
| Balance0Net [0-41] | Float | — |
| TaxCode | Zstring | 12 |
| NextCheckNumber | Zstring | 20 |
| GL1099Index | UBinary | — |
| ReceiptNum | ZString | 20 |
| LastDepositTicket | ZString | 8 |
| NextEmailReceipt | ZString | 20 |
| LastUpdateCounter | UBinary | — |

The same topic describes six keys, numbered 0–5: AccountID; Account Type then Description; Description; AccountRecordNumber; AccountIsInactive then AccountID; GUID. These labels are reproduced as written, even where they do not match the field table. It labels `AccountIsActive` but says true means inactive; it labels `Balance0Dr` Decimal and `Balance0Cr` Float. Do not silently resolve those discrepancies or infer physical layout, type encoding, array storage or accounting behavior from them. These are help claims, not verified schema or results. Other topic tables describe other reporting fields; this example is not a complete schema inventory.

## Safe next step

Obtain an authoritative, version-specific public Btrieve/Pervasive reference covering both system dictionary logical definitions and physical file format. Record exact source, version, field names, types, sizes, offsets, encodings and page/record rules, distinguishing logical API records from disk bytes. Independently corroborate against documented, generated synthetic dictionaries of known provenance and versions; never derive test expectations from private company files. If a documented engine can export dictionary records without raw parsing, prefer a read-only, isolated export of synthetic fixtures, with explicit tool and version provenance. Validate malformed and unsupported versions fail closed, bound resource use, and test empty, deleted, multi-page and corrupt cases before supporting any real file. Until evidence covers these details, neither parsing nor accounting import is supported.
