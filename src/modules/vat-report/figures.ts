import { shekels } from '../exports/pcn874/build';

/**
 * R74: the figures of a periodic VAT report, in the field structure of the Tax Authority's API
 * (edition 8.2026 / 3.0). Amounts go in as agorot and come out as whole
 * shekels. Each field rounds once, and the total comes from the rounded fields, so the report balances
 * the way the Tax Authority checks it.
 */
export interface SaleAmount {
  beforeVatMinor: number;
  vatMinor: number;
  rateBp: number | null;
}

export interface InputAmount {
  vatMinor: number;
  asset: boolean;
}

export interface IncomeItem {
  /** Taxable sales before VAT. Negative when credits exceed sales. */
  income: number;
  /** Percent, two decimals at most. */
  vatRate: number;
  incomeVat: number;
  /** income times the rate. Differs from incomeVat by rounding only. */
  expectedVat: number;
}

/** 1 to pay, 2 refund, 3 zero. */
export type ReportType = 1 | 2 | 3;

export interface VatFigures {
  incomeItems: IncomeItem[];
  /** Zero-rated and exempt sales. Never negative. */
  exemptIncome: number;
  assetVat: number;
  expenseVat: number;
  /** Never negative. reportType says which way it goes. */
  totalVat: number;
  reportType: ReportType;
  /** To pay when positive, to receive when negative. */
  signedTotal: number;
  /** The exempt credits that were more than the exempt sales. 0 in a normal period. */
  exemptBelowZero: number;
}

/** `ratesBp`: the VAT rates in force in the period, oldest first. Two only when the rate changed inside it. */
export function vatFigures(sales: SaleAmount[], inputs: InputAmount[], ratesBp: number[]): VatFigures {
  const latest = ratesBp[ratesBp.length - 1] ?? 0;
  const byRate = new Map<number, { income: number; vat: number }>();
  let exempt = 0;
  for (const s of sales) {
    if (s.vatMinor === 0) {
      exempt += s.beforeVatMinor;
      continue;
    }
    const rate = s.rateBp !== null && ratesBp.includes(s.rateBp) ? s.rateBp : latest;
    const item = byRate.get(rate) ?? { income: 0, vat: 0 };
    byRate.set(rate, { income: item.income + s.beforeVatMinor, vat: item.vat + s.vatMinor });
  }
  if (byRate.size === 0) byRate.set(latest, { income: 0, vat: 0 });
  const incomeItems = [...byRate]
    .sort(([a], [b]) => a - b)
    .map(([rateBp, v]) => {
      const income = shekels(v.income);
      return { income, vatRate: rateBp / 100, incomeVat: shekels(v.vat), expectedVat: shekels((income * rateBp) / 100) };
    });
  const sum = (asset: boolean) => shekels(inputs.reduce((s, i) => s + (i.asset === asset ? i.vatMinor : 0), 0));
  const assetVat = sum(true);
  const expenseVat = sum(false);
  const signedTotal = incomeItems.reduce((s, i) => s + i.incomeVat, 0) - assetVat - expenseVat;
  const exemptIncome = shekels(exempt);
  return {
    incomeItems,
    exemptIncome: Math.max(0, exemptIncome),
    assetVat,
    expenseVat,
    totalVat: Math.abs(signedTotal),
    reportType: signedTotal > 0 ? 1 : signedTotal < 0 ? 2 : 3,
    signedTotal,
    exemptBelowZero: Math.max(0, -exemptIncome),
  };
}

/** The figures a filing keeps and compares, one number per form field. */
export const FIELDS = ['income', 'incomeVat', 'exemptIncome', 'assetVat', 'expenseVat', 'signedTotal'] as const;
export type Field = (typeof FIELDS)[number];
export type FieldValues = Record<Field, number>;

export function fieldValues(f: VatFigures): FieldValues {
  const total = (k: 'income' | 'incomeVat') => f.incomeItems.reduce((s, i) => s + i[k], 0);
  return { income: total('income'), incomeVat: total('incomeVat'), exemptIncome: f.exemptIncome, assetVat: f.assetVat, expenseVat: f.expenseVat, signedTotal: f.signedTotal };
}

export interface FieldChange {
  field: Field;
  filed: number;
  now: number;
}

/** What changed since the report was filed. */
export const fieldChanges = (filed: FieldValues, now: FieldValues): FieldChange[] =>
  FIELDS.filter((field) => filed[field] !== now[field]).map((field) => ({ field, filed: filed[field], now: now[field] }));
