/* Singapore statutory payroll calculations, ported from the reference engine in
   /home/james/projects/sg-payroll. Only monthly ordinary wages are modelled here;
   additional wages, annual allocation and YTD ceilings belong to the full engine.
   The tables are effective-dated and copied, not invented. */
import { fromCents, mulRate, toCents } from './money';

export type Citizenship = 'Citizen' | 'PR_Yr1' | 'PR_Yr2' | 'PR_Yr3Plus' | 'EP' | 'SPass' | 'WP';

type Band = { maxAge: number; employer: number; employee: number };
type CpfParams = { from: string; owCeiling: number; standard: Band[]; prYr1: Band[]; prYr2: Band[] };

const CPF_TABLES: CpfParams[] = [
  { from: '2026-01-01', owCeiling: 8000,
    standard: [{ maxAge: 55, employer: .17, employee: .20 }, { maxAge: 60, employer: .16, employee: .18 }, { maxAge: 65, employer: .125, employee: .125 }, { maxAge: 70, employer: .09, employee: .075 }, { maxAge: 999, employer: .075, employee: .05 }],
    prYr1: [{ maxAge: 55, employer: .04, employee: .05 }, { maxAge: 60, employer: .04, employee: .05 }, { maxAge: 65, employer: .035, employee: .035 }, { maxAge: 70, employer: .035, employee: .025 }, { maxAge: 999, employer: .035, employee: .025 }],
    prYr2: [{ maxAge: 55, employer: .09, employee: .15 }, { maxAge: 60, employer: .09, employee: .10 }, { maxAge: 65, employer: .075, employee: .075 }, { maxAge: 70, employer: .05, employee: .05 }, { maxAge: 999, employer: .05, employee: .025 }] },
  { from: '2025-01-01', owCeiling: 7400,
    standard: [{ maxAge: 55, employer: .17, employee: .20 }, { maxAge: 60, employer: .155, employee: .17 }, { maxAge: 65, employer: .12, employee: .115 }, { maxAge: 70, employer: .09, employee: .075 }, { maxAge: 999, employer: .075, employee: .05 }],
    prYr1: [{ maxAge: 55, employer: .04, employee: .05 }, { maxAge: 60, employer: .04, employee: .05 }, { maxAge: 65, employer: .035, employee: .035 }, { maxAge: 70, employer: .035, employee: .025 }, { maxAge: 999, employer: .035, employee: .025 }],
    prYr2: [{ maxAge: 55, employer: .09, employee: .15 }, { maxAge: 60, employer: .085, employee: .095 }, { maxAge: 65, employer: .07, employee: .07 }, { maxAge: 70, employer: .05, employee: .05 }, { maxAge: 999, employer: .05, employee: .025 }] },
  { from: '2024-01-01', owCeiling: 6800,
    standard: [{ maxAge: 55, employer: .17, employee: .20 }, { maxAge: 60, employer: .15, employee: .16 }, { maxAge: 65, employer: .115, employee: .105 }, { maxAge: 70, employer: .09, employee: .075 }, { maxAge: 999, employer: .075, employee: .05 }],
    prYr1: [{ maxAge: 55, employer: .04, employee: .05 }, { maxAge: 60, employer: .04, employee: .05 }, { maxAge: 65, employer: .035, employee: .035 }, { maxAge: 70, employer: .035, employee: .025 }, { maxAge: 999, employer: .035, employee: .025 }],
    prYr2: [{ maxAge: 55, employer: .09, employee: .15 }, { maxAge: 60, employer: .08, employee: .09 }, { maxAge: 65, employer: .065, employee: .065 }, { maxAge: 70, employer: .05, employee: .05 }, { maxAge: 999, employer: .05, employee: .025 }] },
];

const cpfParams = (period: string) => CPF_TABLES.find(t => t.from <= `${period.slice(0, 7)}-01`) ?? CPF_TABLES[CPF_TABLES.length - 1];
const cpfAge = (dob: string, period: string): number => {
  const birthYear = parseInt(dob, 10);
  const payrollYear = parseInt(period, 10);
  if (!Number.isFinite(birthYear) || !Number.isFinite(payrollYear)) return 55;
  const years = payrollYear - birthYear;
  return years <= 55 ? 55 : years <= 60 ? 60 : years <= 65 ? 65 : years <= 70 ? 70 : 75;
};

function cpfSplit(subject: number, employerRate: number, employeeRate: number) {
  const w = Math.max(0, subject || 0);
  let employee = 0, total = 0;
  if (w <= 500) total = employerRate * w;
  else if (w <= 750) { employee = 3 * employeeRate * (w - 500); total = employerRate * w + employee; }
  else { total = (employerRate + employeeRate) * w; employee = employeeRate * w; }
  const emp = Math.floor(employee);
  const tot = Math.round(total);
  return { employee: emp, employer: Math.max(0, tot - emp), total: tot };
}

export function calculateCPF(wages: number, dob: string, citizenship: string, period: string, prFullCpf = false) {
  if (citizenship === 'EP' || citizenship === 'SPass' || citizenship === 'WP') return { employee: 0, employer: 0, total: 0, subject: 0 };
  const p = cpfParams(period);
  const subject = Math.min(Math.max(0, wages || 0), p.owCeiling);
  if (subject <= 50) return { employee: 0, employer: 0, total: 0, subject };
  const set = prFullCpf || citizenship === 'Citizen' || citizenship === 'PR_Yr3Plus' ? p.standard
    : citizenship === 'PR_Yr1' ? p.prYr1 : citizenship === 'PR_Yr2' ? p.prYr2 : undefined;
  if (!set) return { employee: 0, employer: 0, total: 0, subject };
  const age = cpfAge(dob, period);
  const band = set.find(b => age <= b.maxAge) ?? set[set.length - 1];
  const split = cpfSplit(subject, band.employer, band.employee);
  return { employee: split.employee, employer: split.employer, total: split.total, subject };
}

const BANDS = {
  CDAC: [[2000, .5], [3500, 1], [5000, 1.5], [7500, 2]] as [number, number][],
  SINDA: [[1000, 1], [1500, 3], [2500, 5], [4500, 7], [7500, 9], [10000, 12], [15000, 18]] as [number, number][],
  ECF: [[1000, 2], [1500, 4], [2500, 6], [4000, 9], [7000, 12], [10000, 16]] as [number, number][],
  MBMF: [[1000, 3], [2000, 4.5], [3000, 6.5], [4000, 15], [6000, 19.5], [8000, 22], [10000, 24]] as [number, number][],
};
const TOPS = { CDAC: 3, SINDA: 30, ECF: 20, MBMF: 26 };
const amount = (wages: number, fund: keyof typeof BANDS) => BANDS[fund].find(([upTo]) => wages <= upTo)?.[1] ?? TOPS[fund];

export function calculateSHG(wages: number, race: string, religion: string, citizenship: string, override = '') {
  if (wages <= 0) return { type: 'None', deduction: 0 };
  if (override === 'None') return { type: 'None', deduction: 0 };
  if (override === 'CDAC' || override === 'SINDA' || override === 'ECF' || override === 'MBMF') return { type: override, deduction: amount(wages, override) };
  if (religion.toLowerCase() === 'muslim') return { type: 'MBMF', deduction: amount(wages, 'MBMF') };
  if (!['Citizen', 'PR_Yr1', 'PR_Yr2', 'PR_Yr3Plus'].includes(citizenship)) return { type: 'None', deduction: 0 };
  const fund = race.toLowerCase() === 'chinese' ? 'CDAC' : race.toLowerCase() === 'indian' ? 'SINDA' : race.toLowerCase() === 'eurasian' ? 'ECF' : undefined;
  return fund ? { type: fund, deduction: amount(wages, fund) } : { type: 'None', deduction: 0 };
}

/** SDL for one month, clamped to the row's minimum and maximum. */
export function calculateSDL(gross: number, rate: number, wageLimit: number, min: number, max: number): number {
  if (gross <= 0) return 0;
  const base = wageLimit > 0 ? Math.min(gross, wageLimit) : gross;
  const amount = mulRate(toCents(base), rate || 0);
  const cap = max ? toCents(max) : Infinity;
  return fromCents(Math.min(cap, Math.max(toCents(min || 0), amount)));
}
