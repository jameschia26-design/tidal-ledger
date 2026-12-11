/* In-app help, one entry per window. Written for this app from what each screen does
   today; every Help button passes its key to openHelp. A window with no entry here has
   no Help button (tests/help.test.mjs checks that every key used in src/ exists). */

export type HelpEntry = { title: string; body: string[] };

const SAVED = 'In a saved company this is stored on the server; the sample company is synthetic demo data and is lost on reload.';

export const HELP: Record<string, HelpEntry> = {
  'company-data': {
    title: 'Saved company and sample company',
    body: [
      'A saved company is stored on the server under your account, so its records are there the next time you sign in.',
      'The sample company is synthetic demo data held in this browser tab; closing or reloading the page discards what you entered.',
      'Some windows keep entries for the session only even in a saved company; each window\u2019s help says which.',
    ],
  },
  'sales-taxes': {
    title: 'Sales Tax Wizard',
    body: [
      'Set up, edit, delete or list sales taxes and the agencies that collect each part of the rate.',
      'A new tax needs a name, an ID and a total rate, then one agency per part; each agency has a rate and a payable account from the chart, and the agency rates must add up to the total.',
      'A tax that an invoice already uses cannot be deleted.',
      SAVED,
    ],
  },
  'timesheet': {
    title: 'Weekly Timesheet',
    body: [
      'Enter hours for one employee across the seven days of a week; the week shown is the one that contains the date you pick.',
      'Row, day and grand totals are worked out from the hours you type, and the employee list comes from the open company.',
      'The week always starts on Monday; the first day of the work week cannot be changed here.',
      'Nothing here is saved because Save is off, so hours typed are lost when you leave; use Time Tickets under Jobs to keep tickets for the session.',
    ],
  },
  'purchase-orders': {
    title: 'Purchase Orders',
    body: [
      'Record an order to a vendor: pick the vendor, the dates and terms, and the lines with item, quantity and price.',
      'If you leave the number blank the next one is used, and a number that already exists is refused whatever its capitals.',
      'A purchase order posts nothing by itself; turning it into a bill from the list below posts the journal entry.',
      SAVED,
    ],
  },
  'receive-inventory': {
    title: 'Purchases/Receive Inventory',
    body: [
      'Record goods received from a vendor, optionally against an open purchase order whose remaining quantities fill the grid.',
      'A received quantity may be at most 10 percent more than what is still due on the order; anything above that is refused.',
      'Saving a receipt adds it to the list but does not post to the journal or change stock on hand.',
      SAVED,
    ],
  },
  'po-filter': {
    title: 'Select for Purchase Orders',
    body: [
      'Set which items to consider for reordering: by item, class, type, vendor or buyer, based on quantity available or on hand as of a date, and by stock status.',
      'OK validates your filter selections; check stock and reorder quantities directly on the Item List.',
      'A common mistake is waiting for a list after OK; stock and reorder quantities are on the Item List.',
    ],
  },
  'employees': {
    title: 'Maintain Employees & Sales Reps',
    body: [
      'Keep one employee or sales rep record: name, pay method and frequency, rate, address, tax status and allowances, and a commission for sales reps.',
      'The ID is required, at most 20 characters, and may not repeat an existing ID in any capitals; Change ID updates every record that uses the old ID.',
      'Delete is refused while checks, invoices or other records still use the ID; mark the employee Inactive instead.',
      SAVED,
    ],
  },
  'payroll-setup': {
    title: 'Payroll Setup Wizard',
    body: [
      'Steps through payroll options, company information, benefits and taxes, from a Home page to Setup Complete.',
      'Your choices and any IDs you type are not stored, so Save for Later and closing the wizard leave nothing behind.',
      'Company Information needs a State before you can continue.',
      'Learn more and What is this? open this topic; the Order online links lead nowhere because no outside service is connected.',
    ],
  },
  'time-tickets': {
    title: 'Time Tickets',
    body: [
      'Record hours worked by an employee on a job for a date, with a description.',
      'Hours must be more than 0 and at most 24, and a description is required.',
      'The amount shown is hours times the employee rate or the activity price, as the billing type says.',
      'Only the date, employee, job, hours and description are kept, and only on this screen: tickets are not stored in any company and are gone after a reload.',
    ],
  },
  'jobs': {
    title: 'Maintain Jobs',
    body: [
      'Keep a job\u2019s ID, description, customer, estimated expense and whether it is inactive.',
      'Jobs are not stored with a saved company yet, so Change ID and Delete are refused there rather than lost on reload.',
      'In any company Delete is refused while phases or time tickets still use the job; mark it Closed instead.',
      'Fields on the other tabs show the layout only and clear on reload.',
    ],
  },
  'inventory-adjustments': {
    title: 'Inventory Adjustments',
    body: [
      'Record a stock change for one item: a date, a whole-number quantity (negative counts down), a reference and a reason.',
      'The Item List then shows the on-hand quantity including your adjustments.',
      'A quantity of zero or a fraction is refused, and a reference can be used only once.',
      'Adjustments are saved with the company and still there after a reload; they post nothing to the general journal.',
    ],
  },
  'assemblies': {
    title: 'Build/Unbuild Assemblies',
    body: [
      'Record a build of an assembly item: pick the assembly, a date and a whole-number quantity above zero.',
      'The window shows the component quantities and the on-hand quantity the build would give.',
      'Builds are saved with the company and still there after a reload; components are not used up, nothing posts to the general journal and Unbuild is not available yet.',
    ],
  },
  'items': {
    title: 'Maintain Inventory Items',
    body: [
      'Keep an item\u2019s ID, description, class, price, last unit cost, reorder quantity and inactive flag.',
      'The ID is required, at most 20 characters, cannot contain * ? or +, and may not repeat an existing ID in any capitals.',
      'Cost method, G/L accounts, price levels, bills of materials and beginning balances are shown for layout and are not stored or posted.',
      SAVED,
    ],
  },
  'journal-entry': {
    title: 'General Journal Entry',
    body: [
      'Enter one journal entry: a date, a reference and at least two lines, each with an account and a debit or a credit. A 2-line entry shows which accounts are affected and whether each is increased or decreased; Global Options changes the Line Item Entry Display.',
      'Debits must equal credits and the total must be more than zero before Save accepts it; a blank reference gets the next number.',
      'A saved entry goes into the general journal and the reports read it; Memorize keeps a template and posts nothing.',
      SAVED,
    ],
  },
  'forms-selector': {
    title: 'Forms list',
    body: [
      'Lists the form types and the forms known under each, with a short description.',
      'Preview and Print, Customize, Delete and Copy are off because no form templates are stored here.',
      'To print an invoice, credit memo, customer statement or check, use Reports & Forms > Forms.',
    ],
  },
  'report-window': {
    title: 'Report window',
    body: [
      'Shows a report using the open company’s records. Available Options depend on the report and can include dates, posted status, account and search text.',
      'Some underlined items open more detail.',
      'Where available, Print opens the browser print dialog and Excel writes a CSV file.',
      'A report looks empty when its date range or posted filter hides the entries, so widen Options; the sample company\u2019s figures are demo data.',
    ],
  },
  'finance-charge': {
    title: 'Calculate Finance Charges',
    body: [
      'Choose a customer range, a type mask and a date for a finance charge run.',
      'OK only checks that Starting Customer does not come after Ending Customer.',
      'No finance charge is calculated, posted, or stored from this dialog yet.',
    ],
  },
  'void-checks': {
    title: 'Void Existing Checks',
    body: [
      'Lists the payroll checks recorded in this company; select one, set the Void Date and press Void.',
      'Voiding posts a reversing journal entry dated the Void Date and leaves the original entry alone, so earlier balances do not change.',
      'The date cannot be before the check date, outside the fiscal periods or in a closed period, and a check already void cannot be voided again.',
      'In a saved company the checks and entries are stored on the server.',
    ],
  },
  'customer-defaults': {
    title: 'Customer Defaults',
    body: [
      'Sets what a new customer record starts with: standard terms, the default sales account and custom field labels.',
      'The aging, finance charge and pay method tabs hold fields that are saved but not read by any screen yet.',
      'OK saves the values and Cancel puts back the last saved ones; customers already on file are not changed.',
      'In a saved company the defaults are stored with the company; in the sample company they last for the browser session only.',
    ],
  },
  'vendor-defaults': {
    title: 'Vendor Defaults',
    body: [
      'Sets what a new vendor record starts with: payment terms, the expense account, 1099 types and custom field labels.',
      'Aging settings are saved but not used by any screen yet.',
      'OK saves the values and Cancel puts back the last saved ones; vendors already on file are not changed.',
      'In a saved company the defaults are stored with the company; in the sample company they last for the browser session only.',
    ],
  },
  'employee-defaults': {
    title: 'Employee Defaults',
    body: [
      'Sets the pay method and pay frequency a new employee record starts with.',
      'Tax and statutory settings are not here; payroll setup has its own wizard under Maintain > Payroll.',
      'OK saves the values and Cancel puts back the last saved ones; existing employees are not changed.',
      'In a saved company the defaults are stored with the company; in the sample company they last for the browser session only.',
    ],
  },
  'item-defaults': {
    title: 'Inventory Item Defaults',
    body: [
      'Sets what a new item starts with: its class and, for each class, the sales, inventory and cost-of-sales accounts and the costing method.',
      'Only the default class, the per-class accounts and the costing method are read when a new item opens; the other settings are saved but not used yet.',
      'An account that is not in this company\u2019s chart stays blank instead of being made up.',
      'In a saved company the defaults are stored with the company; in the sample company they last for the browser session only.',
    ],
  },
  'job-defaults': {
    title: 'Job Defaults',
    body: [
      'Sets the labels of the custom fields on job records and which of them are turned on.',
      'OK saves the values and Cancel puts back the last saved ones; jobs already open are not changed.',
      'In a saved company the defaults are stored with the company; in the sample company they last for the browser session only.',
    ],
  },
  'statement-defaults': {
    title: 'Statement/Invoices Defaults',
    body: [
      'Holds statement print options and dunning messages.',
      'They are saved with the company, but no printed form reads them yet, so a change here does not alter a printed statement or invoice.',
      'In the sample company the values last for the browser session only.',
    ],
  },
  'gl-defaults': {
    title: 'General Ledger Defaults',
    body: [
      'Holds the rounding account and the account segments (description, length and separator).',
      'The total account length is the sum of the segment lengths; the window warns when it goes over the maximum of 15.',
      'The values are saved with the company but posting does not use them yet; in the sample company they last for the browser session only.',
    ],
  },
  'company-info': {
    title: 'Maintain Company Information',
    body: [
      'Edit the company name, address, phone, web site and tax IDs.',
      'The name (up to 120 characters) and the address are required; OK refuses to save without them.',
      'In a saved company OK stores the details on the server and the new name shows across the workspace and the company list; in the sample company the change is not saved.',
    ],
  },
  'year-end': {
    title: 'Year-End Wizard',
    body: [
      'Shows the open fiscal years and the steps of closing one: back up, print year-end reports, carry balances forward and open the next year.',
      'Closing a fiscal year is not enabled yet: Next is disabled on the second step and no balances are carried forward.',
      'The period list comes from the current session, not a year-end close.',
    ],
  },
  'change-period': {
    title: 'Change Accounting Period',
    body: [
      'Pick one of the 24 monthly periods to be the current period; the status bar and the journal use it.',
      'OK applies it for this session only and nothing is written to the company file.',
      'A closed period can be picked but is flagged, and voids dated in a closed period are refused.',
    ],
  },
  'cash-flow': {
    title: 'Cash Flow Manager',
    body: [
      'Projects cash over 7 to 90 days: starting cash plus expected incoming less expected outgoing.',
      'Starting cash comes from the cash, receivable, asset and inventory accounts; incoming and outgoing rows are estimates worked from customer and vendor credit figures because no unpaid invoices or bills are recorded.',
      'Untick a row to leave it out of the totals, add your own rows, and use Excel to write the ticked rows to a CSV file.',
      'Nothing is stored; closing the window discards your edits.',
    ],
  },
  'budgets': {
    title: 'Maintain Budgets',
    body: [
      'Type a monthly amount for each income statement account; the total column adds the months shown. A company whose chart has no such accounts shows an empty grid.',
      'Excel writes the grid to a CSV file and Print opens the browser print dialog.',
      'Budgets are not stored: Save is off and closing the window discards what you typed.',
    ],
  },
  'account-register': {
    title: 'Account Register',
    body: [
      'Lists session bank transactions with a running balance; choose this period or all transactions and the sort order. The cash account selector does not filter the rows.',
      'Click the circle to mark a row cleared and the flag to strike it as void; voided rows are left out of the balance and the total.',
      'The entry row at the top cannot be saved here: add checks with Write Checks and deposits with Select for Deposit.',
      'Rows are kept for the session only and post nothing; Print > Export Register writes a CSV file.',
    ],
  },
  'select-for-deposit': {
    title: 'Select for Deposit',
    body: [
      'Lists the receipts this company holds that are not on a deposit ticket yet; tick the ones going to the bank. A receipt already on a ticket is never offered twice.',
      'A ticket needs a date, a unique ticket ID, a cash account from the chart and at least one receipt; its total is the exact cent sum of those receipts.',
      'Saving keeps the ticket with the company and adds a deposit row to the Account Register. Nothing posts to the journal: Receive Money already debited the cash account for each receipt, so a second entry would count the same money twice. The cash, check and other split uses placeholder methods.',
    ],
  },
  'reconciliation': {
    title: 'Account Reconciliation',
    body: [
      'Compare a bank statement with the register: set the statement date (it must fall in the current period) and the ending balance, then clear the items that appear on the statement.',
      'The unreconciled difference is the ending balance less outstanding checks, plus deposits in transit, less the register balance; it is zero when you are done.',
      'Adjust adds interest or service charges as cleared rows.',
      'OK does not store a reconciliation record, and cleared marks last for the session only.',
    ],
  },
  'action-items': {
    title: 'Action Items',
    body: [
      'Shows alerts, to-do items and events, with a filter for which kinds to list.',
      'The rows are fixed synthetic samples and are read-only, and Print, Delete, Options and Alert are off.',
      'Changing the date changes the heading only; it does not pick different rows, and nothing you type is stored.',
    ],
  },
};

/* Help buttons and the Help menu talk to the one dialog host through this tiny channel. */
type Listener = (key: string | null) => void;
let listener: Listener | undefined;
export function onHelp(fn: Listener | undefined) { listener = fn; }
/** Open the Help dialog on one window\u2019s topic, or on the topic list when no key is given. */
export function openHelp(key?: string) { listener?.(key ?? null); }
