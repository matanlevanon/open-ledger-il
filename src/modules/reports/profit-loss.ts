import { monthsBetween } from './aggregates';
import { expenseReport } from './expenses';
import { netIncomeByMonth } from './net-income';
import { depreciationByMonth, mobileAdjustments } from './recognition';

interface ProfitLossAmounts {
  incomeIlsMinor: number;
  /** R70: what the business paid, VAT included, and the VAT in it. */
  paidIlsMinor: number;
  vatPaidIlsMinor: number;
  vatDeductibleIlsMinor: number;
  /** What counts for income tax: the expenses, the depreciation and the yearly cap adjustment. */
  recognizedIlsMinor: number;
  depreciationIlsMinor: number;
  capAdjustmentIlsMinor: number;
  /** The three above together. */
  expensesIlsMinor: number;
  netIlsMinor: number;
}

export interface ProfitLossMonth extends ProfitLossAmounts {
  month: string;
}

export interface ProfitLossReport extends ProfitLossAmounts {
  from: string;
  to: string;
  months: ProfitLossMonth[];
}

const zero = (): ProfitLossAmounts => ({
  incomeIlsMinor: 0,
  paidIlsMinor: 0,
  vatPaidIlsMinor: 0,
  vatDeductibleIlsMinor: 0,
  recognizedIlsMinor: 0,
  depreciationIlsMinor: 0,
  capAdjustmentIlsMinor: 0,
  expensesIlsMinor: 0,
  netIlsMinor: 0,
});

const FIELDS = Object.keys(zero()) as (keyof ProfitLossAmounts)[];

/**
 * Income before VAT (R71) minus the expenses that count for income tax, in ILS, by document date. An expense with
 * no rates yet counts in full, so a business that never applied rates reads the same as before R70.
 */
export async function profitLossReport(db: D1Database, from: string, to: string, businessId: number): Promise<ProfitLossReport> {
  const [income, expenses, depreciation, adjustments] = await Promise.all([
    netIncomeByMonth(db, from, to, businessId),
    expenseReport(db, from, to, businessId),
    depreciationByMonth(db, businessId, from, to, monthsBetween(from, to)),
    mobileAdjustments(db, businessId, from, to),
  ]);

  const months = new Map<string, ProfitLossMonth>();
  const at = (month: string): ProfitLossMonth => {
    const row = months.get(month) ?? { month, ...zero() };
    months.set(month, row);
    return row;
  };
  for (const m of income) at(m.month).incomeIlsMinor += m.issuedIlsMinor + m.importedIlsMinor;
  for (const r of expenses.rows) {
    const m = at((r.date ?? 'unknown').slice(0, 7));
    m.paidIlsMinor += r.amountIlsMinor ?? 0;
    m.vatPaidIlsMinor += r.vatIlsMinor;
    m.vatDeductibleIlsMinor += r.vatDeductibleIlsMinor;
    m.recognizedIlsMinor += r.recognizedIlsMinor;
  }
  for (const d of depreciation) at(d.month).depreciationIlsMinor += d.ilsMinor;
  for (const a of adjustments) at(a.month).capAdjustmentIlsMinor += a.ilsMinor;

  const total = zero();
  for (const m of months.values()) {
    m.expensesIlsMinor = m.recognizedIlsMinor + m.depreciationIlsMinor + m.capAdjustmentIlsMinor;
    m.netIlsMinor = m.incomeIlsMinor - m.expensesIlsMinor;
    for (const k of FIELDS) total[k] += m[k];
  }
  return { from, to, months: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0)), ...total };
}
