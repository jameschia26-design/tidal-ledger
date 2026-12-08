# General Ledger: scoped help evidence

Status: **documentation claims only; behavior and parity unverified**. Partial body review, not a complete ledger or report catalog. No application, VM, network, private company data or report output inspected for this work. Edition entitlement, defaults, permissions, validation, posting effects, calculations, errors and recovery all require independent testing with safe fixtures.

## Source and links

Links below point to exact extracted HTML topics in local `/tmp/sage-chm-pchquan/`; they are temporary local files, not repository attachments, and may disappear. They come from `pchquan.chm` (SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`), extracted from the Peachtree 2010 CD cabinet. See [compiled help inventory](CHM_INVENTORY.md) for extraction provenance, version and limitations. Paths after the extraction directory are exact case-sensitive CHM member paths; reconstruct the extraction if temporary files are removed. Documentation is not proof that this member maps to the installed edition. Prior screenshot observations remain separate in [initial inventory](INITIAL_PARITY_INVENTORY.md).

## Workflow candidates

| Candidate | Help describes | Verification still needed |
|---|---|---|
| Account maintenance | [Maintain Chart of Accounts](file:///tmp/sage-chm-pchquan/GL01/GL01_Maintain_Chart_of_Accounts.htm) describes adding accounts, account type, description changes and deletion; header includes ID, description and inactive. | Required types/accounts, deletion restrictions, inactive behavior, history and permissions. |
| Opening balances and prior adjustments | [Beginning balances](file:///tmp/sage-chm-pchquan/GL01/GL01_Enter_Beginning_Balances.htm) and [prior-period adjustments](file:///tmp/sage-chm-pchquan/GL01/Enter_Prior_Period_Adjustments.htm) distinguish paths by whether transactions were posted; both describe a running balance that affects subsequent periods. | Allowed periods, out-of-balance handling, closing boundaries and accounting effects. |
| Journal entry and reversal | [Record entry](file:///tmp/sage-chm-pchquan/GL01/Record_a_General_Journal_entry.htm) describes date, reference, account, debit or credit, description and optional job; save when out-of-balance is zero. [Reversal](file:///tmp/sage-chm-pchquan/GL01/Enter_a_reversing_General_Journal_entry.htm) describes an opposite entry in the next period, not directly editable, with recurrence disabled. | Limits, validation, edit/delete, generated-entry lifecycle, period boundaries and resulting balances. |
| Posting and unposting | [Post](file:///tmp/sage-chm-pchquan/GL01/Post_Journal_Entries_to_the_General_Ledger.htm) describes real-time, SmartPosting and batch methods; batch selection includes future-dated transactions. [Unpost](file:///tmp/sage-chm-pchquan/GL01/Unpost_Journal_Entries_from_the_General_Ledger.htm) describes batch/SmartPosting removal from current period forward and network-user prerequisites. | Mode availability, timing, concurrent edits, failure recovery, locks and actual report effects. Unpost topic wording about removal is inconsistent; do not infer exact mechanics. |
| Budgets | [Blank budget](file:///tmp/sage-chm-pchquan/GL01/Create_a_Budget_-_Start_with_a_Blank_Budget.htm) describes account filtering and four fiscal years; steps 1–3 marked Premium and higher. [Maintain accounts](file:///tmp/sage-chm-pchquan/GL01/GL01_Maintain_Chart_of_Accounts.htm) also describes budgets based on actuals or prior budgets. | Edition restrictions, allocation, rounding, history, edit rights and report reconciliation. |

## Report candidates

Entries below summarize topic bodies, not observed reports. Test date and period boundaries, inactive/zero accounts, filtering, sorting, columns, rounding, drill-down and reconciliation before treating any as implemented. Topics warn historical output may be inaccurate after purging or for years closed before Peachtree 2009; applicable conditions vary by topic.

| Candidate | Documented scope and selected options |
|---|---|
| [Chart of Accounts](file:///tmp/sage-chm-pchquan/REP01/ChartofAccounts_866.htm) | Lists accounts; date/period, account ID or description sort, segment/mask and zero-amount options. |
| [General Journal](file:///tmp/sage-chm-pchquan/REP01/GeneralJournal_868.htm) | Journal entries in debit/credit format; date choices, date/reference/account sort and summary option. |
| [General Ledger](file:///tmp/sage-chm-pchquan/REP01/GeneralLedger_870.htm) | Entries by date or period range; detail or summary by day, journal, period or transaction; optional suppression of period subtotals. |
| [General Ledger Trial Balance](file:///tmp/sage-chm-pchquan/REP01/GeneralLedgerTrialBalance_872.htm) | Account balances as of selected date or period; account ID/description sort, zero-account and segment/mask options. Formulas and inclusion rules unverified. |
| [Working Trial Balance](file:///tmp/sage-chm-pchquan/REP01/WorkingTrialBalance_874.htm) | Describes printed spaces for manual adjustment information; date/period, sort and zero-account options. Whether adjustments can be entered or posted from report is unverified. |
| [Budget Report](file:///tmp/sage-chm-pchquan/REP01/Budget_Report.htm) | Budget amounts by account and period; budget selection and range within at most four consecutive fiscal years. Premium and above: one budget at a time. |
| [Account Variance Report](file:///tmp/sage-chm-pchquan/REP01/Account_Variance_Report.htm) | Premium and higher per help; budget versus actual amount and percentage, with actual-minus-budget, budget-minus-actual or account-type-dependent favorable/unfavorable selection. Percentage formula and zero denominator unverified. |

## Next evidence

Use non-sensitive fixtures to record entry points, field defaults, permissions, validation, period transitions, posting/reversal and recovery; compare report parameters and totals against independently calculated results. Inspect remaining linked help and edition conditions before widening scope. No parity claim follows from documentation alone.
