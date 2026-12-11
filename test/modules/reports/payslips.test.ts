import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { createApp } from '../../../src/index';
import { ceilingMeter } from '../../../src/modules/ceiling/meter';
import { createReportsModule } from '../../../src/modules/reports';
import { vatDueIn } from '../../../src/modules/vat-report/source';
import { OWNER_ACTOR, db, makeDraft } from '../../helpers';

/** R76 task 2b: payslips in Reports > Income report and Income by payment method, opt-in only. */

const FROM = '2031-03-01';
const TO = '2031-04-30';
const PERIOD = `from=${FROM}&to=${TO}`;
let north = 0;
let south = 0;

async function api(path: string) {
  return createApp({ modules: [createReportsModule()] }).request(`/api/reports${path}`, {}, { ...env, DEV_AUTH_EMAIL: 'owner@example.com' });
}
async function json<T>(path: string): Promise<T> {
  const res = await api(path);
  expect(res.status, path).toBe(200);
  return res.json<T>();
}

interface IncomeBody {
  totalIlsMinor: number;
  salary?: {
    employers: { id: number; name: string }[];
    rows: { month: string; employerName: string; grossMinor: number; netMinor: number }[];
    totals: { grossMinor: number; incomeTaxMinor: number; nationalInsuranceHealthMinor: number; netMinor: number };
    combinedIlsMinor: number;
  };
}
interface MethodBody {
  rows: { key: string; cells: Record<string, unknown> }[];
  totals: { ils: number };
  salary?: { rows: { employerName: string; netMinor: number; grossMinor: number }[]; combinedIlsMinor: number };
}

beforeAll(async () => {
  const id = await makeDraft({ seriesId: '400', totalMinor: 500000, payments: [{ amountMinor: 500000, method: 'bank_transfer', paidOn: '2031-03-05' }] });
  await run(db(), "UPDATE documents SET date = '2031-03-05' WHERE id = ?", id);
  await finalizeDocument(db(), id, { actor: OWNER_ACTOR });
  north = (await run(db(), "INSERT INTO employers (business_id, name) VALUES (1, 'North Example Ltd')")).lastRowId;
  south = (await run(db(), "INSERT INTO employers (business_id, name) VALUES (1, 'South Example Ltd')")).lastRowId;
  const slip = (employer: number, month: string, gross: number, tax: number, ni: number, health: number, net: number) =>
    run(
      db(),
      `INSERT INTO salary_slips (business_id, employer_id, period_month, status, gross_minor, income_tax_minor, national_insurance_minor, health_tax_minor, net_minor)
       VALUES (1, ?, ?, 'filed', ?, ?, ?, ?, ?)`,
      employer,
      month,
      gross,
      tax,
      ni,
      health,
      net,
    );
  await slip(north, '2031-03', 1000000, 150000, 50000, 30000, 770000);
  await slip(north, '2031-04', 1000000, 150000, 50000, 30000, 770000);
  await slip(south, '2031-04', 400000, 20000, 10000, 10000, 360000);
  await slip(south, '2031-06', 999999, 1, 1, 1, 999996); // outside the period
});

describe('R76: payslips in the Income report', () => {
  it('income report hides payslips by default', async () => {
    const body = await json<IncomeBody>(`/income?${PERIOD}`);
    expect(body.salary).toBeUndefined();
    expect(body.totalIlsMinor).toBe(500000);
    const csv = await (await api(`/income.csv?${PERIOD}`)).text();
    expect(csv).not.toContain('Salary');
  });

  it('checkbox adds a salary section with its own totals', async () => {
    const body = await json<IncomeBody>(`/income?${PERIOD}&includePayslips=true`);
    expect(body.totalIlsMinor).toBe(500000);
    expect(body.salary!.rows.map((r) => `${r.month} ${r.employerName}`)).toEqual(['2031-03 North Example Ltd', '2031-04 North Example Ltd', '2031-04 South Example Ltd']);
    expect(body.salary!.totals).toEqual({ grossMinor: 2400000, incomeTaxMinor: 320000, nationalInsuranceHealthMinor: 180000, netMinor: 1900000 });
    expect(body.salary!.employers.map((e) => e.name)).toEqual(['North Example Ltd', 'South Example Ltd']);
  });

  it('combined total equals business plus salary', async () => {
    const body = await json<IncomeBody>(`/income?${PERIOD}&includePayslips=true`);
    expect(body.salary!.combinedIlsMinor).toBe(body.totalIlsMinor + body.salary!.totals.grossMinor);
  });

  it('employer filter keeps only that employer', async () => {
    const body = await json<IncomeBody>(`/income?${PERIOD}&includePayslips=true&employer=${south}`);
    expect(body.salary!.rows.map((r) => r.employerName)).toEqual(['South Example Ltd']);
    expect(body.salary!.totals.grossMinor).toBe(400000);
    expect(body.salary!.employers).toHaveLength(2);
    const both = await json<IncomeBody>(`/income?${PERIOD}&includePayslips=true&employer=${south}&employer=${north}`);
    expect(both.salary!.rows).toHaveLength(3);
    expect((await api(`/income?${PERIOD}&includePayslips=true&employer=x`)).status).toBe(400);
  });

  it('export follows the checkbox and filter', async () => {
    const csv = await (await api(`/income.csv?${PERIOD}&includePayslips=true&employer=${north}`)).text();
    const business = csv.indexOf('Receipt');
    const salary = csv.indexOf('Salary (payslips)');
    expect(business).toBeGreaterThan(-1);
    expect(salary).toBeGreaterThan(business);
    expect(csv).toContain('North Example Ltd');
    expect(csv).not.toContain('South Example Ltd');
    expect(csv).toContain('"Total income, business and salary",,25000.00');
    const xlsx = await api(`/income.xlsx?${PERIOD}&includePayslips=true`);
    expect(xlsx.status).toBe(200);
  });

  it('payment method report shows a salary row per employer only when included', async () => {
    const plain = await json<MethodBody>(`/r/income-by-payment-method?${PERIOD}`);
    expect(plain.salary).toBeUndefined();
    const withSalary = await json<MethodBody>(`/r/income-by-payment-method?${PERIOD}&includePayslips=true`);
    expect(withSalary.rows).toEqual(plain.rows);
    expect(withSalary.totals).toEqual(plain.totals);
    expect(withSalary.salary!.rows.map((r) => [r.employerName, r.netMinor, r.grossMinor])).toEqual([
      ['North Example Ltd', 1540000, 2000000],
      ['South Example Ltd', 360000, 400000],
    ]);
    expect(withSalary.salary!.combinedIlsMinor).toBe(plain.totals.ils + 1900000);
    const csv = await (await api(`/r/income-by-payment-method/csv?${PERIOD}&includePayslips=true&employer=${south}`)).text();
    expect(csv).toContain('Salary: South Example Ltd');
    expect(csv).not.toContain('North Example Ltd');
    const plainCsv = await (await api(`/r/income-by-payment-method/csv?${PERIOD}`)).text();
    expect(plainCsv).not.toContain('Salary');
  });

  it('ceiling and vat ignore payslips even when the income report includes them', async () => {
    const before = JSON.stringify([await ceilingMeter(db(), TO, 1), await vatDueIn(db(), { from: FROM, to: TO }, 1)]);
    await json<IncomeBody>(`/income?${PERIOD}&includePayslips=true`);
    await json<MethodBody>(`/r/income-by-payment-method?${PERIOD}&includePayslips=true`);
    const after = JSON.stringify([await ceilingMeter(db(), TO, 1), await vatDueIn(db(), { from: FROM, to: TO }, 1)]);
    expect(after).toBe(before);
    expect(before).not.toContain('2400000');
  });
});
