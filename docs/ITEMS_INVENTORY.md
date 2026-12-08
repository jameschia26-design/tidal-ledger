# Items, inventory and costing help inventory

Status: **partial bundled-help review; documented claims unverified; no parity established**. No private records, running company, report output or network inspected. Help does not prove edition entitlement, actual behavior or accounting correctness. Historical documentation is not accounting advice.

## Evidence

Exact case-sensitive member paths below refer to `pchquan.chm`, locally extracted under `/tmp/sage-chm-pchquan/`; archive SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`. Extraction is temporary. See [compiled help inventory](CHM_INVENTORY.md) for CD provenance, reconstruction and unresolved installed-edition mapping. Paths identify help topics, not committed copies. [Initial inventory](INITIAL_PARITY_INVENTORY.md) distinguishes screenshot evidence from help claims.

## Item setup and workflows

| Workflow and exact help source | Help describes | Unknowns |
|---|---|---|
| Setup: `IN01/SetUpanInventoryItem_54.htm`, `IN01/Inventory_Item_Header_Fields.htm` | Maintain → Inventory Items, enter ID and item details, then Save; transaction item fields also open setup with `+` or double-click. ID up to 20 characters, case-insensitive; `*`, `?`, `+` prohibited. Short description up to 30 characters. Saved class cannot change. Inactive item triggers warning on sale. | Mandatory fields, actual validation, warning override, permissions, edits and audit history. |
| Classes: `IN01/ItemClass_418.htm` | Stock tracks quantities; non-stock does not track quantity on hand or use costing method. Other classes include master/substock, serialized stock, description only, assembly, serialized assembly, service, labor, activity and charge. Master holds shared attributes; substock generated from master. Serialized items cannot be assembly components or multipacks. Help marks serialized classes Premium and higher, activity and charge Complete and higher. | Edition availability, exact class-specific fields and posting. Assembly setup topic permits stock items or assemblies as components, while class topic describes labor in assemblies; resolve scope by testing, not assumption. |
| Defaults: `IN01/General_Inventory_Item_Defaults.htm` | Options for duplicate UPC/SKU, duplicate part numbers for same preferred vendor, multipacks and default item class. | Defaults, conversions, validation and impact on existing items. |
| Beginning balances: `IN01/Enter_Beginning_Balances_for_Inventory.htm` | Maintain Inventory Items → General → Beginning Balances; for stock and assemblies enter any two of quantity, unit cost and total cost; help says third calculated. Serialized items require serial numbers. | Posting date, rounding, multiple cost layers, G/L reconciliation and correction. |
| Purchase: `IN01/Purchase_an_Inventory_Item.htm` | Tasks → Purchases; posting updates stock/assembly quantity and inventory value. For stock, help describes inventory debit offsetting A/P credit; sale cost uses selected costing method. | Receipt versus invoice timing, landed costs, returns, taxes, batch posting and period behavior; see [AP inventory](AP_INVENTORY.md). |
| Sale: `IN01/SellInventoryItems_89.htm` | Tasks → Sales/Invoicing, or Receipts → Apply to Revenues; enter item and quantity, save. Help says cost of sales calculated. | Actual posting timing, negative stock, returns, discounts, rounding and reversal; see [AR inventory](AR_INVENTORY.md). |
| Adjustment: `IN01/Enter_Inventory_Adjustments.htm` | Tasks → Inventory Adjustments; eligible stock, serialized stock, assembly and serialized assembly. Positive quantity can include unit cost; negative quantity uses calculated cost. Default source account is COGS; inventory account also affected. Enter reference, date, optional job and reason; serials entered or selected where applicable. Help says save updates COGS, inventory value and inventory G/L accounts. | Cost fallback, zero/negative stock, G/L direction and amounts, backdating, errors and reversal. |
| Assembly: `IN01/SetUpanAssemblyItem_55.htm`, `IN01/Build_an_Assembly_Item.htm`, `IN01/Unbuild_an_Assembly.htm` | Define bill of materials before saving; help warns saving first makes it stock type. Tasks → Assemblies builds up to available components; serialized assembly needs serials. Negative quantity unbuilds, limited to assembly quantity on hand. Unbuild creates new entry, returns components at most recent cost, and adjusts difference against COGS. | Build valuation and accounts, component revisions, nesting, fractional quantities, serial restrictions, posting and reversal. |
| Delete: `IN01/Delete_an_Inventory_Item.htm`, `IN01/Inventory_Item_Header_Fields.htm` | Help says items used in transactions or with beginning balance cannot be deleted; inactive status and purge are described instead. Header topic describes purge after fiscal-year close for inactive items not associated with existing transactions. | Exact purge eligibility, history retention, dependencies and recovery; do not assume purge removes used items. |

## Costing claims and limits

- `IN01/CostingMethod_428.htm`, `IN01/How_Does_Peachtree_Handle_Costing.htm`: item costing methods are Average, LIFO, FIFO and Specific Unit; Specific Unit is described as Premium and higher. Help says saved costing type cannot change; to change method for an item with posted transactions, enter a new item. Its advice that items generally need the same method is not proof of a software constraint.
- `IN01/How_Does_Peachtree_Handle_Costing.htm`: receipts retain quantity, receipt date and unit cost separately; LIFO uses most recent shipment cost first, FIFO oldest remaining receipt first. Same-date ordering, backdating, depleted layers and negative inventory are unspecified.
- `IN01/Average_Cost.htm`: help says purchases recalculate average; sales use average cost × quantity, and downward adjustments do not change average. It describes a daily COGS entry encompassing all sales. Timing and aggregation are help claims, not verified posting behavior; rounding and backdated recalculation remain unknown.
- `IN01/Specific_Unit_Costing.htm`: serialized items use Specific Unit; originating transaction assigns individual cost, which follows item to sale. Where originating transaction has no cost, help says last cost is used. Definition and timing of last cost, serial returns and corrections remain unknown.

## Reports

`REP01/REP01_Inventory_Report_List.htm` lists Assembly List, Assemblies Adjustment Journal, Bill of Material Report, Buyer Report, Component Use List, Cost of Goods Sold Journal, Item Costing Report, Inventory Adjustment Journal, Item List, Item Master List, Physical Inventory List, Item Price List, Inventory Profitability Report, Inventory Reorder Worksheet, Inventory Stock Status Report, Inventory Unit Activity Report, Inventory Valuation Report, Serial Number History Report, Shipment Register and Work Ticket Register. Listing is not evidence of generated output or installed availability.

| Body-reviewed source | Documented purpose and selected options | Unknowns |
|---|---|---|
| `REP01/ItemCostingReport_891.htm` | Transactions involving inventory items and effect on valuation; date choices including range, sort by account ID or reference, include inactive-period items. | Layer presentation, transaction scope, opening balances, totals and posting status. |
| `REP01/InventoryValuationReport_911.htm` | On-hand valuation; current, all or periods 1–24; item ID or description sort, custom-field filter, include zero on hand. | Historical reconstruction, valuation formula, negative quantities and G/L reconciliation. |
| `REP01/InventoryStockStatusReport_907.htm` | Quantity on hand, minimum stocking level and reorder quantity; current or open period, item ID/description sort, custom-field filter, include zero on hand. | Available versus on-hand quantity, commitments, historical calculations and reorder logic. |
| `REP01/InventoryProfitabilityReport_905.htm` | Gross profit margins by item; current, all or range of periods 1–24; item ID/description sort and no-activity option. | Formula, returns, cost timing and zero-revenue handling. |
| `REP01/PhysicalInventoryList_901.htm` | Count worksheet with item ID, description, unit of measure and space for count; period, sort, custom-field filter and zero-on-hand option. | Count import, comparison, adjustment linkage and actual columns. |
| `REP01/InventoryAdjustmentJournal_893.htm`, `REP01/AssembliesAdjustmentJournal_887.htm` | G/L transactions from inventory adjustments and build/unbuild respectively; date choices and sort; summary option. Adjustment topic contains a missing/bad snippet. | Completeness, defaults, posting status, reversals and reconciliation. |

Report bodies also describe configurable columns and fonts. Exact defaults, filters, output, drill-down and calculations remain unverified.

## Further evidence needed

Review remaining item fields, class-specific workflows and report bodies. Test only against confirmed synthetic data: receipts at different costs, partial sales, same-date and backdated entries, adjustments, returns, negative stock, serials, assemblies, period boundaries and rounding. Reconcile item layers, valuation, COGS and G/L independently; test permissions, corrections, locks and audit history. No completeness or parity claim follows from help alone.
