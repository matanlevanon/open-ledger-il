import { baseSeriesId } from '../../../core/business';
import { thresholdOn } from '../../../core/config';
import { all, first, todayIsrael } from '../../../core/db';
import { ConflictError, ValidationError } from '../../../core/errors';
import { assertCurrency, convert } from '../../../core/money';
import type { Env } from '../../../env';
import { needsAllocation } from '../../documents/allocation';
import { INPUT_VAT_COLUMNS, type InputVatRow, inputVatIlsMinor } from '../../expenses/input-vat';
import { type ItaEnv, itaIdentity } from '../../ita/config';
import { vatFrom } from '../../legal-mode/business-type';
import { isValidIsraeliId } from '../../ops/israeli-id';
import { padDate, padNumeric, renderLine } from '../fixed-width';
import type { ValidationReport } from '../types';
import { pendingAllocationCount, seriesSummaryForPeriod } from '../validation';

/**
 * PCN874, the detailed VAT report, one file per month. The layout is the Tax Authority's
 * (its 874 interface document, Appendix A and C): one header, one
 * row per transaction, one closing row, amounts in whole shekels. The last field of a row is the
 * allocation number (docs/israel-invoices-api.md section 10).
 *
 * Rows built: S (identified customer), L (unidentified, one aggregated row), Y (export), T (Israeli
 * supplier). Not built: K, R, H, M, C, P, I.
 */
export const PCN874_FILE = 'PCN874.TXT';

/** The other side of a sale of services or intangible goods abroad (Appendix C, note D). */
const EXPORT_PARTY = '999999999';

/** Minor units to whole shekels, half up by size, the same for a sale and its credit. */
export function shekels(minor: number): number {
  const s = Math.floor((Math.abs(minor) + 50) / 100);
  return minor < 0 ? -s : s;
}

/** A sign and the amount, zero-padded. Zero carries a plus. */
const signed = (value: number, width: number): string => (value < 0 ? '-' : '+') + padNumeric(Math.abs(value), width);

/** The rightmost `width` digits of a number or text, zero-padded. */
const lastDigits = (value: string | number, width: number): string => String(value).replace(/\D/g, '').slice(-width).padStart(width, '0');

export type Pcn874Entry = 'S' | 'L' | 'Y' | 'T';

/** One transaction. Amounts are signed whole shekels. */
export interface Pcn874Row {
  entry: Pcn874Entry;
  party: string;
  date: string;
  group: string;
  reference: string | number;
  vat: number;
  beforeVat: number;
  allocation: string | null;
  /** Input VAT on a fixed asset, header field 13. */
  equipment?: boolean;
}

export function pcn874Row(r: Pcn874Row): string {
  return renderLine([
    { value: r.entry, width: 1 },
    { value: lastDigits(r.party, 9), width: 9 },
    { value: padDate(r.date), width: 8 },
    { value: r.group, width: 4 },
    { value: lastDigits(r.reference, 9), width: 9 },
    { value: padNumeric(Math.abs(r.vat), 9), width: 9 },
    { value: r.vat < 0 || r.beforeVat < 0 ? '-' : '+', width: 1 },
    { value: padNumeric(Math.abs(r.beforeVat), 10), width: 10 },
    { value: lastDigits(r.allocation ?? '', 9), width: 9 },
  ]);
}

export interface Pcn874Totals {
  taxableSales: number;
  salesVat: number;
  salesRecords: number;
  zeroSales: number;
  otherInputVat: number;
  equipmentInputVat: number;
  inputRecords: number;
  /** To pay when positive, to receive when negative. */
  due: number;
}

/** The header figures are the sums of the rows, so the file always balances. */
export function pcn874Totals(rows: Pcn874Row[]): Pcn874Totals {
  const t: Pcn874Totals = { taxableSales: 0, salesVat: 0, salesRecords: 0, zeroSales: 0, otherInputVat: 0, equipmentInputVat: 0, inputRecords: 0, due: 0 };
  for (const r of rows) {
    if (r.entry === 'T') {
      t.inputRecords += 1;
      if (r.equipment) t.equipmentInputVat += r.vat;
      else t.otherInputVat += r.vat;
      continue;
    }
    t.salesRecords += 1;
    if (r.entry === 'Y') t.zeroSales += r.beforeVat;
    else {
      t.taxableSales += r.beforeVat;
      t.salesVat += r.vat;
    }
  }
  t.due = t.salesVat - t.otherInputVat - t.equipmentInputVat;
  return t;
}

export function pcn874Header(vatNumber: string, month: string, createdOn: string, t: Pcn874Totals): string {
  return renderLine([
    { value: 'O', width: 1 },
    { value: lastDigits(vatNumber, 9), width: 9 },
    { value: month.replace('-', ''), width: 6 },
    { value: '1', width: 1 },
    { value: padDate(createdOn), width: 8 },
    { value: signed(t.taxableSales, 11), width: 12 },
    { value: signed(t.salesVat, 9), width: 10 },
    { value: signed(0, 11), width: 12 },
    { value: signed(0, 9), width: 10 },
    { value: padNumeric(t.salesRecords, 9), width: 9 },
    { value: signed(t.zeroSales, 11), width: 12 },
    { value: signed(t.otherInputVat, 9), width: 10 },
    { value: signed(t.equipmentInputVat, 9), width: 10 },
    { value: padNumeric(t.inputRecords, 9), width: 9 },
    { value: signed(t.due, 11), width: 12 },
  ]);
}

export const pcn874Closing = (vatNumber: string): string =>
  renderLine([
    { value: 'X', width: 1 },
    { value: lastDigits(vatNumber, 9), width: 9 },
  ]);

interface SaleRow {
  id: number;
  type: string;
  series_id: string;
  number: number;
  date: string;
  currency: string;
  fx_rate: string | null;
  subtotal_minor: number;
  vat_amount_minor: number;
  total_ils_minor: number | null;
  total_minor: number;
  client_name: string | null;
  client_vat_number: string | null;
  client_company_id: string | null;
  client_foreign_resident: number | null;
  short_number: string | null;
}

/** Every מורשה bookkeeping document (305, 320, 330, 332), as `document_types.modes` names them. */
async function loadSales(db: D1Database, from: string, to: string, businessId: number): Promise<SaleRow[]> {
  return all<SaleRow>(
    db,
    `SELECT d.id, d.type, d.series_id, d.number, d.date, d.currency, d.fx_rate, d.subtotal_minor, d.vat_amount_minor,
            d.total_minor, d.total_ils_minor, COALESCE(c.name_en, c.name_he) AS client_name,
            c.vat_number AS client_vat_number, c.company_id AS client_company_id, c.foreign_resident AS client_foreign_resident,
            a.short_number AS short_number
     FROM documents d
     JOIN document_types dt ON dt.code = d.type
     LEFT JOIN clients c ON c.id = d.client_id
     LEFT JOIN ita_allocations a ON a.document_id = d.id AND a.status = 'approved'
     WHERE d.business_id = ? AND dt.modes = 'murshe' AND dt.bookkeeping = 1 AND d.status = 'final' AND d.number IS NOT NULL
       AND d.date BETWEEN ? AND ?
     ORDER BY d.series_id, d.number`,
    businessId,
    from,
    to,
  );
}

interface InputRow extends InputVatRow {
  id: number;
  document_number: string | null;
  document_date: string;
  allocation_number: string | null;
  fixed_asset: number;
  supplier_name: string | null;
  supplier_tax_id: string | null;
  supplier_country: string | null;
}

async function loadInputs(db: D1Database, from: string, to: string, businessId: number): Promise<InputRow[]> {
  return all<InputRow>(
    db,
    `SELECT e.id, e.document_number, e.document_date, e.allocation_number, ${INPUT_VAT_COLUMNS},
            s.name AS supplier_name, s.tax_id AS supplier_tax_id, s.country AS supplier_country
     FROM expenses e LEFT JOIN suppliers s ON s.id = e.supplier_id
     WHERE e.business_id = ? AND e.status = 'filed' AND e.document_date BETWEEN ? AND ?
     ORDER BY e.document_date, e.id`,
    businessId,
    from,
    to,
  );
}

/** A 9-digit VAT or company number from what is on file, or null. */
function taxNumber(...values: (string | null)[]): string | null {
  for (const v of values) {
    const digits = (v ?? '').replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 9 && !/^0+$/.test(digits)) return digits.padStart(9, '0');
  }
  return null;
}

/** Business 1 of an older Ledger keeps its VAT number in the Tax Authority settings. */
function itaVatNumber(env: Env): string | null {
  try {
    return itaIdentity(env as ItaEnv).vatNumber;
  } catch {
    return null;
  }
}

/** The VAT number of one business, 9 digits, or null when none is on file. */
export async function businessVatNumber(env: Env, businessId: number): Promise<string | null> {
  const biz = await first<{ tax_id: string | null }>(env.DB, 'SELECT tax_id FROM businesses WHERE id = ?', businessId);
  return taxNumber(biz?.tax_id ?? null, businessId === 1 ? itaVatNumber(env) : null);
}

export interface Pcn874Report extends ValidationReport {
  month: string;
  totals: Pcn874Totals;
  /** What the user must fix before filing. */
  errors: string[];
}

export interface Pcn874Result {
  text: string;
  report: Pcn874Report;
}

/** One business, one month ('YYYY-MM'). Refuses a business that charges no VAT, and a month before it did. */
export async function buildPcn874(env: Env, month: string, businessId = 1, options: { createdOn?: string } = {}): Promise<Pcn874Result> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('"month" must be YYYY-MM.');
  const db = env.DB;
  const vat = await vatFrom(db, businessId);
  if (!vat.charges) throw new ConflictError('not_vat_registered', 'An עוסק פטור files no PCN874. It is for a business that charges VAT.');
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
  if (vat.from && vat.from > last) throw new ConflictError('not_vat_registered', `The business charges VAT from ${vat.from}. PCN874 starts with that month.`);
  const from = vat.from && vat.from > `${month}-01` ? vat.from : `${month}-01`;

  const vatNumber = await businessVatNumber(env, businessId);
  if (!vatNumber) throw new ValidationError('The business VAT number is missing. Add it in Settings > Business.');

  const warnings: string[] = [];
  const errors: string[] = [];
  const rows: Pcn874Row[] = [];
  const [sales, inputs, customerVatAbove, manySeries] = await Promise.all([
    loadSales(db, from, last, businessId),
    loadInputs(db, from, last, businessId),
    thresholdOn(db, 'pcn874_customer_vat', last),
    all<{ doc_type: string }>(db, 'SELECT doc_type FROM series WHERE business_id = ? GROUP BY doc_type HAVING COUNT(*) > 1', businessId),
  ]);
  const several = new Set(manySeries.map((s) => s.doc_type));
  const badCheckDigit = (who: string, number: string) => {
    if (!isValidIsraeliId(number)) warnings.push(`${who}: VAT number ${number} fails the check digit.`);
  };

  // Sales.
  const cash = { count: 0, vatMinor: 0, beforeVatMinor: 0 };
  let totalIlsMinor = 0;
  let missingAllocation = 0;
  for (const d of sales) {
    const label = `${d.type}-${d.number}`;
    if (d.currency !== 'ILS' && !d.fx_rate) {
      errors.push(`${label} is in ${d.currency} and has no exchange rate. It is left out.`);
      continue;
    }
    const toIls = (minor: number) => (d.currency === 'ILS' ? minor : convert(minor, d.fx_rate!));
    const beforeVatMinor = toIls(d.subtotal_minor);
    const vatMinor = toIls(d.vat_amount_minor);
    totalIlsMinor += d.total_ils_minor ?? toIls(d.total_minor);
    const customer = taxNumber(d.client_vat_number, d.client_company_id);

    if (!d.short_number) {
      const needed = await needsAllocation(
        db,
        {
          type: d.type,
          date: d.date,
          subtotalMinor: d.subtotal_minor,
          vatAmountMinor: d.vat_amount_minor,
          currency: assertCurrency(d.currency),
          fxRate: d.fx_rate,
        },
        { foreignResident: d.client_foreign_resident === 1, vatNumber: d.client_vat_number, companyId: d.client_company_id },
      );
      if (needed) missingAllocation += 1;
    }

    if (vatMinor !== 0 && !customer) {
      cash.count += 1;
      cash.vatMinor += vatMinor;
      cash.beforeVatMinor += beforeVatMinor;
      if (customerVatAbove && Math.abs(beforeVatMinor) > customerVatAbove.amount_minor) {
        errors.push(`${label} (${d.client_name ?? 'no client'}) is above ${shekels(customerVatAbove.amount_minor)} ILS before VAT and the client has no VAT number. Add it in Clients.`);
      }
      continue;
    }
    if (vatMinor !== 0) badCheckDigit(`${label} (${d.client_name ?? 'no client'})`, customer!);
    rows.push({
      entry: vatMinor === 0 ? 'Y' : 'S',
      party: vatMinor === 0 ? EXPORT_PARTY : customer!,
      date: d.date,
      group: several.has(d.type) ? baseSeriesId(d.series_id).replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase().padStart(4, '0') : '0000',
      reference: d.number,
      vat: shekels(vatMinor),
      beforeVat: shekels(beforeVatMinor),
      allocation: d.short_number,
    });
  }
  if (cash.count > 0) {
    rows.push({ entry: 'L', party: '0', date: last, group: '0000', reference: cash.count, vat: shekels(cash.vatMinor), beforeVat: shekels(cash.beforeVatMinor), allocation: null });
  }

  // Inputs.
  for (const e of inputs) {
    const deducted = inputVatIlsMinor(e);
    if (deducted === 0) continue;
    const label = `Expense ${e.id} (${e.supplier_name ?? 'no supplier'}, ${e.document_date})`;
    const supplier = taxNumber(e.supplier_tax_id);
    if (!supplier && e.supplier_country && e.supplier_country !== 'IL') {
      warnings.push(`${label} is from a foreign supplier with no Israeli VAT number. It is not an input row.`);
      continue;
    }
    const reference = (e.document_number ?? '').replace(/\D/g, '');
    if (!supplier || !reference) {
      errors.push(`${label} has no ${!supplier ? 'supplier VAT number' : 'document number'}. It is left out. Fix it in Expenses.`);
      continue;
    }
    const gross = e.amount_ils_minor ?? (e.currency === 'ILS' ? e.amount_minor : null);
    const paidVat = e.currency === 'ILS' ? e.vat_amount_minor : e.fx_rate ? convert(e.vat_amount_minor, e.fx_rate) : null;
    if (gross === null || paidVat === null) {
      errors.push(`${label} is in ${e.currency} and has no exchange rate. It is left out.`);
      continue;
    }
    badCheckDigit(label, supplier);
    rows.push({
      entry: 'T',
      party: supplier,
      date: e.document_date,
      group: '0000',
      reference,
      vat: shekels(deducted),
      beforeVat: shekels(gross - paidVat),
      allocation: e.allocation_number,
      equipment: e.fixed_asset === 1,
    });
    const allocationAbove = await thresholdOn(db, 'allocation', e.document_date);
    if (allocationAbove && gross - paidVat > allocationAbove.amount_minor && !(e.allocation_number ?? '').replace(/\D/g, '')) {
      warnings.push(`${label} is above the allocation threshold and has no allocation number. The Tax Authority may refuse its VAT.`);
    }
  }

  if (missingAllocation > 0) {
    warnings.push(`${missingAllocation} row(s) qualify for an ITA allocation number (docs/israel-invoices-api.md section 1) but do not have one yet.`);
  }
  const pending = await pendingAllocationCount(db, from, last, businessId);
  if (pending > 0) {
    warnings.push(`${pending} tax-invoice-family document(s) dated in this period are still awaiting an ITA allocation decision (status awaiting_allocation, allocation_pending or allocation_refused) and are not included until they finalize (CLAUDE.md rule 3).`);
  }
  const waiting = await first<{ n: number }>(
    db,
    "SELECT COUNT(*) AS n FROM expenses WHERE business_id = ? AND status = 'new' AND document_date BETWEEN ? AND ?",
    businessId,
    from,
    last,
  );
  if (waiting && waiting.n > 0) warnings.push(`${waiting.n} expense(s) in this month are not filed yet. They are not in the file.`);

  const totals = pcn874Totals(rows);
  const lines = [pcn874Header(vatNumber, month, options.createdOn ?? todayIsrael(), totals), ...rows.map(pcn874Row), pcn874Closing(vatNumber)];
  const recordCounts: Record<string, number> = {};
  for (const r of rows) recordCounts[r.entry] = (recordCounts[r.entry] ?? 0) + 1;

  return {
    text: lines.map((l) => `${l}\r\n`).join(''),
    report: {
      month,
      from,
      to: last,
      recordCounts,
      totalRecords: rows.length,
      totalIlsMinor,
      totals,
      series: await seriesSummaryForPeriod(db, from, last, businessId),
      warnings,
      errors,
      layoutStatus: 'verified',
    },
  };
}
