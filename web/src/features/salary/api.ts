import { ApiError, apiGet, fetchMe } from '../../api/client';
import { apiSend } from '../documents/api';

/** R70 task 8b: the money fields, API name to the column a row carries. ILS minor units. */
export const FIELDS = {
  gross: 'gross_minor',
  taxable: 'taxable_minor',
  usageValues: 'usage_values_minor',
  ytdTaxable: 'ytd_taxable_minor',
  ytdIncomeTax: 'ytd_income_tax_minor',
  incomeTax: 'income_tax_minor',
  nationalInsurance: 'national_insurance_minor',
  healthTax: 'health_tax_minor',
  pensionEmployee: 'pension_employee_minor',
  studyFundEmployee: 'study_fund_employee_minor',
  otherDeductions: 'other_deductions_minor',
  net: 'net_minor',
} as const;
export type FieldKey = keyof typeof FIELDS;
export const AMOUNT_FIELDS = ['gross', 'taxable', 'usageValues', 'ytdTaxable', 'ytdIncomeTax'] as const satisfies readonly FieldKey[];
export const DEDUCTION_FIELDS = ['incomeTax', 'nationalInsurance', 'healthTax', 'pensionEmployee', 'studyFundEmployee', 'otherDeductions'] as const satisfies readonly FieldKey[];

export type SalaryStatus = 'new' | 'filed' | 'returned';

export interface Employer {
  id: number;
  name: string;
  tax_file_number: string | null;
  company_id: string | null;
  active: number;
}

export type SalaryDoc = { [K in FieldKey as (typeof FIELDS)[K]]?: number | null } & {
  id: number;
  employer_id: number | null;
  employer_name: string | null;
  file_id: number | null;
  status: SalaryStatus;
  credit_points: string | null;
  read_status: 'read' | 'failed' | null;
  notes: string | null;
  /** A payslip. */
  period_month?: string | null;
  duplicate_of_id?: number | null;
  net_warning?: boolean;
  /** A Form 106. */
  year?: number | null;
  slips?: { count: number };
  difference?: { grossMinor: number | null; taxableMinor: number | null; incomeTaxMinor: number | null };
};

export type DocKind = 'slips' | 'annual';

async function uploadTo<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`/api/salary${path}`, { method: 'POST', body: form });
  const body = (await res.json().catch(() => null)) as (T & { error?: { code: string; message: string } }) | null;
  if (!res.ok || !body) throw new ApiError(res.status, body?.error?.code ?? 'http_error', body?.error?.message ?? 'Upload failed.');
  return body;
}

const one = (kind: DocKind) => (kind === 'slips' ? 'slip' : 'annual');

export const salaryApi = {
  slips: async (year: number) => (await apiGet<{ slips: SalaryDoc[] }>(`/salary/slips?year=${year}`)).slips,
  annual: async (year: number) => (await apiGet<{ annual: SalaryDoc[] }>(`/salary/annual?year=${year}`)).annual,
  get: async (kind: DocKind, id: number) => (await apiGet<Record<string, SalaryDoc>>(`/salary/${kind}/${id}`))[one(kind)]!,
  save: async (kind: DocKind, id: number, input: Record<string, unknown>) => (await apiSend<Record<string, SalaryDoc>>('PATCH', `/salary/${kind}/${id}`, input))[one(kind)]!,
  remove: (kind: DocKind, id: number) => apiSend<unknown>('DELETE', `/salary/${kind}/${id}`),
  uploadSlip: async (file: File) => (await uploadTo<{ slip: SalaryDoc }>('/slips/upload', file)).slip,
  uploadAnnual: (file: File) => uploadTo<{ annual: SalaryDoc; duplicateOf: number | null }>('/annual/upload', file),
  employers: async () => (await apiGet<{ employers: Employer[] }>('/salary/employers')).employers,
  addEmployer: async (input: { name: string; taxFileNumber?: string | null; companyId?: string | null }) => (await apiSend<{ employer: Employer }>('POST', '/salary/employers', input)).employer,
  saveEmployer: (id: number, input: { name?: string; taxFileNumber?: string | null; companyId?: string | null; active?: boolean }) => apiSend<unknown>('PATCH', `/salary/employers/${id}`, input),
  removeEmployer: (id: number) => apiSend<unknown>('DELETE', `/salary/employers/${id}`),
  /** Only the owner changes payslips. An accountant reads them. */
  canEdit: async () => (await fetchMe()).role === 'owner',
};
export type SalaryApi = typeof salaryApi;

export const fileUrl = (id: number) => `/api/salary/files/${id}/download`;

/** A typed amount in minor units. Empty is null, undefined is not an amount. */
export function typedMinor(text: string): number | null | undefined {
  const clean = text.replace(/[,₪\s]/g, '');
  if (clean === '') return null;
  const m = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!m) return undefined;
  const minor = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || '0');
  return m[1] ? -minor : minor;
}
