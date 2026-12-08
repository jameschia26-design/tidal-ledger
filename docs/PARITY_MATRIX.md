# Parity matrix — workflow parity scope (look/feel/placement/navigation)

Status: evidence inventory, not a parity certification. Workflow parity means
look, feel, placement and navigation, not calculation or outcome parity.
**No comprehensive comparative testing between this preview and Peachtree
has been performed.** Observations below concern the cited evidence, not
verified equivalence in the preview. No accounting advice.

Since this matrix began, the preview gained a transaction engine: sales invoices,
receipts, vendor bills and payments create balanced journal entries against the
company's own chart, and reports read them. Customer and vendor credit memos post the
reverse entry (credit A/R with income and tax debits; debit A/P with an expense credit),
and an applied credit lowers the open invoice or bill while any excess stays unapplied. Cash-account selection is available
where a document credits or debits cash. Screens the reference refuses to open are
reconstructed from help topics and dialog resources and labelled as reconstructed;
they are not captured parity.

| Area | Features inventoried | Reports inventoried | Observed behavior | Explicit unknowns | Sources |
|---|---|---|---|---|---|
| Startup, company select, restore | Open/Create/convert links; company list/browse; restore wizard screens | None | Restored company opened; trial balance displayed Sep 2026; synthetic fixture Dec 2026 balances displayed | Open/create/convert errors; permissions; restore options/overwrite/failures; version compatibility | INITIAL_PARITY_INVENTORY.md; RESEARCH.md; BACKUP_COMPATIBILITY.md; synthetic-clone-attempt.md |
| General Ledger | Chart maintain; beginning balances; prior adjustments; journal entry/reversal; post/unpost; budgets | Chart; General Journal; General Ledger; GL Trial Balance; Working Trial Balance; Budget; Account Variance | Synthetic Dec 5 journal 1000/3000 1250.00; Dec 31 trial totals 1250.00 DR/CR; Dec 1-4 export empty; Dec 5 export 2 rows | Posting modes; validation; edit/delete; period locks; rounding; retained earnings; purge; drill-down | GENERAL_LEDGER_HELP_INVENTORY.md; TRIAL_BALANCE_SPEC.md; CSV_EXPORT_INVESTIGATION.md; SYNTHETIC_EXTRACTION.md |
| Receivables | Customers/prospects; defaults; beginning balances; product invoice; payments; finance charges; deposits | AR list in selector; Aged Receivables; Cash Receipts; Customer Ledgers/Lists; Sales Journal etc | None; selector list only | Numbering; tax/discount; allocation; reversals; permissions | AR_INVENTORY.md; INITIAL_PARITY_INVENTORY.md |
| Sales taxes | Tax wizard; tax and agency setup; agency payable account; invoice tax | Sales Tax summary deferred | Choice, new-tax and View All Sales Taxes windows; one tax can split its rate across agencies; invoice tax is computed from the selected rate and posted to each agency's payable account; a customer credit memo debits the same agency accounts | Captured agency-entry page; inactive taxes; report and remittance | CAPTURE_MATRIX.md; WORKFLOW_PARITY.md |
| Credit memos | Customer and vendor credit memo forms; apply to invoice or bill; unapplied excess | Ledger and aging pick the applied credit up through the open balance | Both captured forms open from the Lists and Tasks entries; a saved credit posts and caps its application at the open balance, leaving the rest unapplied | Freight, other applied receipts/payments, refund paths, per-line GL accounts, print and journal preview | CAPTURE_MATRIX.md; WORKFLOW_PARITY.md |
| Payables | Vendors; beginning balances; PO; receive; purchase; pay; voids | AP category listed; contents unverified | None | Matching; costs; rounding; closure; approvals | AP_INVENTORY.md |
| Inventory/items | Item setup/classes/defaults; beginning balances; purchase/sale; assemblies; serials | Inventory category listed; Serial History; Sales Rep reports named | None | Costing; layers; rounding; edition limits | ITEMS_INVENTORY.md |
| Payroll | Pay types; employees; beginning balances; payroll entry; manual checks; tax forms | Payroll category listed; Quarter/Yearly Earnings; Employer/Tax/Exception reports named | None | Calculations; tax versions; posting timing; subscription availability | PAYROLL_INVENTORY.md |
| Jobs/time | Jobs; phases/codes; estimates; cost entry | Job/Time-Expense categories listed | None | Phase/code constraints; revisions; formulas | JOBS_INVENTORY.md |
| Banking | Reconciliation; beginning transactions; interest/fees; clear range | Reconciliation category listed | None | Period boundaries; nonzero save; voids; audit | BANKING_INVENTORY.md |
| Admin/security | Users/roles; company create/maintain; periods; backup/restore; year-end/purge | Company Reports category listed | None | Permission matrix; recovery; locks; deletion | ADMIN_INVENTORY.md; BACKUP_COMPATIBILITY.md |
| Reporting framework | Selector; filters/sort; groups; statements; customization; save/copy | Financial Statements; Report Groups named | Column dialog choices observed; one GL Trial Balance displayed, values not transcribed here | Defaults; filters per report; formulas; rounding; drill-down limits; saved settings | REPORTING_INVENTORY.md; INITIAL_PARITY_INVENTORY.md |
| Forms/printing | Customer/vendor/payroll forms; batch print; preview; PDF/Excel/clipboard claims | Forms list observed; batch-printable forms named | None | Numbering; duplicates; export fidelity; encodings | FORMS_INVENTORY.md |
| Integrations/import-export | Select/map; import; export; failures/duplicates; migration limits; external services | None verified as CSV export | Chart CSV 3 accounts; Journal CSV header + 2 rows; chart, party and type exports import; control-account reconciliation added; date filters tested Dec 1-4/Dec 5 | Full field catalog; atomicity; encoding; other modules; service availability | INTEGRATIONS_INVENTORY.md; CSV_EXPORT_INVESTIGATION.md |
| Backup compatibility | Backup/restore options; conversion paths; version notes | None | One working-copy .ptb ZIP with DAT + DDF; Details.ini dict version recorded | All other versions/editions; attachments/forms; damage handling; restore completeness | BACKUP_COMPATIBILITY.md; CHM_INVENTORY.md; HELP_INVENTORY.md |
| Auth | Reference: password+email code; Google SSO | None | Live browser email-code sign-in completed (202 → code → 200 `signed_in`, startup and saved-company API loaded); Google start uses the registered callback and the operator confirmed live Google sign-in | Enrollment; persistence review; account recovery | AUTH_DESIGN.md; AUTH_STATUS.md |

The synthetic preview contains shell, startup/open, module homes, lists, forms, journal, reports, drills, reconciliation and pay entry. These are implementation candidates, not verified workflow parity; see [workflow scope](WORKFLOW_PARITY.md).

Known gaps include simplified sales, purchasing and time workflows; preview-only aspects of 1099, costing, assemblies and voids; no sales-tax summary report yet; missing saved layouts, Excel/PDF and batch print; and unestablished locks, permissions, audit and purge. Compare each workflow against Peachtree before claiming parity.

Import and authentication remain project requirements, not exclusions. Backup inspection is not accounting import or restore; preview sign-in does not protect the workspace. Backup record import remains outstanding; deployment is live at `fig-tree.goodsoil.cc` and both live sign-in methods are verified (emailed code in a browser, Google OIDC through the registered callback).
list-export import reconciles control accounts against party balances. Calculation and outcome parity are not the definition of workflow parity.

Menu cleanup under cards 254, 256 and 257 removes only unavailable stubs: Proposals, the deferred Collection/Payment/Financial Managers and Business Analytics (Analysis menu and the Company home shortcut), and Daily Register, Internal Accounting Review and Report Styles. Cash Flow Manager remains available under Analysis because it is implemented.
