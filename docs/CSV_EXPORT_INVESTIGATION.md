# Synthetic CSV export investigation — 2026-12-05

Docker inspection of `peachtree-disposable-offline` showed network mode `none`, no published ports. Running QEMU had `-nic none`, one disposable disk and local Unix VNC and monitor sockets; no guest share device or option was visible. Container bind mounts and a volume exist but were not exposed as guest shares by the observed QEMU command. The clone disk contains another company, so storage separation from all real data is not established. No original or production system was accessed in this investigation.

Peachtree's title identified the open company as `SYNTHETIC PARITY FIXTURE`, previously created in this clone; fixture and trial balance evidence are in [synthetic-clone-attempt.md](synthetic-clone-attempt.md). File > Select Import/Export opened a window with Import and Export controls and categories Accounts Receivable, Accounts Payable, Payroll, General Ledger, Inventory, Jobs, Account Reconciliation and Time/Expense. The selected Accounts Receivable category listed Sales Journal, Cash Receipts Journal, Customer List, Sales Order Journal and Contact List. Export was not executed. No output file, CSV headers, field selections, filters, encoding, completeness or reconciliation were observed; do not treat documented field names as observed headers.

Vendor's bundled Peachtree help inventory identifies `IMP_EXPT/Export_Data_from_Peachtree_Accounting.htm`, `IMP_EXPT/Import_Export_Filter_and_Field_Options.htm`, `IEFIELDS/IEFIELDS_Chart_of_Accounts.htm` and `IEFIELDS/IEFIELDS_General_Journal.htm` as relevant topics (see [help_topic_titles.csv](help_topic_titles.csv)). Titles establish available documentation, not its detailed instructions or actual output. CSV export through the application is a plausible independent alternative to ODBC mapping, but feasibility is not demonstrated until an actual synthetic export and its contents are checked. Follow up with the vendor instructions, export chart and journal from the confirmed fixture to a new guest-local file, inspect headers and rows, and reconcile with the known synthetic entry; avoid any other company and stop if identity is uncertain. No push or deployment occurred.

## Resumed chart export attempt — 2026-12-05

Rechecked container network mode `none`, no published ports, and running QEMU `-nic none`; QEMU command showed no guest share device or option. Container has host bind mounts for the disposable disk and control socket and a storage volume, but none were presented as guest shares in that command. Clone storage separation from real data remains unverified; no real records were opened or inspected in this attempt.

Current screen showed Peachtree title `SYNTHETIC PARITY FIXTURE` and an open Chart of Accounts List export Options dialog. Default destination was `C:\Documents and Settings\Docker\My Documents\CHART.CSV`; Include Headings was unchecked and Ask, Then Overwrite selected. Pressing Enter submitted the dialog. Peachtree asked whether to overwrite that existing file. Selected No; no overwrite authorized. Existing file provenance and contents were not inspected. No new export was confirmed, and no CSV contents, headers or reconciliation were observed. A fresh guest-local destination is needed to complete the export without risking an existing file.

## Further resumed attempt — 2026-12-05

Rechecked Docker network `none`, no published ports, and QEMU `-nic none`; no guest share device or option appeared in the QEMU command. Peachtree title still showed `SYNTHETIC PARITY FIXTURE`. Opened Chart of Accounts List export: Filter showed report order General Ledger ID, Include Accounts with Zero Amounts checked, all account IDs, department masks and account types, and Active/Inactive equal to All. Attempts to navigate to Options did not succeed; Alt+O instead submitted the default destination and prompted to overwrite the existing `CHART.CSV`. Declined overwrite again. No new unique filename selected, no new export confirmed, and no CSV header or rows inspected. Dialog remains open on Filter. No real records accessed.

Next step: return to the open Chart of Accounts List dialog, select its Options tab, choose a new unique guest-local filename through the file selector, enable Include Headings, and submit. If an overwrite prompt appears, decline. Then inspect only the newly created synthetic CSV in the guest and record its header and rows. Do not open the existing CHART.CSV of unknown provenance.

## Mouse-click follow-up — 2026-12-05

Rechecked container network mode `none`, empty port bindings, QEMU `-nic none`, and no guest share device or option in the QEMU command. Screenshot showed `SYNTHETIC PARITY FIXTURE` and the Chart of Accounts List dialog on Filter. Sent VNC mouse move and left-click at Options tab coordinates (320, 185), twice via CLI and once via VNC API; subsequent screenshots still showed Filter selected. Mouse input effect was not established. Did not use Alt+O, submit the dialog, select a destination, or inspect any existing CSV. No new export or headings observed. Stopped early rather than risk an unintended action; investigate VNC pointer handling before continuing. Clone storage separation from real data remains unverified.

## Pointer and keyboard investigation — 2026-12-05

Rechecked container network mode `none`, empty port bindings and QEMU `-nic none`; observed QEMU command has no guest share device or option. This does not establish physical separation from the other company on the clone disk. Screen title remains `SYNTHETIC PARITY FIXTURE`; no other company records were opened. Screenshot is 1024×768, with Options at approximately (320,185). `vncdotool` source shows `mouseMove` sends those coordinates directly in a VNC pointer event, and `mousePress` clicks its last stored position. A move to (320,185) did not visibly move the guest cursor from the left edge; exact cause remains unconfirmed. Ctrl+Tab from Cancel moved focus to Save, and from Report Order moved focus to the zero-amount checkbox, not to Options. Ordinary Tab moved focus from Save to Help and then Report Order. No tab selection, export, filename change, overwrite or CSV inspection occurred. Further investigation should establish why pointer events do not reach the expected guest position or find a reliable keyboard route before attempting export.

## Movement-only pointer diagnostic — 2026-12-05

Docker inspection again showed network mode `none` and empty port bindings. Running QEMU command used `-nic none`, a disposable disk, and Unix VNC/monitor sockets; no guest share device or option was present. The clone disk also contains another company, so this does not establish storage separation. The visible Peachtree title remained `SYNTHETIC PARITY FIXTURE`; no other records were opened.

QEMU monitor `info mice` reported `* Mouse #2: QEMU PS/2 Mouse`. Movement-only VNC events in one connection gave evidence of relative rather than absolute guest positioning: requested (300,100) left the cursor near (495,105), then requested (300,200) left it near (495,352), and (320,185) left it near (533,323). Subsequent small coordinate changes moved the guest cursor by differing amounts, consistent with relative input and guest acceleration; the mapping was not reliably calibrated. Screenshots: `/tmp/pointer-0.png` through `/tmp/pointer-4.png`, `/tmp/pointer-adjust.png`, and `/tmp/pointer-final.png`. Positions are visual estimates, not instrumented measurements. A separate VNC connection's first movement did not establish a repeatable absolute position. No clicks or keyboard inputs were sent during this diagnostic. Filter remains selected; no export, new filename, headers, or CSV contents observed. Stop before clicking until pointer placement is reliably established.

## Edge-anchored pointer follow-up — 2026-12-05

Docker inspection showed network `none`, empty port bindings; the running QEMU command included `-nic none` and no guest share device or option. The title still read `SYNTHETIC PARITY FIXTURE`. Other company records were not opened; the clone disk itself is not proven free of other data.

Movement-only VNC tests anchored the visible cursor at the upper-left screen edge. Relative movements were not consistent across connection sequences: one sequence placed the pointer near (434,254), another near (75,33). In a subsequent persistent connection, after anchoring, requests (100,60), (200,120), then (225,132) left the cursor visibly over the Options tab, approximately (303,176). Screenshot: `/tmp/sage-pointer-over-options-20261205.png`. The exact mapping is not established; coordinates refer to VNC requests and visual estimates, not absolute guest placement. No click was sent. The connection was closed on request; do not assume a new connection preserves its pointer-event baseline.

Current screen: Chart of Accounts List export dialog, Filter tab selected, Report Order General Ledger ID, Include Accounts with Zero Amounts checked, filter ranges unchanged. Options is visible beneath the cursor but not selected. No filename was entered, no export submitted, no overwrite prompt appeared, and no CSV or headings were inspected in this run.

## Options and fresh destination attempt — 2026-12-05

Docker network was `none`, port bindings empty, and the observed QEMU command had `-nic none` and no guest share option or device. The screen title remained `SYNTHETIC PARITY FIXTURE`; no other company records were opened. The prior VNC connection had been closed; a new persistent connection was edge-anchored and the cursor visually positioned over Options before clicking. Options selected successfully. Include Headings was checked; Ask, Then Overwrite remained selected. The file chooser opened in My Documents. Entered `synthetic-chart-20261205-1824-7d92.csv`; reopening the chooser showed that exact name selected. On return to Options, the path display visibly showed only `C:\Documents and Settings\Docker\My`, so the complete effective destination was not independently confirmed. Screenshots `/tmp/name-result.png`, `/tmp/export-result.png`, and `/tmp/tab-new.png`; chooser screenshot `/tmp/ip.png` may be overwritten by subsequent use. No explicit export confirmation or overwrite prompt was observed. A pair of Enter presses returned to the file chooser, and the exact intermediate state was not captured; therefore no export or file creation can be claimed or ruled out from that pair alone. Stopped with Options open, headings checked, without further submission or inspection. No CSV contents or headers observed. Verify effective destination and whether the uniquely named file exists before any further export; decline overwrite.

## Synthetic chart CSV observed — 2026-12-05

Docker inspection showed network mode `none`, empty port bindings; the running QEMU command had `-nic none` and no guest share device or option. Peachtree title showed `SYNTHETIC PARITY FIXTURE`. No other company records opened. Clone disk separation from other data remains unverified.

The previous chooser retained `synthetic-chart-20261205-1824-7d92.csv`; existence of that earlier name was not established. Replaced it with `C:\synthetic-chart-20261205-1826-f2e9.csv`; Options displayed this full destination and Include Headings checked, Ask, Then Overwrite selected. File chooser at C: displayed no matching CSV before submission (visible listing, not an exhaustive filesystem proof). Submitted via Alt+O from Options; dialog closed without an observed overwrite prompt. Opened only that exact path in guest Notepad; it existed and displayed three synthetic rows, supporting that this run produced the output. No existing file was knowingly overwritten; no overwrite prompt was accepted.

Observed header across horizontal scrolling: `Account ID,Account Description,Account Type,Inactive,Tax Code,Next Check Number,Current Balance,1099 Settings`. Visible rows:

```csv
1000,Synthetic Cash,0,FALSE,,,1250.00,0
3000,Synthetic Capital,16,FALSE,,,-1250.00,0
3100,Synthetic Retained Earnings,18,FALSE,,,0.00,0
```

Screenshots `/tmp/sage-result.png` (destination/options), `/tmp/chart-open.png` (rows/header start), `/tmp/chart-header-end.png` (header end). Values agree with the synthetic cash/capital balance pair; this observation does not establish journal export, encoding, full reconciliation, or behavior on other companies. Current screen is Notepad displaying that CSV, horizontally scrolled right, with Peachtree's Select Import/Export window behind it. No production changes, push or deploy.

## General Journal export preparation — 2026-12-05

Rechecked Docker network `none`, empty port bindings, QEMU `-nic none`, and no guest share device or option in its command. The title showed `SYNTHETIC PARITY FIXTURE`; no other company records opened. The clone disk itself contains another company, so storage separation is not established.

Selected General Ledger > General Journal and opened Export. The General Journal dialog is on Filter: report order Transaction Date; Date This Period, Dec 1–31, 2026; Transaction Reference All; Posted Trx Equal to All. This period includes the previously recorded Dec 5 synthetic funding entry. Cursor was visually positioned over Options but no Options click was made after that positioning; screenshot `/tmp/synthetic-journal-filter-20261205.png`. Connection closed. No journal destination or headings chosen, no export submitted, no overwrite, and no journal CSV inspected. Existing documented synthetic entry has debit 1000 and credit 3000 of 1,250.00; chart output separately showed balances +1,250.00 and -1,250.00. Journal export and direct comparison remain unverified.

## Synthetic General Journal CSV observed — 2026-12-05

Docker network `none`, empty port bindings, QEMU `-nic none`, and no guest share device or option observed. Title identified `SYNTHETIC PARITY FIXTURE`; no other company records opened. Clone disk separation from other data remains unverified.

General Journal filter remained This Period, Dec 1–31, 2026, transaction reference All and Posted Trx All. Options selected Include Headings and Ask, Then Overwrite; destination `C:\synthetic-journal-20261205-1830-9ac7.csv` was displayed in full (`/tmp/journal-options-1830.png`). Submitted via Alt+O, dialog closed without observed overwrite prompt. Opened that exact output in guest Notepad (`/tmp/journal-open.png`). No overwrite prompt was accepted; destination was uniquely named, but its prior nonexistence was not independently verified.

Visible rows:
```csv
12/5/26,,,2,1000,Synthetic funding,1250.00,,FALSE,26,1,FALSE,0,0
12/5/26,,,2,3000,Synthetic funding,-1250.00,,FALSE,26,1,FALSE,0,0
```
Visible header begins `Date,Reference,Date Clear in Bank Rec,Number of Distributions,G/L Account,Description,Amount`; later screenshots show `Used for Reimbursable Expenses,Transaction Period,Transaction Number,Consolidated Transaction,Recur Number,Recur Frequency` (`/tmp/journal-header-middle2.png`, `/tmp/journal-header-end.png`). At least one intervening heading was not fully captured, so do not assign all remaining values to fields or claim complete header transcription. Date, description, accounts and signed amounts match the recorded synthetic entry and chart balances: cash +1,250 and capital -1,250; net zero. This confirms this filtered fixture export only, not encoding, all-period completeness or other companies. Notepad remains open on this output; no production change, deploy or push.

## Journal header gap resolved — 2026-12-05

Rechecked Docker network `none`, empty port bindings, QEMU `-nic none` and no guest share device or option in the running command. Screen title remained `SYNTHETIC PARITY FIXTURE`; Notepad remained on the previously opened `synthetic-journal-20261205-1830-9ac7.csv`. No other records opened. Scrolling the existing header showed the missing field is `Job ID`, between `Amount` and `Used for Reimbursable Expenses` (`/tmp/journal-gap2.png`). Together with the earlier overlapping screenshots, the observed complete header is:

```csv
Date,Reference,Date Clear in Bank Rec,Number of Distributions,G/L Account,Description,Amount,Job ID,Used for Reimbursable Expenses,Transaction Period,Transaction Number,Consolidated Transaction,Recur Number,Recur Frequency
```

The earlier statement that the intermediate heading was unobserved is superseded by this screenshot. No file contents were edited.

## Date-range investigation started — 2026-12-05

Docker network was `none`, port bindings empty, and QEMU command had `-nic none` and no guest share device or option. Peachtree title showed `SYNTHETIC PARITY FIXTURE`; no other company records opened. The clone disk also contains another company, so storage separation is not established.

Opened General Ledger > General Journal export. Filter showed Transaction Date order, This Period from Dec 1 through Dec 31, 2026, Transaction Reference All, Posted Trx Equal to All. Attempts to reach the date selector using relative pointer movement did not change the displayed filter. Screenshot `/tmp/journal-date-filter-20261205.png`. No alternate date range was established, no unique filenames selected, no exports submitted, and no new output inspected. The earlier December export included the Dec 5 transaction, but no exclusion comparison or endpoint inclusivity was tested. The dialog remains on Filter with the December range; the pointer control connection timed out and must be re-established before further work.

## Local parser cross-check

`tests/test_synthetic_fixture.py` passes a literal transcribed from the observed complete header and two rows to `general_journal_csv.parse`. It compares the parsed dates, descriptions, accounts and signed amounts against the documented fixture, then compares its unique account values with the observed chart balances and a separately constructed local trial balance. The chart's zero-balance retained earnings account is absent from both journal rows and the displayed report. This is one filtered, manually transcribed synthetic example, not a byte-level encoding check, proof of export completeness, general transaction grouping, reconciliation, Peachtree parity or backup import. No CSV rows are automatically converted to posted entries.

## Date selector identified — 2026-12-05

Rechecked Docker network `none`, port bindings empty, QEMU `-nic none`, and no guest share device or option in the observed command. Peachtree title remained `SYNTHETIC PARITY FIXTURE`; no other company records opened. Clone disk storage separation remains unverified.

Opened General Journal Date dropdown using a calibrated pointer. Visible initial choices were This Period, This Quarter, This Year, This Week-to-Date and This Month-to-Date (`/tmp/date-menu-first.png`). End showed This Week-to-Date, This Month-to-Date, This Period-to-Date, This Quarter-to-Date and This Year-to-Date; selecting via End also displayed Jan 1–Dec 5, 2026 (`/tmp/date-menu-end.png`). Home showed All, Range, Today, This Period and This Quarter, and All displayed Jan 1, 2026–Dec 31, 2027 (`/tmp/date-menu-home.png`). Chose Range with Down and Enter: From became selected and displayed `1/1/26`, To displayed Dec 31, 2027 (`/tmp/date-range.png`). No custom dates entered, no export submitted, no new filename or output inspected. Current screen is General Journal Filter with Range selected and From field focused; dropdown closed. Connection used for pointer calibration may have expired; do not assume pointer position on reconnect. Inclusion/exclusion behavior and endpoint semantics remain untested.

## Excluding Dec 5 — synthetic date-range test — 2026-12-05

Docker network `none`, port bindings empty, running QEMU `-nic none` with no guest share device or option observed. Peachtree title identified `SYNTHETIC PARITY FIXTURE`; no other company records opened. Clone disk separation from other data remains unverified.

Range was set to Dec 1 through Dec 4, 2026; Transaction Reference All and Posted Trx All (`/tmp/date-dec1-4.png`). Export Options displayed Include Headings checked, Ask, Then Overwrite selected, and destination `C:\synth-exclude-dec5-20261205-b83e.csv` (`/tmp/exclude-options.png`). Submitted via Alt+O; dialog closed without observed overwrite prompt. The filename was freshly chosen but prior nonexistence was not independently verified; no overwrite prompt was accepted. Guest Notepad opened that exact file and showed one heading line and no visible data rows (`/tmp/exclude-open.png`). This agrees with the previously observed Dec 5 synthetic funding entry being outside Dec 1–4; it does not establish endpoint inclusivity or complete export behavior. Prior full-December export included that entry; a separate range ending Dec 5 remains untested. No other files inspected or production changes made.

## Single-day inclusion attempt — 2026-12-05

Docker network `none`, empty port bindings, QEMU `-nic none` and no guest share device or option observed. The Peachtree title showed `SYNTHETIC PARITY FIXTURE`; no other company records opened. Clone disk separation remains unverified.

Reopened General Journal export. Filter reset to This Period, Dec 1–31, 2026, Transaction Reference All and Posted Trx All (`/tmp/journal-include-attempt-20261205.png`). Attempts to calibrate the pointer to the Date dropdown did not select Range; pointer connection expired during the attempt. No Dec 5–Dec 5 dates entered, no filename selected, no new export submitted or output inspected. Prior Dec 1–4 exclusion and December-wide inclusion observations remain valid, but a one-day boundary test is still needed before claiming endpoint inclusivity. Current screen is General Journal Filter, This Period; no overwrite occurred.

## Single-day Dec 5 inclusion — 2026-12-05

Docker network `none`, empty port bindings, QEMU `-nic none`, and no guest share device or option observed. Title showed `SYNTHETIC PARITY FIXTURE`; no other company records opened. Clone disk separation remains unverified.

General Journal Range set From Dec 5, 2026 To Dec 5, 2026; Transaction Reference All, Posted Trx All (`/tmp/single-range.png`). Options showed Include Headings checked, Ask, Then Overwrite selected, and unique destination `C:\synth-single-dec5-20261205-d4c9.csv` (`/tmp/single-options.png`). Submitted; no overwrite prompt observed or accepted. Filename prior absence was not independently checked. Exact output opened in guest Notepad (`/tmp/single-output.png`): header and two rows, matching prior December export:

```csv
12/5/26,,,2,1000,Synthetic funding,1250.00,,FALSE,26,1,FALSE,0,0
12/5/26,,,2,3000,Synthetic funding,-1250.00,,FALSE,26,1,FALSE,0,0
```

Both account amounts agree with prior synthetic chart and sum to zero. This one-day case includes the transaction where both boundaries equal its date; Dec 1–4 produced no rows. This does not prove behavior for every date, transaction type, or timezone, nor independently verify file encoding. No production change, deploy or push.

## Disk identity and transfer safety check — 2026-12-05

Docker reported `peachtree-disposable-offline` running, with QEMU PID 2784762 and `/disk.img` bound read-write to `/home/james/projects/peachtree-vm/disposable.HAkofPLx/data.img`. Its inode was 8796056, link count 1 and size 34359738368 bytes; `/home/james/projects/peachtree-vm/storage/data.img` had distinct inode 8792444 on the same device. This distinguishes the files, not their complete provenance or all possible shared storage. The disposable image's partition table reports a bootable type 7 partition starting at sector 63. QEMU remained a writer; no claim is made that all other writers were identified or stopped.

`ntfscat` is installed and documents reading NTFS files, but no verified read-only method to expose the partition to it was established: `guestfish`, `virt-cat`, `fls`, `icat` and `qemu-img` were not found, and passwordless sudo was unavailable. No loop device was associated with the image at the time checked. Stopped before shutdown or transfer because the required end-to-end read-only tooling and writer isolation were not verified. No filesystem was mounted, no export or other records were read, and neither disk was modified by this check. VM remains running; no production change, deploy or push.

## Safe transfer preflight — 2026-12-05

Docker inspection again showed `peachtree-disposable-offline` on network mode `none`, no published ports, and restart policy `no`. The running QEMU command used `-nic none`, one raw disk and local Unix control sockets, with no visible guest-sharing option. The container's `/disk.img` bind source was `/home/james/projects/peachtree-vm/disposable.HAkofPLx/data.img`, inode 8796056, one link, 34,359,738,368 bytes. The original storage image had a distinct inode 8792444 on the same device; this distinguishes the files but does not independently prove complete provenance or absence of shared storage.

Preflight found `sfdisk`, `losetup`, `ntfscat` and `ntfsinfo`, but passwordless sudo failed and `/dev/loop-control` is accessible only to root and the disk group; this user is not in that group. A safe, bounded read-only loop therefore was not established. Stopped on this permission failure before closing applications or shutting down the guest. QEMU remains running and writing the disposable disk; no writer-free or clean NTFS state is claimed. No filesystem was mounted or read, no CSV transferred, no original disk touched, and no production change, deployment or push occurred. Future transfer requires an authorized read-only loop method, clean guest shutdown, verified absence of writers, partition bounds and clean NTFS checks before reading only the exact synthetic file.

## Byte-exact transfer feasibility attempt — 2026-12-05

Docker network `none`, empty port bindings, QEMU `-nic none`, and no guest share device or option in the observed command. No disk mount used. Peachtree title showed `SYNTHETIC PARITY FIXTURE`; the already-open Notepad window showed the previously documented `C:\synth-single-dec5-20261205-d4c9.csv` synthetic output (`/tmp/byte-start.png`, later overwritten by the capture described below). No other company records opened.

Opened a separate untitled Notepad and attempted to type a VBScript using ADODB.Stream and MSXML base64. The VNC typing did not complete reliably: the resulting screen (`/tmp/byte-start.png`) showed a partial script ending `set d=cd`, not the intended program. No script was saved or executed; no base64, hex, checksum, exact bytes, or transfer was obtained. The untitled Notepad remains open with unsaved partial text. Byte-exact transfer feasibility is not established; do not execute the partial script. No original or production change, push, or deployment.

## QEMU monitor keyboard attempt — 2026-12-05

Docker network `none`, empty port bindings, QEMU `-nic none`, no guest share device or option observed. No disk mount; no other company records opened. The visible guest remained the Peachtree fixture with an untitled Notepad holding the old partial script (`/tmp/byte-start.png`, 11:07 AM): `set s=createobject("adodb.stream")` through `set d=cd`. A local verified source file was prepared at `/tmp/vbs-source.txt` for ADODB.Stream/MSXML base64 output of the exact synthetic path `C:\synth-single-dec5-20261205-d4c9.csv`, but its typing through the container Python helper over the QEMU monitor hung, and no change appeared in the guest screen. The helper process was terminated. No script was saved, verified in the guest, or executed; no size, hex, base64 or byte transfer was obtained. Byte-exact transfer is not established. The partial unsaved script remains and must not be executed. No production change, deploy or push.
