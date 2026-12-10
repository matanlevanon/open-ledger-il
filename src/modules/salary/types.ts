import { z } from 'zod';

/** R70 task 8b: the owner's own salary slips. Dashboard only: no report, export or pack reads them. */

export const SLIP_STATUSES = ['new', 'filed', 'returned'] as const;
export type SlipStatus = (typeof SLIP_STATUSES)[number];

/** The money fields a payslip and a Form 106 share: API name to column. ILS minor units. */
export const AMOUNTS = {
  gross: 'gross_minor',
  taxable: 'taxable_minor',
  incomeTax: 'income_tax_minor',
  nationalInsurance: 'national_insurance_minor',
  healthTax: 'health_tax_minor',
  pensionEmployee: 'pension_employee_minor',
  studyFundEmployee: 'study_fund_employee_minor',
  otherDeductions: 'other_deductions_minor',
  net: 'net_minor',
  usageValues: 'usage_values_minor',
} as const;
/** Only a payslip prints these. */
export const YTD_AMOUNTS = { ytdTaxable: 'ytd_taxable_minor', ytdIncomeTax: 'ytd_income_tax_minor' } as const;

export type AmountKey = keyof typeof AMOUNTS;
export type YtdKey = keyof typeof YTD_AMOUNTS;
export const AMOUNT_KEYS = Object.keys(AMOUNTS) as AmountKey[];
export const YTD_KEYS = Object.keys(YTD_AMOUNTS) as YtdKey[];
export const DEDUCTION_KEYS = ['incomeTax', 'nationalInsurance', 'healthTax', 'pensionEmployee', 'studyFundEmployee', 'otherDeductions'] as const satisfies readonly AmountKey[];

type AmountColumns = { [K in AmountKey as (typeof AMOUNTS)[K]]: number | null };

export interface EmployerRow {
  id: number;
  business_id: number;
  name: string;
  tax_file_number: string | null;
  company_id: string | null;
  active: number;
}

interface SlipBase extends AmountColumns {
  id: number;
  business_id: number;
  employer_id: number | null;
  employer_name?: string | null;
  file_id: number | null;
  status: SlipStatus;
  credit_points: string | null;
  read_status: 'read' | 'failed' | null;
  extracted_json: string | null;
  notes: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SlipRow extends SlipBase {
  period_month: string | null;
  duplicate_of_id: number | null;
  ytd_taxable_minor: number | null;
  ytd_income_tax_minor: number | null;
}

export interface AnnualRow extends SlipBase {
  year: number | null;
}

export interface SalaryFileRow {
  id: number;
  business_id: number;
  r2_key: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
}

// ---- What the reader answers ------------------------------------------------

const major = z
  .string()
  .trim()
  .transform((v) => v.replace(/[₪,\s]/g, ''))
  .pipe(z.string().regex(/^-?\d+(\.\d{1,2})?$/))
  .nullable()
  .optional()
  .catch(null);
const text = z.string().trim().min(1).nullable().optional().catch(null);

export const ExtractedSalarySchema = z.object({
  employerName: text,
  employerTaxFile: text,
  employerCompanyId: text,
  /** YYYY-MM on a payslip. */
  month: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable().optional().catch(null),
  /** The tax year on a Form 106. */
  year: z.number().int().min(2000).max(2100).nullable().optional().catch(null),
  ...(Object.fromEntries([...AMOUNT_KEYS, ...YTD_KEYS].map((k) => [k, major])) as Record<AmountKey | YtdKey, typeof major>),
  creditPoints: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/).nullable().optional().catch(null),
});
export type ExtractedSalary = z.infer<typeof ExtractedSalarySchema>;

// ---- What the screens send --------------------------------------------------

export const EmployerInput = z.object({
  name: z.string().trim().min(1).max(200),
  taxFileNumber: z.string().trim().max(20).nullish(),
  companyId: z.string().trim().max(20).nullish(),
});
export const EmployerUpdate = EmployerInput.partial().extend({ active: z.boolean().optional() });

const minor = z.number().int().min(-1_000_000_000_00).max(1_000_000_000_00).nullable().optional();
const amounts = Object.fromEntries(AMOUNT_KEYS.map((k) => [k, minor])) as Record<AmountKey, typeof minor>;
const ytd = Object.fromEntries(YTD_KEYS.map((k) => [k, minor])) as Record<YtdKey, typeof minor>;
const common = {
  employerId: z.number().int().positive().nullable().optional(),
  creditPoints: z
    .string()
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, 'Credit points are a number with up to 2 decimals.')
    .nullable()
    .optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  status: z.enum(SLIP_STATUSES).optional(),
};
export const SlipUpdate = z.object({
  ...common,
  ...amounts,
  ...ytd,
  periodMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'The month is YYYY-MM.')
    .nullable()
    .optional(),
});
export const AnnualUpdate = z.object({ ...common, ...amounts, year: z.number().int().min(2000).max(2100).nullable().optional() });
export type SlipUpdate = z.infer<typeof SlipUpdate>;
export type AnnualUpdate = z.infer<typeof AnnualUpdate>;
