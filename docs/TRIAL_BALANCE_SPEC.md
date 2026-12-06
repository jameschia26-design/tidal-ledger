# General Ledger Trial Balance — Peachtree 2010

Scope: local extracted help, plus existing observation notes. Help citations below are relative to `/tmp/sage-chm-pchquan/`; links to repository notes describe prior observations, not new testing. No guest or company data accessed for this investigation.

## Documented in help

- **Purpose:** shows each account and its balance as of the selected date or period. Options controls report criteria. [General Ledger Trial Balance](file:///tmp/sage-chm-pchquan/REP01/GeneralLedgerTrialBalance_872.htm)
- **Dates:** report-specific topic lists a specific period, specific date, or today. A separate feature topic explicitly includes this report among those supporting custom date ranges spanning multiple periods within the two open fiscal years, including ranges crossing a year boundary. It does not explain how a range's start affects trial-balance figures; do not assume period movement rather than an as-of balance. [Report topic](file:///tmp/sage-chm-pchquan/REP01/GeneralLedgerTrialBalance_872.htm); [Custom Date-Range Filtering](file:///tmp/sage-chm-pchquan/NEWFEATR/Custom%20Date-Range%20Filtering.htm)
- **Historical warning:** a range containing purged transactions may produce incorrect information; purged transactions can exist only in closed years. Closed years closed before Peachtree 2009 were not retained for reporting, so ranges including them may also be incorrect. [Report topic](file:///tmp/sage-chm-pchquan/REP01/GeneralLedgerTrialBalance_872.htm)
- **Sort:** account ID or description. **Zero accounts:** checking “Include Accounts with Zero Amounts” includes accounts with nothing in them; default not stated. [Report topic](file:///tmp/sage-chm-pchquan/REP01/GeneralLedgerTrialBalance_872.htm)
- **Account segment filter:** Department Mask limits information using a mask; examples `*****01` for department 01 and `****M**` for main branch. In Premium and higher, configured Account Segments replace Department Mask: select segment description in Type, enter From and To, optionally use wildcards. Exact wildcard and range boundary semantics are not specified in this topic. [Report topic](file:///tmp/sage-chm-pchquan/REP01/GeneralLedgerTrialBalance_872.htm)
- **Columns and presentation:** Columns chooses fields and breaks; generic report controls include Show, Title, Column Break, column order, and Move Up/Down. Fonts controls headings/body and supports special codes including current period, today's date, as-of date and company name. Help does not enumerate this report's fields. [Report topic](file:///tmp/sage-chm-pchquan/REP01/GeneralLedgerTrialBalance_872.htm); [Columns tab](file:///tmp/sage-chm-pchquan/REP02/REP02_Report_Fields_tab.htm)
- **Display:** double-click uses saved filter, field and font options. Displayed reports offer Options, Columns, page setup and Print. Generic report behavior; not proof every action was tested for this report. [Display a report](file:///tmp/sage-chm-pchquan/REP02/Display_a_Report_Onscreen.htm)

## Previously observed, not established by help

- Prior column-dialog notes list: General Ledger Account ID, Account Description, Current Balance as DR/CR, Account Type, Active/Inactive, Current Balance, Last Fiscal Year End Balance, Debit Adjustment, Credit Adjustment, Ending Balance, Reference. These are observed choices, not confirmed defaults or definitions. That observation was not identified as synthetic; no values were transcribed. [Prior inventory](INITIAL_PARITY_INVENTORY.md)
- **Synthetic case:** accrual, real-time posting, monthly periods, fiscal year beginning January 2026. A Dec 5 journal debited 1000 Synthetic Cash and credited 3000 Synthetic Capital by 1,250.00 each. Display as of Dec 31 showed those amounts and equal debit and credit totals of 1,250.00. Account 3100 Synthetic Retained Earnings was not displayed; the filter settings were not recorded. This is one displayed result, not independent extraction or reconciliation. [Fixture and report notes](synthetic-clone-attempt.md); [confirmation and limits](SYNTHETIC_EXTRACTION.md)

## Unverified gaps

- Complete filter list, default selections, exact date controls, period boundaries, date inclusivity, range-start behavior, and behavior outside open years.
- Default columns and headings, field formulas/sign conventions, adjustments and reference meaning, total and rounding rules, zero/inactive account treatment and sort tie-breaking.
- Mask wildcard syntax and segment range boundaries; effect of filters on totals; drill-down, export, saved customization and print behavior specific to this report.
- Posting status, prior-year closing, retained earnings, corrections, purges and backdated entries: effects on balances and historical reports. One synthetic result cannot establish these rules or completeness.
