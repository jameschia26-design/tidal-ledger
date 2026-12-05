# Integrations and data interchange: local help inventory

**Next high-value gap:** interchange and external workflows span accounting modules, yet the initial inventory leaves import/export unverified. These workflows affect migration, duplicate handling and recovery. This is a selected static-help inventory, not a complete catalog or evidence of parity. Every behavior, format, entitlement, accounting effect and service availability below remains unverified. No company data, application, network service or production system was accessed.

Sources are body-reviewed, case-sensitive members of `pchquan.chm` (SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`); see [CHM inventory](CHM_INVENTORY.md) for provenance and edition limits. Historical external services and versions may no longer exist or work; no availability check was made.

## General data interchange

| Workflow | Help-described scope and risks | Source topics |
|---|---|---|
| Select and map | File > Select Import/Export selects an area and template. Fields can be included, reordered and saved as a uniquely named template. The overview describes comma-separated ASCII input with matching field count and order; it lists maintenance records and transactions across multiple modules. Field definitions vary by type. | `IMP_EXPT/Import_Export_Overview.htm`; `IMP_EXPT/Import_Export_Filter_and_Field_Options.htm`; `IEFIELDS/IEFIELDS_General_Journal.htm` |
| Import | Choose fields matching file order and count, filename, optional first-row headings and, for payments, payroll or receipts, duplicate-reference warning. Some fields are export-only; customer ship-to addresses 2–9 are a documented exception to the default-field rule. Help says prerequisites matter: for example, accounts and customers before the cited sales receipt journal. | `IMP_EXPT/Import_Data_into_Peachtree_Accounting.htm` |
| Export | Choose sort order, ranges, journal date type/range, fields, filename and optional headings. Existing-file choices include overwrite or append, each with or without confirmation. Export filters are unavailable on import. | `IMP_EXPT/Export_Data_from_Peachtree_Accounting.htm`; `IMP_EXPT/Import_Export_Filter_and_Field_Options.htm` |
| Failure and duplicates | Help describes line-specific errors, skip or cancel, and partial imports on cancellation. It says existing transactions cannot be edited by reimport into the same company, while maintenance lists can update. The import procedure also says a duplicate-reference warning can precede overwrite; its exact scope and interaction with troubleshooting's skip/cancel description are unresolved. Never assume atomicity or safe retries. | `IMP_EXPT/Troubleshooting_Import_Export.htm`; `IMP_EXPT/Import_Data_into_Peachtree_Accounting.htm` |
| Migration limits | Troubleshooting advises comparing reports and notes date-range and beginning-balance risks. It warns several sales, purchase and cash journals do not import correctly between cash and accrual companies, while naming other journals and lists as importable. This is not a validated migration recipe. | `IMP_EXPT/Troubleshooting_Import_Export.htm` |
| General journal example | Field topic describes required date, distribution count, account, amount and recurrence fields; positive amount denotes debit and negative credit. Period and transaction number are export-only identifiers described as grouping distributions. Field definitions do not prove actual CSV bytes, grouping or posting. | `IEFIELDS/IEFIELDS_General_Journal.htm`; see also [synthetic export investigation](CSV_EXPORT_INVESTIGATION.md) |

## Other integrations and distinct routes

| Workflow | Help-described scope | Source topics |
|---|---|---|
| Timeslips | Enable Timeslips Accounting Link in global accounting options, then import its export file through All Files > Timeslips; help names `GLXFER.DAT` as default. This is a distinct route, not proof of generic CSV compatibility. | `IMP_EXPT/Import_Data_from_Timeslips.htm` |
| Fixed assets | General Ledger > FAS Depreciation Import accepts a file from FAS 50 Asset Accounting – Peachtree Edition; help marks it Complete and higher. Field mapping and posting remain untested. | `IMP_EXPT/Import_Data_from_FAS_FirstStep.htm` |
| Bank statements | Account Reconciliation offers automatic bank connection or selection of a local statement; help names OFX, QFX and Microsoft Money format. Corrected statements may create duplicates. Bank connectivity is historical and may be unavailable. | `GL02_OLB/Import_a_Bank_Statement_into_Peachtree.htm`; see [banking inventory](BANKING_INVENTORY.md) |
| Web catalog | Inventory > Web Site Catalog exports selected items in Peachtree XML for WebsiteCreator Pro. Help requires item ID, description, at least one sales price and taxable status; upload and publication are separate steps. This is a documented XML exception to the general CSV description, not evidence all templates support XML. Website service availability is unknown. | `WEB/Export_your_Peachtree_inventory_item_data_to_create_a_Web_catalog_file.htm` |
| Shipping | UPS integration describes registration, invoice freight link, package details, label processing, invoice total update and tracking; Complete and higher. Carrier service, registration and compatibility may be unavailable. | `GETSTART/Overview_of_UPS_Tracking.htm` |
| Card payments | Payment Solutions help links merchant account setup, processing, card reader, fees and invoice payment status. Historical merchant service, current availability and security compliance are unverified; no payment processing was attempted. | `AR03_CC/Peachtree_Merchant_Account_Service_Frequently_Asked_Questions.htm` |

Report output and customer form delivery are separate from data interchange; see [forms inventory](FORMS_INVENTORY.md) and [reporting inventory](REPORTING_INVENTORY.md). Backup/restore is not interchangeable with selective data import; see [backup compatibility](BACKUP_COMPATIBILITY.md).

## Next verification

Use isolated synthetic companies and files only. Capture template defaults, field order and encoding, quoting, dates, signs, grouping, required dependencies and edition differences. Test duplicate references and IDs, invalid rows, cancellation, partial writes, retries, existing-file choices and reconciliation against independently checked reports. Separately assess historical service availability without submitting real credentials, shipments or payments. Do not count documented claims as working behavior.
