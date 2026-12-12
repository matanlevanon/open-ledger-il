import { apiGet } from './client';

export interface IncomeRow {
  documentId: number;
  date: string;
  type: string;
  typeNameEn: string;
  typeNameHe?: string;
  displayNumber: string | null;
  clientId: number | null;
  clientName: string | null;
  currency: string;
  amountMinor: number;
  amountIlsMinor: number | null;
  /** Set for a document imported from SUMIT or Wave. */
  externalSource?: string;
  /** R72. Absent on an older Worker. */
  incomeIlsMinor?: number | null;
  beforeVatIlsMinor?: number | null;
  paidInvoices?: string[];
}
export interface MonthTotal {
  month: string;
  totalIlsMinor: number;
}
export interface IncomeReport {
  from: string;
  to: string;
  rows: IncomeRow[];
  byMonth: MonthTotal[];
  byClient: { clientId: number | null; clientName: string | null; totalIlsMinor: number }[];
  byCurrency: { currency: string; totalMinor: number; totalIlsMinor: number }[];
  totalIlsMinor: number;
  totalBeforeVatIlsMinor?: number;
  vatRegistered?: boolean;
  /** R79: money received in the period, Income by payment method's total. */
  receivedIlsMinor?: number;
  /** R76: present only with Include payslips. Never part of the totals above. */
  salary?: IncomeSalary;
}

export interface ExpenseRow {
  expenseId: number;
  date: string | null;
  currency: string;
  amountMinor: number;
  amountIlsMinor: number | null;
  supplierId: number | null;
  supplierName: string | null;
  categoryId: number | null;
  categoryName: string | null;
  /** R70. Absent on an older Worker. */
  vatIlsMinor?: number;
  vatDeductibleIlsMinor?: number;
  recognizedIlsMinor?: number;
}
export interface ExpenseReport {
  from: string;
  to: string;
  rows: ExpenseRow[];
  byMonth: MonthTotal[];
  byCategory: { categoryId: number | null; categoryName: string | null; totalIlsMinor: number }[];
  bySupplier: { supplierId: number | null; supplierName: string | null; totalIlsMinor: number }[];
  totalIlsMinor: number;
}

/** R70. Absent on an older Worker. */
interface RecognitionTotals {
  paidIlsMinor?: number;
  vatPaidIlsMinor?: number;
  vatDeductibleIlsMinor?: number;
  recognizedIlsMinor?: number;
  depreciationIlsMinor?: number;
  capAdjustmentIlsMinor?: number;
}

export interface ProfitLossReport {
  from: string;
  to: string;
  months: (RecognitionTotals & { month: string; incomeIlsMinor: number; expensesIlsMinor: number; netIlsMinor: number })[];
  incomeIlsMinor: number;
  expensesIlsMinor: number;
  netIlsMinor: number;
}

export interface AdvanceBaseReport {
  from: string;
  to: string;
  months: MonthTotal[];
  totalIlsMinor: number;
}

export interface CeilingMeter {
  year: number;
  currency: string;
  limitMinor: number;
  turnoverMinor: number;
  openRequestsMinor: number;
  currentMinor: number;
  legalMode: 'patur' | 'murshe';
  endsOn?: string | null;
  percent: number;
}

export interface AccountantPack {
  id: number;
  period: string;
  expense_file_count: number;
  income_total_ils_minor: number;
  expense_total_ils_minor: number;
  generated_at: string;
  emailed_at: string | null;
  email_error: string | null;
}

const qs = (from: string, to: string) => `from=${from}&to=${to}`;

/** R76: Include payslips and the employers picked. Empty employers means all. */
export interface PayslipChoice {
  include: boolean;
  employers: number[];
}

/** The query for a payslip choice, empty when payslips are off. */
export function payslipQuery(choice?: PayslipChoice): string {
  if (!choice?.include) return '';
  return `&includePayslips=true${choice.employers.map((e) => `&employer=${e}`).join('')}`;
}

export interface SalaryTotals {
  grossMinor: number;
  incomeTaxMinor: number;
  nationalInsuranceHealthMinor: number;
  netMinor: number;
}

export interface IncomeSalary {
  employers: { id: number; name: string }[];
  employerIds: number[];
  rows: (SalaryTotals & { slipId: number; month: string; employerId: number; employerName: string })[];
  totals: SalaryTotals;
  /** R78: payslips not counted: a month outside the period, or no month or employer yet. */
  leftOut: { otherMonths: number; incomplete: number };
  businessIlsMinor: number;
  /** Gross salary. */
  salaryIlsMinor: number;
  combinedIlsMinor: number;
  combinedBeforeVatIlsMinor: number | null;
}

export interface PaymentMethodSalary {
  employers: { id: number; name: string }[];
  employerIds: number[];
  rows: (SalaryTotals & { employerId: number; employerName: string; slips: number })[];
  totals: SalaryTotals;
  leftOut: { otherMonths: number; incomplete: number };
  businessIlsMinor: number;
  /** Gross salary, as in the Income report (R79). */
  salaryIlsMinor: number;
  combinedIlsMinor: number;
}

export const fetchIncomeReport = (from: string, to: string, payslips?: PayslipChoice) =>
  apiGet<IncomeReport>(`/reports/income?${qs(from, to)}${payslipQuery(payslips)}`);
export const fetchExpenseReport = (from: string, to: string) => apiGet<ExpenseReport>(`/reports/expenses?${qs(from, to)}`);
export const fetchProfitLoss = (from: string, to: string) => apiGet<ProfitLossReport>(`/reports/profit-loss?${qs(from, to)}`);
export const fetchAdvanceBase = (from: string, to: string) => apiGet<AdvanceBaseReport>(`/reports/advance-base?${qs(from, to)}`);
export const fetchCeilingMeter = () => apiGet<{ meter: CeilingMeter | null }>('/ceiling/meter');
export const fetchAccountantPacks = () => apiGet<{ packs: AccountantPack[] }>('/reports/packs');

// ---------------------------------------------------------------------------
// R21 report catalog: one shape for every report in /api/reports/r/:id
// ---------------------------------------------------------------------------

export type ColumnKind = 'text' | 'date' | 'month' | 'int' | 'quantity' | 'ils' | 'money' | 'moneyList';

export interface ReportColumn {
  key: string;
  header: string;
  kind: ColumnKind;
  total?: boolean;
}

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
  /** R79: a cancelled or draft document, greyed and counted nowhere. */
  muted?: boolean;
}

/** R79: one line of a summary block. */
export interface SummaryLine {
  key: string;
  label: string;
  count: number;
  ilsMinor: number;
}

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
  /** R72: whether the income has the VAT in it. Absent for עוסק פטור. */
  incomeVat?: 'included' | 'before';
  /** R76: Income by payment method with Include payslips ticked. */
  salary?: PaymentMethodSalary;
  /** R79: on Income by payment method, the Income report total for the same period. */
  documentIncomeIlsMinor?: number;
  /** R79: All documents, in place of one total. */
  summary?: SummaryLine[];
  /** R79: the document types All documents can be narrowed to. */
  typeOptions?: FilterOption[];
  /** R79: the ways the rows can be grouped. Each key is a hidden cell on every row. The first is the default. */
  groups?: { key: string; label: string }[];
  /** R79: the figure under the title, with what it is. It equals the Total row of `column`. */
  headline?: { label: string; column: string; byCurrency?: string };
  /** R79: with a filter on, the number of rows without it. */
  allRowCount?: number;
}

/** Query string for a report: the period plus any filters. */
export function reportQuery(from: string, to: string, filters: Record<string, string> = {}): string {
  return new URLSearchParams({ from, to, ...filters }).toString();
}

export const fetchReport = (id: string, from: string, to: string, filters: Record<string, string> = {}, payslips?: PayslipChoice) =>
  apiGet<ReportResult>(`/reports/r/${id}?${reportQuery(from, to, filters)}${payslipQuery(payslips)}`);

export interface ClientLedgerEntry {
  kind: 'document' | 'payment';
  date: string;
  document_id: number;
  type_name_en: string;
  display_number: string | null;
  description: string;
  currency: string;
  debit_minor: number;
  credit_minor: number;
  balance_minor: number;
  balance_ils_minor: number;
}

export interface ClientLedgersReport {
  from: string;
  to: string;
  /** R76: set when the report is for one client. */
  clientId: number | null;
  clients: {
    clientId: number;
    clientName: string;
    openingIlsMinor: number;
    closingIlsMinor: number;
    noActivity: boolean;
    ledger: { opening: Record<string, number>; closing: Record<string, number>; entries: ClientLedgerEntry[] };
  }[];
}

/** The query for Client reports and its exports: the period, and one client when picked. */
export const clientLedgersQuery = (from: string, to: string, clientId?: string) => `${qs(from, to)}${clientId ? `&clientId=${encodeURIComponent(clientId)}` : ''}`;

export const fetchClientLedgers = (from: string, to: string, clientId?: string) =>
  apiGet<ClientLedgersReport>(`/reports/client-ledgers?${clientLedgersQuery(from, to, clientId)}`);
