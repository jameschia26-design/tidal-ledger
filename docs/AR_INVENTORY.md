# Accounts Receivable: scoped help evidence

Status: **help claims only; behavior and parity unverified**. Partial topic-body review, not a complete AR inventory. No application, private records, network or report output inspected for this work. Product help does not establish installed-edition entitlement or actual behavior.

## Source

Links identify exact case-sensitive members extracted locally from `pchquan.chm` into `/tmp/sage-chm-pchquan/`. Temporary files may disappear; reconstruct extraction from the local CD cabinet as described in [compiled help inventory](CHM_INVENTORY.md). SHA-256: `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`. No extracted help is included here. Screenshots and prior observations remain separate in [initial inventory](INITIAL_PARITY_INVENTORY.md).

## Workflow candidates

| Workflow | What topic body describes | Unknowns |
|---|---|---|
| [Customers and defaults](file:///tmp/sage-chm-pchquan/AR01/AR01_Maintain_Customers_Prospects.htm) | Maintain customers or prospects; customer defaults precede individual setup. Record includes contacts, addresses, sales information, payment and credit, history and attachments. Finance-charge eligibility is per customer; general rules in defaults. | Required fields, permissions, customer/prospect conversion, deletion, tax rules and default inheritance. |
| [Beginning balances](file:///tmp/sage-chm-pchquan/AR02_HDI/Enter_a_Customer_s_Beginning_Balance.htm) | After saving customer, History → Customer Beginning Balances records unpaid invoices with number, date, optional PO, amount and A/R account. Accrual requires A/R account; cash basis disables field. Help says totals should equal GL A/R beginning balances and warns against re-entering invoices already in Sales/Invoicing. | Reconciliation enforcement, period restrictions, duplicates and corrections. Help says receipt must be deleted before editing an applied beginning invoice; verify consequences. |
| [Product invoice](file:///tmp/sage-chm-pchquan/AR02_HDI/AR02_HDI_Enter_a_Product_Sales_Invoice.htm) | Tasks → Sales/Invoicing using predefined Product layout; customer supplies defaults. Open sales orders expose Apply to Sales Order; new items use Apply to Sales. Lines include quantity, item, price and tax status; optional jobs, serials, freight and payment at sale. Save or print and save. Accrual A/R account differs from cash-basis display. | Number assignment, validation, tax and discount calculation, posting, partial fulfillment, retainage and edition availability. Customized layouts may differ. |
| [Apply payment](file:///tmp/sage-chm-pchquan/AR02_HDI/ReceivePaymentsfromCustomers_71.htm) | Tasks → Receipts lists unpaid invoices; Pay selects full amount, or enter partial amount. Help describes overpayment as customer-ledger credit and requires reference to save or post. Matching deposit ticket IDs appear as one item in account reconciliation. | Allocation order, unapplied payments, discounts, reversals, bank timing and posting/reconciliation behavior. |
| [Customer credit memo](file:///tmp/sage-chm-pchquan/AR02_HDI/Enter_a_Customer_Credit_Memo.htm) | Tasks → Credit Memos: select existing invoice and returned quantities, or use Apply to Sales without existing invoice. Help says quantities restore inventory; serialized items require serial selection. Refund and application are separate linked procedures. | Inventory exceptions, taxes, partial credits, refund accounting, application rules and void effects. |
| [Edit or delete invoice with receipt](file:///tmp/sage-chm-pchquan/AR02_HDI/Edit_or_Delete_an_Invoice_with_a_Receipt.htm) | Help says delete receipt first to change invoice number or customer, or delete invoice; re-enter receipt afterward. Sales-order invoice customer cannot be changed. Topic recommends void rather than delete when audit trail matters. | Exact edit restrictions, void semantics, audit history, permissions, closed periods and recovery; do not treat deletion as safe instruction without testing. |
| [Finance charges](file:///tmp/sage-chm-pchquan/AR02_HDI/Applying_Finance_Charges.htm) | Set defaults first; select customer range or type and computation date. Report can be printed without applying charges; detail shows charge per invoice. Apply before statements to include charges. Topic warns against invoice references starting `FC`. | Formula, timing, rounding, repeated runs, exclusion rules, reversal and actual statement output. Topic describes charges as tracked daily but computed when report printed; test report-only and apply-without-print paths rather than resolving apparent ambiguity by assumption. |

## Report candidates

Topic bodies describe options, not observed output. Verify date boundaries, filters, sorting, included transactions, columns, rounding, drill-down and reconciliation using safe fixtures.

| Report | Documented scope and selected options |
|---|---|
| [Aged Receivables](file:///tmp/sage-chm-pchquan/REP01/REP01_Aged_Receivables_Report.htm) | Open items or customer totals; aging by invoice or due date per Customer Defaults. Exact date, this period or today; sort by customer ID, name or invoice/credit memo date. Bucket boundaries, credits and historical reconstruction unknown. |
| [Customer Ledgers](file:///tmp/sage-chm-pchquan/REP01/CustomerLedgers_779.htm) | Customer transactions, outstanding balances and debit/credit/balance totals; date ranges and optional zero-activity, zero-balance customers. Balance arrows in listed task windows open a customer-filtered current-system-date version. |
| [Cash Receipts Journal](file:///tmp/sage-chm-pchquan/REP01/CashReceiptsJournal_777.htm) | Customer receipts in journal format for checking GL posting accounts; date ranges, multiple sort choices and summary. With GL account sort plus summary, help says only balances per GL account appear. |
| [Invoice Register](file:///tmp/sage-chm-pchquan/REP01/InvoiceRegister_785.htm) | Invoice number, date, quote number, customer name and amount; unprinted status can include invoices without numbers. Date ranges and invoice/customer/sales representative/custom-field sorts. |
| [Sales Journal](file:///tmp/sage-chm-pchquan/REP01/SalesJournal_793.htm) | Sales transactions in journal format; date range and date, GL account or invoice/credit memo number sort. Summary shows account ID and debit/credit amounts. |

## Remaining evidence

Quotes, sales orders, statements, deposits, bad debts, voids, refunds and service invoices need separate topic-body review; links or screen labels alone do not establish their rules. Test workflows with non-sensitive fixtures, including partial payments, credits, overpayments, period transitions, cash versus accrual, tax, permissions and failure recovery. Independently reconcile customer ledgers, aging, journals and GL; record report parameters and expected results. No parity claim follows from documentation alone.
