# Reporting architecture and definitions: help inventory

Status: **selected static help-body review, not verified behavior or parity**. Claims below describe historical Peachtree help, not tested output, accounting correctness, installed availability or entitlement. No private records, application, report output or network accessed. Paths are exact case-sensitive members of `pchquan.chm` (SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`), extracted locally under `/tmp/sage-chm-pchquan/`; extraction is temporary. Archive provenance and integrity limits: [CHM inventory](CHM_INVENTORY.md). Other editions and archives not compared. This is not an exhaustive body or link review.

## Selection and report architecture

| Help-described capability | Source topic |
|---|---|
| Reports & Forms selector separates Reports and Forms; report area on left controls list and descriptions on right. Help lists AR, AP, payroll, GL, financial statements, inventory, jobs, time/expense, reconciliation, company, Crystal Reports and report groups; it marks company reports Complete and higher. Forms include transaction documents and letters. | `REP02/REP02_Select_a_Report_Window.htm` |
| Options select filters and sort; choices differ between reports and statements. Report options can include date or period, sort, summary and multiple filters. Some filters offer all/range, multiple records or equal-to; available options depend on report. Account segment wildcard `*` represents one position, not all remaining positions. | `REP02/FilteringaReport_Form_orFinancialStatement_106.htm`; `REP01/Report_Options.htm`; `REP02/FinancialStatements_109.htm` |
| Report groups combine reports, statements and views for batch printing; Group window adds/removes entries and saves a named group. | `REP02/Set_Up_a_Report_Group.htm` |
| Financial statement amounts may drill down to detailed GL and then transaction windows. Help excludes summary/rollup-only, debit/credit-only, budget and closed-year transaction amounts from this drill-down; editing transactions is conditional on permission. This is not a claim about every report. | `FINSTAT/Drill_Down_from_Amounts_in_Displayed_Financial_Statements.htm` |

## Customization and persistence

- Report design describes resizing columns, choosing fields, titles, order and fonts; manual page breaks are not available in that workflow. Columns tab provides Show, Title and Column Break controls and field ordering. Sources: `REP02/Design_a_Report.htm`; `REP02/Format_Report_Fields.htm`.
- Help says Save As stores a customized report or statement with name and description in the report list; predefined reports cannot be overwritten and require another name. Cross-company copying is documented separately; storage format, scope, conflict rules and permissions are unverified. Sources: `REP02/REP02_Save_Customized_Reports_or_Financial_Statements.htm`; `REP02/Copy_a_Report_Format_from_One_Company_to_Another.htm` (copy topic not body-reviewed here).

## Financial statement definitions

- Design window uses text, column, line and total objects, with row ordering and copy/cut/paste. Column definitions precede line objects. Wizard process lists name, headers/footers, date range and account masking, column properties/options, fonts, formatting and printer. Sources: `FINSTAT/FINSTAT_Financial_Statement_Design_Window.htm`; `FINSTAT/Financial_Statement_Wizard_Design_Process.htm`.
- Column tool describes up to 30 columns, optional printing, and Account ID, Balance, Activity, Description, Percentage, Ratio, Text, Year to Date activity and Formula contents. Formula wizard describes two columns or one column and constant, using addition, subtraction, multiplication or division; rounding options refer to a rounding account in GL defaults. Exact calculations and rounding effects remain unverified. Sources: `FINSTAT/FINSTAT_Column_Description_Tool.htm`; `FINSTAT/Financial_Statement_Wizard_Set_Up_a_Formula_Column.htm`.
- Line definitions specify account range and types, detail, summary or rollup, and display formatting; help says reverse sign changes presentation, not calculation. Total tool describes levels 1–8 for subtotals and 9 for grand total, resetting that level and lower levels when used. Exact accumulation and account-selection semantics need tests. Sources: `FINSTAT/FINSTAT_Line_Description_Tool.htm`; `FINSTAT/FINSTAT_Total_Tool.htm`.

## Output and exports

- PDF: selector Send To > PDF prompts for filters and a save location; display/design mode offers a PDF button. Help describes different default directories and filenames for these paths. Formatting preservation is a vendor claim, not tested. Source: `REP02/Create_a_PDF_Version_of_a_Report_or_Financial_Statement.htm`.
- Excel: help describes creating a workbook or adding a worksheet, freeze panes, header placement and layout choices; automatic column filtering requires raw layout, while layout choice is marked Complete and higher. Help requires installed Excel versions as specified historically; current compatibility unverified. Source: `MICROSOFT/MICROSOFT_Copy_a_Peachtree_Accounting_Report_to_a_Microsoft_Excel_Spreadsheet.htm`.
- Clipboard: displayed report or statement data can be copied to another application; hidden title information is still copied, including company name, date and filter criteria. Treat output as potentially sensitive. Source: `REP02/Copy_a_Report_to_the_Windows_Clipboard.htm`.
- Print to file uses a Generic/Text-Only printer driver; help warns formatting may need reapplication. This is distinct from structured data export. Source: `REP02/Print_a_Report_to_a_File.htm`.

## Coverage and unverified questions

[Initial parity inventory](INITIAL_PARITY_INVENTORY.md) separates earlier screen observations from help claims. Area-specific report candidates and workflows: [GL](GENERAL_LEDGER_HELP_INVENTORY.md), [AR](AR_INVENTORY.md), [AP](AP_INVENTORY.md), [items](ITEMS_INVENTORY.md), [payroll](PAYROLL_INVENTORY.md), [jobs](JOBS_INVENTORY.md), [banking](BANKING_INVENTORY.md), [administration](ADMIN_INVENTORY.md). [Report topic metadata](REPORT_TOPIC_METADATA.md) provides mechanical candidates and all extracted HTML titles, not a verified catalog. Examples of individual report claims include Aged Payables and Balance Sheet in [CHM inventory](CHM_INVENTORY.md).

Unknown: complete report/form catalog by edition; selector defaults and access rights; available filters and columns per report; saved settings, group ordering and portability; statement definition storage and versioning; account masks, date boundaries, signs, totals, budgets and rounding in actual output; drill-down restrictions and side effects; export fidelity, file types, encodings, overwrite behavior and failure recovery; security and sensitive information in every output. No CSV report export is established by these topics. Test with synthetic data and independent accounting reconciliation before claiming compatibility or parity.
