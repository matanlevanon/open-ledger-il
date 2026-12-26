import { all } from '../../core/db';
import type { PaymentMethodSalary } from './salary-income';
import { NotFoundError, ValidationError } from '../../core/errors';
import { displayNumber } from '../documents/types';
import { externalIsCashSql, externalKind, externalKindSql, externalSignSql } from '../import/external-kind';
import {
  AGING_BUCKETS,
  type AgingBucket,
  EXPENSE_ROWS_SQL,
  expenseParams,
  type OpenItem,
  PAYMENT_REQUEST_TYPES,
  type ShareRow,
  cashFlowByMonth,
  expensesByCategory,
  incomeByClient,
  incomeByService,
  monthsBetween,
  openItems,
} from './aggregates';
import { bankVsBooks } from '../financy/activity';
import { getVatReporting } from '../legal-mode/business-type';
import { periodOn } from '../vat-report/periods';
import { expenseDetail } from './expenses';
import { incomeDetail, incomeReport } from './income';
import { assetAccumulated, assetDepreciation, assetRecognizedCost, depreciationByMonth, fixedAssets, mobileAdjustments } from './recognition';
import { chargesVat, netIncomeByMonth } from './net-income';
import { ENTRY_SQL, type EntryRow, hoursAmount, hoursMilli, roundMinutes, rounding } from '../time/service';
import { toCsv } from './csv';
import { decimalMinor, numberMinor } from './format';
import { type XlsxSheet, buildXlsx } from './xlsx';

/**
 * R21 report catalog. Every report here answers the same shape (columns, rows, totals), so one
 * route serves JSON, CSV and XLSX for all of them, and one web view renders them. Every row
 * carries a link to what it sums: a document, an expense, or a narrower report.
 *
 * The income, expenses, profit and loss, client statement, ceiling and monthly pack reports keep
 * their own routes from R08 and R16.
 */

export type ColumnKind = 'text' | 'date' | 'month' | 'int' | 'quantity' | 'ils' | 'money' | 'moneyList';

export interface ReportColumn {
  key: string;
  header: string;
  kind: ColumnKind;
  /** Summed into the totals row. Only for int, quantity and ils columns. */
  total?: boolean;
}

/** A money cell in its own currency. */
export interface MoneyValue {
  minor: number;
  currency: string;
}

export type Cell = string | number | null | MoneyValue | Record<string, number>;

export type ReportLink =
  | { kind: 'document'; id: number }
  | { kind: 'expense'; id: number }
  | { kind: 'client'; id: number }
  | { kind: 'report'; report: string; params: Record<string, string> };

export interface ReportRow {
  key: string;
  cells: Record<string, Cell>;
  link?: ReportLink;
  imported?: boolean;
  /** R79: a cancelled or draft document. Shown greyed, counted nowhere. */
  muted?: boolean;
}

/** R79: one line of a summary block, for a report with no single total. */
export interface SummaryLine {
  key: string;
  label: string;
  count: number;
  ilsMinor: number;
}

/** R79: a value the report can be filtered by, with its names. */
export interface FilterOption {
  value: string;
  en: string;
  he: string;
}

export interface ReportResult {
  report: string;
  title: string;
  from: string;
  to: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals: Record<string, number>;
  /** R72: for a business that charges VAT, whether the income here has the VAT in it. */
  incomeVat?: 'included' | 'before';
  /** R76: Income by payment method with Include payslips ticked. Never part of rows or totals. */
  salary?: PaymentMethodSalary;
  /** R79: Income by payment method carries the Income report total, so the page can name the gap. */
  documentIncomeIlsMinor?: number;
  /** R79: All documents has no single total. Its summary block, one line per meaning. */
  summary?: SummaryLine[];
  /** R79: the document types All documents can be narrowed to. */
  typeOptions?: FilterOption[];
  /** R79: the ways the rows can be grouped. Each key is a hidden cell on every row. The first is the default. */
  groups?: { key: string; label: string }[];
  /** R79: the figure under the title. It equals the Total row of `column`. */
  headline?: Headline;
  /** R79: with a filter on, the number of rows without it, for "Filtered: N of M rows". */
  allRowCount?: number;
}

/**
 * R79: the figure under a report's title, with a label that says what it is. `column` is the
 * ILS or hours column whose Total row it equals. `byCurrency` names a money column whose amounts show
 * beside it, one per currency, never added together.
 */
export interface Headline {
  label: string;
  column: string;
  byCurrency?: string;
}

/** The income reports, and the amount each one shows. */
const INCOME_VAT: Record<string, 'included' | 'before'> = { 'income-by-client': 'included', 'sales-by-service': 'before', 'annual-summary': 'before' };

export interface ReportParams {
  from: string;
  to: string;
  today: string;
  filters: Record<string, string>;
  /** R24: every report runs for one business. No report mixes two tax IDs. */
  businessId: number;
  /** R80: leave quotes out, for a person who may not see them. */
  hideQuotes?: boolean;
  /** R84: name the people in Hours by client. Owners only. */
  showPeople?: boolean;
}

interface ReportDef {
  title: string;
  columns: ReportColumn[];
  rows: (db: D1Database, p: ReportParams) => Promise<ReportRow[]>;
  /** R79: a summary block in place of one total. */
  summary?: (rows: ReportRow[]) => SummaryLine[];
  /** R79: the types the report can be filtered by. */
  typeOptions?: (db: D1Database) => Promise<FilterOption[]>;
  groups?: { key: string; label: string }[];
  headline?: Headline;
}

/**
 * R79: All documents sums by what a document means, never every row together. A pro forma and
 * the receipt that pays it would count twice. Quotes count nowhere. Cancelled and draft
 * documents count nowhere. Each row carries its kind in the hidden cell `kind`, and a credit
 * receipt or an imported credit its refund (negative ILS) in `refund`.
 */
export const DOCUMENT_SUMMARY: { key: string; label: string; kinds: string[] }[] = [
  { key: 'requested', label: 'Requested: pro formas, transaction invoices and payment requests', kinds: ['demand'] },
  { key: 'invoiced', label: 'Invoiced: tax invoices and invoice/receipts', kinds: ['invoice', 'invoice_receipt'] },
  { key: 'received', label: 'Received: receipts and invoice/receipts, minus refunds', kinds: ['receipt', 'invoice_receipt'] },
  { key: 'credited', label: 'Credited: credit receipts and credit invoices', kinds: ['credit', 'credit_invoice'] },
];

/** R79: Bank vs books has no single total. Its summary adds each line over the months. */
export const BANK_SUMMARY: { key: string; label: string; match: (line: string) => boolean }[] = [
  { key: 'bankOut', label: 'Bank money out', match: (l) => l.startsWith('Bank money out') },
  { key: 'expenses', label: 'Money out recorded as expenses', match: (l) => l === 'Money out recorded as expenses' },
  { key: 'bankIn', label: 'Bank money in', match: (l) => l === 'Bank money in' },
  { key: 'receipts', label: 'Money in recorded as receipts', match: (l) => l === 'Money in recorded as receipts' },
  { key: 'gapOut', label: 'Card and bank charges with no expense', match: (l) => l === 'Card and bank charges with no expense' },
  { key: 'gapIn', label: 'Deposits with no receipt', match: (l) => l === 'Deposits with no receipt' },
];

export function bankSummary(rows: ReportRow[]): SummaryLine[] {
  return BANK_SUMMARY.map((b) => {
    const mine = rows.filter((r) => b.match(String(r.cells.line ?? '')));
    return { key: b.key, label: b.label, count: mine.reduce((s, r) => s + ((r.cells.count as number) ?? 0), 0), ilsMinor: mine.reduce((s, r) => s + ((r.cells.ils as number) ?? 0), 0) };
  });
}

/**
 * R79: the figure under each report's title, and what it is. It always equals the Total row of
 * its column. All documents and Bank vs books have a summary block instead. The Annual summary
 * is a list of lines per year, each its own figure.
 */
const HEADLINES: Record<string, Headline> = {
  debtors: { label: 'Open, not yet paid', column: 'openIls' },
  'income-by-client': { label: 'Business income, documents dated in the period', column: 'ils' },
  'sales-by-service': { label: 'Sales before VAT, documents dated in the period', column: 'ils' },
  'income-by-payment-method': { label: 'Money received in the period', column: 'ils' },
  'income-vs-received': { label: 'Income less money received', column: 'difference' },
  'credits-issued': { label: 'Credits issued in the period', column: 'ils' },
  'purchases-by-supplier': { label: 'Expenses dated in the period', column: 'ils' },
  'expenses-by-category': { label: 'Expenses dated in the period', column: 'ils' },
  'fixed-vs-one-off': { label: 'Expenses dated in the period', column: 'ils' },
  'expense-items': { label: 'Expenses dated in the period', column: 'ils' },
  'cash-flow': { label: 'Net change in the period', column: 'net' },
  'recognition-by-category': { label: 'Recognized for income tax in the period', column: 'recognized' },
  'fixed-assets': { label: 'Depreciation for the period', column: 'depreciation' },
  'input-vat': { label: 'VAT deductible in the period', column: 'vatDeductible' },
  'hours-by-client': { label: 'Hours logged in the period', column: 'hours' },
};

export function documentSummary(rows: ReportRow[]): SummaryLine[] {
  const lines = DOCUMENT_SUMMARY.map((l) => ({ key: l.key, label: l.label, count: 0, ilsMinor: 0 }));
  const received = lines.find((l) => l.key === 'received')!;
  for (const r of rows) {
    if (r.muted) continue;
    const kind = String(r.cells.kind ?? '');
    const ils = typeof r.cells.ils === 'number' ? r.cells.ils : 0;
    DOCUMENT_SUMMARY.forEach((l, i) => {
      if (!l.kinds.includes(kind)) return;
      lines[i]!.count += 1;
      lines[i]!.ilsMinor += ils;
    });
    if (typeof r.cells.refund === 'number') received.ilsMinor += r.cells.refund;
  }
  return lines;
}

const METHOD_NAMES: Record<string, string> = {
  bank_transfer: 'Bank transfer',
  card: 'Card',
  cheque: 'Cheque',
  cash: 'Cash',
  other: 'Other',
};

const ILS_SQL = (amount: string, currency: string, ils: string) => `COALESCE(${ils}, CASE WHEN ${currency} = 'ILS' THEN ${amount} END)`;

const clientName = (en: string | null, he: string | null, text?: string | null) => (en ?? '').trim() || (he ?? '').trim() || (text ?? '');

function idFilter(value: string | undefined, label: string): number | 'none' | undefined {
  if (value === undefined || value === '') return undefined;
  if (value === 'none') return 'none';
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new ValidationError(`${label} must be a positive integer or "none".`);
  return n;
}

function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

function report(name: string, params: Record<string, string>): ReportLink {
  return { kind: 'report', report: name, params };
}

// ---------------------------------------------------------------------------
// Open items (debtors, open pro formas and requests, aging)
// ---------------------------------------------------------------------------

const OPEN_ITEM_COLUMNS: ReportColumn[] = [
  { key: 'document', header: 'Document', kind: 'text' },
  { key: 'client', header: 'Client', kind: 'text' },
  { key: 'date', header: 'Date', kind: 'date' },
  { key: 'due', header: 'Due', kind: 'date' },
  { key: 'daysLate', header: 'Days late', kind: 'int' },
  { key: 'bucket', header: 'How late', kind: 'text' },
  { key: 'open', header: 'Open, original currency', kind: 'money' },
  { key: 'openIls', header: 'Open ILS', kind: 'ils', total: true },
];

/**
 * R79 Open documents: the three kinds of open document, by the name the filter and the group
 * header use. A transaction invoice (300, 332) is a pro forma by law.
 */
export const OPEN_TYPE_GROUPS = [
  { value: 'proforma', en: 'Pro formas and transaction invoices', he: 'פרופורמות וחשבונות עסקה' },
  { value: 'payment-request', en: 'Payment requests', he: 'דרישות תשלום' },
  { value: 'invoice', en: 'Tax invoices', he: 'חשבוניות מס' },
];
const openTypeGroup = (type: string) => (PAYMENT_REQUEST_TYPES.includes(type) ? 'payment-request' : type === '305' ? 'invoice' : 'proforma');

/** R79: the old report ids, now Open documents filtered or grouped the same way. */
export const OPEN_DOCUMENT_ALIASES: Record<string, Record<string, string>> = {
  'open-proformas': { type: 'proforma' },
  'open-payment-requests': { type: 'payment-request' },
  'aged-receivables': { group: 'bucket' },
};

function openItemRows(items: OpenItem[], p: ReportParams): ReportRow[] {
  const clientId = idFilter(p.filters.clientId, 'clientId');
  const bucket = p.filters.bucket as AgingBucket | undefined;
  if (bucket && !AGING_BUCKETS.includes(bucket)) throw new ValidationError(`bucket must be one of ${AGING_BUCKETS.join(', ')}.`);
  const groups = p.filters.type ? p.filters.type.split(',').filter(Boolean) : null;
  if (groups && !groups.every((g) => OPEN_TYPE_GROUPS.some((o) => o.value === g))) throw new ValidationError('type must be proforma, payment-request or invoice.');
  const lateOnly = p.filters.late === '1' || p.filters.late === 'true';
  return items
    .filter((i) => !groups || groups.includes(openTypeGroup(i.type)))
    .filter((i) => clientId === undefined || (clientId === 'none' ? i.clientId === null : i.clientId === clientId))
    .filter((i) => !bucket || i.bucket === bucket)
    .filter((i) => !lateOnly || i.daysOverdue > 0)
    .map((i) => ({
      key: i.imported ? `x${i.documentId}` : String(i.documentId),
      cells: {
        document: `${i.typeNameEn}${i.displayNumber ? ` ${i.displayNumber}` : ''}`,
        // R79: the Hebrew screen shows the Hebrew name. Exports keep the English one.
        documentHe: `${i.typeNameHe}${i.displayNumber ? ` ${i.displayNumber}` : ''}`,
        client: i.clientNameEn,
        date: i.date,
        due: i.dueDate,
        daysLate: Math.max(0, i.daysOverdue),
        bucket: i.bucket,
        open: { minor: i.remainingMinor, currency: i.currency },
        openIls: i.ilsMinor,
        // Hidden cells: the group keys. The screen groups by them, the exports leave them out.
        typeGroup: openTypeGroup(i.type),
        clientKey: i.clientId !== null ? `client:${i.clientId}` : `name:${i.clientNameEn}`,
      },
      // An imported document has no page of its own. Its client page lists it with the PDF.
      link: i.imported ? (i.clientId !== null ? { kind: 'client' as const, id: i.clientId } : undefined) : { kind: 'document' as const, id: i.documentId },
      imported: i.imported || undefined,
    }));
}

// ---------------------------------------------------------------------------
// Breakdown helpers
// ---------------------------------------------------------------------------

function shareRows(rows: ShareRow[], link: (r: ShareRow) => ReportLink | undefined, extra: (r: ShareRow) => Record<string, Cell> = () => ({})): ReportRow[] {
  return rows.map((r) => ({
    key: r.key,
    cells: { name: r.nameEn, count: r.count, original: r.byCurrency, ils: r.ilsMinor, ...extra(r) },
    link: link(r),
    imported: r.imported || undefined,
  }));
}

/** R70: what counts for income tax, per year and category. */
async function expensesByYear(db: D1Database, p: ReportParams) {
  const out = new Map<string, { year: string; category_id: number | null; category_name: string | null; ils: number }>();
  for (const e of await expenseDetail(db, p.from, p.to, p.businessId)) {
    const year = (e.date ?? '').slice(0, 4);
    const key = `${year}:${e.categoryId ?? 'none'}`;
    const row = out.get(key) ?? { year, category_id: e.categoryId, category_name: e.categoryName, ils: 0 };
    row.ils += e.recognizedIlsMinor;
    out.set(key, row);
  }
  return [...out.values()].sort((a, b) => a.year.localeCompare(b.year) || (a.category_name ?? '').localeCompare(b.category_name ?? ''));
}


/** Money received in a period, by payment method and currency: payments on final documents by their date, and imported receipts and credits by their issue date. */
async function receivedByMethod(db: D1Database, businessId: number, from: string, to: string) {
  return all<{ key: string; name: string | null; method: string; currency: string; n: number; amount: number; ils: number | null }>(
    db,
    `SELECT CASE WHEN p.method_id IS NOT NULL THEN 'pm:' || p.method_id ELSE 'm:' || p.method END AS key,
       pm.display_name AS name, p.method, p.currency, COUNT(*) AS n, SUM(p.amount_minor) AS amount,
       SUM(${ILS_SQL('p.amount_minor', 'p.currency', 'p.amount_ils_minor')}) AS ils
     FROM payments p JOIN documents d ON d.id = p.document_id LEFT JOIN payment_methods pm ON pm.id = p.method_id
     WHERE d.business_id = ? AND d.status = 'final' AND p.paid_on BETWEEN ? AND ?
     GROUP BY key, p.currency
     UNION ALL
     SELECT 'imported', NULL, 'imported', x.currency, COUNT(*), SUM(${externalSignSql('x.doc_type')} * x.total_minor),
       SUM(${externalSignSql('x.doc_type')} * ${ILS_SQL('x.total_minor', 'x.currency', 'x.total_ils_minor')})
     FROM external_documents x WHERE x.business_id = ? AND ${externalIsCashSql('x.doc_type')} AND x.issue_date BETWEEN ? AND ?
     GROUP BY x.currency`,
    businessId,
    from,
    to,
    businessId,
    from,
    to,
  );
}

/** R79: the total of Income by payment method, for the line that names the gap with the Income report. */
export async function moneyReceivedIls(db: D1Database, businessId: number, from: string, to: string): Promise<number> {
  return (await receivedByMethod(db, businessId, from, to)).reduce((s, r) => s + (r.ils ?? 0), 0);
}

/**
 * R79: what lies between the Income report and Income by payment method, one row per document.
 * Income counts a document by its date, money received counts a payment by its date, so a row
 * shows where the two differ: an unpaid tax invoice, a receipt that pays one, a payment in another
 * period, or a payment at another rate.
 */
async function incomeVsReceivedRows(db: D1Database, p: ReportParams): Promise<ReportRow[]> {
  const [income, payments, importedCash] = await Promise.all([
    incomeDetail(db, p.from, p.to, p.businessId),
    all<{ id: number; date: string; type_name: string; type: string; number: number | null; name_en: string | null; name_he: string | null; ils: number | null }>(
      db,
      `SELECT d.id, d.date, dt.name_en AS type_name, d.type, d.number, c.name_en, c.name_he, SUM(${ILS_SQL('p.amount_minor', 'p.currency', 'p.amount_ils_minor')}) AS ils
       FROM payments p JOIN documents d ON d.id = p.document_id JOIN document_types dt ON dt.code = d.type LEFT JOIN clients c ON c.id = d.client_id
       WHERE d.business_id = ? AND d.status = 'final' AND p.paid_on BETWEEN ? AND ? GROUP BY d.id`,
      p.businessId,
      p.from,
      p.to,
    ),
    all<{ id: number; ils: number | null }>(
      db,
      `SELECT x.id, ${externalSignSql('x.doc_type')} * ${ILS_SQL('x.total_minor', 'x.currency', 'x.total_ils_minor')} AS ils
       FROM external_documents x WHERE x.business_id = ? AND ${externalIsCashSql('x.doc_type')} AND x.issue_date BETWEEN ? AND ?`,
      p.businessId,
      p.from,
      p.to,
    ),
  ]);
  const rows = new Map<string, { date: string; document: string; client: string; income: number; received: number; link?: ReportLink; imported?: boolean }>();
  for (const r of income) {
    const key = r.externalSource ? `ext:${r.documentId}` : `doc:${r.documentId}`;
    rows.set(key, {
      date: r.date,
      document: r.externalSource ? `${r.typeNameEn} ${r.displayNumber ?? ''}`.trim() : `${r.typeNameEn} ${r.displayNumber ?? ''}`.trim(),
      client: r.clientName ?? '',
      income: r.incomeIlsMinor ?? 0,
      received: 0,
      link: r.externalSource ? (r.clientId !== null ? { kind: 'client', id: r.clientId } : undefined) : { kind: 'document', id: r.documentId },
      imported: r.externalSource ? true : undefined,
    });
  }
  for (const x of importedCash) {
    const row = rows.get(`ext:${x.id}`);
    if (row) row.received += x.ils ?? 0;
  }
  for (const d of payments) {
    const key = `doc:${d.id}`;
    const row = rows.get(key) ?? {
      date: d.date,
      document: `${d.type_name} ${displayNumber(d.type, d.number) ?? ''}`.trim(),
      client: clientName(d.name_en, d.name_he),
      income: 0,
      received: 0,
      link: { kind: 'document' as const, id: d.id },
    };
    row.received += d.ils ?? 0;
    rows.set(key, row);
  }
  return [...rows.entries()]
    .filter(([, r]) => r.income !== r.received)
    .sort(([, a], [, b]) => a.date.localeCompare(b.date))
    .map(([key, r]) => ({
      key,
      cells: { date: r.date, document: r.document, client: r.client, income: r.income, received: r.received, difference: r.income - r.received },
      link: r.link,
      imported: r.imported,
    }));
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export const REPORTS: Record<string, ReportDef> = {
  // Clients -----------------------------------------------------------------
  debtors: {
    title: 'Debtors and balances',
    columns: [
      { key: 'client', header: 'Client', kind: 'text' },
      { key: 'count', header: 'Open documents', kind: 'int', total: true },
      { key: 'open', header: 'Open balance', kind: 'moneyList' },
      { key: 'openIls', header: 'Open ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const items = await openItems(db, p.today, p.businessId);
      const byClient = new Map<string, { name: string; count: number; open: Record<string, number>; openIls: number }>();
      for (const i of items) {
        const key = String(i.clientId ?? 'none');
        const acc = byClient.get(key) ?? { name: i.clientNameEn || 'No client', count: 0, open: {}, openIls: 0 };
        acc.count += 1;
        acc.open[i.currency] = (acc.open[i.currency] ?? 0) + i.remainingMinor;
        acc.openIls += i.ilsMinor ?? 0;
        byClient.set(key, acc);
      }
      return [...byClient.entries()]
        .sort(([, a], [, b]) => b.openIls - a.openIls)
        .map(([key, a]) => ({
          key,
          cells: { client: a.name, count: a.count, open: a.open, openIls: a.openIls },
          link: report('open-documents', { clientId: key, group: 'clientKey' }),
        }));
    },
  },

  'income-by-client': {
    title: 'Income by client',
    columns: [
      { key: 'name', header: 'Client', kind: 'text' },
      { key: 'count', header: 'Documents', kind: 'int', total: true },
      { key: 'original', header: 'Income, original currency', kind: 'moneyList' },
      { key: 'ils', header: 'Income ILS', kind: 'ils', total: true },
      { key: 'unpaidIls', header: 'Still open ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      // R79: income is the Income report's, by client. What is still open of the documents dated in
      // the period stands beside it and is never added to it: an unpaid tax invoice is income
      // already, and a pro forma or payment request is not income at all.
      const [paid, items] = await Promise.all([incomeByClient(db, p.businessId, p.from, p.to), openItems(db, p.today, p.businessId)]);
      const unpaid = new Map<string, { name: string; ils: number }>();
      for (const i of items) {
        if (i.date < p.from || i.date > p.to) continue;
        const key = i.clientId !== null ? `client:${i.clientId}` : `name:${i.clientNameEn}`;
        const u = unpaid.get(key) ?? { name: i.clientNameEn || 'No client', ils: 0 };
        u.ils += i.ilsMinor ?? 0;
        unpaid.set(key, u);
      }
      const rows = paid.rows.map((r) => ({ ...r }));
      for (const [key, u] of unpaid) {
        if (!rows.some((r) => r.key === key)) rows.push({ key, nameEn: u.name, nameHe: u.name, ilsMinor: 0, byCurrency: {}, count: 0 });
      }
      const link = (r: ShareRow): ReportLink =>
        r.key.startsWith('client:') ? report('all-documents', { clientId: r.key.slice(7), from: p.from, to: p.to }) : report('all-documents', { clientName: r.key.slice(5), from: p.from, to: p.to });
      return shareRows(rows, link, (r) => ({ unpaidIls: unpaid.get(r.key)?.ils ?? 0 })).sort((a, b) => (b.cells.ils as number) - (a.cells.ils as number));
    },
  },

  // Income ------------------------------------------------------------------
  'all-documents': {
    title: 'All documents',
    columns: [
      { key: 'date', header: 'Date', kind: 'date' },
      { key: 'type', header: 'Type', kind: 'text' },
      { key: 'number', header: 'Number', kind: 'text' },
      { key: 'client', header: 'Client', kind: 'text' },
      { key: 'status', header: 'Status', kind: 'text' },
      { key: 'amount', header: 'Amount, document currency', kind: 'money' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils' },
    ],
    summary: documentSummary,
    async typeOptions(db) {
      const types = await all<{ code: string; name_en: string; name_he: string }>(db, 'SELECT code, name_en, name_he FROM document_types WHERE enabled = 1 ORDER BY sort_order, code');
      return [...types.map((t) => ({ value: t.code, en: t.name_en, he: t.name_he })), { value: 'imported', en: 'Imported documents', he: 'מסמכים מיובאים' }];
    },
    async rows(db, p) {
      const f = p.filters;
      const types = f.type ? f.type.split(',').filter(Boolean) : null;
      const status = f.status ?? 'issued';
      const statuses = status === 'all' ? ['draft', 'final', 'cancelled'] : status === 'issued' ? ['final', 'cancelled'] : [status];
      if (!statuses.every((s) => ['draft', 'final', 'cancelled'].includes(s))) throw new ValidationError('status must be issued, final, cancelled, draft or all.');
      const clientId = idFilter(f.clientId, 'clientId');
      const where = ['d.business_id = ?', `d.status IN (${statuses.map(() => '?').join(',')})`, 'd.date BETWEEN ? AND ?'];
      const args: (string | number)[] = [p.businessId, ...statuses, p.from, p.to];
      const docTypes = types?.filter((t) => t !== 'imported');
      if (p.hideQuotes) where.push("d.type <> 'QT'");
      if (docTypes) {
        where.push(docTypes.length ? `d.type IN (${docTypes.map(() => '?').join(',')})` : '0');
        args.push(...docTypes);
      }
      if (clientId === 'none') where.push('d.client_id IS NULL');
      else if (clientId !== undefined) {
        where.push('d.client_id = ?');
        args.push(clientId);
      }
      if (f.clientName) where.push('0');
      if (f.service) {
        const [kind, value] = [f.service.slice(0, f.service.indexOf(':')), f.service.slice(f.service.indexOf(':') + 1)];
        if (kind === 'item') where.push('EXISTS (SELECT 1 FROM document_lines l WHERE l.document_id = d.id AND l.item_id = ?)');
        else if (kind === 'line') where.push('EXISTS (SELECT 1 FROM document_lines l WHERE l.document_id = d.id AND l.item_id IS NULL AND l.description_en = ?)');
        else throw new ValidationError('service must be item:<id> or line:<description>.');
        args.push(kind === 'item' ? Number(value) : value);
      }
      if (f.method) {
        if (f.method.startsWith('pm:')) where.push('EXISTS (SELECT 1 FROM payments p WHERE p.document_id = d.id AND p.method_id = ?)');
        else if (f.method.startsWith('m:')) where.push('EXISTS (SELECT 1 FROM payments p WHERE p.document_id = d.id AND p.method_id IS NULL AND p.method = ?)');
        else if (f.method !== 'imported') throw new ValidationError('method must be pm:<id>, m:<method> or imported.');
        if (f.method === 'imported') where.push('0');
        else args.push(f.method.startsWith('pm:') ? Number(f.method.slice(3)) : f.method.slice(2));
      }
      const docs = await all<{
        id: number;
        date: string;
        type: string;
        type_name: string;
        type_name_he: string;
        kind: string;
        number: number | null;
        status: string;
        name_en: string | null;
        name_he: string | null;
        currency: string;
        total_minor: number;
        ils: number | null;
        refund: number | null;
      }>(
        db,
        `SELECT d.id, d.date, d.type, dt.name_en AS type_name, dt.name_he AS type_name_he, dt.kind, d.number, d.status, c.name_en, c.name_he, d.currency, d.total_minor,
           ${ILS_SQL('d.total_minor', 'd.currency', 'd.total_ils_minor')} AS ils,
           CASE WHEN dt.kind = 'credit' THEN (SELECT SUM(${ILS_SQL('p.amount_minor', 'p.currency', 'p.amount_ils_minor')}) FROM payments p WHERE p.document_id = d.id) END AS refund
         FROM documents d JOIN document_types dt ON dt.code = d.type LEFT JOIN clients c ON c.id = d.client_id
         WHERE ${where.join(' AND ')}
         ORDER BY d.date, d.id`,
        ...args,
      );
      const rows: ReportRow[] = docs.map((d) => ({
        key: `doc:${d.id}`,
        cells: {
          date: d.date,
          type: d.type_name,
          typeHe: d.type_name_he,
          number: displayNumber(d.type, d.number) ?? '',
          client: clientName(d.name_en, d.name_he),
          status: d.status,
          amount: { minor: d.total_minor, currency: d.currency },
          // A cancelled document never counts, so its ILS figure stays out of the summary.
          ils: d.status === 'final' ? d.ils : null,
          kind: d.kind,
          ...(d.refund ? { refund: d.refund } : {}),
        },
        link: { kind: 'document', id: d.id },
        ...(d.status === 'final' ? {} : { muted: true }),
      }));

      const wantsImported = (!types || types.includes('imported')) && !f.service && (!f.method || f.method === 'imported') && statuses.includes('final');
      if (wantsImported) {
        const xWhere = ['x.business_id = ?', 'x.issue_date BETWEEN ? AND ?'];
        const xArgs: (string | number)[] = [p.businessId, p.from, p.to];
        if (clientId === 'none') xWhere.push('x.client_id IS NULL');
        else if (clientId !== undefined) {
          xWhere.push('x.client_id = ?');
          xArgs.push(clientId);
        }
        if (f.clientName) {
          xWhere.push('x.client_id IS NULL AND x.client_name_text = ?');
          xArgs.push(f.clientName);
        }
        if (f.method === 'imported') xWhere.push(externalIsCashSql('x.doc_type'));
        const ext = await all<{ id: number; issue_date: string; source: string; doc_type: string; original_number: string; name_en: string | null; name_he: string | null; name_text: string; currency: string; total_minor: number; ils: number | null }>(
          db,
          `SELECT x.id, x.issue_date, x.source, x.doc_type, x.original_number, c.name_en, c.name_he, x.client_name_text AS name_text, x.currency, x.total_minor,
             ${ILS_SQL('x.total_minor', 'x.currency', 'x.total_ils_minor')} AS ils
           FROM external_documents x LEFT JOIN clients c ON c.id = x.client_id
           WHERE ${xWhere.join(' AND ')} ORDER BY x.issue_date, x.id`,
          ...xArgs,
        );
        for (const x of ext) {
          // An imported credit is stored positive. It shows negative, as a credit issued here does.
          const k = externalKind(x.doc_type);
          const sign = k === 'credit' ? -1 : 1;
          const ils = x.ils === null ? null : sign * x.ils;
          const kind = k === 'receipt' && /invoice|חשבונית/i.test(x.doc_type) ? 'invoice_receipt' : k;
          rows.push({
            key: `ext:${x.id}`,
            cells: {
              date: x.issue_date,
              type: `${x.doc_type} (imported from ${x.source})`,
              number: x.original_number,
              client: clientName(x.name_en, x.name_he, x.name_text),
              status: 'imported',
              amount: { minor: sign * x.total_minor, currency: x.currency },
              ils,
              kind,
              // Money reports count an imported credit as money paid back.
              ...(k === 'credit' && ils !== null ? { refund: ils } : {}),
            },
            imported: true,
          });
        }
        rows.sort((a, b) => String(a.cells.date).localeCompare(String(b.cells.date)));
      }
      return rows;
    },
  },

  'sales-by-service': {
    title: 'Sales by service',
    columns: [
      { key: 'name', header: 'Service', kind: 'text' },
      { key: 'quantity', header: 'Quantity', kind: 'quantity', total: true },
      { key: 'count', header: 'Documents', kind: 'int' },
      { key: 'original', header: 'Amount, original currency', kind: 'moneyList' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const b = await incomeByService(db, p.businessId, p.from, p.to);
      return shareRows(b.rows, (r) => report('all-documents', { service: r.key, from: p.from, to: p.to }), (r) => ({ quantity: r.quantityMilli ?? 0 }));
    },
  },

  /** R84: logged hours. The value uses each entry's own rate and is worth, not income: the document it goes on is the income. */
  'hours-by-client': {
    title: 'Hours by client',
    columns: [
      { key: 'client', header: 'Client', kind: 'text' },
      { key: 'service', header: 'Service', kind: 'text' },
      { key: 'person', header: 'Person', kind: 'text' },
      { key: 'hours', header: 'Hours', kind: 'quantity', total: true },
      { key: 'billed', header: 'Billed', kind: 'quantity', total: true },
      { key: 'open', header: 'Unbilled', kind: 'quantity', total: true },
      { key: 'free', header: 'Not billable', kind: 'quantity', total: true },
      { key: 'openValue', header: 'Unbilled value', kind: 'money' },
    ],
    async rows(db, p) {
      const rule = await rounding(db, p.businessId);
      const clientId = idFilter(p.filters.clientId, 'clientId');
      const entries = await all<EntryRow>(db, `${ENTRY_SQL} WHERE e.business_id = ? AND e.work_date BETWEEN ? AND ? ORDER BY e.id`, p.businessId, p.from, p.to);
      const map = new Map<string, { e: EntryRow; total: number; billed: number; free: number; open: number; openBill: number }>();
      for (const e of entries) {
        if (clientId !== undefined && e.client_id !== clientId) continue;
        const key = `${e.client_id}:${e.item_id}${p.showPeople ? `:${e.user_id}` : ''}`;
        const s = map.get(key) ?? { e, total: 0, billed: 0, free: 0, open: 0, openBill: 0 };
        s.total += e.minutes;
        if (e.billable !== 1) s.free += e.minutes;
        else if (e.billed_document_id !== null) s.billed += e.minutes;
        else {
          s.open += e.minutes;
          s.openBill += roundMinutes(e.minutes, rule);
          // The open value counts at the rate in force now, never at a rate billed before.
          s.e = e;
        }
        map.set(key, s);
      }
      return [...map.entries()]
        .map(([key, s]) => ({
          key,
          cells: {
            client: clientName(s.e.client_name_en, s.e.client_name_he),
            service: s.e.service_name_en,
            ...(p.showPeople ? { person: s.e.user_name } : {}),
            hours: hoursMilli(s.total),
            billed: hoursMilli(s.billed),
            open: hoursMilli(s.open),
            free: hoursMilli(s.free),
            openValue: s.open > 0 ? { minor: hoursAmount(s.openBill, s.e.rate_minor), currency: s.e.currency } : null,
          } as Record<string, Cell>,
          link: { kind: 'client' as const, id: s.e.client_id },
        }))
        .sort((a, b) => String(a.cells.client).localeCompare(String(b.cells.client)) || String(a.cells.service).localeCompare(String(b.cells.service)) || String(a.cells.person ?? '').localeCompare(String(b.cells.person ?? '')));
    },
  },

  'income-by-payment-method': {
    title: 'Income by payment method',
    columns: [
      { key: 'name', header: 'Payment method', kind: 'text' },
      { key: 'count', header: 'Payments', kind: 'int', total: true },
      { key: 'original', header: 'Amount, original currency', kind: 'moneyList' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const rows = await receivedByMethod(db, p.businessId, p.from, p.to);
      const map = new Map<string, ShareRow>();
      for (const r of rows) {
        const name = r.key === 'imported' ? 'Imported, method not recorded' : (r.name ?? METHOD_NAMES[r.method] ?? r.method);
        const s = map.get(r.key) ?? { key: r.key, nameEn: name, nameHe: name, ilsMinor: 0, byCurrency: {}, count: 0, imported: r.key === 'imported' };
        s.count += r.n;
        s.ilsMinor += r.ils ?? 0;
        s.byCurrency[r.currency] = (s.byCurrency[r.currency] ?? 0) + r.amount;
        map.set(r.key, s);
      }
      const list = [...map.values()].sort((a, b) => b.ilsMinor - a.ilsMinor);
      return shareRows(list, (r) => report('all-documents', { method: r.key, from: p.from, to: p.to }));
    },
  },

  /** R79: drill-down from the gap line under the Income report and Income by payment method. */
  'income-vs-received': {
    title: 'Income against money received',
    columns: [
      { key: 'date', header: 'Date', kind: 'date' },
      { key: 'document', header: 'Document', kind: 'text' },
      { key: 'client', header: 'Client', kind: 'text' },
      { key: 'income', header: 'Income ILS, by document date', kind: 'ils', total: true },
      { key: 'received', header: 'Received ILS, by payment date', kind: 'ils', total: true },
      { key: 'difference', header: 'Difference ILS', kind: 'ils', total: true },
    ],
    rows: incomeVsReceivedRows,
  },

  'open-documents': {
    title: 'Open documents',
    columns: OPEN_ITEM_COLUMNS,
    groups: [
      { key: 'bucket', label: 'How late' },
      { key: 'typeGroup', label: 'Document type' },
      { key: 'clientKey', label: 'Client' },
    ],
    headline: { label: 'Open, not yet paid', column: 'openIls', byCurrency: 'open' },
    async typeOptions() {
      return OPEN_TYPE_GROUPS;
    },
    async rows(db, p) {
      return openItemRows(await openItems(db, p.today, p.businessId), p);
    },
  },

  'credits-issued': {
    title: 'Credits issued',
    columns: [
      { key: 'date', header: 'Date', kind: 'date' },
      { key: 'document', header: 'Credit document', kind: 'text' },
      { key: 'client', header: 'Client', kind: 'text' },
      { key: 'credits', header: 'Credits', kind: 'text' },
      { key: 'reason', header: 'Reason', kind: 'text' },
      { key: 'amount', header: 'Amount, document currency', kind: 'money' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const rows = await all<{
        id: number;
        date: string;
        type: string;
        type_name: string;
        number: number | null;
        name_en: string | null;
        name_he: string | null;
        currency: string;
        total_minor: number;
        ils: number | null;
        reason: string | null;
        source_type: string | null;
        source_number: number | null;
      }>(
        db,
        `SELECT d.id, d.date, d.type, dt.name_en AS type_name, d.number, c.name_en, c.name_he, d.currency, d.total_minor,
           ${ILS_SQL('d.total_minor', 'd.currency', 'd.total_ils_minor')} AS ils, m.credit_reason AS reason,
           s.type AS source_type, s.number AS source_number
         FROM documents d
         JOIN document_types dt ON dt.code = d.type
         LEFT JOIN clients c ON c.id = d.client_id
         LEFT JOIN document_meta m ON m.document_id = d.id
         LEFT JOIN document_links l ON l.target_id = d.id AND l.kind = 'credit'
         LEFT JOIN documents s ON s.id = l.source_id
         WHERE d.business_id = ? AND d.status = 'final' AND dt.kind IN ('credit', 'credit_invoice') AND d.date BETWEEN ? AND ?
         GROUP BY d.id
         ORDER BY d.date, d.id`,
        p.businessId,
        p.from,
        p.to,
      );
      // R79: imported credits too, as the Income report counts them.
      const imported = await all<{ id: number; issue_date: string; doc_type: string; original_number: string; client_id: number | null; name_en: string | null; name_he: string | null; name_text: string; currency: string; total_minor: number; ils: number | null }>(
        db,
        `SELECT x.id, x.issue_date, x.doc_type, x.original_number, x.client_id, c.name_en, c.name_he, x.client_name_text AS name_text, x.currency, x.total_minor,
           ${ILS_SQL('x.total_minor', 'x.currency', 'x.total_ils_minor')} AS ils
         FROM external_documents x LEFT JOIN clients c ON c.id = x.client_id
         WHERE x.business_id = ? AND ${externalKindSql('x.doc_type')} = 'credit' AND x.issue_date BETWEEN ? AND ?`,
        p.businessId,
        p.from,
        p.to,
      );
      const importedRows: ReportRow[] = imported.map((x) => ({
        key: `x${x.id}`,
        cells: {
          date: x.issue_date,
          document: `${x.doc_type} ${x.original_number}`,
          client: clientName(x.name_en, x.name_he, x.name_text),
          credits: '',
          reason: '',
          amount: { minor: -x.total_minor, currency: x.currency },
          ils: x.ils === null ? null : -x.ils,
        },
        link: x.client_id !== null ? { kind: 'client', id: x.client_id } : undefined,
        imported: true,
      }));
      const own: ReportRow[] = rows.map((r) => ({
        key: String(r.id),
        cells: {
          date: r.date,
          document: `${r.type_name} ${displayNumber(r.type, r.number) ?? ''}`.trim(),
          client: clientName(r.name_en, r.name_he),
          credits: r.source_type ? (displayNumber(r.source_type, r.source_number) ?? '') : '',
          reason: r.reason ?? '',
          amount: { minor: r.total_minor, currency: r.currency },
          ils: r.ils,
        },
        link: { kind: 'document', id: r.id },
      }));
      return [...own, ...importedRows].sort((a, b) => String(a.cells.date).localeCompare(String(b.cells.date)));
    },
  },

  // Expenses ----------------------------------------------------------------
  'purchases-by-supplier': {
    title: 'Purchases by supplier',
    columns: [
      { key: 'name', header: 'Supplier', kind: 'text' },
      { key: 'count', header: 'Expenses', kind: 'int', total: true },
      { key: 'original', header: 'Amount, original currency', kind: 'moneyList' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const rows = await all<{ supplier_id: number | null; supplier_name: string | null; currency: string; n: number; amount: number; ils: number | null }>(
        db,
        `SELECT supplier_id, supplier_name, currency, COUNT(*) AS n, SUM(amount_minor) AS amount, SUM(ils_minor) AS ils
         FROM (${EXPENSE_ROWS_SQL}) GROUP BY supplier_id, currency`,
        ...expenseParams(p.businessId, p.from, p.to),
      );
      const map = new Map<string, ShareRow>();
      for (const r of rows) {
        const key = `supplier:${r.supplier_id ?? 'none'}`;
        const s = map.get(key) ?? { key, nameEn: r.supplier_name ?? 'No supplier', nameHe: r.supplier_name ?? 'No supplier', ilsMinor: 0, byCurrency: {}, count: 0 };
        s.count += r.n;
        s.ilsMinor += r.ils ?? 0;
        s.byCurrency[r.currency] = (s.byCurrency[r.currency] ?? 0) + r.amount;
        map.set(key, s);
      }
      const list = [...map.values()].sort((a, b) => b.ilsMinor - a.ilsMinor);
      return shareRows(list, (r) => report('expense-items', { supplierId: r.key.slice(9), from: p.from, to: p.to }));
    },
  },

  'expenses-by-category': {
    title: 'Expenses by category',
    columns: [
      { key: 'name', header: 'Category', kind: 'text' },
      { key: 'count', header: 'Expenses', kind: 'int', total: true },
      { key: 'original', header: 'Amount, original currency', kind: 'moneyList' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const b = await expensesByCategory(db, p.businessId, p.from, p.to);
      return shareRows(b.rows, (r) => report('expense-items', { categoryId: r.key.slice(9), from: p.from, to: p.to }));
    },
  },

  'fixed-vs-one-off': {
    title: 'Fixed and one-off expenses',
    columns: [
      { key: 'month', header: 'Month', kind: 'month' },
      { key: 'fixed', header: 'Fixed ILS', kind: 'ils', total: true },
      { key: 'oneOff', header: 'One-off ILS', kind: 'ils', total: true },
      { key: 'unknown', header: 'Not marked ILS', kind: 'ils', total: true },
      { key: 'ils', header: 'Total ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const rows = await all<{ month: string; is_fixed: number | null; ils: number | null }>(
        db,
        `SELECT strftime('%Y-%m', date) AS month, is_fixed, SUM(ils_minor) AS ils FROM (${EXPENSE_ROWS_SQL}) GROUP BY month, is_fixed`,
        ...expenseParams(p.businessId, p.from, p.to),
      );
      return monthsBetween(p.from, p.to).map((month) => {
        const pick = (v: number | null) => rows.find((r) => r.month === month && r.is_fixed === v)?.ils ?? 0;
        const fixed = pick(1);
        const oneOff = pick(0);
        const unknown = pick(null);
        return {
          key: month,
          cells: { month, fixed, oneOff, unknown, ils: fixed + oneOff + unknown },
          link: report('expense-items', { from: `${month}-01`, to: monthEnd(month) }),
        };
      });
    },
  },

  /** Drill-down target for the expense summaries: the expenses behind a row. */
  'expense-items': {
    title: 'Expenses',
    columns: [
      { key: 'date', header: 'Date', kind: 'date' },
      { key: 'supplier', header: 'Supplier', kind: 'text' },
      { key: 'category', header: 'Category', kind: 'text' },
      { key: 'fixed', header: 'Fixed', kind: 'text' },
      { key: 'amount', header: 'Amount, expense currency', kind: 'money' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const supplierId = idFilter(p.filters.supplierId, 'supplierId');
      const categoryId = idFilter(p.filters.categoryId, 'categoryId');
      const where: string[] = [];
      const args: number[] = [];
      if (supplierId === 'none') where.push('supplier_id IS NULL');
      else if (supplierId !== undefined) {
        where.push('supplier_id = ?');
        args.push(supplierId);
      }
      if (categoryId === 'none') where.push('category_id IS NULL');
      else if (categoryId !== undefined) {
        where.push('category_id = ?');
        args.push(categoryId);
      }
      if (p.filters.fixed === '1' || p.filters.fixed === '0') where.push(`is_fixed = ${p.filters.fixed}`);
      else if (p.filters.fixed === 'unknown') where.push('is_fixed IS NULL');
      const rows = await all<{ id: number; date: string; supplier_name: string | null; category_name: string | null; is_fixed: number | null; currency: string; amount_minor: number; ils_minor: number | null }>(
        db,
        `SELECT * FROM (${EXPENSE_ROWS_SQL}) ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY date, id`,
        ...expenseParams(p.businessId, p.from, p.to),
        ...args,
      );
      return rows.map((r) => ({
        key: String(r.id),
        cells: {
          date: r.date,
          supplier: r.supplier_name ?? '',
          category: r.category_name ?? 'Uncategorized',
          fixed: r.is_fixed === 1 ? 'Fixed' : r.is_fixed === 0 ? 'One-off' : '',
          amount: { minor: r.amount_minor, currency: r.currency },
          ils: r.ils_minor,
        },
        link: { kind: 'expense', id: r.id },
      }));
    },
  },

  // R40: what the bank shows next to what the books hold, per month. Empty until Financy is connected.
  'bank-vs-books': {
    title: 'Bank vs books',
    columns: [
      { key: 'month', header: 'Month', kind: 'month' },
      { key: 'line', header: 'Line', kind: 'text' },
      { key: 'count', header: 'Items', kind: 'int' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils' },
    ],
    summary: bankSummary,
    async rows(db, p) {
      return (await bankVsBooks(db, p.from, p.to, p.businessId)).map((l, i) => ({
        key: `${l.month}:${i}`,
        cells: { month: l.month, line: l.line, count: l.count, ils: l.ils },
        ...(l.line === 'Money out recorded as expenses' ? { link: report('expense-items', { from: `${l.month}-01`, to: monthEnd(l.month) }) } : {}),
      }));
    },
  },

  // Tax ---------------------------------------------------------------------
  'cash-flow': {
    title: 'Cash flow',
    columns: [
      { key: 'month', header: 'Month', kind: 'month' },
      { key: 'inflow', header: 'Money in ILS', kind: 'ils', total: true },
      { key: 'importedInflow', header: 'Money in, imported ILS', kind: 'ils', total: true },
      { key: 'outflow', header: 'Money out ILS', kind: 'ils', total: true },
      { key: 'net', header: 'Net change ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      return (await cashFlowByMonth(db, p.from, p.to, p.businessId)).map((m) => ({
        key: m.month,
        cells: { month: m.month, inflow: m.inflowIlsMinor, importedInflow: m.importedInflowIlsMinor, outflow: m.outflowIlsMinor, net: m.netIlsMinor },
        link: report('all-documents', { from: `${m.month}-01`, to: monthEnd(m.month) }),
      }));
    },
  },

  'recognition-by-category': {
    title: 'Recognition by category',
    columns: [
      { key: 'category', header: 'Category', kind: 'text' },
      { key: 'paid', header: 'Paid ILS', kind: 'ils', total: true },
      { key: 'vat', header: 'VAT paid ILS', kind: 'ils', total: true },
      { key: 'vatDeductible', header: 'VAT deductible ILS', kind: 'ils', total: true },
      { key: 'recognized', header: 'Recognized for income tax ILS', kind: 'ils', total: true },
      { key: 'notRecognized', header: 'Not recognized ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const [expenses, assets, depreciation, adjustments] = await Promise.all([
        expenseDetail(db, p.from, p.to, p.businessId),
        fixedAssets(db, p.businessId),
        depreciationByMonth(db, p.businessId, p.from, p.to, monthsBetween(p.from, p.to)),
        mobileAdjustments(db, p.businessId, p.from, p.to),
      ]);
      // A fixed asset counts through its depreciation, so only the part that never counts is not recognized.
      const later = new Map(assets.filter((a) => a.expenseId !== null).map((a) => [a.expenseId!, assetRecognizedCost(a)]));
      const byCategory = new Map<string, { name: string; id: number | null; paid: number; vat: number; vatDeductible: number; recognized: number; notRecognized: number }>();
      for (const e of expenses) {
        const key = String(e.categoryId ?? 'none');
        const c = byCategory.get(key) ?? { name: e.categoryName ?? 'Uncategorized', id: e.categoryId, paid: 0, vat: 0, vatDeductible: 0, recognized: 0, notRecognized: 0 };
        const paid = e.amountIlsMinor ?? 0;
        // A legacy expense counts in full, its deducted VAT included.
        const counted = Math.min(paid, e.vatDeductibleIlsMinor + e.recognizedIlsMinor + (later.get(e.expenseId) ?? 0));
        c.paid += paid;
        c.vat += e.vatIlsMinor;
        c.vatDeductible += e.vatDeductibleIlsMinor;
        c.recognized += e.recognizedIlsMinor;
        c.notRecognized += paid - counted;
        byCategory.set(key, c);
      }
      const sum = (list: { ilsMinor: number }[]) => list.reduce((s, m) => s + m.ilsMinor, 0);
      const rows: ReportRow[] = [...byCategory.entries()]
        .sort(([, a], [, b]) => b.paid - a.paid)
        .map(([key, c]) => ({
          key,
          cells: { category: c.name, paid: c.paid, vat: c.vat, vatDeductible: c.vatDeductible, recognized: c.recognized, notRecognized: c.notRecognized },
          link: report('expense-items', { categoryId: key, from: p.from, to: p.to }),
        }));
      const line = (key: string, category: string, recognized: number, notRecognized: number, link?: ReportLink) => {
        if (recognized !== 0) rows.push({ key, cells: { category, paid: 0, vat: 0, vatDeductible: 0, recognized, notRecognized }, link });
      };
      line('depreciation', 'Depreciation', sum(depreciation), 0, report('fixed-assets', { from: p.from, to: p.to }));
      line('mobile', 'Mobile phone, yearly cap', sum(adjustments), -sum(adjustments));
      return rows;
    },
  },

  'fixed-assets': {
    title: 'Fixed assets and depreciation',
    columns: [
      { key: 'asset', header: 'Asset', kind: 'text' },
      { key: 'inService', header: 'In service from', kind: 'date' },
      { key: 'cost', header: 'Cost ILS', kind: 'ils', total: true },
      { key: 'rate', header: 'Rate', kind: 'text' },
      { key: 'depreciation', header: 'Depreciation ILS', kind: 'ils', total: true },
      { key: 'accumulated', header: 'Accumulated ILS', kind: 'ils', total: true },
      { key: 'book', header: 'Book value ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const assets = await fixedAssets(db, p.businessId);
      return assets
        .filter((a) => a.inServiceDate <= p.to)
        .map((a) => {
          const accumulated = assetAccumulated(a, p.to);
          return {
            key: String(a.id),
            cells: {
              asset: a.name,
              inService: a.inServiceDate,
              cost: a.costIlsMinor,
              rate: `${a.depreciationBp / 100}%`,
              depreciation: assetDepreciation(a, p.from, p.to),
              accumulated,
              // Of the part that counts, so a car at 45% reaches zero too.
              book: assetRecognizedCost(a) - accumulated,
            },
            link: a.expenseId !== null ? { kind: 'expense' as const, id: a.expenseId } : undefined,
          };
        });
    },
  },

  'input-vat': {
    title: 'Input VAT',
    columns: [
      { key: 'period', header: 'VAT period', kind: 'text' },
      { key: 'date', header: 'Date', kind: 'date' },
      { key: 'supplier', header: 'Supplier', kind: 'text' },
      { key: 'category', header: 'Category', kind: 'text' },
      { key: 'vat', header: 'VAT paid ILS', kind: 'ils', total: true },
      { key: 'vatDeductible', header: 'VAT deductible ILS', kind: 'ils', total: true },
    ],
    async rows(db, p) {
      const reporting = await getVatReporting(db, p.businessId);
      const expenses = await expenseDetail(db, p.from, p.to, p.businessId);
      return expenses
        .filter((e) => e.vatDeductibleIlsMinor !== 0 && e.date !== null)
        .map((e) => {
          const period = periodOn(e.date!, reporting);
          const [from, to] = [period.from.slice(0, 7), period.to.slice(0, 7)];
          return {
            key: String(e.expenseId),
            cells: {
              period: from === to ? from : `${from} / ${to}`,
              date: e.date,
              supplier: e.supplierName ?? '',
              category: e.categoryName ?? 'Uncategorized',
              vat: e.vatIlsMinor,
              vatDeductible: e.vatDeductibleIlsMinor,
            },
            link: { kind: 'expense' as const, id: e.expenseId },
          };
        });
    },
  },

  'annual-summary': {
    title: 'Annual summary for the income tax return',
    columns: [
      { key: 'year', header: 'Year', kind: 'text' },
      { key: 'line', header: 'Line', kind: 'text' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils' },
    ],
    async rows(db, p) {
      const [income, expenses, depreciation, adjustments] = await Promise.all([
        // R71: before VAT, the same income as the P&L.
        netIncomeByMonth(db, p.from, p.to, p.businessId),
        expensesByYear(db, p),
        depreciationByMonth(db, p.businessId, p.from, p.to, monthsBetween(p.from, p.to)),
        mobileAdjustments(db, p.businessId, p.from, p.to),
      ]);
      const inYear = (list: { month: string; ilsMinor: number }[], year: string) => list.filter((m) => m.month.startsWith(year)).reduce((s, m) => s + m.ilsMinor, 0);
      const years = [...new Set([...income.map((r) => r.month.slice(0, 4)), ...expenses.map((r) => r.year), ...depreciation.map((m) => m.month.slice(0, 4))])].sort();
      const out: ReportRow[] = [];
      for (const year of years) {
        const from = year === p.from.slice(0, 4) ? p.from : `${year}-01-01`;
        const to = year === p.to.slice(0, 4) ? p.to : `${year}-12-31`;
        const yearIncome = income.filter((r) => r.month.startsWith(year));
        const issued = yearIncome.reduce((s, r) => s + r.issuedIlsMinor, 0);
        const imported = yearIncome.reduce((s, r) => s + r.importedIlsMinor, 0);
        const cats = expenses.filter((r) => r.year === year);
        // R70: what counts for income tax. An expense with no rates yet counts in full.
        const yearDepreciation = inYear(depreciation, year);
        const yearAdjustment = inYear(adjustments, year);
        const expenseTotal = cats.reduce((s, r) => s + r.ils, 0) + yearDepreciation + yearAdjustment;
        out.push({ key: `${year}:issued`, cells: { year, line: 'Income, Open Ledger IL documents', ils: issued }, link: report('all-documents', { from, to, type: '400,405,305,320,330' }) });
        out.push({ key: `${year}:imported`, cells: { year, line: 'Income, imported documents', ils: imported }, link: report('all-documents', { from, to, type: 'imported' }), imported: true });
        out.push({ key: `${year}:income`, cells: { year, line: 'Total income', ils: issued + imported } });
        for (const c of cats) {
          out.push({
            key: `${year}:cat:${c.category_id ?? 'none'}`,
            cells: { year, line: `Expenses: ${c.category_name ?? 'Uncategorized'}`, ils: c.ils },
            link: report('expense-items', { categoryId: String(c.category_id ?? 'none'), from, to }),
          });
        }
        if (yearDepreciation !== 0) out.push({ key: `${year}:depreciation`, cells: { year, line: 'Depreciation', ils: yearDepreciation }, link: report('fixed-assets', { from, to }) });
        if (yearAdjustment !== 0) out.push({ key: `${year}:mobile`, cells: { year, line: 'Mobile phone, yearly cap', ils: yearAdjustment } });
        out.push({ key: `${year}:expenses`, cells: { year, line: 'Total expenses', ils: expenseTotal } });
        out.push({ key: `${year}:net`, cells: { year, line: 'Net income', ils: issued + imported - expenseTotal } });
      }
      return out;
    },
  },
};

/** R79: with a filter on, how many rows the report has without it. Grouping is not a filter. */
async function allRowCount(db: D1Database, def: ReportDef, p: ReportParams): Promise<{ allRowCount?: number }> {
  if (!Object.keys(p.filters).some((k) => k !== 'group')) return {};
  try {
    return { allRowCount: (await def.rows(db, { ...p, filters: {} })).length };
  } catch {
    return {};
  }
}

/** Every report id the API answers, the old Open documents ids included. */
export const REPORT_IDS = [...Object.keys(REPORTS), ...Object.keys(OPEN_DOCUMENT_ALIASES)];

export async function runReport(db: D1Database, id: string, p: ReportParams): Promise<ReportResult> {
  // R79: Open pro formas, Open payment requests and Aged receivables are Open documents now.
  const alias = OPEN_DOCUMENT_ALIASES[id];
  // The answer keeps the id asked for, so an API or MCP caller sees the report it named.
  if (alias) return { ...(await runReport(db, 'open-documents', { ...p, filters: { ...alias, ...p.filters } })), report: id };
  const def = REPORTS[id];
  if (!def) throw new NotFoundError('Report', id);
  const rows = await def.rows(db, p);
  const totals: Record<string, number> = {};
  for (const col of def.columns) {
    if (!col.total) continue;
    totals[col.key] = rows.reduce((s, r) => s + (typeof r.cells[col.key] === 'number' ? (r.cells[col.key] as number) : 0), 0);
  }
  const incomeVat = INCOME_VAT[id] && (await chargesVat(db, p.businessId)) ? INCOME_VAT[id] : undefined;
  const documentIncome = id === 'income-by-payment-method' ? { documentIncomeIlsMinor: (await incomeReport(db, p.from, p.to, p.businessId)).totalIlsMinor } : {};
  const extra = {
    ...(def.summary ? { summary: def.summary(rows) } : {}),
    ...(def.typeOptions ? { typeOptions: await def.typeOptions(db) } : {}),
    ...(def.groups ? { groups: def.groups } : {}),
    ...((def.headline ?? HEADLINES[id]) ? { headline: def.headline ?? HEADLINES[id] } : {}),
    ...(await allRowCount(db, def, p)),
  };
  return { report: id, title: def.title, from: p.from, to: p.to, columns: p.showPeople ? def.columns : def.columns.filter((c) => c.key !== 'person'), rows, totals, ...(incomeVat ? { incomeVat } : {}), ...documentIncome, ...extra };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function isMoney(v: Cell | undefined): v is MoneyValue {
  return typeof v === 'object' && v !== null && 'minor' in v && 'currency' in v;
}

function exportTable(result: ReportResult, amount: (minor: number, currency: string) => string | number): (string | number)[][] {
  const headers: string[] = [];
  for (const c of result.columns) {
    // R79: a header that names its currency already gets a plain Currency column beside it.
    if (c.kind === 'money') headers.push(/currency/i.test(c.header) ? 'Currency' : `${c.header} currency`, c.header);
    else headers.push(c.header);
  }
  const line = (cells: Record<string, Cell>): (string | number)[] => {
    const out: (string | number)[] = [];
    for (const c of result.columns) {
      const v = cells[c.key];
      if (c.kind === 'money') {
        if (isMoney(v)) out.push(v.currency, amount(v.minor, v.currency));
        else out.push('', '');
      } else if (c.kind === 'ils') out.push(typeof v === 'number' ? amount(v, 'ILS') : '');
      else if (c.kind === 'quantity') out.push(typeof v === 'number' ? v / 1000 : '');
      else if (c.kind === 'moneyList') {
        const entries = v && typeof v === 'object' && !isMoney(v) ? Object.entries(v) : [];
        out.push(entries.map(([cur, minor]) => `${cur} ${decimalMinor(minor, cur)}`).join('; '));
      } else out.push(v === null || v === undefined ? '' : (v as string | number));
    }
    return out;
  };
  const body = result.rows.map((r) => line(r.cells));
  if (Object.keys(result.totals).length > 0) {
    const totalCells: Record<string, Cell> = { ...result.totals };
    const first = result.columns[0]!;
    if (!(first.key in totalCells)) totalCells[first.key] = 'Total';
    body.push(line(totalCells));
  }
  if (result.summary) {
    // R79: the summary block under the rows, never a grand total.
    body.push([], ['Summary', 'Documents', 'Amount ILS']);
    for (const l of result.summary) body.push([l.label, l.count, amount(l.ilsMinor, 'ILS')]);
  }
  return [headers, ...body];
}

const SALARY_BY_EMPLOYER_HEADERS = ['Salary', 'Payslips', 'Gross ILS', 'Net received ILS', 'Income tax withheld ILS', 'National insurance and health withheld ILS'];

/** R76: the salary rows of Income by payment method, apart from the business rows. */
function salaryTable(salary: PaymentMethodSalary, amount: (minor: number, currency: string) => string | number): (string | number)[][] {
  const line = (name: string, n: number | string, t: { netMinor: number; grossMinor: number; incomeTaxMinor: number; nationalInsuranceHealthMinor: number }) => [
    name,
    n,
    amount(t.grossMinor, 'ILS'),
    amount(t.netMinor, 'ILS'),
    amount(t.incomeTaxMinor, 'ILS'),
    amount(t.nationalInsuranceHealthMinor, 'ILS'),
  ];
  return [
    SALARY_BY_EMPLOYER_HEADERS,
    ...salary.rows.map((r) => line(`Salary: ${r.employerName}`, r.slips, r)),
    line('Total salary', salary.rows.reduce((s, r) => s + r.slips, 0), salary.totals),
    ...(salary.rows.length === 0 ? [['No payslips in this period']] : []),
    [],
    // R78: three lines, each with its own number. R79: salary is gross, as in the Income report.
    ['Business income', '', amount(salary.businessIlsMinor, 'ILS'), '', '', ''],
    ['Salary (payslips)', '', amount(salary.salaryIlsMinor, 'ILS'), '', '', ''],
    ['Total income, business and salary', '', amount(salary.combinedIlsMinor, 'ILS'), '', '', ''],
  ];
}

export function reportCsv(result: ReportResult): string {
  const [headers, ...rows] = exportTable(result, decimalMinor);
  // The salary section sits under the business rows, after an empty line, never mixed in.
  const salary = result.salary ? [[], ['Salary (payslips)'], ...salaryTable(result.salary, decimalMinor)] : [];
  return toCsv(headers as string[], [...rows, ...salary]);
}

export function reportSheet(result: ReportResult): XlsxSheet {
  return { name: result.title, rows: exportTable(result, numberMinor) };
}

export function reportXlsx(result: ReportResult): Uint8Array {
  const salary: XlsxSheet[] = result.salary ? [{ name: 'Salary (payslips)', rows: salaryTable(result.salary, numberMinor) }] : [];
  return buildXlsx([reportSheet(result), ...salary]);
}
