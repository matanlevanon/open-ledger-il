import { todayIsrael } from '../../core/db';
import type { Env } from '../../env';
import { documentReaderFor } from '../ai';
import { isDemo } from '../demo/config';
import { type ExtractedSalary, ExtractedSalarySchema } from './types';

export type SalaryDocument = 'slip' | 'form106';

export interface SalaryExtractInput {
  bytes: ArrayBuffer;
  contentType: string;
  filename: string;
  kind: SalaryDocument;
}

/** Reads a payslip or a Form 106. Tests pass a fake. */
export interface SalaryExtractor {
  extract(input: SalaryExtractInput): Promise<ExtractedSalary>;
}

const amount = (description: string) => ({ type: ['string', 'null'], description: `${description}. A plain decimal string, for example "12345.67".` });

const SCHEMA = {
  type: 'object',
  properties: {
    employerName: { type: ['string', 'null'], description: 'The employer (מעסיק), not the employee' },
    employerTaxFile: { type: ['string', 'null'], description: 'The deductions file number (תיק ניכויים)' },
    employerCompanyId: { type: ['string', 'null'], description: 'The company number (ח.פ.)' },
    month: { type: ['string', 'null'], description: 'On a payslip: the salary month as YYYY-MM' },
    year: { type: ['integer', 'null'], description: 'On a Form 106: the tax year' },
    gross: amount('Total gross pay (סה"כ תשלומים, ברוטו)'),
    taxable: amount('Pay liable for income tax (ברוטו למס, הכנסה חייבת). Form 106 field 158 or 172'),
    incomeTax: amount('Income tax withheld (מס הכנסה). Form 106 field 042'),
    nationalInsurance: amount('National insurance withheld from the employee (ביטוח לאומי)'),
    healthTax: amount('Health tax withheld from the employee (מס בריאות, דמי בריאות)'),
    pensionEmployee: amount('Pension, employee part (פנסיה, תגמולים עובד)'),
    studyFundEmployee: amount('Study fund, employee part (קרן השתלמות עובד)'),
    otherDeductions: amount('The sum of every other deduction from pay'),
    net: amount('Net pay to the bank (נטו לתשלום)'),
    usageValues: amount('Usage values added to taxable pay: car, meals, phone (שווי שימוש, זקיפות)'),
    ytdTaxable: amount('Year to date taxable pay (מצטבר חייב במס)'),
    ytdIncomeTax: amount('Year to date income tax (מצטבר מס הכנסה)'),
    creditPoints: { type: ['string', 'null'], description: 'Credit points (נקודות זיכוי), up to 2 decimals' },
  },
  required: [],
} as const;

const PROMPT: Record<SalaryDocument, string> = {
  slip: 'Read this Israeli payslip (תלוש שכר) and call record_salary with its fields for this month. Never return the name or the ID number of the employee. Use null for anything not printed.',
  form106: 'Read this Israeli Form 106 (טופס 106, the yearly salary summary) and call record_salary with its totals for the year. Never return the name or the ID number of the employee. Use null for anything not printed.',
};

/** A demo upload gets one fixed reading, and nothing leaves the Ledger. */
export const DEMO_SALARY = (kind: SalaryDocument, today = todayIsrael()): ExtractedSalary => ({
  employerName: 'Demo Employer (sample reading)',
  ...(kind === 'slip' ? { month: today.slice(0, 7) } : { year: Number(today.slice(0, 4)) - 1 }),
  gross: '10000.00',
  taxable: '10000.00',
  incomeTax: '800.00',
  nationalInsurance: '400.00',
  healthTax: '350.00',
  pensionEmployee: '600.00',
  studyFundEmployee: '250.00',
  otherDeductions: '0.00',
  net: '7600.00',
});

export class AiSalaryExtractor implements SalaryExtractor {
  constructor(
    private readonly env: Env,
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async extract(input: SalaryExtractInput): Promise<ExtractedSalary> {
    if (isDemo(this.env)) return DEMO_SALARY(input.kind);
    const reader = documentReaderFor(this.env, this.fetchFn);
    if (!reader) throw new Error('No document reading key is set.');
    const answer = await reader.read({
      bytes: input.bytes,
      contentType: input.contentType,
      name: 'record_salary',
      description: 'Records the salary fields read from the document.',
      schema: SCHEMA,
      prompt: PROMPT[input.kind],
    });
    const parsed = ExtractedSalarySchema.safeParse(answer);
    if (!parsed.success) throw new Error(`The ${reader.provider} answer does not fit the salary fields.`);
    return parsed.data;
  }
}
