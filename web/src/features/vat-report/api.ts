import { ApiError, type ApiErrorBody, apiGet } from '../../api/client';
import { apiSend } from '../documents/api';

export type VatReporting = 'monthly' | 'bimonthly';
export type VatField = 'income' | 'incomeVat' | 'exemptIncome' | 'assetVat' | 'expenseVat' | 'signedTotal';

export interface Deadline {
  date: string;
  /** The Tax Authority has not published this date. The legal day, moved off the weekend. */
  estimated: boolean;
  sourceUrl: string | null;
}

export interface VatPeriod {
  key: string;
  from: string;
  to: string;
}

export interface VatFiling {
  id: number;
  period: string;
  from: string;
  to: string;
  filedOn: string;
  reference: string | null;
  paymentMinor: number | null;
  filedBy: string | null;
  fileName: string | null;
}

export interface VatSale {
  id: number;
  type: string;
  number: number | null;
  date: string;
  client: string | null;
  currency: string;
  beforeVatMinor: number;
  vatMinor: number;
  rateBp: number | null;
  noRate: boolean;
}

export interface VatInput {
  id: number;
  date: string;
  supplier: string | null;
  number: string | null;
  status: string;
  vatMinor: number;
  asset: boolean;
  noRate: boolean;
}

export interface VatReport {
  period: VatPeriod & { reporting: VatReporting; ended: boolean };
  corporateNumber: string | null;
  /** reportType: 1 to pay, 2 refund, 3 zero. */
  figures: { reportType: 1 | 2 | 3; totalVat: number; signedTotal: number };
  /** The fields in the order of the form, in whole shekels. */
  lines: { field: VatField; en: string; he: string; value: number }[];
  deadline: Deadline;
  warnings: { code: string; en: string; he: string }[];
  sales: VatSale[];
  inputs: VatInput[];
  filing: VatFiling | null;
  changes: { field: VatField; filed: number; now: number }[];
}

export interface VatReportBody {
  report: VatReport;
  periods: (VatPeriod & { ended: boolean; filed: boolean })[];
}

export interface FilingInput {
  period: string;
  filedOn: string;
  reference: string;
  paymentMinor: number | null;
  file: File | null;
}

export interface VatSettings {
  chargesVat: boolean;
  reporting: VatReporting;
  alerts: boolean;
  alertDays: number[];
  detailedTrack: boolean;
  next: { period: VatPeriod; deadline: Deadline } | null;
  advance: { on: boolean; reporting: VatReporting; rate: number | null; next: { period: VatPeriod; deadline: Deadline; baseMinor: number; amount: number | null } };
}

export interface VatSettingsInput {
  alerts?: boolean;
  alertDays?: number[];
  detailedTrack?: boolean;
  advance?: { on: boolean; reporting: VatReporting; rate: number | null };
}

export const DEADLINE_KINDS = ['vat_periodic', 'vat_detailed', 'income_tax_advance', 'withholding'] as const;
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];

export interface TaxDeadline {
  id: number;
  period: string;
  kind: DeadlineKind;
  due_date: string;
  source_url: string | null;
  published_on: string | null;
}

export interface DeadlineInput {
  period: string;
  kind: DeadlineKind;
  dueDate: string;
  sourceUrl: string | null;
  publishedOn: string | null;
}

export interface DeadlinesBody {
  year: number;
  years: number[];
  deadlines: TaxDeadline[];
  canEdit: boolean;
}

async function postFiling(input: FilingInput): Promise<{ report: VatReport }> {
  const form = new FormData();
  form.set('period', input.period);
  form.set('filedOn', input.filedOn);
  if (input.reference) form.set('reference', input.reference);
  if (input.paymentMinor !== null) form.set('paymentMinor', String(input.paymentMinor));
  if (input.file) form.set('file', input.file);
  const res = await fetch('/api/vat-report/filings', { method: 'POST', body: form, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, err?.error.code ?? 'http_error', err?.error.message ?? 'Request failed.', err?.error.details);
  }
  return (await res.json()) as { report: VatReport };
}

export const vatReportApi = {
  get: (period: string | null) => apiGet<VatReportBody>(`/vat-report${period ? `?period=${encodeURIComponent(period)}` : ''}`),
  file: postFiling,
  undo: (id: number) => apiSend('DELETE', `/vat-report/filings/${id}`),
  settings: () => apiGet<VatSettings>('/vat-report/settings'),
  saveSettings: (input: VatSettingsInput) => apiSend<VatSettings>('PUT', '/vat-report/settings', input),
  saveReporting: (vatReporting: VatReporting) => apiSend('PUT', '/legal-mode/vat-reporting', { vatReporting }),
  deadlines: (year?: number) => apiGet<DeadlinesBody>(`/vat-report/deadlines${year ? `?year=${year}` : ''}`),
  addDeadline: (input: DeadlineInput) => apiSend<DeadlinesBody>('POST', '/vat-report/deadlines', input),
  saveDeadline: (id: number, input: DeadlineInput) => apiSend<DeadlinesBody>('PATCH', `/vat-report/deadlines/${id}`, input),
  deleteDeadline: (id: number) => apiSend('DELETE', `/vat-report/deadlines/${id}`),
};
export type VatReportApi = Pick<typeof vatReportApi, 'get' | 'file' | 'undo'>;

/** 202604 reads as 04/2026. */
export const monthOf = (key: string): string => `${key.slice(4)}/${key.slice(0, 4)}`;

/** A two-month period reads as 03-04/2026. */
export function periodName(p: { from: string; to: string }): string {
  const [a, b] = [p.from.slice(5, 7), p.to.slice(5, 7)];
  return a === b ? `${b}/${p.to.slice(0, 4)}` : `${a}-${b}/${p.to.slice(0, 4)}`;
}

/** Whole shekels, as the Tax Authority form takes them. */
export const shekels = (n: number): string => `${n < 0 ? '-' : ''}₪${Math.abs(n).toLocaleString('en-US')}`;

/** A typed amount in shekels, in agorot. Null when empty, NaN when it is not an amount. */
export function typedAgorot(text: string): number | null {
  const s = text.replace(/[,₪\s]/g, '');
  if (s === '') return null;
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
}
