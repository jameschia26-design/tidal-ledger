# Capture → implementation matrix (workflow parity)

Parity here means **workflow parity**: the same screens, the same placement of
functions, the same navigation and the same flow, compared screen by screen
against the reference Peachtree installation. It is not calculation or outcome
parity, and nothing here claims accounting correctness.

Evidence source: an offline disposable Windows clone running Peachtree with a
synthetic company, plus an older capture set taken from a Peachtree Complete
installation of a real company. Captures live outside the repository:

- `~/projects/peachtree-vm/captures/p-01…p-25*.png` — synthetic Quantum fixture.
- `~/projects/peachtree-vm/*.png` at the root — the older set (`c1`, `c2`, `cw2`,
  `f3`, `f4`, `rf1…rf5`).

**Provenance warning.** `cw2`, `rf1`, `rf3` and `rf4` show a real company name and
must never be published, committed or linked from the public repository. Only the
`p-*` synthetic set is safe to describe in public.

Status words used below: **Aligned** = the captured layout, order and control
states are reproduced. **Partial** = the layout exists but captured controls are
disabled, missing or inert, and the gap is named. **Not implemented** = the
behaviour the capture shows does not exist.

## Deliberate removals

The rows below record what the reference shows. The current build deliberately
diverges where a captured item was an online service or an inert stub, by owner
decision on the kanban board (cards 218-241, 260, 262). Removed items are named
here so the evidence above stays honest; absence is asserted in
`tests/test_workflow_parity.py`.

- Services menu: Check for Updates, My Fig Tree Account, Credit Card Processing,
  Bill Pay, Remote Access, Web Site Creation & Storefront, Obsolescence
  Information, Fig Tree Web Transaction Center, PeachSync Wizard and Fig Tree
  Resource Center are gone, along with the sidebar Resource Center button
  (cards 218, 220-228).
- Options menu: Change System Date and Define Internet Connection are gone
  (cards 219, 234).
- File menu: Open a Company as of Date is gone (card 233).
- Tasks menu: the Shipments submenu (Shipments, Track A Package, UPS.com,
  Shipping Registration Wizard) and both electronic-payment entries are gone;
  Select for Payment is now a direct entry (cards 229, 230).
- Reports & Forms: Crystal Report Designer is gone (card 231).
- Window menu: Cascade, Tile Horizontally, Tile Vertically and the open-window
  entry are gone, so the menu itself is gone (card 232).
- Stubs removed from shared windows: Browse…, Company Information launchers and
  Directory field, Payroll Register Now, Budgets Calc, calendar and lookup
  placement buttons, Outlook/e-mail/Send To targets, disabled E-mail buttons,
  and the Attachments, Events, Activity log, Letters, Note, Layout and Recur
  buttons (cards 235-241, 260, 262).
- Follow-up pass on the same cards: calendar ▦ stubs in the deposit ticket,
  reconciliation, interest and service-charge rows, Finance Charge and Void
  Check dialogs and PO filter; the inventory Item ID lookup glyph; the Budgets
  File > Add Attachments item; the Tasks > Write Letters submenu; and both list
  Send To menus, which are now direct Export CSV buttons (cards 239-241, 262).

## Captured reference screens

| Capture | Screen | Implementation | Status |
| --- | --- | --- | --- |
| `p-01-customers-list.png` | Customer List window | `src/modules/ar.tsx` `CustomerWorkspace` | Partial: toolbar, search row, task panel, columns and count match; Settings is disabled with a reason (no settings store), while Refresh and Search work. Send To and Outlook were removed under card 241 |
| `p-02-employees-payroll-home.png` | Employees & Payroll home | `src/modules/payroll.tsx` | Partial: tile rows including the indented pay chain, the Employees grid with its Home Phone column, the 1099 Vendors panel, Recently Used Employee Reports and the vendor solutions panel match; Payroll Setup now opens the company tax table (card 246), while the Users/1099s/Time and Expense Tickets/Reports/Forms tiles stay disabled with a reason instead of opening an unrelated pane |
| `p-03…p-08` | Maintain Customers tabs | `src/modules/ar.tsx` `MaintainTabs` | Aligned: tab order General/Contacts/Addresses/History/Sales Info/Payment & Credit and per-tab field groups |
| `p-09-vendor-list.png` | Vendor List window | `src/modules/ar.tsx` `VendorWorkspace` | Partial: window chrome and vendor columns match; Settings is disabled with a reason and Refresh works. Send To and Outlook were removed under card 241 |
| `p-10…p-13` | Maintain Vendors tabs | `src/modules/ar.tsx` `MaintainTabs` | Aligned: General/Addresses/History/Purchase Info |
| `p-14-maintain-item.png` | Maintain Inventory Items | `src/modules/inventory.tsx` | Partial: toolbar, header, tab strip and General groups match, and Change ID renames the item in place for the session; Subject to Commission is saved with the item for the session, while cost methods, G/L accounts and beginning balances stay placement-only; the Attach stub was removed under card 262 |
| `p-15-company-home.png` | Company module home | `src/modules/company.tsx` | Aligned: task tiles, data-maintenance list, side panels, revenue panel, company information |
| `p-16-general-journal-list.png` | General Journal List | `src/modules/gl.tsx` | Partial: chrome, toolbar, date range, search row, columns and task/report panel match; Close is disabled because nothing supplies a close target and Settings is disabled with a reason |
| `p-17-chart-of-accounts.png` | Account List | `src/modules/gl.tsx` `ChartList` | Partial: toolbar, search row, columns, task/report panel and count match; Close and the titlebar buttons are disabled without a close target, Settings is disabled with a reason, Refresh works and a direct Export CSV button replaces the removed Send To menu (card 241) |
| `p-18-tasks-menu.png` | Tasks menu | `src/main.tsx` menus | Partial: entry labels, order and separator rules match and each entry opens its own window; submenu contents were unverified from the capture because it shows collapsed parents, and the ones modelled follow the sibling captures |
| `p-19-general-journal-entry.png` | General Journal Entry | `src/modules/gl.tsx` `JournalScreen` | Partial: window title, toolbar order, header, grid and Totals/Out of Balance footer match; Row opens insert and delete-last-row actions; Delete, Reports and Help stay disabled and the Reverse Transaction box is shown but inert; the Recur stub was removed under card 262 |
| `p-20-maintain-menu.png` | Maintain menu | `src/main.tsx` menus | Partial: entries and order match with the Employees/Sales Reps, Payroll, Job Costs, Default Information and Users submenus; every Default Information child now opens its window (card 249), and Payroll Tax Tables opens the company tax table (card 246) |
| `p-21-sales-requires-ar-account.png` | Sales/Invoicing gate | not implemented | Reference blocks invoicing when the chart has no Accounts Receivable account and offers to create one. The preview does not block; deliberate difference |
| `p-22-maintain-chart-of-accounts.png` | Maintain Chart of Accounts | `src/modules/gl.tsx` `MaintainChart` | Partial: toolbar order matches the capture (Delete before the greyed Change ID), account ID combo with record arrows, description, account type, the Inactive flag and the Period History grid match and save for the session; Account Beginning Balances now lists each account's imported opening figure (or says none were imported); Change ID and the titlebar buttons stay disabled because no backing store exists |
| `p-23-account-types.png` | Account Type list | `src/modules/gl.tsx` `MaintainChart` | Partial: the dropdown offers the Peachtree type set, but the capture shows only the Accounts Payable entry, so the remaining labels are inferred rather than verified |
| `p-24-account-reconciliation.png` | Account Reconciliation | `src/modules/banking.tsx` `ReconcilePane` | Partial: title, toolbar order, account/show/statement rows, cleared summary, six grid columns, key row, interest and service-charge groups and the totals block match. Print, Row, Banking, Import, Detail, Reports, Help and Beginning Transactions are disabled, the account, interest and service-charge lookups and the statement-date calendar stub were removed under cards 240 and 239, the menu row is inert text, the screen opens on synthetic data instead of the captured zero state, and the legend advertises Autocleared and New Bank Record although no path produces them |
| `p-27-tasks-menu-clean.png` | Tasks menu | `src/main.tsx` menus | Aligned: entry labels, order and separator rules match the clean capture |
| `p-28-tasks-shipments-submenu.png` | Tasks → Shipments submenu | `src/main.tsx` menus | Removed (card 230): the Shipments submenu and its four captured entries are gone from this build, so the capture is reference-only |
| `p-29-service-obsolescence-nag.png` | Sales/Invoicing blocked | not applicable | Evidence: this build refuses service-dependent windows with "This service is no longer available with this version of Peachtree… upgrade". Sales/Invoicing and other service-backed windows cannot be captured here, and upgrading the legacy install is out of bounds |
| `p-30-receipts-select-cash-account.png` | Receipts cash-account prompt | not implemented | Evidence: Receipts, Write Checks and the other cash forms raise "Select a Cash Account" and the dialog offers no account even though the synthetic chart has a Cash account, so those windows cannot be reached |
| `p-32-tasks-bills-submenu.png` | Tasks → Bills submenu | `src/main.tsx` menus | Aligned: Enter Bills and Pay Bills appear in the captured order and open the vendor-bill list and the payment list |
| `p-33-purchases-receive-inventory.png` | Purchases/Receive Inventory | `src/modules/purchases.tsx` `ReceiveGoodsList` | Partial: window chrome, toolbar order, Vendor ID block, remit-to/ship-to boxes, date/invoice row, customer SO/invoice/terms/ship-via/A-P row, both apply banners, seven grid columns and the totals block match; Close, New, List, Save and Row work; Delete, Serial No, Journal, Reports and Help are disabled with reasons. Recur, Note, Layout, Event, Attach, both lookups and the titlebar buttons were removed under cards 240 and 262 |
| `p-66-payroll-wizard-options.png` | Payroll Setup Wizard — payroll options | `src/modules/payroll-setup.tsx` | Partial: the Full Service / Do It Yourself choice, both benefit lists and the external order links are reproduced; nothing is stored or filed |
| `p-67-payroll-wizard-inhouse-options.png` | Payroll Setup Wizard — in-house choice | `src/modules/payroll-setup.tsx` | Partial: Tax Update Service versus Do It Yourself, with the already-ordered checkbox; the Register Now button was removed under card 237 |
| `p-68-payroll-wizard-other-options.png` | Payroll Setup Wizard — direct deposit and e-filing | `src/modules/payroll-setup.tsx` | Partial: both paragraphs and their order links are reproduced, inert |
| `p-69-payroll-wizard-company-info.png` | Payroll Setup Wizard — company information | `src/modules/payroll-setup.tsx` | Partial: employer IDs, required state, unemployment id and rate, meals-and-tips question and the required-field note; values stay in session state |
| `p-70-payroll-wizard-state-required.png` | Payroll Setup Wizard — state required | `src/modules/payroll-setup.tsx` | Aligned: advancing without a state raises the captured sentence and stays on the page |
| `p-72-maintain-budgets.png` | Maintain Budgets window | `src/modules/budgets.tsx` | Partial: toolbar order, File menu, budget name/description rows, account filters, fiscal year and the thirteen-column grid with month cells match; the synthetic chart has no income-statement accounts so the grid shows ruled blanks, and nothing is stored |
| `p-73-budgets-file-menu.png` | Maintain Budgets File menu | `src/modules/budgets.tsx` | Partial: New, Open Note, Save, Save As, Import, Export to Excel, Print, Delete Budget, Close in that order; only New and Close act, and the Add Attachments item was removed under card 262 |
| `p-74-sales-tax-wizard.png` | Set Up Sales Taxes wizard | `src/modules/sales-taxes.tsx` | Aligned: heading, both paragraphs, the five choices and the footer order match; Next opens the captured new-tax page instead of explaining that setup is absent |
| `p-314-set-up-sales-taxes-choice.png` | Set Up Sales Taxes choices | `src/modules/sales-taxes.tsx` | Aligned: the five choices, their order and the Cancel/Back/Next footer match |
| `p-315-set-up-sales-tax-rate.png` | Set Up New Sales Tax — total rate and agency count | `src/modules/sales-taxes.tsx` | Partial: the intro sentence, total-rate field, agency-count choice, required-field marker and footer match; sales tax name, ID and the Tax freight flag are added because the captured view-all table carries them |
| `p-316-sales-tax-cancel-prompt.png` | Cancel Sales Taxes wizard prompt | `src/modules/sales-taxes.tsx` | Aligned: "Are you sure you want to cancel the Sales Taxes wizard?" with Yes/No |
| `peachtree-view-all-sales-taxes.png` (card 244 evidence, not checked in) | View All Sales Taxes | `src/modules/sales-taxes.tsx` | Aligned: the master Sales Taxes table (Sales Tax Name, Sales Tax ID, Rate, Tax Freight) above the selected tax's Sales Tax Agencies table (Sales Tax Agency Name, Sales Tax Agency ID, Rate, Vendor, Account), with the captured intro and Cancel/Back/Finish footer. New/Edit/Delete controls sit below the captured tables |
| `p-75-maintain-fixed-assets-disabled.png` | Maintain ▸ Fixed Assets greyed | `src/main.tsx` menus, `src/modules/fixed-assets.tsx` | Deliberate difference (card 247): the reference greys the entry out; this build opens a fixed-asset register with straight-line depreciation and a Fixed Asset Register report. The difference is recorded because James asked for the asset workflow even though the reference edition does not expose it |
| `p-76-memorized-transactions-submenu.png` | Maintain ▸ Memorized Transactions submenu | `src/main.tsx` menus, `src/modules/memorized.tsx` | Partial (card 248): the five captured entries appear in order. Sales Invoices and General Journal Entries open the template list; Quotes, Purchase Orders and Payments stay inert with a reason because only invoice, bill and journal templates are modelled |
| `p-274-maintain-memorized-submenu.png` | Maintain ▸ Memorized Transactions submenu | `src/main.tsx` menus | Aligned: the five entries and order match `p-76`; two open, three inert with reasons (card 248) |
| `p-275-maintain-memorized-sales-invoices.png` | Memorized Sales Invoices | `src/modules/memorized.tsx` | Partial (card 248): one shared template list shows name, type, frequency, next date, last run, due count and Run/Edit/Delete; captures for the other four kinds were not available, so their windows are not claimed |
| `p-78-calculate-finance-charges.png` | Calculate Finance Charges dialog | `src/modules/finance-dialogs.tsx` | Partial: button column, starting/ending customer, type mask and date match; charges are not computed or posted and the dialog says so |
| `p-79-void-existing-checks.png` | Void Existing Checks dialog | `src/modules/finance-dialogs.tsx` | Partial: account and void-date row, the five grid columns and the Void/Close/Help order match; the synthetic company has no checks, and Void stays disabled |
| `p-80-time-expense-submenu.png` | Tasks ▸ Time/Expense submenu | `src/main.tsx` menus | Aligned: Time Tickets, Weekly Timesheet, Expense Tickets in that order |
| `p-81-weekly-timesheet.png` | Time Ticket Weekly Timesheet window | `src/modules/timesheet.tsx` | Partial: chrome, toolbar order, billing radios, employee row, week controls, the sixteen grid columns with week-derived day headers, daily hours footer and the info sentence match; nothing is stored and the week help link is inert |
| `p-83-select-for-payment-submenu.png` | Tasks ▸ Select for Payment submenu | `src/main.tsx` menus | Changed (card 229): the Select for Payment submenu, its Paper Checks and Electronic Payments entries, and the separate Transmit Electronic Payments entry were removed; Select for Payment is now a direct Tasks entry that opens the pay-bills pane |
| `p-86-crystal-reports-group.png` | Crystal Reports group in the report picker | `src/demo.ts` report catalogue | Partial: the twelve captured v2008 reports appear in order with captured descriptions; none of them can run without the vendor's Crystal runtime, so they open the honest placeholder |
| `p-87-inventory-group-reports.png` | Inventory group in the report picker | `src/demo.ts` report catalogue | Partial: the seventeen captured reports appear in order with captured descriptions; the valuation, item list and stock status ones render, the rest show the placeholder |
| `p-88-financial-statements-reports.png` | Financial Statements group in the report picker | `src/demo.ts` report catalogue | Partial: the fifteen captured standard statements appear in order with captured descriptions; the Standard Income Statement and Standard Balance Sheet render on p-90/p-91, the other thirteen open the honest placeholder |
| `p-90-income-statement-output.png` | Standard Income Statement page | `src/modules/gl.tsx` income-statement branch | Partial: window chrome, toolbar order, the centred heading lines, both amount columns and the Revenues / Cost of Sales / Expenses sections with their totals match; with no income accounts in the synthetic chart every figure is 0.00 and no account rows appear |
| `p-91-balance-sheet-output.png` | Standard Balance Sheet page | `src/modules/gl.tsx` balance-sheet branch | Partial: chrome, heading, the ASSETS and LIABILITIES AND CAPITAL sections with grouped totals and dollar formatting match; grouping follows the synthetic chart's account types, and empty groups show 0.00 |
| `p-89-crystal-design-blocked.png` | Crystal report design attempt | — | Blocked: the reference itself refuses design work without a supported Crystal Reports install |
| `p-85-services-menu.png` | Services menu (online services) | `src/main.tsx` menus | Removed (cards 218, 220-228): every captured online-service entry (Check for Updates, My Account, Credit Card Processing, Bill Pay, Remote Access, Web Site Creation & Storefront, Obsolescence Information, Web Transaction Center, PeachSync Wizard, Resource Center) is gone; the build keeps only a Local backup inspector entry the reference does not have |
| `p-84-cash-flow-manager.png` | Cash Flow Manager window | `src/modules/cash-flow.tsx` | Partial: chrome, toolbar order, time-frame control and derived range, three tabs, include/details grid with totals, the totals panel and the bar chart with its three legend series match; incoming and outgoing rows are derived from synthetic customer and vendor credit figures because the demo exposes no open documents |
| `p-82-select-for-purchase-orders.png` | Select for Purchase Orders filter dialog | `src/modules/po-filter.tsx` | Partial: the three group boxes, every captured radio and checkbox group and the button column match; the filtered list itself is not produced and OK says so |
| `p-77-general-journal-coach-tip.png` | Coach tip card on the home screen | `src/main.tsx` | Aligned: the floating card, its title and advice, the "Tell me more…" link and the close box are reproduced; the card does not intercept clicks, and the link is inert with a reason |
| `p-71-payroll-wizard-cancel-prompt.png` | Payroll Setup Wizard — cancel prompt | `src/modules/payroll-setup.tsx` | Aligned: Yes / No / Cancel prompt with the captured wording |
| `p-63-purchase-order-entry.png` | Purchase Orders entry window | `src/modules/purchases.tsx` | Partial: window chrome, toolbar order, vendor/remit-to/ship-to blocks, date/good-thru/PO-number, close-PO and drop-ship, SO/invoice/discount/terms/ship-via/A-P row, the eight grid columns and the purchase-order total match; printing, journal preview and reports stay disabled with reasons; the E-mail and Layout stubs were removed under cards 260 and 262 |
| `peachtree-customer-credit-memo.png` | Credit Memo window | `src/modules/sales.tsx` `CreditMemoPane` | Partial: window title, the toolbar order, Customer ID / Bill to / Date / Credit No. / Customer PO / Terms / Sales rep / Return authorization, the Quantity / Item / Description / Unit Price / Tax / Amount / Job grid, Sales tax, Freight, Other applied receipts, Credit applied to invoice, Credit total, Net credit due and the Apply to Invoice / Apply to Sales choice match. In-window menus, Journal/Reports/Help, freight and other applied receipts stay display-only; the credit caps at the invoice's open balance and any excess stays unapplied |
| `peachtree-vendor-credit-memo.png` | Vendor Credit Memo window | `src/modules/purchases.tsx` `VendorCreditPane` | Partial: title, toolbar order, Vendor ID / Remit to / Date / Credit No. / Terms / Return authorization / A/P account, the Quantity / Item / Description / GL Account / Unit Price / Amount / Job grid, Other applied payments, Credit applied to invoice, Credit total, Net credit due and the Apply to Invoice / Apply to Purchases choice match. The A/P and per-line GL account fields are display fields; posting uses the chart's payable and expense accounts, and the credit caps at the bill's open balance |
| `p-64-payments-cash-account-prompt.png` | Payments blocked by the empty cash-account list | — | Blocked: same defect as p-30, no cash account is offered although the chart has one, so the payment window cannot be captured |
| `p-65-payroll-entry-service-obsolete.png` | Payroll Entry refuses as an obsolete service | — | Blocked: the same service obsolescence as p-29; the payroll entry window cannot be captured without upgrading, which is out of bounds |
| `p-62-services-menu.png` | Print-form list (parent menu uncertain) | — | Evidence only: twelve form-printing entries were captured, but a later clean walk of the Services menu showed online-service entries instead, so the app does not place these twelve anywhere and records the ambiguity rather than guessing |
| `p-59-analysis-menu.png` | Analysis menu | `src/main.tsx` menus | Partial: Cash Flow Manager is implemented and opens; Collection Manager, Payment Manager, Financial Manager and Business Analytics are hidden until after parity under card 256. Options keeps Settings; the About This Preview entry became Help > About, and Help > Help Topics opens the in-app help dialog (card 261) |
| `p-60-year-end-wizard-welcome.png` | Year-End Wizard welcome | `src/modules/company.tsx` `YearEndStub` | Partial: title, close box, heading, both captured paragraphs, the Important note, the Current Open Years columns with both years and the Back/Next/Cancel/Help footer match; Back on the first page and Help are disabled and no year is ever closed |
| `p-58-change-accounting-period.png` | Change Accounting Period | `src/modules/change-period.tsx` `ChangeAccountingPeriod` | Partial: title, Cancel/OK/Help, the captured instruction paragraph, the 24 open-period rows with the current period highlighted, and the current period, open fiscal years and open payroll tax years panes match; OK applies to the session only, and Help plus the security lock state are not modelled |
| `p-57-tasks-quotes-submenu.png` | Tasks → Quotes & Sales Orders submenu | `src/main.tsx` menus | Partial: Quotes and Sales Orders open the sales workspace. Proposals was removed under card 254 after being decided out of scope, so the parent label no longer names it |
| `p-55-reports-and-forms-menu.png` | Reports & Forms menu | `src/main.tsx` menus | Partial: Forms submenu and the eleven report groups in captured order (with Jobs, Time/Expense and Company shortened as in the reference), then Report Groups. Crystal Report Designer was removed under card 231; Internal Accounting Review, Daily Register and Report Styles were hidden under card 257 until built |
| `p-56-report-groups-empty.png` | Report Groups (empty) | `src/modules/gl.tsx` `ReportSelector` | Partial: the group opens with the captured "Report Groups: Customized Groups of Reports" heading and no rows, matching the reference fixture; creating groups is not modelled |
| `p-54-general-journal-entry-clean.png` | General Journal Entry | `src/modules/gl.tsx` `JournalScreen` | Partial: window chrome, toolbar order, caption with record arrows, date/reverse/reference row, the five grid columns and the Totals/Out of Balance footer match; Delete, Row, Reports, Help and Reverse are disabled (Recur was removed under card 262) |
| `p-53-maintain-users-submenu.png` | Maintain → Users submenu | `src/main.tsx` menus | Partial (card 253): Set Up Users and Roles and Set Up Security both open the Settings page, which lists real memberships and the server's admin/member roles. Change My Password was removed because the stale emailed-code hint did not match the password-login path |
| `p-50-item-prices-no-items.png` | Item Prices with no items | `src/modules/inventory.tsx` | Evidence only: the reference refuses the window with "No items exist for this company." because the synthetic chart has no inventory items; the preview shows an empty item list instead of that dialog |
| `p-51-maintain-default-information-submenu.png` | Maintain → Default Information submenu | `src/main.tsx` menus | Implemented (card 249): the eight captured entries exist in order and every one opens; Customers keeps its earlier dialog, the other seven live in `src/modules/defaults.tsx` and save with the company |
| `p-197..200-vendor-defaults.png` | Vendor Defaults | `src/modules/defaults.tsx` `VendorDefaultsDialog` | Implemented (card 249): Payment Terms, Account Aging, Custom Fields and 1099 Settings tabs with the captured labels and order; terms, aging, custom labels and per-account 1099 settings save with the company |
| `p-279..284-inventory-item-defaults.png` | Inventory Item Defaults | `src/modules/defaults.tsx` `InventoryDefaultsDialog` | Implemented (card 249): General, Ordering, GL Accts/Costing, Taxes/Shipping, Custom Fields and Price Levels tabs; default class, warnings, per-class accounts/costing, tax types, ship methods, custom labels and price-level names save with the company. Accounts missing from the chart stay blank |
| `p-287-job-defaults.png` | Job Defaults | `src/modules/defaults.tsx` `JobDefaultsDialog` | Implemented (card 249): five custom-field labels with Enabled boxes; Maintain Jobs reads them and disables unchecked fields |
| `p-288..289-statement-invoices-defaults.png` | Statement/Invoices Defaults | `src/modules/defaults.tsx` `StatementDefaultsDialog` | Implemented (card 249): Statement Print Options and Dunning Messages tabs; print thresholds, statement type and four dunning messages/thresholds save with the company |
| `p-277..278-general-ledger-defaults.png` | General Ledger Defaults | `src/modules/defaults.tsx` `GLDefaultsDialog` | Implemented (card 249): Rounding Account and Account Segments tabs; the five segment descriptions, lengths and separators save with the company and show the running total against the 15-character maximum |
| `p-52-maintain-company-information.png` | Maintain Company Information | `src/modules/company.tsx` `CompanyGeneral` | Partial: title, Cancel/OK/Help, the field order (name, address, city/state/zip, country, phone/fax, employer IDs, web site, e-mail, form of business) and the bottom block (posting method, accounting method, direct deposit, managed payroll) match; Help, close, posting method, accounting method, direct deposit and managed payroll are disabled with reasons, every editable field except posting method, accounting method, direct deposit and managed payroll saves to the open company (and to the saved company when one is open), and the www/e-mail launchers, folder chooser and Directory field were removed under card 236 |
| `p-93-forms-tab-invoices.png` | Forms tab — Invoices and Packing Slips | `src/modules/gl.tsx` `FormsPicker` | Partial: the fifteen captured invoice, packing-slip and service-invoice forms appear in order with the captured "Use with plain paper." description on Invoice; Checks and Payroll Checks still have no captured lists and say so |
| `p-92-forms-tab-credit-memos.png` | Forms tab — Credit Memos | `src/modules/gl.tsx` `FormsPicker` | Partial: the full captured Form Types list with its separator, the Credit Memo forms, the captured "Use with plain paper." description, the ordering link and the Preview and Print / Customize buttons match; Checks and Payroll Checks have no captured form lists and say so instead of inventing forms |
| `p-49-select-report-forms-tab.png` | Select a Report or Form → Forms | `src/modules/gl.tsx` `FormsPicker` | Partial: the captured Form Types, the Forms list with its vendor templates, the New Letter Template link, the Description box and the Close/Delete/Copy/Help toolbar match; the sample letter preview is replaced by an honest placeholder and no letter templates are generated. Real-company capture with a private name — never publish |
| `p-46-tasks-write-letters-submenu.png` | Tasks → Write Letters submenu | `src/main.tsx` menus | Removed (card 262): the Write Letters submenu and its Customer/Employee/Vendor Letters entries are gone; letter templates are not modelled |
| `p-47-select-report-or-form-clean.png` | Select a Report or Form | `src/modules/gl.tsx` `ReportSelector` | Partial: Reports/Forms tabs, the twelve report groups with icons, the two-pane list and descriptions match; Print, Send To, Styles, Copy and Help are missing and Forms is a placeholder |
| `p-48-audit-trail-report-output.png` | Displayed report window | `src/modules/gl.tsx` `ReportView`, `src/demo.ts` `auditTrailRows` | Partial: the Audit Trail Report now exists under Company Reports with the captured columns and criteria, and the window chrome, toolbar, ruler, centred heading and footer match; named window with its own menus, captured toolbar order, numbered ruler, centred company/report/period heading, filter criteria line, grid and page footer; Save, Columns, Fonts, Setup, Hide and Help are disabled, E-mail was removed under card 260, and dashed column guides are absent |
| `p-44-build-unbuild-assemblies.png` | Build/Unbuild Assemblies | `src/modules/inventory.tsx` `BuildPane` | Partial: toolbar order, item combo with arrows, description/date/reference row, the four quantity readouts, Build/Unbuild radios, the Qty field, the four grid columns and the supervisor/reason footer match; Open, Delete, Serial No, Reports, Help and Unbuild are disabled, the assembly lookup was removed under card 240, and supervisor/reason are session-only |
| `p-45-inventory-adjustments.png` | Inventory Adjustments | `src/modules/inventory.tsx` `AdjustmentPane` | Partial: toolbar order, item ID with arrows, reference/name/date row, job and GL-source row with the captured note, unit cost and the four quantity fields match; List, Delete, Serial No, Help and the job and GL-source fields are disabled, the job and GL-source lookups and the calendar glyph were removed under cards 239 and 240, and the recorded adjustment stores only item, date, reference, quantity and reason |
| `p-41-tasks-system-submenu.png` | Tasks → System submenu | `src/main.tsx` menus | Partial: the captured Data/Unpost/Change Accounting Period/Year-End Wizard/Purge Wizard entries exist in order with honest hints; the preview's System submenu carries Change Accounting Period and Company Information instead, and the wizard actions are not modelled |
| `p-42-time-tickets.png` | Time Tickets | `src/modules/jobs.tsx` `TicketPane` | Partial: toolbar order, ticket banner, the six field groups and their controls match; Timesheet, Delete, Help, Start Timer and the payroll-applied flag are disabled, and Note and Attachments were removed under card 262, and the customer/activity/billing fields are session-only |
| `p-43-maintain-jobs.png` | Maintain Jobs | `src/modules/jobs.tsx` `JobMaintain` | Partial: toolbar order, job-ID combo with record arrows, start/end dates, inactive flag, phases checkbox, the three tabs in order and the General layout with the five custom fields match; Delete, Change ID, Help, Beginning Balances and the lookup are disabled, and Attachments was removed under card 262, and several fields are session-only |
| `p-38-account-register.png` | Account Register | `src/modules/banking.tsx` `BankRegister` | Partial: window chrome, toolbar order, cash-account and show-transactions row, eleven columns, first-row edit icons with Save, sort-by and total all match; Select, Memorize, Delete, Reconcile, Help and register posting are disabled with reasons, while clear and void still work; Recur, Event and the lookups were removed under cards 240 and 262 |
| `p-39-employee-setup-gate.png` | Employee setup gate | not implemented | Evidence only: opening Maintain Employees before payroll setup offers "would you like to do that now?" Yes/No/Help. The preview keeps a plain employee form with no gate |
| `p-40-maintain-employee-general.png` | Maintain Employees & Sales Reps | `src/modules/payroll.tsx` `EmployeeMaintain` | Partial: window chrome, toolbar order, employee-ID combo with record arrows, Employee/Sales Rep/Both radios, name parts, the seven tabs in captured order and the General layout match; Maintain ▸ Employees/Sales Reps ▸ Employees… and Sales Reps…; both open this same combined window, the Sales Reps… entry filtered to Sales Rep/Both with the heading “Sales Reps”, and the Employee/Sales Rep/Both radios plus Inactive and the conditional Commission % are saved with the record for this session (card 245); Delete, Change ID, Help, Add Photo, Beginning Balances and the titlebar buttons are disabled; the Log button, the employee lookup, Letters and Attachments were removed under cards 240 and 262; the tabs not captured say so in place |
| `p-36-customer-defaults.png` | Customer Defaults dialog | `src/modules/ar.tsx` `CustomerDefaultsDialog` | Partial: window, five tab titles and order, Standard Terms radios, net/discount/limit/status fields and the GL link account group match; the other four tabs are honest placeholders because their layouts were not captured |
| `p-35-payroll-setup-wizard.png` | Payroll Setup Wizard | `src/modules/payroll-setup.tsx` `PayrollSetupWizard` | Partial: title, close box, the six captured steps, the Home copy and the Help/Cancel/Save for Later/Back/Next footer match; Help is disabled and every step states that payroll setup is not stored and nothing is filed |
| `p-34-action-items.png` | Action Items | `src/modules/action-items.tsx` `ActionItems` | Partial: window chrome, toolbar order, date, filter combo with the captured status line, the three tabs and the captured columns match; Print, Delete, Options, Alert and Help are disabled, and the rows are synthetic and read-only; Recur, E-mail and Event were removed under cards 260 and 262 |
| `p-31-select-for-deposit.png` | Select for Deposit | `src/modules/banking.tsx` `DepositList` | Partial: titlebar, menu row, toolbar order, account/date/ticket header, six grid columns and the Total Cash + Checks + Other = Deposit row match; Print, both All buttons and Help are disabled, and the account lookup and calendar stubs were removed under cards 239 and 240 |
| `p-25-options-menu.png` | Options menu | `src/main.tsx` menus | Partial: Global and Start with Last Opened Company remain disabled while the capture shows them actionable, Start with Last Opened Company is checked in the capture and not here, and Settings/About are extra entries. The Default Information submenu was removed under card 249 so it has one home under Maintain. Change System Date and Define Internet Connection were removed under cards 234 and 219 |
| `c1.png` | Startup | `src/ui/common.tsx` `StartupScreen` | Partial: banner, two primary buttons and Other Tasks match; Create new company is disabled and the convert link is static text |
| `c2.png` | Open company dialog | `src/ui/common.tsx` `OpenDialog` | Partial: company selector instead of the recent-company list with Last Modified |
| `cw2.png` | Customers & Sales module home | `src/main.tsx` `customers-home`, `src/ui/common.tsx` `ModuleHome` | Partial: task map rows, tab strip, banner and shortcuts match; the Resource Center button was removed under card 225. Real-company capture, not publishable |
| `f3.png`, `f4.png` | Startup menus, File menu | `src/main.tsx` | Partial: directory, restore and exit entries match; Online Backup/Restore is missing and Select Period, Close Company, Delete Company and Save Deposit Ticket are extra entries not in the capture |
| `rf1.png` | Reports & Forms menu | `src/main.tsx` menus | Partial: Forms submenu with its twelve entries, report groups and Report Groups match; Crystal Report Designer was removed under card 231, Report Styles was hidden under card 257 and form output is not modelled. Real-company capture, not publishable |
| `rf2.png` / `rf3.png` | Select a Report or Form | `src/modules/gl.tsx` `ReportSelector` | Partial: Reports/Forms tabs, two-pane list and description match; Print, Send To, Styles, Copy and Help are missing and the Forms tab is a placeholder. Real-company capture, not publishable |
| `rf4.png` | Report options / columns | `src/modules/gl.tsx` `ReportView` | Partial: filter options only; the Columns/Fonts dialog is absent. Real-company capture, not publishable |
| `rf5.png` | Report viewer | `src/modules/gl.tsx` `ReportView` | Partial: toolbar order, criteria line, totals, drills and now the centred header block and ruler; no saved layouts, and PDF/Excel are limited to CSV export |

## Navigation

Captured Tasks and Lists entries each open their own window rather than the
module home: reconciliation, write checks, deposits, register, sales invoicing,
bills, inventory adjustments, payroll entry, chart of accounts and the job and
time-ticket entries. `tests/test_workflow_parity.py` clicks those entries and
asserts the landed window, so a menu that silently drops back to a module home
fails the guard.

## Known dead controls

Controls that look live but only report a gap are disabled with a title instead
of silently doing nothing: list Settings, maintain-dialog Delete/Reports and the
contact/address no-ops, the unmodelled payroll task tiles, the report links
that need a report handler, and the module banner Refresh. Refresh, Search,
Export CSV and the payroll "View Detailed List" now do the thing they name. The
Send To, E-mail, Outlook, Event, Attach, Letters, Note, Layout, Recur and
activity-log stubs were removed instead of being left greyed (cards 241, 260,
262).

Still open: the startup convert link is static text and Create new company is
disabled; `Void Checks` has no dedicated window and routes to the account
register, where voiding exists.

## Not yet captured (implementation inferred, marked unverified)

- Vendors & Purchases, Inventory & Services and Banking module homes.
- Purchase order, receive inventory, bill, pay bills and apply payment windows.
- Sales quote, order, invoice, receipt and apply-receipt windows.
- Time ticket, job cost and maintain job windows.
- Banking register, select for deposit and write checks windows.
- Employee maintain window and pay-entry window.
- Company setup dialogs (periods, users, backup/restore wizard, year-end, purge).
- Report output for each group beyond the General Ledger samples.

Those screens follow the local help-topic inventories plus the shell conventions
above. Do not describe them as matching until captures exist and the comparison
is recorded here.

## Guest input path (resolved) and the remaining capture blockers

The earlier AR/AP blocker is gone. Accounts `1100 Synthetic Receivables`
(Accounts Receivable) and `2100 Synthetic Payables` (Accounts Payable) now exist in
the disposable synthetic company, added keyboard-only in the guest:

- `alt-m` opens Maintain; four `down` presses reach `Chart of Accounts…`; `enter`
  opens Maintain Chart of Accounts on a blank record.
- Type the ID, `tab`, type the description, `tab` to Account Type, then use `up`/`down`
  to move the closed combo one entry at a time. Typing into that combo still
  mis-selects, and `alt-down` does not open it, so arrow steps are the reliable path.
- Save is `File > Save` inside the dialog (`alt-f`, `down`, `down`, `enter`). The
  `ctrl-s` and toolbar accelerators do not save here, and a silent no-op leaves the
  record unsaved; verify by reopening and typing the ID.
- Pointer input is still unusable (clicks at known coordinates do nothing), so every
  guest action stays keyboard-only.

Two blockers now stand in front of the remaining entry windows, both recorded as
evidence rather than assumptions:

1. **Service obsolescence** (`p-29`). Sales/Invoicing raises "This service is no
   longer available with this version of Peachtree… upgrade". The legacy install
   must not be updated, so service-backed windows cannot be captured from this
   build. That includes the sales entry window and anything else routed through the
   same check.
2. **Cash account prompt** (`p-30`). Receipts opens "Select a Cash Account" whose
   list is empty even though the chart has a `Cash` type account, so the receipt
   window is unreachable until that lookup is satisfied.

Next capture candidates that do not depend on either blocker: Purchase Orders,
Bills, Write Checks, Account Register, Select for Deposit, Employees and Pay Entry.
Capture those before concluding anything about the sales/purchase forms.

## How to capture more

The clone runs headless with a private VNC socket and no network. Keyboard menu
navigation is reliable; pointer clicks drift, so prefer `alt-<menu letter>` plus
arrow keys. Helper: `~/projects/peachtree-vm/vncbridge.py` bridges the socket to
`127.0.0.1:5901` for `vncdotool`. Navigation only, never save or post.


## Reconstructed rather than captured

Two reference screens refuse to display in this build because their bundled service
is obsolete: Sales/Invoicing and Payroll Entry (p-29, p-65). The cash-account prompt
these screens raise (p-30, p-64) lists nothing, so its field order cannot be read from
a live capture either.

Those screens are reconstructed instead of claimed as captured. The evidence is the
vendor help topics (field inventories under `docs/`) and the dialog/view resources in
the installed DLLs, read statically from the offline copy. A reconstructed screen is
marked as such in the app and in this matrix; it reproduces field set and order, not
observed pixels, and it is not counted as a verified comparison.
