# Accounts Payable help inventory

Status: **partial help-body review; claims unverified; no parity established**. No application, private records, report output or network inspected. Help presence does not establish installed-edition entitlement or actual behavior. Procedures below describe historical product documentation, not accounting or current tax advice.

## Sources

Paths below are exact case-sensitive members of `pchquan.chm`, extracted locally under `/tmp/sage-chm-pchquan/`. Archive SHA-256: `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`. Temporary extraction may disappear; reconstruction, CD provenance and unresolved installed-edition mapping are in [compiled help inventory](CHM_INVENTORY.md). Paths identify source locations, not committed copies. Screenshot observations remain separate in [initial inventory](INITIAL_PARITY_INVENTORY.md).

## Workflows documented in help

| Workflow and source | Help describes | Unknowns |
|---|---|---|
| Vendor setup: `AP02_HDI/SetUpaVendor_52.htm` | Maintain → Vendors; ID and name, contact and address, purchase information, special terms, custom fields and history. Custom-field labels are set in Vendor Defaults. | Required fields beyond those described, duplicate handling, permissions and edits to existing vendors. |
| Beginning balances: `AP02_HDI/Enter_a_Vendor_s_Beginning_Balance.htm` | After saving vendor, History → Beginning Balances records each unpaid invoice, date, amount, optional PO and A/P account. Help warns against re-entering purchases and says total should equal G/L A/P beginning balances; accrual requires A/P account, cash basis disables field. | Validation, posting, historical dates, reconciliation and correction behavior. |
| Purchase order: `AP02_HDI/Enter_a_Purchase_Order.htm` | Tasks → Purchase Orders; vendor defaults, PO number and dates, terms, lines and optional job details. Help says leave number blank for automatic assignment when printing. Procedure assumes Standard template. | Numbering on save without printing, edits, closure, approval, posting and commitments. |
| Receive against order: `AP02_HDI/Receive_Inventory_on_a_Purchase_Order.htm` | Select open PO on Apply to Purchase Order; enter received quantities, including less or more than ordered. Waiting on Bill allows receipt before invoice; edit later with invoice number to make posted invoice selectable for payment. Additional items use Apply to Purchases. | Partial and over-receipt accounting, costs, matching, reversal and period effects. |
| Purchase without PO: `AP02_HDI/Enter_a_Purchase.htm` | Tasks → Purchases or Bills → Enter Bills; select vendor, invoice number, terms, A/P account and line details. Waiting on Bill workflow also described; cash-basis account displays `<Cash Basis>`. Standard template assumed. | Validation, tax, account defaults in edge cases, batch posting, rounding and corrections. |
| Pay invoices: `AP02_HDI/PayVendors_60.htm` | Payments → Apply to Invoices lists unpaid invoices; select full or partial amounts. Help says overpayment creates vendor ledger credit; manual check number versus blank for printing; Select for Payment supports criteria and partial payment. Help describes debit to A/P and credits to cash and discount account if applicable. | Exact posting timing, discounts, credits, concurrency, electronic payment availability and payment failures. |
| Expense checks: `AP02_HDI/Write_Expense_Checks.htm` | Tasks → Write Checks for expense payments without paying invoices or making prepayments; choose cash and expense accounts, optionally split distributions, then save or print. | Account constraints, split validation, posting and void consequences. |
| Prepayment: `AP02_HDI/EnteraDepositorPrepayment_65.htm` | Payments → Apply to Expenses → Prepayment permits one description/account/amount line. Later select prepayment and invoice in Payments; help describes zero check amount for equal application, or paying full invoice. Batch posting must precede application. | Partial application rules, account treatment, subsequent edits and reversal. |
| Vendor credit: `AP02_HDI/EnterandApplyaCreditMemo_64.htm` | Vendor Credit Memos uses Apply to Invoice for existing invoice or Apply to Purchases without invoice. Return quantities are documented as removing inventory; batch processing requires posting. | Non-item credits, taxes, serial and inventory exceptions, refund and application accounting. |
| Void check: `AP02_HDI/Void_disbursement_checks.htm` | Posted, uncleared A/P checks with numbers can be voided using cash account and void date. Help describes negated copy with `V` suffix and both checks cleared for reconciliation. | Invoice reopening, period restrictions, already-cleared checks, electronic payments and audit behavior. |
| 1099 forms: `AP02_HDI/Print1099_s_67.htm` | Historical instructions describe vendor 1099 type, G/L account settings, year and vendor filters, adjustable limits and printing preprinted 1099-MISC or 1099-INT before payroll year close. | Current legal requirements, supported forms, calculation, year-close behavior and present service availability. Historical thresholds and form guidance must not be relied on today. |

## Reports and forms

`REP01/REP01_Accounts_Payable_Report_List.htm` lists report Options, Columns and Fonts, and form Print/E-mail, Print Setup and E-mail Options. It names 1099 Vendor, Aged Payables, Cash Disbursements Journal, Cash Requirements, Check Register, Electronic Payment Register, Items Purchased from Vendors, Purchase Order Journal, Purchase Order Register, Purchase Order Report, Purchase Journal, Vendor Ledgers, Vendor List, Vendor Management Detail, Vendor Master File List and Vendor Transaction History. It also lists 1096, 1099, disbursement checks, purchase orders and vendor mailing labels as forms. This is a help list, not evidence of generated output or installed availability.

| Body-reviewed topic | Documented purpose and selected options | Unknowns |
|---|---|---|
| `REP01/AgedPayables_812.htm` | Outstanding payables by aging categories; invoice or due date selected in Vendor Defaults. Date choices include this period, today or a date within open years. | Buckets, boundary rules, credits, historical reconstruction and reconciliation. |
| `REP01/PurchaseJournal_822.htm` | Purchase line-item detail; date range, sort by date, invoice/credit number, account or vendor, and summary option. | Posting scope, default columns and totals. |
| `REP01/CashDisbursementsJournal_814.htm` | Vendor and customer checks, including Payments and Write Checks; date, sort and summary options. | Void treatment, posting scope and reconciliation. |
| `REP01/VendorLedgers_824.htm` | Vendor transactions, outstanding balances and debit/credit/balance totals; date, vendor sort and zero-activity inclusion. Vendor balance arrows open a vendor-filtered outstanding balance as of system date. | Opening balance calculation, filters, applied credits and historical results. |
| `REP01/CheckRegister_818.htm` | All checks including payroll; help says default includes printed and unprinted checks for current period. Date and sorting options, limits by check or invoice number. | Void, electronic and unposted inclusion; actual defaults. |
| `REP01/1099_Vendor_Report.htm` | Vendor, type, box, transaction amount and lower-limit status; open fiscal-year choice, sort, summary and adjustable limits. | Actual calculations, year boundaries and current tax compliance. |

## Further evidence needed

Review remaining listed report bodies and linked field topics; test workflows and report totals only against a confirmed synthetic company. Establish posting, period locks, tax, permissions, audit trail, imports/exports and reconciliation independently. Help text alone cannot establish completeness, accounting correctness or parity.
