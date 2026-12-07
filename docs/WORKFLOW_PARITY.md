# Workflow parity audit — Peachtree Quantum 2010 vs Fig Tree preview

**Definition.** Workflow parity means the same user-visible workflow: screen
appearance and layout, placement of functions, wording, entry points,
navigation, task order, dialog behaviour and exit paths. It does **not** mean
calculation or outcome parity. A screen that exists is not parity; parity needs
a side-by-side check of the same workflow.

**Status of this document.** Evidence-backed audit, not a parity certificate.
This audit read the current source, the existing help inventories and the
captures in `~/projects/peachtree-vm/`. It did not run the preview,
did not start or observe the guest, did not perform user testing and did not
compare live screens. "Match" below means the visible structure corresponds to
the cited capture or help text; it does not prove behaviour, validation,
posting, permissions or edge cases. **No workflow is certified parity.**

**Data handling.** Synthetic/public-safe observations only. Captures `cw2`,
`rf2`, `rf3`, `rf5` and the restore captures show a private company name and
values; those details are deliberately not transcribed. Do not publish the
source images. Unlabelled or process-step captures (`cmd*`, `cp*`, `r*`, `st*`,
`s*`, `inst*`, `mc`, `net1`, `z2`, `tm1`, `nt1`, `ok1`) are install/VM
evidence, not accounting workflows, and are excluded from the matrix.

See also: [initial inventory](INITIAL_PARITY_INVENTORY.md),
[parity matrix](PARITY_MATRIX.md), [help inventories](HELP_INVENTORY.md),
[backup compatibility](BACKUP_COMPATIBILITY.md).

## Evidence base

| Evidence | What it actually shows | Limits |
|---|---|---|
| `c1.png`, `f3.png` | Peachtree Quantum startup: brand, *Open an existing company*, *Create a new company*, *Other Tasks* (sample company, convert) | Startup only; no menu actions exercised |
| `c2.png`, `f1.png`, `f2.png` | *Open an Existing Company* dialog: Open icon, instruction, `Last Modified` list, empty recent list, OK/Close/Browse | Recent list empty; opening not shown |
| `c3.png`, `c5.png`, `cur.png`, `o2.png`, `o5.png`, `o6.png` | *Open Company* browse dialog: companies list, directory tree, drives, Network, *List Companies of Type*, OK/Cancel/Help | Browsing flow incomplete; no successful open |
| `f4.png` | Startup-level File menu: Open Previous Company, Open Company As, New Company, Restore (Ctrl+R), Online Backup/Restore, Exit | Menu contents only; no action chosen |
| `cw2.png` | Main shell: menu bar, seven-module nav pane, Shortcuts, Resource Center, module banner, workspace tabs, Customers & Sales task-map rows | One module and one tab; no other task maps |
| `rf1.png` | Reports & Forms menu: Forms submenu, one submenu per module, Daily Register, Report Groups, Report Styles, Crystal Report Designer | Menu only |
| `rf2.png` | Select a Report or Form: Reports/Forms tabs, category list, report list + descriptions, toolbar (Close/Delete/Group/Print/Display/Options/Columns/Fonts/Send To/Styles/Copy/Help) | AR category; no display action |
| `rf3.png`, `i0.png`–`i2.png` | Same selector with General Ledger category and GL report list/descriptions | GL category; viewer visible behind, not exercised |
| `rf4.png` | General Ledger Trial Balance Columns dialog: Columns/Fonts tabs, Show All/None, column order and break controls, Order Columns, Apply/Filters/Help/OK/Cancel | Column dialog only; Apply/OK not exercised |
| `rf5.png` | Displayed trial balance: own window menu and toolbar (Close/Save/Print/Options/Columns/Fonts/Setup/Hide/E-mail/Excel/PDF/Find/Help), centered report header, criteria line, grid, sort indicators | One report; one date |
| `rs1.png`–`rs8.png` | Restore wizard: select backup file, browse, select existing/new company, restore options, confirmation | Wizard pages; restore outcome not verified |
| `rs9.png`, `cw1.png` | What's New 2010 informational page | Informational only |
| `INITIAL_PARITY_INVENTORY.md` | Prior screen/help observations | Secondary, not re-observed |
| `docs/*_INVENTORY.md` | Help-topic claims for workflows and reports | Documentation claims, not observed behaviour |

### Captures that do not exist (reference gaps)

There is **no capture** of: the Business Status default page contents; the
Vendors & Purchases, Inventory & Services, Employees & Payroll, Banking or
Company task maps; Maintain Customers/Vendors; inventory item maintain;
employee maintain; pay entry/check register; sales invoice/quote/order forms;
purchase order/receive/bill/pay forms; account reconciliation; deposits; write
checks; company information; period change; security/users; backup; year-end;
purge; Forms list; any second report category; any report output except one
trial balance. This is the largest evidence gap in this audit.

## Status labels

| Label | Meaning |
|---|---|
| **Structure matches** | Visible layout, label or entry point corresponds to the cited evidence. Behaviour still unverified. |
| **Partial** | Some referenced elements exist; others are missing, renamed, relocated or simulated. |
| **Missing** | Referenced workflow or control has no preview equivalent. |
| **Unverified** | Preview has something plausible but no capture/help detail is sufficient to compare placement or flow. |
| **Reference gap** | Peachtree side itself is uncaptured or ambiguous, so no parity judgement is possible yet. |
| **Out of reference** | Fig Tree-only feature, not part of the Peachtree workflow comparison. |

## A. Shell, startup and company opening

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| A1 | Startup brand and two primary actions: open existing, create new; Other Tasks: sample company, convert | `c1.png`, `f3.png` | Startup in `src/ui/common.tsx:21`, rendered from `src/main.tsx:342` | **Partial.** Layout, two buttons and Other Tasks match. *Create a new company* and *Convert* are disabled placeholders; preview adds a session bar, Settings, demo entry and full app menu around the card. | Enabled/disabled states, create and convert flows, error handling, permission/licensing gates. |
| A2 | Startup menu bar is File, Options, Services, Help only | `f3.png` (menu bar); `f4.png` (File items) | `src/main.tsx` builds the menu list then keeps File, Options, Services and Help when no company is open | **Aligned.** Those four menus are the only ones shown before a company opens. | Whether Peachtree disables or hides other menus after an action; exact startup menu state. |
| A3 | Open existing company: recent-company list with Last Modified, OK/Close/Browse | `c2.png`, `f1.png`, `f2.png` | `OpenDialog` in `src/ui/common.tsx:40`, opened from `src/main.tsx:118` | **Partial.** Instruction text, OK/Close and company selection exist. Preview replaces the Last Modified list with a `Company` dropdown; sample company is pre-selected and OK is enabled. The Browse… button was removed under card 235. | Empty-list state, recent-list population, keyboard focus order, disabled OK, browse result. |
| A4 | Browse to another company: companies list, directory tree, drives, Network, type filter, OK/Cancel/Help | `c3.png`, `c5.png`, `cur.png`, `o2.png`, `o5.png`, `o6.png` | The Browse… button was removed under card 235; the dialog now ends at OK/Close | **Missing.** No directory tree, drive/network selection, company-type filter or browse outcome. | Path discovery rules, empty directories, access rights, unsupported folders. |
| A5 | File menu actions: open previous, open as, new, restore, online backup/restore, exit | `f4.png` | File menu in `src/main.tsx` | **Partial.** Open existing company, restore hint, select period, close company and exit exist; online backup/restore is missing and Select Period, Delete Company and Save Deposit Ticket are extra entries not in the capture. Restore is only a Company-tab demo. | Online backup/restore, exit confirmation, restore entry point from File. |
| A6 | Restore wizard: select `.ptb`, browse, existing vs new company, options (company data/forms/web transactions), confirmation, overwrite warning | `rs1.png`–`rs8.png`; help inventory `BACKUP_COMPATIBILITY.md` | Company → Back Up / Restore (`src/modules/company.tsx:259`–`350`) | **Partial / relocated.** Copy and warnings match the help; the flow is a single page, accepts only demo JSON, has no wizard steps, no new-company option and no forms/web-transaction options. | Real `.ptb` restore, overwrite scope, partial restore, failure recovery, version compatibility. |
| A7 | Shell: seven-module nav pane (Business Status, Customers & Sales, Vendors & Purchases, Inventory & Services, Employees & Payroll, Banking, Company) | `cw2.png` | `NAV` in `src/main.tsx` | **Aligned.** The seven labels and order match; there is no extra nav item. | Icon artwork and spacing. |
| A8 | Shortcuts column: Customers (Customize), Sales Invoice, Receive Money From Customer, Bills - Pay Bill, Customer List, Vendor List, Find Transactions, General Journal Entry | `cw2.png` | `SHORTCUTS` in `src/main.tsx:39`, rendered `src/main.tsx:399` | **Structure matches.** Same eight labels and order, Customize link present. Several map to the same preview screen, so destinations are coarser than the labels imply. | What each reference shortcut opens; whether it is context-sensitive; Customize dialog. |
| A9 | Peachtree Resource Center at nav bottom | `cw2.png` | `src/main.tsx` | **Removed** under card 225: the sidebar Resource Center button and the Services entry are gone; reference contents unseen. | Resource Center contents and links. |
| A10 | Module banner across the work area: Hide, Refresh, System Date, current Period, status message | `cw2.png` | `ModuleHome` in `src/ui/common.tsx:69`; Company copy at `src/modules/company.tsx:61` | **Partial.** Control order matches in module home and Company. Banner is absent from Customers/Vendors/Sales/Items/Payroll/Jobs/Banking/GL/report screens. Labels use an em dash and a different period value format. | Whether the banner persists in every reference window; exact date/period formatting; refresh behaviour. |
| A11 | Workspace tab strip above task map (Customers & Sales, Customer Management) | `cw2.png` | `ModuleHome` `secondary` tabs, `src/ui/common.tsx:79`–`84` | **Structure matches.** Two tabs render; non-active tabs are inert and marked "(preview)". | Alternate tab contents; tab persistence; role-restricted tabs. |
| A12 | Task map: tiles connected in a flow, with deliberate row placement | `cw2.png` (Customers & Sales) | `src/main.tsx`; renderer `src/ui/common.tsx` | **Partial.** Tiles carry explicit `row` values and group into the captured rows; connector lines and exact coordinates are absent. | Connector lines, tab-switch behaviour, other module maps. |
| A13 | Business Status is the default page | `cw2.png` banner text; no page capture | `src/main.tsx:213`–`225` | **Unverified / reference gap.** Preview has a static Business Status page with three cards. No capture shows the reference page body or its tasks. | All default-page content, links, refresh, role differences, empty-company state. |
| A14 | Quick-task toolbar and Settings link | No capture; not visible in `cw2`/`rf*` | `src/main.tsx:376`–`386` | **Extra.** Preview adds a toolbar (General Journal, Chart, Trial Balance, General Journal, Customers, Vendors, Settings, session/logout) above the shell. | Whether any reference quick bar exists; if not, this is a placement deviation to justify or remove. |
| A15 | Status bar shows open company and period context | `cw2.png` window/status chrome | `src/main.tsx:404`–`407` | **Partial.** Company name and the demo period are shown; the fixed demo-date text was removed under card 234. Reference status-bar text has not been captured or compared. | Status-bar segmentation, messages, warnings. |
| A16 | What's New 2010 page | `rs9.png`, `cw1.png` | About panel (`src/modules/gl.tsx:733`) is a preview-only substitute | **Missing.** No What's New page or disable-message control. | Whether startup re-shows it, help entry point, edition-specific content. |

## B. Module task maps and entry points

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| B1 | Customers & Sales task map: Customers, Jobs, Sales Taxes / Quotes, Tickets / Orders / Invoices, Finance Charges, Receive Money / Bank Deposits / Statements, Credits, Returns, Reports | `cw2.png` | `src/main.tsx:226`–`252` | **Partial.** All named tiles exist; several route to generic workspaces rather than the named form. Row layout is collapsed (A12). | What each tile opens, required order, disabled states, ticket/order/invoice relationships. |
| B2 | Customer Management tab: list, contacts, sales history | `cw2.png` tab label only | Tabs at `src/main.tsx:243`–`250`; Contact List routes to report selector | **Unverified.** Labels and report names present; tab body is inferred from report names. | Tab contents, ordering, available actions. |
| B3 | Vendors & Purchases task map | **No capture** | `src/main.tsx:255`–`266` | **Reference gap.** Preview has a plausible five-tile map (Vendors, POs, Bills, Pay Bills, Reports). | All reference tiles, labels, flow rows, counts. |
| B4 | Inventory & Services task map | **No capture** | `src/main.tsx:269`–`280` | **Reference gap.** Preview tiles: Items, Jobs, Assemblies, Price Levels, Reports. | Reference tiles and row placement; assemblies/price-level entry points. |
| B5 | Employees & Payroll task map | **No capture** | `src/modules/payroll.tsx:17`–`60` | **Reference gap.** Three tiles: Employees, Pay Employees, Check Register. | Reference tiles, setup/beginning-balance entry points, tab strip. |
| B6 | Banking task map | **No capture** | `src/modules/banking.tsx:23`–`62` | **Reference gap.** Six tiles plus tab strip: Banking Tasks, Account Register, Select for Deposit, Write Checks, Account Reconciliation. | Reference task list, order, default tab, register/deposit/check windows. |
| B7 | Company task map | **No capture** | `src/modules/company.tsx:13`–`31`, `51`–`110` | **Reference gap.** Six tiles: Company Information, Periods, Users & Roles, Back Up/Restore, Year-End, Purge. | Reference task names/order; where Peachtree places backup, security, year-end and purge. |
| B8 | General Ledger task/menu entry | `rf1.png` shows GL under Reports & Forms; `cw2.png` has no GL nav item | Preview nav shortcut and `src/main.tsx:286`–`287`; Chart and Journal are standalone views | **Gap.** No GL module home/task map. Nav goes straight to the trial-balance selector; Chart and Journal are reached from menus/toolbar. | Reference GL task map or drop-down structure; expected landing screen. |
| B9 | Reports & Forms menu: per-module submenus, Forms, Daily Register, Report Groups, Report Styles, Crystal Report Designer, Internal Accounting Review | `rf1.png` | `src/main.tsx` report menu | **Partial.** Forms submenu, the report groups and Report Groups exist; Crystal Report Designer was removed under card 231, and Internal Accounting Review, Daily Register and Report Styles were hidden under card 257 until built, including their Company home rows and the Account List / General Journal List placement shortcuts. | Submenu contents for each reference module; which items are edition-gated. |
| B10 | Lists ▸ Customers & Sales ▸ Sales Taxes / Sales Tax Agencies; Maintain ▸ Sales Taxes… | `p-74`, `p-314`–`p-316`; View All Sales Taxes capture (card 244) | `src/modules/sales-taxes.tsx` | **Partial.** The captured choice page, new-tax rate/agency pages and master-detail view exist; a tax is a rate split across agencies, each with its own payable account; invoice tax is rate-based and posts to each agency account; inactive taxes and agencies are supported; edits save with a signed-in company (sample company stays session-only). Sales Tax Summary report exists. | The captured agency-entry page; remittance. |

## C. General Ledger

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| C1 | Maintain Chart of Accounts: list, add/edit/delete, inactive, sort, print | `rf3.png` list/description; `GENERAL_LEDGER_HELP_INVENTORY.md` | `ChartList`, `src/modules/gl.tsx:18`–`66` | **Partial.** Grid, Find, Print and CSV export exist. New/Edit/Delete are disabled; inactive/type columns differ; no account maintenance dialog. | Field set, validation, deletion rules, inactive handling, permissions, exact column order. |
| C2 | General Journal entry: date, reference, account, debit/credit, description, optional job, save when balanced | help inventory C2; `CSV_EXPORT_INVESTIGATION.md` date filter evidence | `JournalScreen`, `src/modules/gl.tsx:71`–`186` | **Partial.** Fields and balance check exist; no job column, no recurring/reversing entry, Post disabled, posting only a display flag. | Field order, keyboard behaviour, job/recur/reverse paths, post/unpost, edit/delete after save. |
| C3 | Posted/unposted journal list, reversal, drill to source | help inventory | Same screen; "Mark posted/unposted" toggle, `src/modules/gl.tsx:176` | **Partial.** List and flag exist; no reversal entry, no source drill, state is session-only. | Reference list columns, posting mode effects, reversal lifecycle, audit/history. |
| C4 | Beginning balances and prior-period adjustments | help inventory | Not implemented (Chart screen notes fixed chart only) | **Missing.** | Entry screen, running balance, period restrictions, out-of-balance handling. |
| C5 | Budgets and account variance | help inventory | Report names only (`src/demo.ts:300`–`301`); body not covered | **Missing body.** | Budget entry, four-year scope, variance formulas, edition limits. |
| C6 | Report selector entry: left categories, right report list + descriptions | `rf2.png`, `rf3.png` | `ReportSelector`, `src/modules/gl.tsx:188`–`248` | **Partial.** Categories, report names, descriptions, Reports/Forms tabs and double-click display exist. Category icons missing; toolbar differs (see D1); extra bottom OK/Cancel; many Options/Columns/Fonts controls disabled. | Exact list length/scroll, category icon artwork, selection/double-click behaviour, keyboard. |
| C7 | Report viewer window: own menu and toolbar, centered company/report header, criteria line, sortable grid, drill-down | `rf5.png` | `ReportView`, `src/modules/gl.tsx:251`–`722` | **Partial.** Criteria line, grid, drill links, Print and CSV export exist. Own-window menu absent; header is a page heading, not a centered company/title block; E-mail/Excel/PDF/Setup/Hide/Save unavailable; CSV replaces Excel. | All output paths, column widths, page breaks, drill rules for each report, refresh. |
| C8 | Report options/filters and column layout are separate dialogs | `rf4.png` (columns); `REPORTING_INVENTORY.md` (filters) | `ReportView` Options dialog, `src/modules/gl.tsx:651`–`720` | **Gap.** Preview has one Options dialog with dates/reference/posted/sort/zero. No Columns/Fonts tabs, Show All/None, column breaks, ordering, Apply or separate Filters dialog. | Full filter set per report, save/restore customization, fonts, column persistence. |
| C9 | GL report bodies: General Ledger, General Journal, Trial Balance, Chart, Working Trial Balance, Transaction Detail, Budget, Variance, Cash Account Register | `rf3.png` list; `rf5.png` trial balance displayed | Report bodies in `src/modules/gl.tsx:302`–`550` (`chart`, `journal`, `ledger`, `trial`, plus other modules) | **Partial.** Chart, journal, ledger, trial have bodies. Working Trial Balance, Budget, Variance, Cash Account Register, Transaction Detail are description-only. | Every non-covered report's layout, options, totals and drill. |

## D. Reporting framework, forms and output

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| D1 | Selector toolbar order: Close, Delete, Group, Print, Display, Options, Columns, Fonts, Send To, Styles, Copy, Help | `rf2.png` | `src/modules/gl.tsx:199`–`216` | **Partial.** Close/Delete/Group/Display/Options/Columns/Fonts present in similar order. Print, Styles, Copy, Help missing; Send To was removed under card 241 (lists export CSV directly) and Find is added. | Which controls are enabled per selection; Send To submenu; styles/copy behavior. |
| D2 | Forms tab lists invoice, statement, check, letter and label forms and supports printing/email | `rf2.png` Forms tab; `FORMS_INVENTORY.md` | `ReportSelector`, `src/modules/gl.tsx:226`–`228` | **Missing.** Forms tab renders an "out of scope" placeholder. | Form list, filters, preview, batch print, numbering, duplicate handling, email. |
| D3 | Column formatting: Show/Title/Column Break/order, Fonts tab, Apply, Filters | `rf4.png` | Options dialog only (`src/modules/gl.tsx:651`–`720`) | **Missing.** No column designer or font control. | Column set per report, order persistence, column break rendering, font scope. |
| D4 | Output: Print, Save, E-mail, Excel, PDF, clipboard/copy, print-to-file | `rf5.png` toolbar; `REPORTING_INVENTORY.md`, `FORMS_INVENTORY.md` | Viewer toolbar `src/modules/gl.tsx:580`–`596`; CSV builders in `src/demo.ts` | **Partial.** Browser Print and per-report CSV export exist. Excel, PDF, clipboard, save layout and styles are missing; the E-mail button was removed under card 260. CSV is data export, not PDF/Excel fidelity. | Actual output fidelity, file naming, page setup, email delivery, clipboard content, permissions. |
| D5 | Report groups: add/remove reports, name, batch print | `rf1.png` menu; `REPORTING_INVENTORY.md` | Report group listing only (`src/demo.ts:348`–`351`); Group button disabled | **Missing.** | Group editor, membership, save, batch confirmation, omissions. |
| D6 | Drill-down from displayed report amounts to detail, then transaction | `REPORTING_INVENTORY.md`; `rf5.png` underlined drill cells | `DrillCell`, `src/modules/gl.tsx:575`–`595` | **Partial.** Account IDs, party IDs and references drill to related GL/list reports. No financial-statement amounts, no transaction window, limited presets. | Drill eligibility, permissions, back navigation, closed-year rules. |
| D7 | Saved customizations: Save As, copy layout across companies | `REPORTING_INVENTORY.md` | Save disabled (`src/modules/gl.tsx:583`) | **Missing.** | Naming, overwrite rules, storage scope, cross-company copy. |

## E. Customers, sales and receipts

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| E1 | Maintain Customers/Prospects: list + record, tabs for contacts, addresses, sales info, payment/credit, history; customer defaults | `AR_INVENTORY.md`; **no capture** | `CustomerWorkspace`/`MaintainTabs`, `src/modules/ar.tsx:105`–`210` | **Unverified.** Tabs follow help-topic contents, not a captured dialog. Source comments admit tab order and button placement are unverified. Fields are a small subset. | Exact tab names/order, field set, defaults inheritance, prospect conversion, delete/inactive, save/cancel placement. |
| E2 | New customer from list, find, open, print, export | `AR_INVENTORY.md`; no capture | `PartyList`/`PartyToolbar`, `src/modules/ar.tsx:53`–`104` | **Unverified.** New/Find/Print/CSV exist; balances are synthetic. | Reference list columns, button placement, search behavior, print/export existence. |
| E3 | Customer beginning balances and history | `AR_INVENTORY.md` | History tab is a placeholder (`src/modules/ar.tsx:203`) | **Missing.** | Entry fields, A/R account, invoice rows, reconciliation warnings, edit restrictions. |
| E4 | Product sales invoice: customer defaults, date/number/terms/ship-to/rep/PO, item lines, tax, save/print | `AR_INVENTORY.md`; **no form capture** | `SalesWorkspace` → Sales Invoices, `src/modules/sales.tsx:277`–`328`; header `src/modules/sales.tsx:84` | **Unverified.** Header and line concepts exist; tax is a flat amount; no Apply to Sales/Order, serials, freight, payment-at-sale, print. | Field order, templates, numbering, tax/discount calculation, partial fulfillment, save/print. |
| E5 | Quotes → sales orders → invoices conversion | `cw2.png` task map; `AR_INVENTORY.md` | Tabs in `src/modules/sales.tsx:160`–`167`; conversion handlers `src/modules/sales.tsx:128`–`155` | **Partial.** Conversions copy header/lines and mark status, with confirm dialogs. Peachtree windows are separate; preview uses one tab strip. Direct quote→invoice warns it normally routes through an order. | Exact conversion dialogs, partial conversion, backorders, status transitions, posting. |
| E6 | Receive Money: list unpaid invoices, Pay full or partial amount, reference required, overpayment as credit | `AR_INVENTORY.md` | `ReceiveMoneyPane`, `src/modules/sales.tsx:329`–`423` | **Partial.** Customer→open invoices→per-invoice amount + Pay button exists. No reference/check field, no unapplied overpayment credit; overpayment blocked. | Allocation order, discounts, reference requirement, deposit-ticket linkage, posting. |
| E7 | Apply to Invoices / split payment | `AR_INVENTORY.md` | Separate `Apply Receipts` tab, `src/modules/sales.tsx:424`–`494` | **Gap.** Split allocation exists but is a separate tab, not part of the Receive Money workflow/task map. | Reference window, row selection, apply order, partial/unapplied handling. |
| E8 | Credit memos, finance charges, statements, customer deposits | `cw2.png` tiles; `AR_INVENTORY.md`; `peachtree-customer-credit-memo.png` | `CreditMemoPane`, `src/modules/sales.tsx` | **Partial.** The captured Credit Memo form opens from Lists/Tasks and the Credits and Returns tile. Saving posts Cr A/R with income and tax debits; Apply to Invoice caps at the open balance, excess stays unapplied, and the customer ledger shows the credit. Freight, other applied receipts, refunds, terms/PO/return-authorization storage and print are deferred; a returned stock item does not move inventory. Statements route to the AR selector; deposits exist under Banking. | Application rules, refund accounting, void effects, tax changes, print. |
| E9 | Customer Ledgers report and drill from balances | `AR_INVENTORY.md`; `rf2.png` list | `LedgerView`, `src/modules/ar.tsx:213`–`244`; report body `src/modules/gl.tsx:467` | **Partial.** Ledger rows, running balance, Find, Print, CSV. Date-range options absent; opening balance/zero-balance filters absent. | Column set, date/zero options, balance arrows, drill to transaction. |

## F. Vendors, purchases and payments

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| F1 | Maintain Vendors: list + record, purchase info, custom fields, history | `AP_INVENTORY.md`; **no capture** | `VendorWorkspace`, `src/modules/ar.tsx:127` | **Unverified.** Tabs exist (General, Contacts, Addresses, Purchase Info, Custom Fields, History); custom fields/history are placeholders. | Tab order, field set, 1099 settings, defaults, delete/inactive. |
| F2 | Purchase order entry, number/date/terms/lines, job details; print assigns number | `AP_INVENTORY.md`; no capture | Purchase Orders tab, `src/modules/purchases.tsx:54`–`99` | **Unverified.** Vendor/date/lines and convert-to-bill exist; no terms/job/print. | Field set, numbering-on-print, save/post, open/closed status. |
| F3 | Receive against PO: select open PO, enter received qty, allow under/over, Waiting on Bill | `AP_INVENTORY.md`; no capture | Separate Receive Goods tab, `src/modules/purchases.tsx:100`–`171` | **Partial.** Receipt rows against POs exist. It is a separate tab, not the PO's Apply to Purchase Order path; no Waiting on Bill distinction. | Matching, partial/over receipt accounting, cost, reversal. |
| F4 | Purchase/bill without PO: vendor, invoice no, terms, A/P account, lines | `AP_INVENTORY.md`; no capture | Vendor Bills tab, `src/modules/purchases.tsx:172`–`220` | **Unverified.** Vendor/invoice/lines/amount exist; A/P account and terms missing. | Field set, cash-basis display, tax, batch posting, corrections. |
| F5 | Pay invoices: list unpaid, full/partial, manual vs printed check, discounts, overpayment credit | `AP_INVENTORY.md` | Pay Bills tab, `src/modules/purchases.tsx:221`–`272`; Apply Payment tab `src/modules/purchases.tsx:273`+ | **Partial.** Payment/apply exists. Manual vs printed check, discount accounts, unapplied credit and Select for Payment criteria are absent. | Allocation, posting, concurrency, payment failures, check numbering. |
| F6 | Write expense checks with split distributions | `AP_INVENTORY.md` | Banking → Write Checks, `src/modules/banking.tsx:172`–`222` | **Partial / relocated.** Check form exists under Banking, not Vendors & Purchases; single expense account, no distribution split. | Placement, split validation, account constraints, posting/void. |
| F7 | Vendor credit memo, prepayment, Apply to Expenses | `AP_INVENTORY.md`; `peachtree-vendor-credit-memo.png` | `VendorCreditPane`, `src/modules/purchases.tsx` | **Partial.** The captured Vendor Credit Memo form opens from Lists/Tasks. Saving debits A/P and credits the chart's expense account; Apply to Invoice caps at the open bill balance, excess stays unapplied, and the vendor ledger shows the credit. Prepayment, Apply to Expenses, refunds and print are missing; a returned stock item does not move inventory and the per-line GL field is display-only. | Application rules, per-line GL accounts, refund accounting, void effects, print. |
| F8 | Void disbursement check: negative copy, both marked cleared, invoice reopening | `AP_INVENTORY.md` | Bank register void toggles status only, `src/modules/banking.tsx:64`–`98` | **Partial.** Void flag exists; no negative copy, no cleared pairing, no invoice reopening. | Period restrictions, already-cleared checks, audit. |
| F9 | 1099 vendor setup and forms | `AP_INVENTORY.md`, `FORMS_INVENTORY.md` | Not implemented (vendor copy says 1099 not in scope) | **Missing.** | Type/box setup, limits, year close, form print. |

## G. Inventory and items

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| G1 | Maintain Inventory Item: list left, record tabs (General, Beginning Balances, Serials, History), class rules, inactive warning | `ITEMS_INVENTORY.md`; **no capture** | `ItemWorkspace`/`ItemMaintain`, `src/modules/inventory.tsx:18`–`70`, `218`–`316` | **Unverified.** List/detail and four tabs exist; tab order explicitly unverified in source. No costing method or G/L accounts. | Exact tab order/fields, mandatory fields, class-specific fields, validation, save placement. |
| G2 | Item classes, defaults, price levels, duplicate checks | `ITEMS_INVENTORY.md`; `p-279`–`p-284` | Inventory Item Defaults, `src/modules/defaults.tsx`; class select in item form | **Partial (card 249).** All six captured defaults tabs exist and save with the company; new items take the default class plus its sales/inventory/COGS/costing values. The duplicate-value and out-of-stock warnings are stored but not yet enforced by the entry forms. | Enforcement points, price-level calculation editor, class behavior per edition. |
| G3 | Beginning balances: any two of quantity/unit cost/total cost, Calculate third | `ITEMS_INVENTORY.md` | Beginning Balances tab, `src/modules/inventory.tsx:275`–`289` | **Structure matches.** Three fields + Calculate exist; values are not saved or posted. | Posting date, rounding, cost layers, G/L reconciliation, serials requirement. |
| G4 | Inventory adjustment: item, qty +/−, reference, reason, job, serials; updates COGS/inventory | `ITEMS_INVENTORY.md` | Adjustments tab, `src/modules/inventory.tsx:71`–`121` | **Partial.** Core fields exist; no job, serial selection or posting; negative cost fallback not modeled. | Account direction/amounts, zero/negative stock, backdating, reversal. |
| G5 | Build/unbuild assembly from components; serialized assembly; cost handling | `ITEMS_INVENTORY.md` | Build Assemblies tab, `src/modules/inventory.tsx:122`–`174` | **Partial.** Build records quantity only; no unbuild, component availability, cost or serials. | Valuation/accounts, component revisions, nesting, fractional qty, reversal. |
| G6 | Serial number list for serialized stock, Specific Unit costing | `ITEMS_INVENTORY.md` | Serial Numbers tab, `src/modules/inventory.tsx:175`–`217` | **Partial.** Manual serial list; no transaction linkage, warranty or costing. | Required serial capture on purchase/sale, duplicate rules, cost assignment. |
| G7 | Item reports: valuation, stock status, profitability, physical count, adjustment journals | `ITEMS_INVENTORY.md`; `rf2.png` category only | Inventory reports 3 covered (`src/demo.ts:320`–`325`) | **Partial.** Valuation/item list/stock status bodies exist. Profitability, physical count, adjustment journals missing. | Report options, valuation formula, historical periods, zero/negative stock. |

## H. Payroll

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| H1 | Maintain Employees: list + record, General/Pay/Taxes/Direct Deposit/Leave/Custom Fields | `PAYROLL_INVENTORY.md`; **no capture** | `EmployeeWorkspace`/`EmployeeMaintain`, `src/modules/payroll.tsx:17`–`179` | **Partial (cards 245, 246).** List/detail and six tabs exist; Additional Info stores the Singapore date of birth, citizenship, race, religion, PR full-CPF opt-in and SHG override that drive statutory pay. Taxes/direct deposit/leave remain stubs. A sales rep is an employee record (Employee/Sales Rep/Both radio plus Commission %), matching the one combined Maintain Employees & Sales Reps window; there is no separate rep list, and Maintain ▸ Employees/Sales Reps ▸ Sales Reps… opens the same window filtered to Sales Rep/Both. | Tab names/order, field set, validation, sensitive data, defaults. |
| H2 | Payroll setup: pay types, tax formulas, defaults | `PAYROLL_INVENTORY.md`; `p-285` gate | Payroll Setup Wizard `src/modules/payroll-setup.tsx`; Employee Defaults `src/modules/defaults.tsx`; Payroll Tax Table `src/modules/payroll.tsx` | **Partial (cards 246, 249).** The captured wizard and the Employee Defaults pay-method/frequency defaults exist and save with the company. The company payroll tax table is editable, persists with the company and starts empty for a new company; the sample carries CPF, SDL and SHG rows. CPF uses the published 2024–2026 effective-dated bands and SHG the published fund bands; SDL and percent rows use the editable rate and limits. Pay-type GL links and uncaptured Employee Defaults tabs are still missing. | Pay-type naming/GL accounts, statutory filing tables beyond CPF/SHG/SDL, edition entitlements, uncaptured Employee Defaults tabs. |
| H3 | Beginning balances: YTD earnings/withholding, up to 52 dates | `PAYROLL_INVENTORY.md` | Not implemented | **Missing.** | Fields, date limits, GL effects, reconciliation. |
| H4 | Pay Employees: employee defaults, check date, cash account, pay-period end, earnings/deductions, pre-check register, print | `PAYROLL_INVENTORY.md`; no capture | `PayEntry`, `src/modules/payroll.tsx` | **Partial (card 246).** Header fields, earnings, deductions and calculated taxes, preview and record exist. A pay run posts gross, employee/employer taxes and net through the payroll posting path, balanced to the cent; the check register keeps the same gross/net/deductions rows. No pre-check register, print, group selection, additional wages or annual wage ceilings. | Field order, group selection, print/duplicate-number behavior, approvals, additional wages and YTD limits. |
| H5 | Manual paycheck: enter check number, matching distribution | `PAYROLL_INVENTORY.md` | Manual number field in PayEntry | **Partial.** Manual number accepted and duplicate refused (reference marks Duplicate); no distribution comparison. | Duplicate marking vs refusal, correction rules, posting mode. |
| H6 | Void paycheck: negative copy with V suffix, both cleared, original/counterpart deletions | `PAYROLL_INVENTORY.md` | Check Register void toggle, `src/modules/payroll.tsx:180`–`216` | **Partial.** Void flag and totals exclusion; no negative copy or delete pairing. | Payroll/GL period effects, audit, direct deposit, permissions. |
| H7 | Time-ticket payroll hours, direct deposit and sync | `PAYROLL_INVENTORY.md` | Not implemented | **Missing.** | All. |
| H8 | Payroll reports: register, journal, check register, exception, tax, liability, time sheet | `PAYROLL_INVENTORY.md`; `rf2.png` category | 4 report bodies (`src/demo.ts:285`–`293`) | **Partial.** Employee list, payroll journal, earnings, tax liability. Exception/register/time sheet/quarterly missing. | Options, columns, voids, formulas, period scope. |
| H9 | Payroll year close and tax forms | `PAYROLL_INVENTORY.md`, `FORMS_INVENTORY.md` | Not implemented | **Missing.** | Two-year rule, form availability, timing, corrections. |

## I. Jobs and time/expense

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| I1 | Maintain Jobs: ID/info, optional phases, estimates, job ledger | `JOBS_INVENTORY.md`; **no capture** | `JobWorkspace`/`JobMaintain`, `src/modules/jobs.tsx:18`–`152`+ | **Unverified.** Job list and detail tabs (General, Phases, Time & Expense, Cost Summary) exist. | Reference window, tab order/names, required fields, phase enablement, beginning balances. |
| I2 | Phases and cost codes: define codes within phases, constraints | `JOBS_INVENTORY.md` | Phases tab, `src/modules/jobs.tsx:58`–`94` | **Partial.** Phase/cost-code rows and estimate exist; no code-per-phase constraints or revisions. | Relationship rules, code reuse, validation, edition availability. |
| I3 | Job beginning balances and estimate revisions | `JOBS_INVENTORY.md` | Not implemented; estimate is a single field | **Missing.** | Entry screen, date rules, G/L effects, revision history. |
| I4 | Daily/weekly time tickets: employee or vendor, customer/job/admin, activity, duration, billing status | `JOBS_INVENTORY.md` | Tickets tab, `src/modules/jobs.tsx:95`–`133` | **Partial.** Date/employee/job/hours/description. No vendor, activity, start/end timer, billing status, weekly sheet. | Rate precedence, rounding, statuses, payroll linkage. |
| I5 | Expense tickets: charge item, qty, price, reimbursable | `JOBS_INVENTORY.md` | Not implemented | **Missing.** | All. |
| I6 | Apply time/expense tickets to sales invoices | `JOBS_INVENTORY.md` | Not implemented | **Missing.** | Eligibility, consolidation, write-up/down, tax, status transitions. |
| I7 | Job reports: ledger, profitability, costs by type, ticket registers, aged tickets | `JOBS_INVENTORY.md` | Job Cost Report only (`src/demo.ts:327`–`330`) | **Missing bodies.** | Every report's options, inclusion rules and totals. |

## J. Banking and reconciliation

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| J1 | Account Register: date/ref/description/payment/deposit/balance/cleared, void | `BANKING_INVENTORY.md`; no capture | `BankRegister`, `src/modules/banking.tsx:64`–`98` | **Unverified.** Register grid, running balance, clear checkbox, void flag, CSV. | Reference columns, opening balance, cleared/void rules, date filters, print. |
| J2 | Select for Deposit: receipts without deposit IDs, date, suggested ticket ID, save/print, existing tickets | `BANKING_INVENTORY.md`; no capture | `DepositList`, `src/modules/banking.tsx:99`–`171` | **Partial.** Ticket fields, receipt selection, total, saved tickets exist; Print disabled except CSV; no edit existing. | ID generation, posting, access rights, reprint, edit after clearing. |
| J3 | Write Checks: vendor/payee, check no, cash/expense accounts, split, print | `BANKING_INVENTORY.md`; no capture | `WriteChecks`, `src/modules/banking.tsx:172`–`222` | **Partial.** Core fields and register add; one expense account; print disabled; no split. | Account constraints, numbering, printing, posting/void. |
| J4 | Reconcile: account, statement date, show filter, clear/unclear, range, interest/charges, balances/difference, check difference | `p-24-account-reconciliation.png` | `ReconcilePane`, `src/modules/banking.tsx` | **Partial.** Captured layout is reproduced (toolbar order, account/show/statement row, cleared summary, six columns, key row, interest and charge groups, totals block). Print/Row/Banking/Import/Detail/Reports/Help, Beginning Transactions and the lookups are disabled; the screen opens on synthetic data rather than the captured zero state; Autocleared and New Bank Record are advertised but never produced; no reconciliation record is stored. | Enable or honestly disable the remaining toolbar actions; decide whether those legend states belong in a preview. |
| J5 | Import bank statement (OFX/QFX/Money), autoclear, corrected statement replacement | `BANKING_INVENTORY.md` | Not implemented | **Missing.** | File support, match keys, duplicates, credentials, replacement. |
| J6 | Reconciliation reports: last/current reconciliation, outline, register, deposits in transit, outstanding checks | `BANKING_INVENTORY.md` | One report listed, body not covered (`src/demo.ts:332`–`334`) | **Missing body.** | Each report's layout, period scope, totals. |

## K. Company, security and period administration

| # | Peachtree workflow | Reference evidence | Fig Tree preview location | Known match / gap | Unverified details |
|---|---|---|---|---|---|
| K1 | Maintain Company Information: name/address/contact, accounting and posting method, fiscal year | `ADMIN_INVENTORY.md`; no capture | `CompanyGeneral`, `src/modules/company.tsx:112`–`161` | **Unverified.** Name, address, contact and employer/identifier fields editable and saved with the company; posting and accounting method and fiscal year read-only. Field count is reduced. | Layout, identifiers, directory, method-change rules, save placement. |
| K2 | Change Accounting Period: list periods, status, set current, open/close, prerequisites | `ADMIN_INVENTORY.md`; no capture | `CompanyPeriods`, `src/modules/company.tsx:162`–`213` | **Partial.** Period grid, status badges, open/close, current selection. Prerequisite checks (network users exit, batches posted, backup) are text only. | Reference columns/order, lock rules, failed checks, two-open-year behavior. |
| K3 | Set Up Security: users, roles, multiple roles, access levels, passwords, audit trail | `ADMIN_INVENTORY.md`; no capture | `CompanyUsers`, `src/modules/company.tsx`; Settings `InvitationsCard`, `src/main.tsx` | **Partial (card 253).** A signed-in company lists its real memberships and uses the server's admin/member roles; admins can invite and revoke by email. The sample company keeps a clearly labelled sample users table. No member-list endpoint, role change, password/audit screen or license enforcement. | Member listing and role changes if requested, permission conflicts, audit report. |
| K4 | Back up company data (`.ptb`, optional forms/archives/attachments) | `BACKUP_COMPATIBILITY.md`; no capture | `BackupPane`, `src/modules/company.tsx:259`–`300` | **Partial.** Download labelled JSON, not `.ptb`; no forms/archives/attachments; no scheduled backup. | Backup options, consistency, permissions, encryption, scheduler. |
| K5 | Restore company data (wizard, existing/new, options, confirmation, overwrite) | `rs1.png`–`rs8.png` | `BackupPane`, `src/modules/company.tsx:301`–`350` | **Partial.** Existing-company JSON only; new company and forms/web transactions disabled; warnings present. | Real restore, overwrite scope, failures, rollback, version checks. |
| K6 | Year-End Wizard: introduction, backup, reports, close, new open years, finish | `ADMIN_INVENTORY.md`; no capture | `YearEndStub`, `src/modules/company.tsx:352`–`364` | **Partial (visual only).** Six-step stepper with Next/Back; Finish disabled. No capture of the reference wizard. | Step order/labels, prompts, calculations, reopen, payroll interaction. |
| K7 | Purge Wizard: backup, old transactions, inactive records, reconciliation, summary/log | `ADMIN_INVENTORY.md`; no capture | `PurgeStub`, `src/modules/company.tsx:365`+ | **Partial (visual only).** Eleven-step stepper; all destructive controls disabled. | Criteria, eligibility, log, retention, failure recovery. |
| K8 | Import/export: File → Select Import/Export, area/template, field mapping, filters, headings, overwrite/append, duplicate warnings | `INTEGRATIONS_INVENTORY.md`, `CSV_EXPORT_INVESTIGATION.md`; no capture | Per-screen "Export CSV" buttons only | **Missing.** No import, no template/field mapping, no export from File, no append/overwrite dialog. | All import/export workflows, atomicity, encoding, duplicate handling, migration limits. |

## L. Local-only and out-of-reference surfaces

| Surface | Location | Relationship to Peachtree workflow parity |
|---|---|---|
| Sign-in / session screen | `src/SignIn.tsx`, `src/main.tsx:313`; `AUTH_DESIGN.md` | Fig Tree product feature. No Peachtree equivalent; cannot be parity-tested against Peachtree. Preview sign-in does not protect workspace/inspector. |
| Local Backup Inspector | `src/main.tsx:301`–`306`; `Inspector.tsx` | Project feature for ZIP/DAT inspection. Not a Peachtree workflow; do not count as restore/import parity. |
| Settings page | `src/main.tsx:315`–`319` | Fig Tree-only. |
| "Explore a sample company" | `src/ui/common.tsx:36` | Corresponds to `c1.png` *Explore a sample company* label only; reference sample-company flow uncaptured. |
| Preview banners/notes ("preview only", "session only") | Many screens | Not in reference; intentional disclaimers, but they change density and placement when comparing look/feel. |

## M. Cross-cutting workflow gaps

These are flow/continuity gaps, not calculation claims:

1. **Module banner is not shell-wide.** `cw2.png` shows the banner in the work
   area. Preview renders it only in `ModuleHome` and `CompanyWorkspace`;
   Customers, Vendors, Sales, Items, Payroll, Jobs, Banking, Chart, Journal and
   report screens lose it.
2. **Task-map geometry is lost.** All module tiles default to row 0
   (`src/ui/common.tsx:87`), so the reference's connected multi-row flow is
   replaced by one wrapped row.
3. **Peachtree task windows become tabs.** Sales, purchases, inventory,
   payroll, banking, jobs and company use internal tab strips. `cw2` shows
   tiles opening task windows; tabs are a different navigation model.
4. **Extra navigation.** The General Ledger nav item and the quick-task toolbar
   have no counterpart in `cw2`. They may be deliberate improvements, but they
   are placement deviations, not parity.
5. **Menu depth.** `rf1.png` shows nested module submenus and extra items; the
   preview flattens Reports & Forms and omits Daily Register/Report Styles/
   Crystal/Internal Accounting Review; Forms and Report Groups are present.
6. **Preview state is isolated.** Sales/purchase/inventory/payroll/job edits
   live in component state and do not feed report bodies. Reports use seed
   constants. Company setup is also isolated: `src/main.tsx:285` renders
   `CompanyWorkspace` without a shared session, so its company/period/user edits
   do not reach the shell banner, users report, or other screens.
7. **Simulated actions are labelled, not hidden.** Post, print, save layout,
   PDF, Excel, e-mail, batch print and restore are disabled or browser
   substitutes. Disabled controls still occupy reference positions in some
   places and are absent in others, which changes both look and flow.
8. **No comparative session artifacts.** There are no paired screenshots,
   recordings, control inventories or keyboard traces for any workflow.

## N. Reference gaps — what must be captured or observed next

Priority order; each item blocks a parity judgement, not just a detail.

1. **Business Status default page** — full screen, cards/tasks, links, empty
   state, role differences.
2. **Task maps for the six missing modules** — Vendors & Purchases, Inventory &
   Services, Employees & Payroll, Banking, Company, plus the General Ledger
   entry point. Capture each tab and the whole tile flow at readable resolution.
3. **Maintain windows** — Customers/Prospects, Vendors, Inventory Item,
   Employees, Jobs: every tab, field label, required marker, button row,
   disabled state, save/cancel confirmation, validation error.
4. **Transaction forms** — quote, sales order, invoice, receive money/apply,
   credit memo, finance charge; purchase order, receive goods, bill, pay bills,
   write checks, vendor credit, prepayment.
5. **Banking windows** — Account Register, Select for Deposit, Write Checks,
   Account Reconciliation, imported statement, clear-range dialog, difference
   state, save confirmation.
6. **Payroll windows** — employee tabs, pay entry, pre-check register, check
   print, manual check, void, register, setup/tax formulas, year close.
7. **Company/admin windows** — Company Information, Change Accounting Period,
   Set Up Security/roles, Back Up, Restore steps (already partly captured),
   Year-End and Purge wizards.
8. **Reports** — every category list, Forms tab, column/filter dialogs for a
   non-GL report, a financial statement, drill sequence and back path, output
   menu states (Print/Send To/Styles/Copy/E-mail/Excel/PDF).
9. **Menus** — full File, Edit, Lists, Maintain, Tasks, Analysis, Options,
   Services, Window, Help contents at startup and with a company open.
10. **State and policy evidence** — disabled menu items, keyboard accelerators,
    tab order, modal vs modeless windows, multi-company/window behaviour,
    permission-denied messages, period locks, confirmation/undo dialogs.

Every capture must use a synthetic company and public-safe fixture. Do not
capture private company names, balances or transaction values for this repo.

## O. Comparative check protocol (not yet performed)

A workflow may be called parity only after all of the following are recorded
for the same synthetic fixture:

1. Same starting state (company, period, user role, open windows).
2. Entry path from the reference shell and from the preview shell.
3. Screen capture of both at comparable size, with labels, control order,
   alignment and enabled/disabled states compared.
4. Every field, default, required/optional marker and tab order.
5. One happy path, one validation failure, one cancel/escape path and one
   save/close path; note modal behaviour and focus.
6. Navigation out and back; whether state persists; whether the task map,
   banner and tabs remain consistent.
7. Keyboard-only traversal and accelerator keys.
8. A written difference list. Calculation outcomes are recorded separately and
   are not used to excuse placement/flow differences.

Until then, use "structure matches, behaviour unverified" — never "parity
complete".

## P. Uncovered areas

Not audited or not auditable from current evidence: live preview behaviour;
live guest behaviour; every uncaptured screen listed in section N; imports and
exports; forms design, batch printing and output fidelity; security
enforcement, audit trail and role conflicts; multi-company and multi-window
workflows; keyboard/accessibility; period locks and posting modes; concurrency;
error recovery; edition-specific feature availability; print/PDF/Excel/e-mail
output; and all calculation/outcome comparisons, which are outside this
document's definition but still required for the product overall.

## Change log

- Rewrote this document as an evidence-backed screen/workflow audit. Retained
  the prior scope statement: workflow parity is look/feel/placement/navigation,
  not calculation parity; no comprehensive comparative testing has been done;
  screen presence is not parity. No code or other files changed.

## Update: synthetic-clone captures (2026-12-06)

A second capture pass ran against the offline disposable clone with a synthetic
company only, so the earlier warning about private company values does not apply
to the new set. See [CAPTURE_MATRIX.md](CAPTURE_MATRIX.md) for the capture →
implementation mapping.

Aligned against new captures: startup card and startup menu set, Customers &
Sales module home, Customer List and Maintain Customers (tab order and per-tab
groups), Vendor List and Maintain Vendors, Maintain Inventory Items, Company
module home, General Journal List, Employees & Payroll module home.

Still inferred from help text, therefore **unverified**: Vendors & Purchases,
Inventory & Services and Banking module homes; all sales and purchase entry
windows; time-ticket and job-cost windows; banking register, deposit, write
checks and reconciliation windows; employee maintain and pay entry; Chart of
Accounts list and account dialog; company setup dialogs; report output per group.

Also still missing across the app: uniform window chrome on every list/form,
Forms catalog, report columns/fonts dialog, saved layouts, real Excel/PDF/print,
forms and batch print, locks, permissions, audit history and purge semantics.
