# Banking and cash management: help inventory

Status: **partial local help-body review; help claims only; behavior and parity unverified**. No private company data, application, bank connection or report output accessed. Help topics may describe multiple editions; their presence does not establish installed entitlement or current service availability.

## Evidence

Sources below are exact case-sensitive member paths in `pchquan.chm`, SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`, locally extracted under `/tmp/sage-chm-pchquan/`. Temporary extraction is not committed; CD provenance and reconstruction are in [compiled help inventory](CHM_INVENTORY.md). Prior screen observations are separate in [initial inventory](INITIAL_PARITY_INVENTORY.md). Every workflow and report statement below describes historical help, not observed behavior.

## Reconciliation workflows

| Workflow | Help describes | Unverified |
|---|---|---|
| Reconcile: `GL01/Reconcile_an_account_bank_statement_reconciliation.htm` | Tasks → Account Reconciliation; select any G/L account, statement date within current period and ending balance. Filter/sort listed transactions, clear statement items individually, all or by range. Outstanding items and an unreconciled difference are displayed; help says difference should be zero. Batch users should post first. OK preserves interrupted work; previous reconciliations can be edited by changing periods. | Eligibility, period boundaries, save with nonzero difference, posting state, permissions, concurrent edits and audit history. |
| First reconciliation: `GL01/GL01_Enter_Beginning_Transactions_in_Account_Reconciliation.htm` | Enter outstanding items included in G/L beginning balance but absent from statement, with amount, description, reference and date. Help says date must be in current or previous period; these items do not post to G/L and remain outstanding until cleared. | Validation, sign conventions, date restrictions, edits and interaction with later periods. |
| Interest, fees and adjustments: `GL01/Reconcile_an_account_bank_statement_reconciliation.htm` | Enter interest or service charge, date and offset account; Save records general journal entries. Adjust opens General Journal; save adjustment then clear resulting item. | Posting timing, duplicates, reversal, tax, permitted accounts and failure recovery. |
| Range and voids: `GL01/GL01_Clear_Range.htm`, `GL01/GL01_Account_Reconciliation.htm` | Clear Range accepts check-number endpoints and also clears deposits whose references fall in range. Overview says original voided check appears among checks/bank debits, reverse among deposits/bank credits. | Comparison ordering, endpoint inclusion and void auto-clear. AP void procedure separately claims both checks are cleared; see [AP inventory](AP_INVENTORY.md). Reconcile this apparent difference with fixtures, not assumptions. |
| Difference: `GL01/GL01_Acct_Rec_Unreconciled_Difference.htm` | Help describes difference using statement ending balance, G/L system balance, outstanding checks and deposits in transit. | Exact arithmetic signs, timing, rounding and treatment of each transaction type require testing. |
| Imported statements: `GL01/GL01_Account_Reconciliation.htm`, `GL02_OLB/Import_a_Bank_Statement_into_Peachtree.htm` | Help marks online banking Complete and higher; wizard describes bank connection or local file and OFX, QFX and Microsoft Money formats. Imported records can be autocleared against existing records or manually matched; interest and charges are included. | Supported file variants, match keys, duplicates, credentials, actual entitlement and service availability. No connection attempted. |
| Corrected statements: `GL02_OLB/import_a_corrected_bank_statement_into_peachtree.htm` | For current-period unmatched, uncleared records, help says reimport replaces corresponding records. Already matched and cleared records remain unless uncleared before reimport; matching then runs again. | Replacement identity, partial corrections, prior periods, duplicate handling and rollback. |

## Deposits and cash forecasting

| Workflow | Help describes | Unverified |
|---|---|---|
| Select for Deposit: `AR02_HDI/Enter_Bank_Deposits_and_print_Deposit_Tickets.htm` | Tasks → Select for Deposit lists receipts without deposit ticket IDs for selected cash account. Select receipts, date and suggested ID; save or print. Open existing deposits to modify or print. Customer Defaults controls when IDs are generated. Help specifies minimum Edit access to Receipts and/or Sales when user security applies. | Grouping, ID collisions, editing after clearing, posting and access enforcement. |
| Cash Flow Manager: `ANALYSIS/Using_the_Cash_flow_manager.htm`, `ANALYSIS/manipulating_the_cash_flow_manager.htm` | Analysis → Cash Flow Manager; select time frame and starting cash accounts, incoming/outgoing items and graph series. Change expected dates/amounts, selection and adjustment lines; help says these projection changes do not change actual system balances or transaction dates. Print or send to Excel. | Calculations, rounding, persistence, inclusion rules, permissions and export output. |
| Defaults: `ANALYSIS/Cash_flow_default_settings.htm` | Initial time frame next 14 days; active cash accounts checked; overdue invoices and bills displayed but unchecked; due invoices and purchases checked; balances graph checked. Save retains changed settings. | Defaults in installed edition, settings scope and whether saved projection survives refresh or data changes. |
| Open versus historical: `ANALYSIS/Open_vs_Historical.htm` | Open mode uses current open transactions and can save projection; historical mode uses up to last 12 months, fixed summarized types and cannot save projection. Purged data may be unavailable. | Mapping of historical dates, missing history and projection accuracy. |

## Reports and forms

Report descriptions and filters are documentation only; no output inspected. Column, font and format options do not prove actual defaults or totals.

| Source | Help claim | Unknowns |
|---|---|---|
| `REP01/AccountReconciliation_927.htm` | Last reconciliation; summary or detail with outstanding transactions; G/L account selection. | Meaning of last, saved versus unfinished state, historical results and totals. |
| `REP01/Current_Account_Reconciliation_Report.htm` | Reproduces current reconciliation window; two report pages for checks and deposits; current period or any of 24 open periods, summary and G/L account options. | Page layout, names, historical reconstruction and output. Help's debit/credit labels differ from overview; verify. |
| `REP01/Cash_Account_Register.htm` | Account Register transactions for chosen cash account; date options and sort by date, type, reference, payee, payment or receipt. Help warns purged or older closed-year data may be incomplete. | Opening balance, cleared status, date boundaries and totals. |
| `REP01/CashFlow_880.htm` | Statement of Cash Flow includes operating, investing and financing activities and net increase in cash; default current-month and year-to-date columns, period range options. | Classification, calculation, indirect/direct method and reconciliation to ledger. Distinct from Cash Flow Manager forecast. |
| `REP01/REP01_Account_Reconciliation_Reports.htm` | Lists Account Reconciliation, Account Register, Deposits in Transit, Outstanding Checks, Other Outstanding Items and Bank Deposit reports; notes direct deposit paychecks can display differently. | Individual report bodies and direct deposit treatment not reviewed here. |
| `AR02_HDI/Enter_Bank_Deposits_and_print_Deposit_Tickets.htm` | Deposit tickets can be printed from Select for Deposit. | Form layout, reprints and printer behavior. |

## Next evidence

Review remaining field, matching, register and report topics. Test only with confirmed synthetic company and statements: partial and duplicate matches, corrected imports, voids, deposits, fees, opening items, periods, nonzero differences, permissions and report-to-ledger totals. Record exact parameters and expected results. No completeness or parity claim follows from help alone.
