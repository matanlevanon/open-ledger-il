import { all } from '../../core/db';
import { convert } from '../../core/money';
import { INPUT_VAT_COLUMNS, type InputVatRow, inputVatIlsMinor } from '../expenses/input-vat';
import { vatFrom } from '../legal-mode/business-type';
import { type VatFigures, vatFigures } from './figures';

/** Tax documents that carry output VAT. A credit note (330) is stored negative, so it subtracts. */
const OUTPUT_VAT_TYPES = ['305', '320', '330'];

export interface Range {
  from: string;
  to: string;
}

export interface SaleLine {
  id: number;
  type: string;
  number: number | null;
  date: string;
  client: string | null;
  currency: string;
  /** In ILS. 0 for a foreign document with no exchange rate. */
  beforeVatMinor: number;
  vatMinor: number;
  rateBp: number | null;
  noRate: boolean;
}

export interface InputLine {
  id: number;
  date: string;
  supplier: string | null;
  number: string | null;
  status: string;
  vatMinor: number;
  asset: boolean;
  noRate: boolean;
}

export async function salesIn(db: D1Database, businessId: number, range: Range): Promise<SaleLine[]> {
  const rows = await all<{
    id: number;
    type: string;
    number: number | null;
    date: string;
    client: string | null;
    currency: string;
    fx_rate: string | null;
    subtotal_minor: number;
    vat_amount_minor: number;
    vat_rate_bp: number | null;
  }>(
    db,
    `SELECT d.id, d.type, d.number, d.date, COALESCE(c.name_en, c.name_he) AS client, d.currency, d.fx_rate, d.subtotal_minor, d.vat_amount_minor, d.vat_rate_bp
       FROM documents d LEFT JOIN clients c ON c.id = d.client_id
      WHERE d.business_id = ? AND d.status = 'final' AND d.type IN (${OUTPUT_VAT_TYPES.map(() => '?').join(',')}) AND d.date BETWEEN ? AND ?
      ORDER BY d.date, d.id`,
    businessId,
    ...OUTPUT_VAT_TYPES,
    range.from,
    range.to,
  );
  return rows.map((d) => {
    const noRate = d.currency !== 'ILS' && !d.fx_rate;
    const ils = (minor: number) => (d.currency === 'ILS' ? minor : d.fx_rate ? convert(minor, d.fx_rate) : 0);
    return {
      id: d.id,
      type: d.type,
      number: d.number,
      date: d.date,
      client: d.client,
      currency: d.currency,
      beforeVatMinor: ils(d.subtotal_minor),
      vatMinor: ils(d.vat_amount_minor),
      rateBp: d.vat_rate_bp,
      noRate,
    };
  });
}

export async function inputsIn(db: D1Database, businessId: number, range: Range): Promise<InputLine[]> {
  const rows = await all<InputVatRow & { id: number; document_date: string; document_number: string | null; status: string; supplier: string | null }>(
    db,
    `SELECT e.id, e.document_date, e.document_number, e.status, s.name AS supplier, ${INPUT_VAT_COLUMNS}
       FROM expenses e LEFT JOIN suppliers s ON s.id = e.supplier_id
      WHERE e.business_id = ? AND (e.input_vat_reclaimable = 1 OR e.rates_source IN ('category', 'manual')) AND e.status NOT IN ('not_expense', 'duplicate', 'returned')
        AND e.document_date BETWEEN ? AND ?
      ORDER BY e.document_date, e.id`,
    businessId,
    range.from,
    range.to,
  );
  return rows
    .map((e) => ({
      id: e.id,
      date: e.document_date,
      supplier: e.supplier,
      number: e.document_number,
      status: e.status,
      vatMinor: inputVatIlsMinor(e),
      asset: e.fixed_asset === 1,
      noRate: e.deductible === null && e.currency !== 'ILS' && !e.fx_rate && e.vat_amount_minor !== 0,
    }))
    .filter((e) => e.vatMinor !== 0 || e.noRate);
}

/** The VAT rates in force in a period, oldest first: the rate on its first day, and any that starts inside it. */
export async function ratesIn(db: D1Database, range: Range): Promise<number[]> {
  const rows = await all<{ rate_bp: number }>(
    db,
    `SELECT rate_bp FROM vat_rates WHERE effective_from <= ?2
        AND effective_from >= COALESCE((SELECT MAX(effective_from) FROM vat_rates WHERE effective_from <= ?1), '')
      ORDER BY effective_from`,
    range.from,
    range.to,
  );
  return rows.map((r) => r.rate_bp).slice(-2);
}

/** A business that switched from פטור inside the period reports from that date on. Null: it charged no VAT yet. */
export async function chargedRange(db: D1Database, businessId: number, range: Range): Promise<Range | null> {
  const { from } = await vatFrom(db, businessId);
  if (!from || from <= range.from) return { from: range.from, to: range.to };
  return from > range.to ? null : { from, to: range.to };
}

export interface PeriodData {
  range: Range;
  sales: SaleLine[];
  inputs: InputLine[];
  figures: VatFigures;
}

export async function periodData(db: D1Database, businessId: number, range: Range): Promise<PeriodData> {
  const [sales, inputs, rates] = await Promise.all([salesIn(db, businessId, range), inputsIn(db, businessId, range), ratesIn(db, range)]);
  return { range, sales, inputs, figures: vatFigures(sales, inputs, rates) };
}

/**
 * Output VAT minus input VAT of a period, in ILS minor units. The same whole-shekel figures as the
 * report, so the dashboard and the report show one number.
 */
export async function vatDueIn(db: D1Database, period: Range, businessId: number): Promise<{ outputMinor: number; inputMinor: number; amountMinor: number }> {
  const range = await chargedRange(db, businessId, period);
  if (!range) return { outputMinor: 0, inputMinor: 0, amountMinor: 0 };
  const { figures: f } = await periodData(db, businessId, range);
  const inputMinor = (f.assetVat + f.expenseVat) * 100;
  const amountMinor = f.signedTotal * 100;
  return { outputMinor: amountMinor + inputMinor, inputMinor, amountMinor };
}
