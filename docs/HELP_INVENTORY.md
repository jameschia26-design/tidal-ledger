# Peachtree 2010 CD documentation inventory

Status: **partial static-document inventory, not comprehensive**. Items below are observed in documentation; descriptions are Sage's claims, not verified product behavior. Availability in Quantum Accountants' Edition, permissions, rules, calculations and current service availability remain unverified. A documented feature is not proof it works or exists in every edition.

## Sources and method

- Local CD copy `peachtree-vm/shared/PTCD/peachw/install/Data1.cab`, version identified by `peachw/VerInfo.txt` as `17.0.00.0724`. Cabinet directory enumerated statically (13,220 entries). Extracted selected files using local Python, cabinet folder metadata and MSZIP decompression; no installer execution. Inspected `pawug.pdf`, *User's Guide Peachtree 2010* (362 PDF pages), using local `pdftotext -layout`; references below are the guide's printed page numbers, not PDF page indices. Guide covers multiple editions and explicitly flags some edition-specific features.
- In this initial review, extracted `peachw.chm`, `pchquan.chm`, `business.chm`, `pcrystal.chm` and `accounting.pdf` to temporary local files without decoding CHM contents. Later partial decoding and topic reviews are recorded in [CHM_INVENTORY.md](CHM_INVENTORY.md) and the linked area inventories. Neither review establishes a complete help index, installed file mapping, or exhaustive function/report list. Other cabinet entries include `CONTEXT.HLP`, `msghelp.chm`, `peachcon.chm`, `peachdis.chm`, `peachmfg.chm`, `peachnon.chm` and `peachfa.chm`; not reviewed. Duplicate-suffixed cabinet names were not mapped to editions. CD root `Readme.chm` not decoded. Static `Doc/installation_instructions.pdf` inspected for setup scope only.
- Guide table of contents reviewed across chapters 1–16, with targeted text checks in chapters 7, 13 and 16. This is a chapter-level sweep, not a full review of every page or image. No VM access, network access, company files, real data, installer execution or application behavior testing. No documentation claims below should be read as runtime observations.
- Earlier screenshot-derived evidence is separately documented in [INITIAL_PARITY_INVENTORY.md](INITIAL_PARITY_INVENTORY.md); it was not used as CD help evidence here.

## Documented function inventory

Guide chapter and printed pages identify where to investigate details. Lists represent documented topics, not an exhaustive enumeration of screens, actions or fields.

| Area | Documented functions and configuration | Source |
|---|---|---|
| Installation and conversion | Standalone, client/server, peer-to-peer and terminal-server setup; registration, repair/removal, upgrades; conversion from prior Peachtree releases, QuickBooks or DacEasy. Guide states old release cannot read company data converted to 2010. | Ch. 1, pp. 3–30; installation instructions pp. 1–3 |
| Company setup | New-company wizard; accounting and posting methods; dates, accounting periods, aging; setup guide. | Ch. 3, pp. 53–69 |
| General ledger | Account types, required accounts, numbering, account maintenance, beginning balances and prior-period adjustments, budgets, defaults, account segments (marked Premium). | Ch. 4, pp. 71–82 |
| Customers | Defaults for terms, aging, custom fields, finance charges, statements and invoices; sales taxes; customer maintenance including contacts, addresses, history, sales, payment and credit; beginning balances. | Ch. 5, pp. 85–100 |
| Vendors | Defaults for terms, aging, custom fields and 1099 settings; vendor maintenance including addresses, history, purchase information, beginning balances; vendor insurance marked Construction only. | Ch. 6, pp. 103–115 |
| Inventory setup | Defaults for ordering, GL/costing, tax/shipping, custom fields and pricing; items, history, bill of materials, attributes, serial numbers, beginning balances, price levels and bulk price changes; quantity discounts and multi-packs marked Manufacturing and Distribution only. | Ch. 7, pp. 119–140 |
| Payroll setup | Payroll options and setup wizard; company information, benefits, taxes, payroll fields, employee defaults and records, beginning balances; raise history marked Premium, performance reviews marked Complete and above. | Ch. 8, pp. 143–177 |
| Jobs | Job costing, defaults, job records, estimated expenses and revenue, phases, cost codes, beginning balances and assigning costs and revenues. Billing/retainage and labor burden marked Construction only. | Ch. 9, pp. 179–196 |
| Sales and receivables | Quotes, sales orders, proposals, sales invoices, invoice printing/broadcasting/voiding, receipts and application to invoices, cash and card sales, select for deposit, customer credits; progress billing marked Construction only. | Ch. 10, pp. 199–224 |
| Purchases and payables | Purchase orders, inventory receipt/vendor bills, paying bills, printing/voiding checks, electronic payments and vendor credits. | Ch. 11, pp. 229–249 |
| Inventory transactions | Use items on purchases and sales, add items during entry, adjustments, build/unbuild assemblies; bill-of-material changes marked Construction; work tickets marked Manufacturing and Distribution. | Ch. 12, pp. 253–260 |
| Payroll transactions | Employee pay, selection for payroll, check printing and voiding, payroll-year closing. | Ch. 13, pp. 263–273 |
| Journal and banking | General journal and memorized entries; account register and its security; batch-mode post/unpost; period changes, account reconciliation and online banking. Allocations and inter-fund transfers marked Non-Profit only. | Ch. 14, pp. 275–291 |
| Administration and other | User security and licensing; global accounting, general, partner and spelling options; time/expense items, tickets and billing; backup, restore, year-end and purge wizards. | Ch. 15, pp. 293–316 |
| Reports, forms and analysis | Report selection, customization, saving and Excel copy; report groups; financial statements; form access, printing, batch printing and Print-n-Sign tax forms; Cash Flow, Collection, Payment and Financial Managers. | Ch. 16, pp. 317–336 |

## Named reports and forms in reviewed guide passages

These names are documentation evidence only, not an exhaustive report catalog. Description is the guide's stated purpose where provided; no output or calculation was tested.

| Name | Guide context / stated use | Printed page |
|---|---|---|
| Sales Rep Report | Tracks commissioned items sold for commission calculations. | 128 |
| Serial Number History Report | Tracks serial numbers. | 131 |
| Quarter Earnings Report | Quarterly and year-to-date payroll field totals. Guide index calls it “Quarterly Earnings report”; exact displayed label unverified. | 273 |
| Employer Tax Report(s); Payroll Tax Report | Employer tax calculations; guide directs user to Payroll Tax Report and select tax ID. Relationship between labels unverified. | 273 |
| Exception Report | Payroll tax problems and possible corrections. | 273 |
| Yearly Earnings report | Year-to-date payroll field totals. | 273 |
| Statement of Activities; Statement of Financial Position | Non-profit discussion; an example uses a YTD Statement of Activities report. Availability and exact standard report names unverified. | 288–290 |
| Aged Receivables | Example for Excel column filtering; guide does not enumerate its fields here. | 324 |
| Purchase Order, paycheck, AP check, invoice, quote, proposal forms | Guide lists these as batch-printable forms; these are form types, not report names. | 330 |
| Payroll Tax Forms, 941, Schedule B, W-2 | Payroll-related forms, not general report names; guide describes Print-n-Sign tax forms and subscription/registration conditions. | 273, 331–332 |

## Documented reporting behavior, not verified

- Guide pp. 318–322 describes report access from relevant record/task windows, navigation centers and Reports & Forms; filtering, sorting, date ranges, optional summary, columns, fonts, previews, drill-down where indicated and saving customized reports.
- Guide pp. 322–325 describes Excel copy options and named report groups. It claims PDF/email export; Excel availability depends on installed Excel version and some formatting options are edition-dependent.
- Guide pp. 326–330 describes standard and custom financial statements, a financial statement wizard, different statement options, form customization and batch printing. Guide pp. 331–332 describes Print-n-Sign and a tax-service subscription condition. These claims do not establish present-day service availability or legal compliance.

## Remaining gaps and next steps

1. Continue offline CHM/HLP indexing and topic review beyond the partial work in [CHM_INVENTORY.md](CHM_INVENTORY.md); record source filenames and edition restrictions. Inspect table of contents, index and topic bodies, including linked or image-only material. Do not infer that cabinet filenames map directly to installed help or edition availability.
2. Extract full report and form catalog from help topics and any static report definitions; de-duplicate carefully, preserve exact names and distinguish stock, custom, industry-specific and example items. Record parameters, columns, filters, grouping, drill-down, export and formulas only where explicitly documented.
3. Review unexamined guide pages, accounting guide and edition-specific help; map setup fields, workflows, security, posting, reversal, period close, recovery and integration prerequisites with citations. Check guide figures where text extraction omits labels.
4. Independently verify product behavior and accounting results using safe fixtures only, if separately authorized. Current evidence cannot establish completeness, parity, report accuracy, installed edition entitlement or service availability.
