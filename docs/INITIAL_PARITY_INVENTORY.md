# Initial Peachtree parity inventory

Status: **evidence inventory only; no parity established**. This is not exhaustive. Screenshots are static snapshots, not proof that controls work, that a sequence occurred, or that accounting results are correct. Unless otherwise stated, behavior, validation, permissions, keyboard access and web-app equivalence are unverified. Report names in a selector are not proof that those reports were generated. Custom report names may be company-specific.

## Sources and handling

- Existing screenshots in `/home/james/projects/peachtree-vm/`, referenced below by filename. They may contain confidential company information: keep them private; do not copy or publish them as part of this inventory. This document intentionally omits company names, account identifiers, balances, transactions and backup paths.
- [`RESEARCH.md`](../RESEARCH.md): prior observations and limitations, not newly verified here. It records a restored company and a displayed September 2026 trial balance, but no reconciliation. It also records a backup archive with Btrieve data and DDF dictionaries; dictionary presence does not establish accounting rules or support for other backups.
- Scope: screenshot and research review only; no VM interaction or network access. Windows setup, command-line, file browsing and duplicate captures are not treated as accounting features. Screenshot references identify evidence, not permission to expose source images.

Additional static help evidence: [backup, restore and version compatibility](BACKUP_COMPATIBILITY.md), [reporting architecture, customization and exports](REPORTING_INVENTORY.md), [General Ledger workflow and report candidates](GENERAL_LEDGER_HELP_INVENTORY.md), [Accounts Receivable workflow and report candidates](AR_INVENTORY.md), [Accounts Payable workflows and reports](AP_INVENTORY.md), [items, inventory and costing workflows and reports](ITEMS_INVENTORY.md), [payroll workflows and reports](PAYROLL_INVENTORY.md), and [job costing and time/expense workflows and reports](JOBS_INVENTORY.md), [banking and cash management workflows and reports](BANKING_INVENTORY.md), [administration, security and fiscal periods](ADMIN_INVENTORY.md), [forms, printing, templates and report output](FORMS_INVENTORY.md), and [integrations and data interchange](INTEGRATIONS_INVENTORY.md). These are separate from screenshot observations and do not verify behavior.

## Screens and workflows

| Area | Observed evidence | Unknown / next verification |
|---|---|---|
| Startup | `c1.png`, `f3.png`: Open an existing company, Create a new company, sample-company and conversion links. | Opening, creation, conversion, errors and permissions. |
| Company selection | `c2.png`, `c3.png`: company list and browsing dialog with directory selection. | Discovery rules, missing companies, access controls and supported paths. Empty list in a screenshot does not prove a backup is invalid. |
| Restore wizard | `rs1.png`–`rs8.png`: backup selection and browse, company selection, restore options and confirmation screens. `RESEARCH.md` records a restored company. | Exact options and defaults, overwrite behavior, failures, backup compatibility, completeness and security. Screens alone do not prove each transition or restore success. |
| What's New | `rs9.png`, `cw1.png`: Peachtree 2010 informational page with Transaction History section. | Whether described features work, licensing and applicability. |
| Customers & Sales workspace | `cw2.png`: navigation for Business Status, Customers & Sales, Vendors & Purchases, Inventory & Services, Employees & Payroll, Banking and Company. Workspace tabs include Customers & Sales and Customer Management. | Other workspace contents, role restrictions, default page behavior and navigation outcomes. |
| Sales task map | `cw2.png`: Customers, Jobs, Sales Taxes, Quotes, Time and Expense Tickets, Sales Orders, Sales Invoices, Finance Charges, Receive Money, Bank Deposits, Customer Statements, Credits and Returns, Reports. Lines visually connect several tasks. | Lines do not establish required sequence, posting, accounting effects, validation or drill-down behavior. Individual forms and lifecycle actions remain unobserved. |
| Reports navigation | `rf1.png`, `rf2.png`, `rf3.png`: Reports & Forms entry and selector with Reports and Forms tabs; toolbar includes Display, Print, Options, Columns, Fonts, Send To, Styles and Copy. | Form list, toolbar behavior, output formats, filtering, permissions and saved customization. |

## Reports

All entries below are **listed only** unless marked displayed. Descriptions in the source interface are product claims, not verified calculations.

- `rf3.png`: General Ledger category lists GL, JV and TB as custom versions; Account Variance, Budget, Cash Account Register, Chart of Accounts, General Journal, General Ledger, General Ledger Trial Balance, Transaction Detail Report and Working Trial Balance. Selection and report descriptions do not prove execution or equivalence.
- `rf2.png`: Accounts Receivable list visibly includes custom AR print, Aged Receivables, Cash Receipts Journal, Contact List, Customer Ledgers, Customer List, Customer Management Detail, Customer Master File List, Customer Sales History, Customer Transaction History, Invoice Register, Items Sold to Customers, Picklist Report, Prospect List, Quote Register, Sales Backorder Report and Sales Journal. List continues beyond visible area; remaining entries unknown.
- `rf2.png`, `rf3.png`: other visible categories include Accounts Payable, Payroll, Financial Statements, Inventory, Job Reports, Account Reconciliation, Time/Expense Reports, Company Reports and Report Groups. Their contents and outputs are unverified.
- `rf4.png`: General Ledger Trial Balance column dialog shows Columns and Fonts tabs; show/title/column-break controls and ordering controls. Visible column choices: General Ledger Account ID, Account Description, Current Balance as DR/CR, Account Type, Active/Inactive, Current Balance, Last Fiscal Year End Balance, Debit Adjustment, Credit Adjustment, Ending Balance and Reference. Filters control is visible; its options and effects are unknown.
- `rf5.png`: General Ledger Trial Balance **displayed** with account and debit/credit columns. `RESEARCH.md` records the period. No values are transcribed here. Calculation, completeness, report filters, drill-down, printing and reconciliation against an independent import remain unverified.

## Parity work still required

For each screen and report, capture safe test evidence for entry points, every field and default, validation, keyboard behavior, permissions, create/edit/delete, posting and reversal, error and recovery paths, and observable results. Verify report parameters, sorting, grouping, column changes, output and calculations against representative, non-sensitive fixtures. Record source steps, expected results, web-app test, actual result and differences; do not count untested items as parity.

Accounting rules, period boundaries and locks, rounding, tax, concurrency, audit history, security, import/export, backup-version support, and reconciliation of balances and transactions remain unverified. Screenshots do not establish coverage of purchasing, banking, inventory, payroll, jobs, financial statements or administration beyond visible navigation. Further evidence and independent accounting review are required before any completeness claim.
