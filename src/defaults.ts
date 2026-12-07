import { ACCOUNTS, ITEM_CLASSES, type Account } from './demo';
import { useSessionState } from './session';
import type { CompanyDefaults, DefaultCustom, VendorDefaults } from './company';

export const DEFAULTS_KEY = 'company.defaults';

/* One account value format for the defaults dialogs and the record forms, so a
   saved default can be found again after the chart changes per company. */
export const ACCOUNT_SEP = ' · ';
export function accountValue(id: string, chart: Account[] = ACCOUNTS): string {
  const a = chart.find(x => x.id === id);
  return a ? `${a.id}${ACCOUNT_SEP}${a.desc}` : '';
}
export function accountId(value: string): string {
  return value.split(/\s+[·—]\s+/)[0]?.trim() ?? '';
}
/** The id only if this company's chart still carries it and it is not inactive. */
export function usableAccount(id: string, chart: Account[] = ACCOUNTS): string {
  return chart.find(a => a.id === id && !a.inactive)?.id ?? '';
}
export function accountOptions(blankLabel = '', chart: Account[] = ACCOUNTS): { value: string; label: string }[] {
  return [{ value: '', label: blankLabel },
    ...chart.filter(a => !a.inactive).map(a => ({ value: a.id, label: accountValue(a.id, chart) }))];
}
export function missingAccountNote(id: string, chart: Account[] = ACCOUNTS): string {
  if (!id || usableAccount(id, chart)) return '';
  if (chart.some(a => a.id === id && a.inactive)) return `Default account ${id} is inactive; left blank`;
  return `Default account ${id} is not in this chart; left blank`;
}

/* The vendor record's 1099 Type only knows None/MISC/NEC. Older defaults stored
   labels such as "NEC Box 1"; map those onto the same list instead of inventing a code. */
export const TYPES_1099 = ['None', 'MISC', 'NEC'];
export function normalize1099(value: string | undefined): string {
  const v = (value ?? '').trim();
  if (!v || /^none$/i.test(v)) return 'None';
  if (/\bNEC\b/i.test(v)) return 'NEC';
  if (/\bMISC\b/i.test(v)) return 'MISC';
  return 'None';
}
export function vendorDefault1099(v: VendorDefaults, chart: Account[] = ACCOUNTS): string {
  const forAccount = v.type1099[usableAccount(v.expenseAccount, chart)];
  return normalize1099(forAccount ?? Object.values(v.type1099).find(Boolean));
}
/** The one place a blank vendor form reads Default Information. Every vendor-create path uses it. */
export function newVendorFields(v: VendorDefaults, chart: Account[] = ACCOUNTS) {
  const expenseId = usableAccount(v.expenseAccount, chart);
  return {
    terms: v.terms || 'Use default terms',
    expenseAcct: expenseId ? accountValue(expenseId, chart) : '',
    type1099: vendorDefault1099(v, chart),
    customLabels: [...v.custom.labels],
    customOn: [...v.custom.enabled],
  };
}
/** Net/discount/credit numbers a blank vendor shows for its chosen terms. */
export function vendorTermsFor(v: VendorDefaults, terms: string): { netDays: string; discDays: string; discPct: string; creditLimit: string } {
  const fromDefault = !terms || terms === 'Use default terms' || terms === v.terms;
  const net = terms === 'Net 30' ? '30' : terms === 'Net 15' ? '15' : terms === 'Due on receipt' ? '0' : fromDefault ? v.netDays : '';
  return {
    netDays: net || '0',
    discDays: fromDefault ? v.discDays || '0' : '0',
    discPct: fromDefault ? v.discPct || '0.00' : '0.00',
    creditLimit: v.creditLimit || '0.00',
  };
}

const custom = (labels: string[], enabled: boolean[]): DefaultCustom => ({ labels: [...labels], enabled: [...enabled] });

/** A company that has never saved defaults: every field empty, nothing invented. */
export function emptyDefaults(): CompanyDefaults {
  return {
    vendors: {
      terms: '', netDays: '', discDays: '', discPct: '', creditLimit: '',
      expenseAccount: '', discountAccount: '', purchaseDiscExpense: false,
      ageBy: '', aging: ['', '', ''], custom: custom(['', '', '', '', ''], [false, false, false, false, false]), type1099: {},
    },
    employees: { payMethod: '', payFrequency: '' },
    items: {
      allowDuplicateSku: false, allowDuplicatePart: false, defaultClass: '',
      includeOpenPOs: false, invoiceWarning: '', orderWarning: '', autoDropShip: false, autoNonDropShip: false,
      gl: {}, freightAccount: '',
      taxTypes: Array.from({ length: 10 }, () => ({ desc: '', taxable: false })),
      shipMethods: Array.from({ length: 10 }, () => ''),
      custom: custom(['', '', '', '', ''], [false, false, false, false, false]),
      priceLevels: Array.from({ length: 10 }, (_, i) => ({ name: `Price Level ${i + 1}`, enabled: false, calc: 'No Calculation' })),
    },
    jobs: { custom: custom(['', '', '', '', ''], [false, false, false, false, false]) },
    statements: {
      printActivity: false, balanceAtLeast: '', invoiceDaysPastDue: '',
      negativeBalances: '', zeroBalances: '', statementType: '', printCompany: false,
      dunning: ['', '', '', ''], dunningDays: ['', '', ''],
    },
    gl: { roundingAccount: '', segments: Array.from({ length: 5 }, () => ({ desc: '', length: '', separator: '' })) },
  };
}

/** The sample company's captured defaults, using this chart's account numbers. */
export function demoDefaults(): CompanyDefaults {
  const d = emptyDefaults();
  const has = (id: string) => ACCOUNTS.some(a => a.id === id);
  const sales = has('4000') ? '4000' : '';
  const cogs = has('5000') ? '5000' : '';
  const equity = has('3100') ? '3100' : '';
  d.vendors = {
    terms: 'Due in number of days', netDays: '30', discDays: '10', discPct: '0.00', creditLimit: '5,000.00',
    expenseAccount: has('5000') ? '5000' : '', discountAccount: '', purchaseDiscExpense: false,
    ageBy: 'Invoice Date', aging: ['30', '60', '90'],
    custom: custom(['Office Manager', 'Account Rep', 'Special Note', '', ''], [true, true, true, false, false]),
    type1099: Object.fromEntries(ACCOUNTS.map(a => [a.id, 'INT Box 1 or MISC Box 7'])),
  };
  d.employees = { payMethod: 'Hourly', payFrequency: 'Weekly' };
  d.items.defaultClass = ITEM_CLASSES[0] ?? '';
  d.items.includeOpenPOs = false;
  d.items.invoiceWarning = 'Do not warn me';
  d.items.orderWarning = 'Do not warn me';
  d.items.gl = Object.fromEntries(ITEM_CLASSES.map(cls => [cls, {
    sales: ['Service', 'Labor', 'Description only', 'Activity', 'Charge'].includes(cls) ? sales : sales,
    inventory: cls === 'Stock' ? '' : '',
    cogs: cogs,
    costing: cls === 'Serialized Stock' || cls === 'Serialized Assembly' ? 'Specific Unit' : ['Stock', 'Master Stock', 'Assembly'].includes(cls) ? 'FIFO' : '',
  }]));
  d.items.freightAccount = has('5000') ? '5000' : '';
  d.items.taxTypes = [{ desc: 'Regular', taxable: true }, ...Array.from({ length: 9 }, () => ({ desc: 'Exempt', taxable: false }))];
  d.items.shipMethods = ['Airborne', 'Courier', 'Hand Deliver', 'Cust. Pickup', 'UPS Ground', 'UPS Red', 'UPS Blue', 'US Mail', 'FedEX', 'Best Way'];
  d.items.custom = custom(['Alternate Vendor', 'Substitution', 'Special Note', '', ''], [true, true, true, false, false]);
  d.jobs.custom = custom(['Second Contact', 'Special Instruct.', 'Site Phone #', 'Contract Date', 'Work Phone #'], [true, true, true, true, true]);
  d.statements = {
    printActivity: true, balanceAtLeast: '1.00', invoiceDaysPastDue: '15',
    negativeBalances: 'Always', zeroBalances: 'Never', statementType: 'Balance Forward', printCompany: true,
    dunning: ['Thanks for your business.', 'You may have forgotten this bill. Thanks for your attention.', 'Please attend to this payment as soon as possible.', ''],
    dunningDays: ['0', '30', '60'],
  };
  d.gl = { roundingAccount: equity, segments: Array.from({ length: 5 }, () => ({ desc: '', length: '', separator: '' })) };
  return d;
}

export function cloneDefaults(d: CompanyDefaults): CompanyDefaults {
  return structuredClone(d);
}

/** Screens subscribe so a saved default reaches an open form and autosave. */
export function useCompanyDefaults() {
  return useSessionState<CompanyDefaults>(DEFAULTS_KEY, demoDefaults());
}
