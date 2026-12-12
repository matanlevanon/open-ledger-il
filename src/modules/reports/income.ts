import { all } from '../../core/db';
import type { IncomeSalary } from './salary-income';
import { clientDisplayName } from '../clients/display';
import { displayNumber } from '../documents/types';
import { externalIsIncomeSql, externalKindSql, externalSignSql } from '../import/external-kind';
import { INCOME_KINDS, INVOICE_RECEIPT_JOIN, beforeVat, chargesVat, countedSql } from './net-income';

/**
 * Income by document date (runs/R08-reports.md: "income by month, client, currency").
 * A document counts once it is `final`. Credit types (405, 330) already carry a negative
 * `total_minor`/`total_ils_minor` (R01 decision, docs/progress.md "R01: Decisions for later
 * runs"), so summing signed amounts nets a credit against the sale it reverses without any
 * special-casing here. R21 removed a sign flip that turned a real credit back into income.
 *
 * R72: a receipt that pays a tax invoice stays in the list with no income, see net-income.ts.
 */

export interface IncomeDetailRow {
  documentId: number;
  date: string;
  type: string;
  typeNameEn: string;
  typeNameHe: string;
  displayNumber: string | null;
  clientId: number | null;
  clientName: string | null;
  currency: string;
  amountMinor: number;
  amountIlsMinor: number | null;
  /** R72: what counts as income, VAT included, in the document's currency and in ILS. 0 for a receipt that pays a tax invoice. */
  incomeMinor: number;
  incomeIlsMinor: number | null;
  /** R72: the same before VAT. Equal for a business that charges no VAT. */
  beforeVatMinor: number;
  beforeVatIlsMinor: number | null;
  /** R72: the tax invoices this receipt paid, or the receipt this document credits paid. */
  paidInvoices?: string[];
  /** Set for a document uploaded from another system (R17 task 7), never for one Open Ledger IL issued. */
  externalSource?: string;
}

interface IncomeSqlRow {
  id: number;
  date: string;
  type: string;
  type_name_en: string;
  type_name_he: string | null;
  number: number | null;
  client_id: number | null;
  client_name_en: string | null;
  client_name_he: string | null;
  currency: string;
  amount_minor: number;
  amount_ils_minor: number | null;
  counted_minor: number;
  counted_ils_minor: number | null;
  counted_vat_minor: number;
  paid_invoices: string | null;
  /** R73: numbers of the imported tax invoices it pays, as JSON. */
  paid_imported: string;
}

interface ExternalIncomeSqlRow {
  id: number;
  issue_date: string;
  source: string;
  original_number: string;
  client_id: number | null;
  client_name_text: string;
  currency: string;
  total_minor: number;
  vat_minor: number;
  total_ils_minor: number | null;
}

/**
 * R17 task 7: uploaded documents count as income for their issue date, labeled by source.
 * Only receipts, invoices and credits. A quote, payment request or pro forma is paid by a receipt.
 */
async function externalIncomeDetail(db: D1Database, from: string, to: string, businessId: number, vat: boolean): Promise<IncomeDetailRow[]> {
  const rows = await all<ExternalIncomeSqlRow>(
    db,
    `SELECT id, issue_date, source, original_number, client_id, client_name_text, currency,
       ${externalSignSql('doc_type')} * total_minor AS total_minor, ${externalSignSql('doc_type')} * vat_amount_minor AS vat_minor,
       ${externalSignSql('doc_type')} * COALESCE(total_ils_minor, CASE WHEN currency = 'ILS' THEN total_minor END) AS total_ils_minor
     FROM external_documents WHERE business_id = ? AND issue_date BETWEEN ? AND ? AND ${externalIsIncomeSql('doc_type')}
     ORDER BY issue_date, id`,
    businessId,
    from,
    to,
  );
  return rows.map((r) => ({
    documentId: r.id,
    date: r.issue_date,
    type: r.source,
    typeNameEn: `Issued in ${r.source}`,
    typeNameHe: `הופק ב-${r.source}`,
    displayNumber: r.original_number,
    clientId: r.client_id,
    clientName: r.client_name_text,
    currency: r.currency,
    amountMinor: r.total_minor,
    amountIlsMinor: r.total_ils_minor,
    ...counted(vat, r.total_minor, r.total_ils_minor, r.vat_minor),
    externalSource: r.source,
  }));
}

/** The income amounts of a row, from what counts of its total, its ILS total and its VAT. */
function counted(vat: boolean, minor: number, ils: number | null, vatMinor: number): Pick<IncomeDetailRow, 'incomeMinor' | 'incomeIlsMinor' | 'beforeVatMinor' | 'beforeVatIlsMinor'> {
  return {
    incomeMinor: minor,
    incomeIlsMinor: ils,
    beforeVatMinor: vat ? minor - vatMinor : minor,
    beforeVatIlsMinor: vat && ils !== null ? beforeVat(ils, minor, vatMinor) : ils,
  };
}

/** The tax invoices a receipt pays, the Ledger's own first, then imported ones. */
function paidInvoices(r: IncomeSqlRow): Pick<IncomeDetailRow, 'paidInvoices'> {
  const own = (r.paid_invoices?.split(',') ?? []).map((s) => displayNumber(s.slice(0, s.indexOf(':')), Number(s.slice(s.indexOf(':') + 1))) ?? s);
  const all = [...own, ...(JSON.parse(r.paid_imported) as string[])];
  return all.length > 0 ? { paidInvoices: all } : {};
}

export async function incomeDetail(db: D1Database, from: string, to: string, businessId: number): Promise<IncomeDetailRow[]> {
  const vat = await chargesVat(db, businessId);
  const [rows, externalRows] = await Promise.all([
    all<IncomeSqlRow>(
      db,
      `SELECT d.id, d.date, d.type, dt.name_en AS type_name_en, dt.name_he AS type_name_he, d.number, d.client_id, c.name_en AS client_name_en, c.name_he AS client_name_he,
       d.currency,
       d.total_minor AS amount_minor,
       COALESCE(d.total_ils_minor, CASE WHEN d.currency = 'ILS' THEN d.total_minor ELSE NULL END) AS amount_ils_minor,
       ${countedSql('d.total_minor')} AS counted_minor,
       ${countedSql("COALESCE(d.total_ils_minor, CASE WHEN d.currency = 'ILS' THEN d.total_minor END)")} AS counted_ils_minor,
       ${countedSql('d.vat_amount_minor')} AS counted_vat_minor,
       (SELECT group_concat(s.type || ':' || s.number) FROM document_links l JOIN documents s ON s.id = l.source_id JOIN document_types st ON st.code = s.type
         WHERE l.target_id = inv.id AND l.kind = 'payment' AND st.kind = 'invoice' AND s.status = 'final') AS paid_invoices,
       (SELECT json_group_array(x.original_number) FROM external_document_receipts xr JOIN external_documents x ON x.id = xr.external_id
         WHERE xr.document_id = inv.id AND ${externalKindSql('x.doc_type')} = 'invoice') AS paid_imported
     FROM documents d
     JOIN document_types dt ON dt.code = d.type
     ${INVOICE_RECEIPT_JOIN}
     LEFT JOIN clients c ON c.id = d.client_id
     WHERE d.business_id = ? AND d.status = 'final' AND dt.kind IN (${INCOME_KINDS}) AND d.date BETWEEN ? AND ?
     ORDER BY d.date, d.id`,
      businessId,
      from,
      to,
    ),
    externalIncomeDetail(db, from, to, businessId, vat),
  ]);
  const detail = rows.map((r) => ({
    documentId: r.id,
    date: r.date,
    type: r.type,
    typeNameEn: r.type_name_en,
    typeNameHe: r.type_name_he ?? r.type_name_en,
    displayNumber: displayNumber(r.type, r.number),
    clientId: r.client_id,
    clientName: r.client_id === null ? null : clientDisplayName({ name_en: r.client_name_en, name_he: r.client_name_he }, 'en'),
    currency: r.currency,
    amountMinor: r.amount_minor,
    amountIlsMinor: r.amount_ils_minor,
    ...counted(vat, r.counted_minor, r.counted_ils_minor, r.counted_vat_minor),
    ...paidInvoices(r),
  }));
  return [...detail, ...externalRows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.documentId - b.documentId));
}

export interface MonthTotal {
  month: string;
  totalIlsMinor: number;
}
export interface ClientTotal {
  clientId: number | null;
  clientName: string | null;
  totalIlsMinor: number;
}
export interface CurrencyTotal {
  currency: string;
  totalMinor: number;
  totalIlsMinor: number;
}

export interface IncomeReport {
  from: string;
  to: string;
  rows: IncomeDetailRow[];
  byMonth: MonthTotal[];
  byClient: ClientTotal[];
  byCurrency: CurrencyTotal[];
  /** VAT included. */
  totalIlsMinor: number;
  /** R72: the same as the income of the annual summary. */
  totalBeforeVatIlsMinor: number;
  /** R72: the business takes the VAT off its income, so the report shows both amounts. */
  vatRegistered: boolean;
  /** R79: money received in the period, the total of Income by payment method, to name the gap. */
  receivedIlsMinor?: number;
  /** R76: payslips, only when the user ticks Include payslips. Never added to the totals above. */
  salary?: IncomeSalary;
}

function sortedValues<K, V>(map: Map<K, V>, key: (v: V) => string | number): V[] {
  return [...map.values()].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

export function summarizeIncome(rows: IncomeDetailRow[]): Omit<IncomeReport, 'from' | 'to' | 'rows' | 'vatRegistered'> {
  const byMonth = new Map<string, MonthTotal>();
  const byClient = new Map<string, ClientTotal>();
  const byCurrency = new Map<string, CurrencyTotal>();
  let totalIlsMinor = 0;
  let totalBeforeVatIlsMinor = 0;

  for (const r of rows) {
    const month = r.date.slice(0, 7);
    const ils = r.incomeIlsMinor ?? 0;
    totalIlsMinor += ils;
    totalBeforeVatIlsMinor += r.beforeVatIlsMinor ?? 0;

    const m = byMonth.get(month) ?? { month, totalIlsMinor: 0 };
    m.totalIlsMinor += ils;
    byMonth.set(month, m);

    const clientKey = String(r.clientId ?? 'none');
    const cl = byClient.get(clientKey) ?? { clientId: r.clientId, clientName: r.clientName, totalIlsMinor: 0 };
    cl.totalIlsMinor += ils;
    byClient.set(clientKey, cl);

    const cur = byCurrency.get(r.currency) ?? { currency: r.currency, totalMinor: 0, totalIlsMinor: 0 };
    cur.totalMinor += r.incomeMinor;
    cur.totalIlsMinor += ils;
    byCurrency.set(r.currency, cur);
  }

  return {
    byMonth: sortedValues(byMonth, (v) => v.month),
    byClient: sortedValues(byClient, (v) => v.clientName ?? ''),
    byCurrency: sortedValues(byCurrency, (v) => v.currency),
    totalIlsMinor,
    totalBeforeVatIlsMinor,
  };
}

export async function incomeReport(db: D1Database, from: string, to: string, businessId: number): Promise<IncomeReport> {
  const rows = await incomeDetail(db, from, to, businessId);
  return { from, to, rows, ...summarizeIncome(rows), vatRegistered: await chargesVat(db, businessId) };
}
