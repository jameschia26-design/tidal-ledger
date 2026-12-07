import { ACCOUNTS, ITEM_CLASSES } from './demo';
import { useSessionState } from './session';
import type { CompanyDefaults, DefaultCustom } from './company';

export const DEFAULTS_KEY = 'company.defaults';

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
