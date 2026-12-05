# Job costing and time/expense help inventory

Status: **partial static help review; documented claims unverified; no parity established**. No private records, running company, report output or network inspected. Help may cover multiple editions; topic presence does not establish installed entitlement or correct behavior. This is not accounting advice.

## Evidence and scope

Case-sensitive paths below identify members of locally extracted `pchquan.chm` under `/tmp/sage-chm-pchquan/`; archive SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`. Extraction is temporary. [CHM inventory](CHM_INVENTORY.md) records CD provenance and unresolved installed-edition mapping. Topic bodies cited below were reviewed; report list entries without individual citations are list-only. [Initial inventory](INITIAL_PARITY_INVENTORY.md) separately records screenshot evidence. No runtime checks were performed.

## Job costing workflows

| Area and source | Help describes | Undocumented here / unverified |
|---|---|---|
| Structure: `JC01PCW/Overview_Job_Cost.htm`, `JC01PCW/Setting_up_a_Job_ID_with_Phases_and_Cost_Codes.htm` | Track job expenses and income by job ID, optionally by phase and cost type or cost code. Five cost types are labor, materials, subcontractor, equipment and other. Help marks phases and cost codes Complete and higher. Cost codes group similar costs within phases. | The phase/cost-code topic says one code per phase but gives examples with multiple codes; relationship and constraints require verification. Edition availability unverified. |
| Setup: `JC01PCW/SetUpaJob_56.htm`, `JC01PCW/Maintaining_the_Job_Ledger.htm` | Maintain → Job Costs → Jobs; enter ID and job information, optionally enable phases, save. Job ledger setup includes optional phases/codes, beginning balances and estimates. | Required fields, uniqueness, edits after use, permissions and audit history. |
| Beginning balances: `JC01PCW/Enter_Beginning_Balances_for_a_Job.htm` | General → Job Beginning Balances → Job Entries; date and expense or revenue amount, not both on one line. Multiple entries allowed; phase using cost codes requires a code. | G/L effect, date restrictions, reconciliation and correction behavior. |
| Estimates: `JC01PCW/Using_Job_Costing_for_Estimates.htm` | Maintain Jobs → Estimated Expenses & Revenues compares actuals with estimates; detailed estimates require phases or phase/code combinations. Lists Job Estimates, Estimated Job Expense and Estimated Job Revenues reports. | Estimate revisions, version history, formulas and date treatment. Report list uses slightly different singular/plural labels. |
| Cost allocation: `JC01PCW/Entering_different_types_of_costs_into_Peachtree.htm`, `JC01PCW/Maintaining_the_Job_Ledger.htm` | Inventory adjustments or sales invoicing for inventoried materials; purchases for non-inventoried materials, subcontractors and equipment; payroll job distribution or general journal for labor; general journal for overhead. Purchases, payments, invoices, journals, inventory adjustments and receipts accept job information. Help says quotes and orders reach job ledger only when converted/applied to invoice or purchase. | Posting timing, account selection, partial conversion, credits, reversal, taxes and rounding. |
| Defaults: `JC01PCW/JCO1PCW_Job_Defaults.htm` | Custom job fields; progress billing defaults No Progress Billing, Percent of Proposal, Percent of Contract, Percent Completion. Retainage accounts require corresponding G/L account types; help says retainage only for accrual companies. Labor burden defaults include percentage and debit/credit accounts used during payroll entry. | Actual calculations and entitlement. User guide marks billing/retainage and labor burden Construction only; see [help inventory](HELP_INVENTORY.md). Do not infer availability from bundled topic. |
| Removal: `JC01PCW/Delete_a_Job.htm` | Help describes immediate deletion with no transactions and inactive status for jobs with transactions. | Topic contradicts itself about later purge eligibility. Deletion, purge dependencies and retention remain unverified. |

## Time and expense workflows

Help marks these workflows Complete and higher; actual entitlement unverified.

| Area and source | Help describes | Undocumented here / unverified |
|---|---|---|
| Daily time: `TB01/Recording_Daily_Time_Tickets.htm` | Tasks → Time/Expense → Time Tickets; employee or vendor, customer/job/administrative, activity item, date and duration. Duration can be entered, calculated from start/end/break, or accumulated with timer; help says save/close blocked while timer runs. Billing types include employee, activity, override and flat fee; statuses Billable, Non-Billable, No Charge, Hold. Eligible employee hours can be applied in payroll. | Rate precedence, overnight and break handling, rounding, validation, payroll posting and permissions. Topic's manual-time wording is internally confusing; do not infer exact controls. |
| Weekly: `TB01/Recording_Time_Tickets_using_a_Weekly_Time_Sheet.htm` | Weekly Timesheet groups entries by employee/vendor and week; copy last week excludes hours; each daily duration creates a separate ticket. Employee pay level available; vendor pay level unavailable. | Help calls format both decimal and HOURS.MINUTES while giving 1.5 as 1 hour 30 minutes; input interpretation needs testing. Edits, duplicates and week boundaries unverified. |
| Expenses: `TB01/Entering_Expense_Tickets.htm` | Employee/vendor and customer/job/administrative, charge item, date, quantity, unit price and billing status. Employee ticket can be marked reimbursable. Billing amount calculated from inputs and editable except No Charge. | Whether recording creates accounting entries, reimbursement payment process, taxes and calculation/rounding. |
| Job linkage: `TB01/Job_Costing_and_Time_Billing.htm` | Help describes tracking billable/non-billable time and expenses by job, phase or cost code, payroll labor costs and consolidation by job. | Cost recognition, allocation, duplicate costs and reconciliation to payroll and G/L. |
| Invoicing: `TB01/Applying_Time_Tickets_to_Sales_Invoices.htm`, `TB01/Applying_Expense_Tickets_to_Sales_Invoices.htm` | Sales/Invoicing → Apply Tickets/Expenses lists unused Billable or No Charge tickets associated with customer. Job tickets require customer relationship as described in help. Select tickets, optionally consolidate and write amounts up/down; ticket/item description choice is available without consolidation. | Exact eligible relationships, partial billing, tax, posting, rounding, concurrent use, credits and status transitions. |
| Deletion: `TB01/Erasing_Time_Tickets.htm`, `TB01/Erasing_Expense_Tickets.htm` | Help distinguishes deleting unused tickets from purging used ones. It says deleting an invoice line leaves ticket marked used; deleting the entire invoice without first deleting its ticket line releases applied tickets. Time ticket payroll-used flag can be cleared as described. | Purge eligibility, audit consequences and actual invoice/payroll behavior unverified. Do not treat clearing a flag as reversing payroll. |

## Reports

`REP01/REP01_Job_Costing_Report_List.htm` lists Cost Code List, Estimated Job Expenses, Estimated Job Revenue, Job Costs by Type, Job Estimates, Job Ledger, Job List, Job Master File List, Job Profitability Report, Job Register, Job Retainage, Phase List, Unbilled Job Expense and Work in Progress. Cost Code List, Job Costs by Type and Phase List are marked Complete and higher. Names are list evidence only, not generated output.

`REP01/REP01_Time_Expense_Reports.htm` lists Time Ticket Register, Expense Ticket Register, Reimbursable Employee Expense, Ticket Listing by Customer, Tickets Recorded By, Employee Time, Payroll Time Sheet, Tickets by Item ID, Tickets used in Invoicing and Aged Tickets; marked Complete and higher. List does not establish output or availability.

| Body-reviewed source | Documented purpose and selected options | Unknowns |
|---|---|---|
| `REP01/JobLedger_914.htm` | Assigned job transactions and phase/job subtotals; optional payroll hours, date range, job ID/description sort, detail or G/L/job/phase/code summary, balance forward and zero-amount options. | Transaction inclusion, opening balances, posting status and reconciliation. |
| `REP01/JobProfitabilityReport_920.htm` | Job balances including income/expense for date range, beginning/end balances; job or description sort, same summary choices, balance forward and zero amounts. | Profit formula, returns, date boundaries and treatment of unbilled work. |
| `REP01/Job_Costs_by_Type.htm` | Estimated and actual expenses, estimated minus actual, estimated/actual units and difference by cost type; only jobs with phases; exact date, today or this period. | Unit difference direction, historical estimates and actual calculation. |
| `REP01/Time_Ticket_Register.htm`, `REP01/Expense_Ticket_Register.htm` | Recorded tickets, number, date, recorder, recipient, status and billing amount; date selection and ticket number/date sorting. | Default columns, all filters, status timing and totals. |
| `REP01/Employee_Reimbursable_Expense_report.htm` | Employee-reimbursable expense tickets, item IDs, customer information and billing amounts; date selection and employee ID sort. | Payment status, reimbursement amount vs billing amount and exclusion rules. |
| `REP01/Aged_Tickets_report.htm` | Unapplied time/expense tickets aged using Customer Defaults A/R aging brackets; as-of selection and summaries including customer, item, billing status, job/phase. | Aging basis, no-charge/hold inclusion, boundaries and historical reconstruction. |

Help describes Options, Columns and Fonts for report selection; defaults, full filters, drill-down, exports and actual calculations remain unverified. Listing a report is not proof it runs.

## Further evidence needed

Review remaining job fields, phase/code lifecycle, progress billing, retainage, labor burden, reimbursement, ticket editing, imports and individual report bodies. Resolve contradictory help with safe synthetic fixtures only if separately authorized. Verify access, validation, posting, reversal, period boundaries, concurrency and report calculations independently; no completeness or equivalence claim follows from static help.
