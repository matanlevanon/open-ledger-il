import { all } from '../../core/db';
import { ValidationError } from '../../core/errors';

/**
 * R76 task 2b: payslips next to business income, on request only.
 *
 * Business figures never include payslips. This file is the one place in reports that reads
 * `salary_slips`, and only two screens call it, each when the user ticks "Include payslips":
 * Reports > Income report and Reports > Income by payment method. Nothing here feeds the
 * ceiling, VAT, PCN874, the Unified File, advances, Profit and loss, the accountant pack, or
 * any API or MCP figure for business income. Salary is ILS only.
 */

export interface PayslipOptions {
  includePayslips: boolean;
  /** Empty means every employer. */
  employerIds: number[];
}

/** Reads `includePayslips=true` and the repeatable `employer=<id>` from a query. */
export function payslipOptions(query: (key: string) => string | undefined, queries: (key: string) => string[] | undefined): PayslipOptions {
  const includePayslips = query('includePayslips') === 'true';
  const employerIds = (queries('employer') ?? [])
    .flatMap((v) => v.split(','))
    .filter((v) => v.trim() !== '')
    .map((v) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n <= 0) throw new ValidationError('employer must be a positive whole number.');
      return n;
    });
  return { includePayslips, employerIds: [...new Set(employerIds)] };
}

export interface SalaryRow {
  slipId: number;
  month: string;
  employerId: number;
  employerName: string;
  grossMinor: number;
  incomeTaxMinor: number;
  /** National insurance and health tax withheld together. */
  nationalInsuranceHealthMinor: number;
  netMinor: number;
}

export interface SalaryTotals {
  grossMinor: number;
  incomeTaxMinor: number;
  nationalInsuranceHealthMinor: number;
  netMinor: number;
}

export interface SalarySection {
  /** The employers on this business's payslips, for the employer filter. */
  employers: { id: number; name: string }[];
  /** The employers picked. Empty means all. */
  employerIds: number[];
  rows: SalaryRow[];
  totals: SalaryTotals;
  /**
   * R78: payslips this report did not count, so a zero salary line explains itself.
   * otherMonths: a month outside the period (for the employers picked). incomplete: no month or
   * no employer yet, so no report can place them.
   */
  leftOut: { otherMonths: number; incomplete: number };
}

const zero = (): SalaryTotals => ({ grossMinor: 0, incomeTaxMinor: 0, nationalInsuranceHealthMinor: 0, netMinor: 0 });

function addTo(to: SalaryTotals, r: SalaryTotals): void {
  to.grossMinor += r.grossMinor;
  to.incomeTaxMinor += r.incomeTaxMinor;
  to.nationalInsuranceHealthMinor += r.nationalInsuranceHealthMinor;
  to.netMinor += r.netMinor;
}

/**
 * The payslips of the months the period touches, as the dashboard Salary card counts them: an
 * employer and a month are set. A slip marked as a duplicate of another is left out.
 */
export async function payslipSection(db: D1Database, from: string, to: string, businessId: number, employerIds: number[]): Promise<SalarySection> {
  const employers = await all<{ id: number; name: string }>(
    db,
    `SELECT DISTINCT e.id, e.name FROM employers e JOIN salary_slips s ON s.employer_id = e.id
     WHERE e.business_id = ? AND s.business_id = ? ORDER BY e.name, e.id`,
    businessId,
    businessId,
  );
  const picked = employerIds.length ? `AND s.employer_id IN (${employerIds.map(() => '?').join(', ')})` : '';
  const slips = await all<{
    id: number;
    period_month: string;
    employer_id: number;
    employer_name: string;
    gross_minor: number | null;
    income_tax_minor: number | null;
    national_insurance_minor: number | null;
    health_tax_minor: number | null;
    net_minor: number | null;
  }>(
    db,
    `SELECT s.id, s.period_month, s.employer_id, e.name AS employer_name, s.gross_minor, s.income_tax_minor,
            s.national_insurance_minor, s.health_tax_minor, s.net_minor
     FROM salary_slips s JOIN employers e ON e.id = s.employer_id
     WHERE s.business_id = ? AND s.period_month IS NOT NULL AND s.duplicate_of_id IS NULL
       AND s.period_month BETWEEN ? AND ? ${picked}
     ORDER BY s.period_month, e.name, s.id`,
    businessId,
    from.slice(0, 7),
    to.slice(0, 7),
    ...employerIds,
  );
  const totals = zero();
  const rows = slips.map((s) => {
    const row: SalaryRow = {
      slipId: s.id,
      month: s.period_month,
      employerId: s.employer_id,
      employerName: s.employer_name,
      grossMinor: s.gross_minor ?? 0,
      incomeTaxMinor: s.income_tax_minor ?? 0,
      nationalInsuranceHealthMinor: (s.national_insurance_minor ?? 0) + (s.health_tax_minor ?? 0),
      netMinor: s.net_minor ?? 0,
    };
    addTo(totals, row);
    return row;
  });
  const counts = await all<{ other_months: number; incomplete: number }>(
    db,
    `SELECT
       SUM(CASE WHEN s.employer_id IS NOT NULL AND s.period_month IS NOT NULL
                 AND s.period_month NOT BETWEEN ? AND ? ${picked} THEN 1 ELSE 0 END) AS other_months,
       SUM(CASE WHEN s.employer_id IS NULL OR s.period_month IS NULL THEN 1 ELSE 0 END) AS incomplete
     FROM salary_slips s WHERE s.business_id = ? AND s.duplicate_of_id IS NULL`,
    from.slice(0, 7),
    to.slice(0, 7),
    ...employerIds,
    businessId,
  );
  const leftOut = { otherMonths: counts[0]?.other_months ?? 0, incomplete: counts[0]?.incomplete ?? 0 };
  return { employers, employerIds, rows, totals, leftOut };
}

export interface SalaryByEmployer extends SalaryTotals {
  employerId: number;
  employerName: string;
  slips: number;
}

/** One line per employer, for Income by payment method. R79: ranked by gross, the income figure. */
export function salaryByEmployer(section: SalarySection): SalaryByEmployer[] {
  const map = new Map<number, SalaryByEmployer>();
  for (const r of section.rows) {
    const e = map.get(r.employerId) ?? { employerId: r.employerId, employerName: r.employerName, slips: 0, ...zero() };
    e.slips += 1;
    addTo(e, r);
    map.set(r.employerId, e);
  }
  return [...map.values()].sort((a, b) => b.grossMinor - a.grossMinor);
}

/** The salary part of Reports > Income report, below business income. */
export interface IncomeSalary extends SalarySection {
  /** R78: the three totals lines. Business income as the report totals it, unchanged by payslips. */
  businessIlsMinor: number;
  /** Gross salary of the payslips counted. */
  salaryIlsMinor: number;
  /** Business income as the report totals it (VAT included), plus gross salary. */
  combinedIlsMinor: number;
  /** For a business that charges VAT: business income before VAT, plus gross salary. */
  combinedBeforeVatIlsMinor: number | null;
}

export function incomeSalary(section: SalarySection, business: { totalIlsMinor: number; totalBeforeVatIlsMinor: number; vatRegistered: boolean }): IncomeSalary {
  return {
    ...section,
    businessIlsMinor: business.totalIlsMinor,
    salaryIlsMinor: section.totals.grossMinor,
    combinedIlsMinor: business.totalIlsMinor + section.totals.grossMinor,
    combinedBeforeVatIlsMinor: business.vatRegistered ? business.totalBeforeVatIlsMinor + section.totals.grossMinor : null,
  };
}

/**
 * The salary part of Reports > Income by payment method: one row per employer.
 * R79: gross, as in the Income report, so "Total income, business and salary" is built the same
 * way in both. Net, income tax and national insurance show under each row as detail.
 */
export interface PaymentMethodSalary {
  employers: SalarySection['employers'];
  employerIds: number[];
  rows: SalaryByEmployer[];
  totals: SalaryTotals;
  leftOut: SalarySection['leftOut'];
  /** R78: the business total of the report, unchanged by payslips. */
  businessIlsMinor: number;
  /** Gross salary, as in the Income report. */
  salaryIlsMinor: number;
  /** The business total of the report plus gross salary. */
  combinedIlsMinor: number;
}

export function paymentMethodSalary(section: SalarySection, businessIlsMinor: number): PaymentMethodSalary {
  return {
    employers: section.employers,
    employerIds: section.employerIds,
    rows: salaryByEmployer(section),
    totals: section.totals,
    leftOut: section.leftOut,
    businessIlsMinor,
    salaryIlsMinor: section.totals.grossMinor,
    combinedIlsMinor: businessIlsMinor + section.totals.grossMinor,
  };
}
