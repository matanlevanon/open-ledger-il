import { all } from '../../core/db';
import { capsForYear, ilsAmounts, loadRules } from '../expenses/recognition-service';
import { depreciableTotal, depreciationBetween, depreciationThrough, mobileAdjustment } from '../expenses/recognition';

/**
 * R70: what the reports read of expense recognition (docs/expense-recognition.md). Paid, VAT paid,
 * VAT deductible and recognized for income tax, per expense, plus the year's depreciation and the
 * mobile phone cap. An expense with no rates yet counts in full, as before. All in ILS minor units.
 */

export interface RecognizedAmounts {
  paidIlsMinor: number;
  vatPaidIlsMinor: number;
  vatDeductibleIlsMinor: number;
  recognizedIlsMinor: number;
}

export interface AmountColumns {
  amount_minor: number;
  currency: string;
  amount_ils_minor: number | null;
  vat_amount_minor: number;
  fx_rate: string | null;
  input_vat_reclaimable: number | null;
  rates_source: string | null;
  recognized_it_minor: number | null;
  vat_deductible_minor: number | null;
}

/** The columns `recognizedAmounts` reads, from a query over expenses `e`. */
export const AMOUNT_COLUMNS =
  'e.amount_minor, e.currency, e.amount_ils_minor, e.vat_amount_minor, e.fx_rate, e.input_vat_reclaimable, e.rates_source, e.recognized_it_minor, e.vat_deductible_minor';

const hasRates = (row: AmountColumns) => (row.rates_source === 'category' || row.rates_source === 'manual') && row.recognized_it_minor !== null;

export function recognizedAmounts(row: AmountColumns): RecognizedAmounts {
  const ils = ilsAmounts(row) ?? { gross: 0, vat: 0 };
  if (hasRates(row)) return { paidIlsMinor: ils.gross, vatPaidIlsMinor: ils.vat, vatDeductibleIlsMinor: row.vat_deductible_minor ?? 0, recognizedIlsMinor: row.recognized_it_minor! };
  return { paidIlsMinor: ils.gross, vatPaidIlsMinor: ils.vat, vatDeductibleIlsMinor: row.input_vat_reclaimable === 1 ? ils.vat : 0, recognizedIlsMinor: ils.gross };
}

// ---------------------------------------------------------------------------
// Fixed assets
// ---------------------------------------------------------------------------

export interface FixedAssetLine {
  id: number;
  expenseId: number | null;
  name: string;
  costIlsMinor: number;
  depreciationBp: number;
  incomeTaxBp: number;
  inServiceDate: string;
  disposedDate: string | null;
}

/** The fixed assets of one business. One whose expense was marked not an expense is out. */
export async function fixedAssets(db: D1Database, businessId: number): Promise<FixedAssetLine[]> {
  const rows = await all<{
    id: number;
    expense_id: number | null;
    name: string;
    cost_ils_minor: number;
    depreciation_bp: number;
    income_tax_bp: number;
    in_service_date: string;
    disposed_date: string | null;
  }>(
    db,
    `SELECT a.id, a.expense_id, a.name, a.cost_ils_minor, a.depreciation_bp, a.income_tax_bp, a.in_service_date, a.disposed_date
       FROM fixed_assets a LEFT JOIN expenses e ON e.id = a.expense_id
      WHERE a.business_id = ? AND (a.expense_id IS NULL OR e.status IN ('new', 'filed'))
      ORDER BY a.in_service_date, a.id`,
    businessId,
  );
  return rows.map((r) => ({
    id: r.id,
    expenseId: r.expense_id,
    name: r.name,
    costIlsMinor: r.cost_ils_minor,
    depreciationBp: r.depreciation_bp,
    incomeTaxBp: r.income_tax_bp,
    inServiceDate: r.in_service_date,
    disposedDate: r.disposed_date,
  }));
}

const depreciable = (a: FixedAssetLine) => ({ costMinor: a.costIlsMinor, depreciationBp: a.depreciationBp, incomeTaxBp: a.incomeTaxBp, inServiceDate: a.inServiceDate });
const until = (a: FixedAssetLine, date: string) => (a.disposedDate !== null && a.disposedDate < date ? a.disposedDate : date);

/** Recognized depreciation of one asset from `from`'s month to `to`'s month. It ends with the disposal. */
export function assetDepreciation(a: FixedAssetLine, from: string, to: string): number {
  const end = until(a, to);
  return end < from ? 0 : depreciationBetween(depreciable(a), from, end);
}
export const assetAccumulated = (a: FixedAssetLine, to: string): number => depreciationThrough(depreciable(a), until(a, to));
/** The part of the cost that counts over the years. */
export const assetRecognizedCost = (a: FixedAssetLine): number => depreciableTotal(depreciable(a));

// ---------------------------------------------------------------------------
// The year's adjustments
// ---------------------------------------------------------------------------

export interface MonthAmount {
  month: string;
  ilsMinor: number;
}

/**
 * The mobile phone cap, once a year, in December: half of the year's cost does not count, and
 * never more than the cap. The per-expense figure is half, so a year over the cap adds the rest back.
 * A range that leaves out 31 December has none.
 */
export async function mobileAdjustments(db: D1Database, businessId: number, from: string, to: string): Promise<MonthAmount[]> {
  const ids = [...(await loadRules(db, businessId)).values()].filter((r) => r.incomeTaxRule === 'mobile_phone').map((r) => r.categoryId);
  if (ids.length === 0) return [];
  const out: MonthAmount[] = [];
  const rows = await all<AmountColumns & { year: string }>(
    db,
    `SELECT strftime('%Y', e.document_date) AS year, ${AMOUNT_COLUMNS} FROM expenses e
      WHERE e.business_id = ? AND e.status IN ('new', 'filed') AND e.rates_source = 'category' AND e.category_id IN (${ids.join(',')})
        AND e.document_date BETWEEN ? AND ?`,
    businessId,
    `${from.slice(0, 4)}-01-01`,
    to,
  );
  for (const year of [...new Set(rows.map((r) => r.year))].sort()) {
    const lastDay = `${year}-12-31`;
    if (lastDay < from || lastDay > to) continue;
    const amounts = rows.filter((r) => r.year === year).map(recognizedAmounts);
    const cost = amounts.reduce((s, a) => s + a.paidIlsMinor - a.vatDeductibleIlsMinor, 0);
    const recognized = amounts.reduce((s, a) => s + a.recognizedIlsMinor, 0);
    const cap = (await capsForYear(db, Number(year))).find((c) => c.key === 'mobile_nondeductible_max');
    const ilsMinor = mobileAdjustment(cost, recognized, cap?.amount_minor ?? null);
    if (ilsMinor > 0) out.push({ month: `${year}-12`, ilsMinor });
  }
  return out;
}

/** Depreciation per month of the range. Months with none are left out. */
export async function depreciationByMonth(db: D1Database, businessId: number, from: string, to: string, months: string[]): Promise<MonthAmount[]> {
  const assets = await fixedAssets(db, businessId);
  if (assets.length === 0) return [];
  return months
    .map((month) => ({ month, ilsMinor: assets.reduce((s, a) => s + assetDepreciation(a, `${month}-01`, `${month}-28`), 0) }))
    .filter((m) => m.ilsMinor !== 0 && m.month >= from.slice(0, 7) && m.month <= to.slice(0, 7));
}
