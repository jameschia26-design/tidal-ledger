# Peachtree 2010 compiled help inventory

## Evidence and limits

Static documentation evidence only. All descriptions below are **help's claims**, not verified behavior, accounting results, installed availability, current legal compliance, or working online services. Some topics describe multiple editions or industry products; presence in a file does not establish entitlement. No VM, installer, company data, application execution, or production configuration used.

Source: CD copy `peachtree-vm/shared/PTCD/peachw/install/Data1.cab`, identified as version `17.0.00.0724` by CD `peachw/VerInfo.txt`. Four previously extracted cabinet members from the work described in [HELP_INVENTORY.md](HELP_INVENTORY.md) were decoded. SHA-256 identifies the actual inputs; duplicate-suffixed cabinet members and installed-file mappings remain unresolved.

| Member | SHA-256 | Extracted files | HTML topics |
|---|---|---:|---:|
| `peachw.chm` | `fa28561db9a6975a7d8818cbf88a9df0fe38f6133238555d675608e0652554b4` | 3,297 | 2,822 |
| `pchquan.chm` | `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827` | 3,417 | 2,942 |
| `business.chm` | `52cd0e26d539275317658f38bb0b5d562c87330e76c75b41405c9e7d5fc8afd2` | 825 | 770 |
| `pcrystal.chm` | `dbd7cebf06ce22497474d5a94ef00ec99e15b2d78e9866b06c6a04ffc9ad1a80` | 121 | 59 |

Method: downloaded Ubuntu `libchm-bin` and `libchm1` packages, unpacked into `/tmp` with `dpkg-deb -x`, and ran `extract_chmLib` with a temporary `LD_LIBRARY_PATH`; no system installation. HTML titles and selected bodies inspected locally with Python/BeautifulSoup. Counts include duplicate or auxiliary HTML, not unique topics. Both primary help files contain `_Temp.hhc` and `_Temp.hhk`; business and Crystal help contain their own `.hhc` and `.hhk`. Their presence was checked, but the full navigation trees, index links, images, scripts and cross-CHM links were not systematically validated. Extracted files remain temporary, not committed. Topic citations below are archive member paths, not links to files in this repository. `Q:` means `pchquan.chm`, `B:` means `business.chm`, `C:` means `pcrystal.chm`; paths are case-sensitive. `peachw.chm` was extracted and counted, not systematically compared against Q. No exhaustiveness or exact installed edition mapping is claimed.

## Functional inventory: selected body review

- **Customer defaults.** Help describes terms, sales and discount GL accounts, invoice aging, custom field labels, finance charge rules and payment methods. Defaults are described as templates for new records and transactions. Source: `Q:AR01/AR01_Customer_Defaults.htm`.
- **Vendor defaults.** Help lists terms, purchasing and discount GL accounts, aging, custom labels and 1099 settings associating payments with GL accounts. Source: `Q:AP01/AP01_Vendor_Defaults.htm`.
- **Inventory costing.** Help names average, LIFO, FIFO and specific unit, marking specific unit Premium and higher. Its advice that items generally use the same costing method is documentation, not accounting advice or a tested restriction. Source: `Q:IN01/CostingMethod_428.htm`.
- **General journal reversals.** Help describes optional reversals on the first day of the next accounting period, exchanging debits and credits, and says the generated reversal cannot be edited directly; it describes saving when out of balance is zero and disabling recurrence for reversals. Source: `Q:GL01/Enter_a_reversing_General_Journal_entry.htm`.
- **Job cost types.** Help lists labor, materials, equipment, subcontractors and miscellaneous other costs; it describes assigning a type to each cost code or phase without cost codes, and marks the feature Complete and higher. Source: `Q:JC01PCW/Cost_Types.htm`.
- **Security and audit.** Help describes company user profiles, audit trail, reconciliation and backup/restore as security measures, marking audit trail Complete and higher. Audit topic lists system date/time, user if available, action, window or system function, transaction ID/reference and amount where applicable; examples include record changes, voids, reconciliation, imports, batch posting/unposting, year close and backup. These are historical vendor claims, not a security assessment; its historical PCI statement is not evidence of present compliance. Sources: `Q:USERS/Peachtree_Security_Overview.htm`, `Q:ADMIN/ADMIN_What_Audit_Trail_Tracks.htm`.
- **Year-end.** Wizard process topic links close options, fiscal reports, internal accounting review, backup, new open fiscal years, confirmation and closing. Sequence and prerequisites require further body review. Source: `Q:YEAREND/The_Year_End_Wizard_Process.htm`.
- **Aged Payables.** Help describes outstanding payables by aging category, with invoice-date or due-date basis selected in vendor defaults, report date choices, filters, columns and fonts. Specific filter values and formulas are not enumerated in this topic. Source: `Q:REP01/AgedPayables_812.htm`.
- **Balance Sheet.** Help lists asset, liability and capital totals, date range and formatting choices, including zero amounts and margins. Treat categories as help's description, not proof of actual report output. Source: `Q:REP01/BalanceSheet_877.htm`.
- **Internal Accounting Review drill-down.** Help describes opening a flagged transaction in its task window and, if allowed, changing it; refresh updates the review after an edit. This topic concerns the review specifically, not all reports. Source: `Q:REP02/Drill_down_to_detail.htm`.
- **Financial statement formulas.** Wizard topic describes a formula column using two columns or a column and constant, with add/subtract/multiply/divide, alignment and rounding options. It associates rounding errors with an account in General Ledger Defaults; semantics require independent verification. Source: `Q:FINSTAT/Financial_Statement_Wizard_Set_Up_a_Formula_Column.htm`.

## Additional topic map: titles only

These paths show documented topics, not body-reviewed rules or actual availability.

| Area | Example topic paths |
|---|---|
| Receivables | `Q:AR01/AR01_Maintain_Customers_Prospects.htm`; `Q:AR01/AR01_Maintain_Memorized_Sales_Invoices.htm`; `Q:AR01/AR01_Customer_ID_Receipts.htm`; `Q:AR01/AR01_Invoice_Number_Sales_Invoicing.htm` |
| Payables | `Q:AP01/AP01_Maintain_Vendors.htm`; `Q:AP01/AP01_Purchase_Orders.htm`; `Q:AP01/AP01_Purchases_Receive_Inventory.htm`; `Q:AP01/AP01_Write_Checks_window.htm`; `Q:AP01/1099_Settings.htm` |
| Inventory | `Q:IN01/BillofMaterials_448.htm`; `Q:IN01/Build_Unbuild_Assemblies_window.htm`; `Q:IN01/Enter_Inventory_Adjustments.htm`; `Q:IN01/Editing_a_Serial_Number_that_was_Entered_Incorrectly.htm` |
| Ledger and banking | `Q:GL01/BeginningBalances_404.htm`; `Q:GL01/Enter_Prior_Period_Adjustments.htm`; `Q:GL01/GL01_Account_Reconciliation.htm`; `Q:GL01/Create_a_Budget_-_Start_with_a_Blank_Budget.htm` |
| Administration | `Q:ADMIN/ADMIN_Back_Up_Company.htm`; `Q:ADMIN/ADMIN_Data_Integrity_Check_Repair.htm`; `Q:ADMIN/ADMIN_Unattended_Backup.htm`; `Q:USERS/New_Role.htm`; `Q:USERS/Password_Options.htm` |
| Reports | `Q:REP02/FilteringaReport_Form_orFinancialStatement_106.htm`; `Q:REP02/Create_a_PDF_Version_of_a_Report_or_Financial_Statement.htm`; `Q:REP02/Copy_a_Report_Format_from_One_Company_to_Another.htm`; `Q:FINSTAT/Financial_Statement_Wizard.htm` |
| Business-specific examples | `B:Accounting/Accounting_coa.htm`; `B:Accounting/Tracking_Time_Accounting.htm`; `B:Advertising/Client_Escrow_Funds_Advertising.htm`. Other industry directories exist; examples are not company records. |
| Crystal Reports | `C:DDFs/A_List_of_Data_Files.htm`; `C:DDFs/Chart_of_Accounts_Fields.htm`; `C:DDFs/Customer_Fields.htm`; `C:DDFs/Audit_Trail_Fields.htm`; `C:Crystal_Reports_for_Peachtree_Help.htm`. These are documentation topics, not proof of current schema, connection security or compatibility. |

## Report-topic title inventory

The following is a mechanical title sweep of `Q:REP01/*.htm`, excluding obvious topic indexes and generic instructions. Each title is cited by its exact member path. Titles may describe financial statements, journals or industry-specific reports, not necessarily stock reports available in a particular edition. Duplicate-looking names are retained. No body review is implied except Aged Payables and Balance Sheet above. This is not a complete report/form catalog: relevant entries can live elsewhere, and filename/title mismatches are deliberately preserved.

| Help title | Member in `pchquan.chm` |
|---|---|
| 1099 Vendor Report | `Q:REP01/1099_Vendor_Report.htm` |
| Account Variance - Dual Budgets | `Q:REP01/Account_Variance_-_Dual_Budgets.htm` |
| Account Variance Report | `Q:REP01/Account_Variance_Report.htm` |
| Account Reconciliation Report | `Q:REP01/AccountReconciliation_927.htm` |
| Account Register (Report) | `Q:REP01/AccountRegister_929.htm` |
| Aged Tickets Report | `Q:REP01/Aged_Tickets_report.htm` |
| Aged Payables Report | `Q:REP01/AgedPayables_812.htm` |
| Assemblies Adjustment Journal (Report) | `Q:REP01/AssembliesAdjustmentJournal_887.htm` |
| Assemblies List (Report) | `Q:REP01/AssembliesList_885.htm` |
| Balance Sheet/Budgets (Financial Statement) | `Q:REP01/Balance_Sheet_Budgets_Financial_Statement.htm` |
| Balance Sheet (Financial Statement) | `Q:REP01/BalanceSheet_877.htm` |
| Bill of Materials Report | `Q:REP01/Bill_of_Materials_Report.htm` |
| Budget Report | `Q:REP01/Budget_Report.htm` |
| Buyer Report | `Q:REP01/Buyer_Report.htm` |
| Cash Account Register (Report) | `Q:REP01/Cash_Account_Register.htm` |
| Cash Disbursements Journal (Report) | `Q:REP01/CashDisbursementsJournal_814.htm` |
| Cash Flow (Financial Statement) | `Q:REP01/CashFlow_880.htm` |
| Cash Receipts Journal (Report) | `Q:REP01/CashReceiptsJournal_777.htm` |
| Cash Requirements Report | `Q:REP01/CashRequirements_816.htm` |
| Chart of Accounts (Report) | `Q:REP01/ChartofAccounts_866.htm` |
| Check Register (Accounts Payable) | `Q:REP01/CheckRegister_818.htm` |
| Check Register (Payroll) | `Q:REP01/CheckRegister_841.htm` |
| Component Use List (Report) | `Q:REP01/Component_Use_List.htm` |
| Contact List Report | `Q:REP01/Contact_List_Report.htm` |
| Cost Code List (Report) | `Q:REP01/Cost_Code_List_report.htm` |
| Cost of Goods Sold Journal (Report) | `Q:REP01/CostofGoodsSoldJournal_889.htm` |
| Current Account Reconciliation Report | `Q:REP01/Current_Account_Reconciliation_Report.htm` |
| Current Earnings Report | `Q:REP01/Current_Earnings_Report.htm` |
| Customer Transaction History Report | `Q:REP01/Customer_Invoice_Detail_Report.htm` |
| Customer Ledgers (Report) | `Q:REP01/CustomerLedgers_779.htm` |
| Customer List (Report) | `Q:REP01/CustomerList_781.htm` |
| Customer Master File List (Report) | `Q:REP01/CustomerMasterFileList_783.htm` |
| Daily Register | `Q:REP01/Daily_Register.htm` |
| Deposits in Transit Report | `Q:REP01/DepositsinTransit_931.htm` |
| Electronic Payment Register | `Q:REP01/Electronic_Payment_Register.htm` |
| Reimbursable Employee Expense Report | `Q:REP01/Employee_Reimbursable_Expense_report.htm` |
| Employee Time Report | `Q:REP01/Employee_Time_report.htm` |
| Employee List (Report) | `Q:REP01/EmployeeList_843.htm` |
| Estimated Job Expenses Report | `Q:REP01/Estimated_Job_Expenses.htm` |
| Estimated Job Revenue Report | `Q:REP01/Estimated_Job_Revenue.htm` |
| Payroll Exception Report | `Q:REP01/ExceptionReport_845.htm` |
| Expense Ticket Register (Report) | `Q:REP01/Expense_Ticket_Register.htm` |
| Find Transactions Report | `Q:REP01/Find_Transactions_Report.htm` |
| G/L Account Summary Report (Financial Statement) | `Q:REP01/G_L_Account_Summary_Report.htm` |
| General Journal (Report) | `Q:REP01/GeneralJournal_868.htm` |
| General Ledger Report | `Q:REP01/GeneralLedger_870.htm` |
| General Ledger Trial Balance (Report) | `Q:REP01/GeneralLedgerTrialBalance_872.htm` |
| Income Statement-12 Period | `Q:REP01/income statement 12 period.htm` |
| Income Statement-13 Period | `Q:REP01/Income Statement 13 Period.htm` |
| Income/2 Budget-Period | `Q:REP01/Income_2_Budget-Period.htm` |
| Income/2 Budget-Year-to-Date | `Q:REP01/Income_2_Budget-Year-to-Date.htm` |
| Income/Budget-Period | `Q:REP01/Income_Budget-Period.htm` |
| Income/Budget-YTD (Financial Statement) | `Q:REP01/Income_Budget-YTD_(Financial_Statement).htm` |
| Income/Budgets (Financial Statement) | `Q:REP01/Income_Budgets_883.htm` |
| Income Statement 2 Yrs. (Financial Statement) | `Q:REP01/IncomeStatement2Yrs__882.htm` |
| Income Statement (Financial Statement) | `Q:REP01/IncomeStatement_879.htm` |
| Inventory Reorder Worksheet | `Q:REP01/Inventory_Reorder_Worksheet.htm` |
| Inventory Adjustment Journal (Report) | `Q:REP01/InventoryAdjustmentJournal_893.htm` |
| Inventory Profitability Report | `Q:REP01/InventoryProfitabilityReport_905.htm` |
| Inventory Stock Status Report | `Q:REP01/InventoryStockStatusReport_907.htm` |
| Inventory Valuation Report | `Q:REP01/InventoryValuationReport_911.htm` |
| Invoice Register (Report) | `Q:REP01/InvoiceRegister_785.htm` |
| Item Costing Report | `Q:REP01/ItemCostingReport_891.htm` |
| Item List (Report) | `Q:REP01/ItemList_895.htm` |
| Item Master List (Report) | `Q:REP01/ItemMasterList_897.htm` |
| Item Price List (Report) | `Q:REP01/ItemPriceList_903.htm` |
| Items Purchased from Vendors Report | `Q:REP01/Items_Purchased_from_Vendors.htm` |
| Job Costs by Type Report | `Q:REP01/Job_Costs_by_Type.htm` |
| Job Estimates Report | `Q:REP01/Job_Estimates.htm` |
| Job Ledgers (Report) | `Q:REP01/JobLedger_914.htm` |
| Job List (Report) | `Q:REP01/JobList_916.htm` |
| Job Master File List (Report) | `Q:REP01/JobMasterFileList_918.htm` |
| Job Profitability Report | `Q:REP01/JobProfitabilityReport_920.htm` |
| Job Register (Report) | `Q:REP01/JobRegister_922.htm` |
| Other Outstanding Items Report | `Q:REP01/OtherOutstandingItems_935.htm` |
| Outstanding Checks Report | `Q:REP01/OutstandingCheckList_933.htm` |
| Vendor Management Detail Report | `Q:REP01/Payables_Management_Report.htm` |
| Payroll Time Sheet (Report) | `Q:REP01/Payroll_Time_Sheet_report.htm` |
| Payroll Journal (Report) | `Q:REP01/PayrollJournal_847.htm` |
| Payroll Register (Report) | `Q:REP01/PayrollRegister_839.htm` |
| Payroll Tax Report | `Q:REP01/PayrollTaxReport_849.htm` |
| Phase List (Report) | `Q:REP01/Phase_List_report.htm` |
| Physical Inventory List (Report) | `Q:REP01/PhysicalInventoryList_901.htm` |
| Picklist Report | `Q:REP01/Picklist_Report.htm` |
| Progress Billing Report | `Q:REP01/progress_billing_report.htm` |
| Proposal Register Report | `Q:REP01/Proposal_Register_Report.htm` |
| Proposal Report | `Q:REP01/Proposal_Report.htm` |
| Prospect List (Report) | `Q:REP01/ProspectList_787.htm` |
| Purchase Order Journal (Report) | `Q:REP01/Purchase_Order_Journal.htm` |
| Purchase Order Report | `Q:REP01/Purchase_Order_Report.htm` |
| Purchase Journal (Report) | `Q:REP01/PurchaseJournal_822.htm` |
| Purchase Order Register (Report) | `Q:REP01/PurchaseOrderRegister_820.htm` |
| Quarterly Earnings Report | `Q:REP01/Quarterly_Earnings_Report.htm` |
| Quote Register (Report) | `Q:REP01/QuoteRegister_789.htm` |
| Aged Receivables Report | `Q:REP01/REP01_Aged_Receivables_Report.htm` |
| Audit Trail Report | `Q:REP01/REP01_Audit_Trail_report.htm` |
| Bank Deposit Report | `Q:REP01/REP01_Bank_Deposit_Report.htm` |
| Customer Sales History Report | `Q:REP01/REP01_Customer_Sales_History.htm` |
| Employee Compensation Report | `Q:REP01/REP01_Employee_Compensation_Report.htm` |
| Items Sold to Customers Report | `Q:REP01/REP01_Items_Sold_to_Customers.htm` |
| Statement of Income and Retained Earnings (Financial Statement) | `Q:REP01/REP01_Statement_of_Income_and_Retained_Earnings.htm` |
| Statement of Retained Earnings (Financial Statement) | `Q:REP01/REP01_Statement_of_Retained_Earnings.htm` |
| Work Ticket Register (Report) | `Q:REP01/REP01_Work_Ticket_Register_Report.htm` |
| Job Retainage Report | `Q:REP01/Retainage_Report.htm` |
| Sales Backorder Report | `Q:REP01/Sales_Backorder_Report.htm` |
| Sales Order Journal (Report) | `Q:REP01/Sales_Order_Journal.htm` |
| Sales Order Register (Report) | `Q:REP01/Sales_Order_Register.htm` |
| Sales Order Report | `Q:REP01/Sales_Order_Report.htm` |
| Sales Journal (Report) | `Q:REP01/SalesJournal_793.htm` |
| Sales Taxes Report | `Q:REP01/SalesTaxCodes_795.htm` |
| Serial Number History Report | `Q:REP01/Serial_Number_History_Report.htm` |
| Shipment Register | `Q:REP01/Shipment_Register.htm` |
| Statement of Changes (Financial Statement) | `Q:REP01/StatementofChanges_881.htm` |
| (Payroll) Tax Liability Report | `Q:REP01/Tax_Liability_Report.htm` |
| Taxable/Exempt Sales Report | `Q:REP01/Taxable_ExemptSales_797.htm` |
| Ticket Listing by Customer Report | `Q:REP01/Ticket_Listing_By_Customer.htm` |
| Tickets by Item ID (Report) | `Q:REP01/Tickets_by_Item_ID_report.htm` |
| Tickets Recorded By Report | `Q:REP01/Tickets_Recorded_By.htm` |
| Tickets Used in Invoicing Report | `Q:REP01/Tickets_used_in_Sales_Invoicing_report.htm` |
| Time Ticket Register (Report) | `Q:REP01/Time_Ticket_Register.htm` |
| Transaction Detail Report | `Q:REP01/Transaction Detail Report.htm` |
| Transaction Detail by Status Report | `Q:REP01/Transaction_Detail_By_Status_Report.htm` |
| Unbilled Job Expense Report | `Q:REP01/UnbilledJobExpense_924.htm` |
| Inventory Unit Activity Report | `Q:REP01/UnitActivityReport_909.htm` |
| Vacation and Sick Time Report | `Q:REP01/Vacation_and_Sick_Time_Report.htm` |
| Vendor Insurance Report | `Q:REP01/Vendor_Insurance_Report.htm` |
| Vendor Transaction History Report | `Q:REP01/Vendor_Purchase_Detail_Report.htm` |
| Vendor Ledgers (Report) | `Q:REP01/VendorLedgers_824.htm` |
| Vendor List (Report) | `Q:REP01/VendorList_826.htm` |
| Vendor Master File List (Report) | `Q:REP01/VendorMasterFileList_828.htm` |
| Work in Progress report | `Q:REP01/Work_in_Progress_report.htm` |
| Working Trial Balance (Report) | `Q:REP01/WorkingTrialBalance_874.htm` |
| Yearly Earnings Report | `Q:REP01/Yearly_Earnings_Report.htm` |

## Coverage gaps

- Other CD help members, including `msghelp.chm`, `peachcon.chm`, `peachdis.chm`, `peachmfg.chm`, `peachnon.chm`, `peachfa.chm`, `CONTEXT.HLP`, and CD-root `Readme.chm`, remain unreviewed. Cabinet duplicate names and installed edition associations remain unresolved.
- Full contents/index hierarchy, link integrity, images, embedded media, field-by-field workflows, security restrictions, posting, close, recovery, payroll calculations and industry-specific differences remain open. Business and Crystal sections above are title-only samples.
- Report list is a selected directory title sweep, not a verified or complete catalog; forms and report filters, columns, grouping, calculations, export and drill-down need individual source review. No runtime behavior, data, compliance, service availability or accounting outcomes were verified.
