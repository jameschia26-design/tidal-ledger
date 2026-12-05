# Forms, printing and templates: local help inventory

Status: **selected static help review, not tested behavior or parity**. Statements below are historical help claims, not proof of installed features, entitlement, current compatibility or output. No company records, application or live services were accessed. Case-sensitive topic paths identify members of `pchquan.chm` (SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`), locally extracted under `/tmp/sage-chm-pchquan/`. See [CHM inventory](CHM_INVENTORY.md) for provenance and limits. This is not an exhaustive catalog or cross-edition comparison.

## Form types and selection

| Help-described area | Examples and source topics |
|---|---|
| Customer documents | Quotes `FORMS/CustomerQuotes_807.htm`; invoices and packing slips `FORMS/CustomerInvoices_803.htm`; credit memos `FORMS/Credit_Memos_(Forms).htm`; sales orders `FORMS/REP01_Sales_Order_Forms_.htm`; proposals `FORMS/REP01_Proposal_Forms.htm`; receipts `FORMS/Receipts_Forms.htm`; statements `FORMS/CustomerStatements_809.htm`; collection letters `FORMS/CollectionLetters_799.htm`. |
| Purchases and payments | Purchase orders `FORMS/Forms_Purchase_Orders.htm`; disbursement checks `FORMS/DisbursementChecks_830.htm`; deposit tickets `FORMS/Deposit_Tickets.htm`. |
| Payroll, tax and labels | Payroll checks `FORMS/PayrollChecks_861.htm`; 1099 and 1096 `FORMS/1099Forms_836.htm`, `FORMS/1096_Forms.htm`; customer, vendor and employee labels `FORMS/REP01_Customer_Labels.htm`, `FORMS/VendorMailingLabels_834.htm`, `FORMS/EmployeeMailingLabels_853.htm`. Tax form availability may depend on subscription: `REP02/R14_ERR_A_current_Payroll_Tax_Service_subscription_is_required_to_access_any_state_form.htm`. |

Form-topic filenames above identify candidates; only invoice topic and workflow topics below were body-reviewed for specific claims. The invoice topic lists plain-paper, preprinted, continuous, freight, backorder, service, negative invoice and packing-slip variants; named stock and defaults are historical, not verified. Source: `FORMS/CustomerInvoices_803.htm`.

Reports & Forms offers a Forms list by type, with sample and description; task-window printing or email also offers a form selector. Double-clicking a form opens a filter/print workflow; options vary by form, including criteria and number of copies, preview, setup and customization. Sources: `REP02/Print_a_Batch_of_Forms.htm`; `REP02/Form_Selector.htm`; `REP02/Forms_108.htm`.

## Printing, preview and delivery

- Help describes single forms from task windows and batches from the selector, certain task windows and navigation aids. Receipts are explicitly excluded from selector batch printing. The batch workflow says missing references may be assigned before printing; existing references print as duplicates, with duplicate checks marked void in the signature area. It describes a confirmation after printing/email before transactions are saved. Effects on numbering, transaction state and failure recovery require synthetic tests; printing is not necessarily read-only. Sources: `REP02/Print_a_Batch_of_Forms.htm`; `NEWFEATR/Print_Forms_More_Efficiently.htm`.
- Invoice filter help says Refresh List updates the grid and describes manually selecting rows, but also says printing follows current filters regardless of previous grid selections. This is potentially contradictory; do not assume selection semantics without testing. Source: `FORMS/CustomerInvoices_803.htm`.
- Print Setup describes printer, copies and margins; its margin changes apply only to that printing, while form-design setup can save margins. Align shifts objects horizontally/vertically and is saved separately from margins; practice output excludes temporary margin changes. Sources: `REP02/REP02_Forms_Format_tab.htm`; `REP02/REP02_Align_Form.htm`. Customized forms can also store multiple-copy settings, overridable at print time: `FORMDES/FORMDES_Print_Multiple_Copies_of_a_Form_Each_Time.htm`.
- Customer delivery settings and task-window email cover quotes, sales orders, proposals, invoices, credit memos and receipts; selector email covers collection letters, credit memos, quotes, statements, invoices/packing slips, sales orders and proposals. Check recipient and paper/email options before sending; actual delivery and supported email software are unverified. Source: `REP02/E_Mail_Delivery_of_Customer_Forms.htm`.

## Custom forms and distinct template kinds

- Forms Design describes modifying standard layouts for preprinted stock or blank paper, including fields, text, commands, shapes, bitmap graphics and OLE objects. Individual data fields hold one value per form; columns repeat for line items. Help warns that placing either in the wrong area can yield unpredictable results. Object order controls print order; sample text helps practice and numeric formatting. Sources: `FORMDES/FORMDES_Forms_Design_overview.htm`; `FORMDES/FORMDES_Add_Fields.htm`; `FORMDES/FORMDES_Edit_Print_Order.htm`; `FORMDES/FORMDES_Sample_Data_or_Template.htm`.
- Standard forms require a different name when saved; customized names can be overwritten. Help specifies name up to 30 and description up to 166 alphanumeric characters. Source: `FORMDES/FORMDES_Save_a_Customized_Form.htm`. Another Save As topic gives description limit 160 and a different default form-file location; the print setup topic and form-save topic name the program directory instead. Treat limits, location, backup and portability as unresolved, not established facts. Sources: `REP02/REP02_Save_As_Reports_Forms_Import_Export.htm`; `REP02/REP02_Forms_Format_tab.htm`.
- **Task-window templates** change entry-screen fields, not report content. Help lists quotes, sales orders, proposals, sales/invoicing, purchase orders and purchases; predefined layouts cannot be edited or deleted. Some can associate a printed form. The form-association topic lists all except purchases and excludes First Accounting. Sources: `BASICS/BASICS_Templates_(overview).htm`; `FORMDES/Design_a_Form_from_the_Template_Screen.htm`.
- **Letter templates** are separate: help describes creating one via a wizard, duplicating within a company and copying customer/vendor/employee letter templates between companies. Sources: `MAILMERGE/Create_a_New_Mail_Merge_Template.htm`; `MAILMERGE/Copy_a_Mail_Merge_Template.htm`. Import/export templates below are a further distinct kind. Do not assume these template types share storage or interchange formats.

## Report output versus data export

| Route | Help-described capability and limits |
|---|---|
| PDF | Selector Send To > PDF, or PDF button on displayed/designed report or statement. Filters and default paths differ by route; appearance fidelity remains untested. `REP02/Create_a_PDF_Version_of_a_Report_or_Financial_Statement.htm` |
| Excel | Report/statement to new workbook or new worksheet in existing workbook; header placement, freeze panes and raw or report layout options. Auto-filter requires raw layout; layout choice is marked Complete and higher. Historical installed Excel requirement; modern compatibility unverified. `MICROSOFT/MICROSOFT_Copy_a_Peachtree_Accounting_Report_to_a_Microsoft_Excel_Spreadsheet.htm` |
| Clipboard | Displayed report/statement can be copied, including hidden title information and potentially sensitive company and filter details. `REP02/Copy_a_Report_to_the_Windows_Clipboard.htm` |
| Print to file | Generic/Text-Only printer route; formatting may need reapplication. Not evidence of structured report CSV. `REP02/Print_a_Report_to_a_File.htm` |
| Email | Selector Send To > E-mail attaches report, report group or statement as PDF via a MAPI-compliant application; help says inaccessible reports in a group are omitted. Delivery, access checks and attachment content unverified. `REP02/E-mail_a_Report_Report_Group_or_Financial_Statement.htm` |
| Separate CSV data export | File > Select Import/Export uses area and template, filters, selected ordered fields and optional headings; default filename has `.CSV`. Overwrite or append may be configured with or without confirmation; changed field choices can be saved as a template. This is **data export**, not proof any displayed report can export to CSV or that it reproduces report calculations. `IMP_EXPT/Export_Data_from_Peachtree_Accounting.htm` |

Further report customization and output detail: [reporting inventory](REPORTING_INVENTORY.md). Outputs may contain confidential data, even when titles are hidden.

## Verification gaps

Test with synthetic data only: catalog and edition restrictions; selector defaults and filter/grid behavior; numbering and duplicate/void handling, confirmation and interrupted print recovery; paper sizes, alignment, saved printer and network behavior; field placement, pagination, object ordering and custom-form persistence; exact template storage, overwrite, backup and cross-company transfer; permissions and delivery failures; PDF/Excel/clipboard/text fidelity, CSV encoding and field semantics. Help topics do not establish printing, email, export or accounting correctness, nor compatibility with current printers or software.
