import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { FakeSalaryExtractor } from '../../../src/modules/salary/fakes';
import { createSalaryModule } from '../../../src/modules/salary';
import { createDashboardModule } from '../../../src/modules/dashboard';
import { AiSalaryExtractor } from '../../../src/modules/salary/extractor';
import { type ExtractedSalary, ExtractedSalarySchema } from '../../../src/modules/salary/types';
import { salaryYear } from '../../../src/modules/salary/service';

/** R70 task 8b. Fictional employers only. */
const ALPHA: ExtractedSalary = {
  employerName: 'Orchid Example Ltd',
  employerTaxFile: '900000001',
  month: '2026-10',
  gross: '10000.00',
  taxable: '10400.00',
  incomeTax: '800.00',
  nationalInsurance: '400.00',
  healthTax: '350.00',
  pensionEmployee: '600.00',
  studyFundEmployee: '250.00',
  otherDeductions: '0',
  net: '7600.00',
  usageValues: '400.00',
  creditPoints: '2.25',
  ytdTaxable: '104000.00',
  ytdIncomeTax: '8000.00',
};

const extractor = new FakeSalaryExtractor({
  'a.pdf': ALPHA,
  'a-again.pdf': ALPHA,
  'b.pdf': { ...ALPHA, employerName: 'Cedar Sample School', employerTaxFile: '900000002', gross: '2000.00', taxable: null, incomeTax: '300.00', net: '1500.00', nationalInsurance: null, healthTax: null, pensionEmployee: null, studyFundEmployee: null },
  '106.pdf': { employerName: 'Orchid Example Ltd', year: 2026, gross: '120000.00', taxable: '124000.00', incomeTax: '9600.00' },
});
const app = createApp({ modules: [createSalaryModule(() => extractor), createDashboardModule({ today: () => '2026-11-15' })] });

const call = (path: string, init: RequestInit = {}, extra: Record<string, unknown> = {}) => app.request(`/api${path}`, init, { ...env, ...extra });
const send = (method: string, path: string, body: unknown) => call(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
let n = 0;
async function upload(name: string, path = '/salary/slips/upload', type = 'application/pdf', content?: string) {
  const form = new FormData();
  form.append('file', new File([content ?? `file ${(n += 1)}`], name, { type }));
  const res = await call(path, { method: 'POST', body: form });
  return { status: res.status, body: (await res.json()) as any };
}
const body = async (res: Response | Promise<Response>) => (await (await res).json()) as any;

beforeEach(async () => {
  for (const t of ['salary_slips', 'salary_annual_106', 'salary_files', 'employers']) await run(env.DB, `DELETE FROM ${t}`);
});

describe('payslip upload', () => {
  it('maps every field the reader found, and adds the employer', async () => {
    const { status, body: b } = await upload('a.pdf');
    expect(status).toBe(201);
    expect(b.slip).toMatchObject({
      status: 'new',
      read_status: 'read',
      employer_name: 'Orchid Example Ltd',
      period_month: '2026-10',
      gross_minor: 1000000,
      taxable_minor: 1040000,
      income_tax_minor: 80000,
      national_insurance_minor: 40000,
      health_tax_minor: 35000,
      pension_employee_minor: 60000,
      study_fund_employee_minor: 25000,
      other_deductions_minor: 0,
      net_minor: 760000,
      usage_values_minor: 40000,
      credit_points: '2.25',
      ytd_taxable_minor: 10400000,
      ytd_income_tax_minor: 800000,
      net_warning: false,
    });
    expect(JSON.parse(b.slip.extracted_json).gross).toBe('10000.00');
    expect(await all(env.DB, 'SELECT name, tax_file_number FROM employers')).toEqual([{ name: 'Orchid Example Ltd', tax_file_number: '900000001' }]);
  });

  it('keeps a file it cannot read as an empty payslip', async () => {
    const { status, body: b } = await upload('unknown.pdf');
    expect(status).toBe(201);
    expect(b.slip).toMatchObject({ read_status: 'failed', employer_id: null, period_month: null, gross_minor: null, net_warning: false });
  });

  it('refuses a file that is not a PDF or an image', async () => {
    expect((await upload('a.html', '/salary/slips/upload', 'text/html')).status).toBe(400);
  });

  it('drops a value that is not an amount', () => {
    expect(ExtractedSalarySchema.parse({ employerName: 'X', gross: '₪1,234.50', net: 'n/a', month: '10/2026' })).toMatchObject({ gross: '1234.50', net: null, month: null });
  });

  it('asks the reader for a payslip, never for the employee', async () => {
    let sent = '';
    const fetchFn = (async (_u: unknown, init?: RequestInit) => {
      sent = String(init?.body);
      return new Response('{}', { status: 400 });
    }) as typeof fetch;
    await new AiSalaryExtractor({ ...env, ANTHROPIC_API_KEY: 'test-not-a-key' } as never, fetchFn)
      .extract({ bytes: new ArrayBuffer(4), contentType: 'application/pdf', filename: 'x.pdf', kind: 'slip' })
      .catch(() => null);
    expect(sent).toContain('תלוש שכר');
    expect(sent).toContain('Never return the name or the ID number');
  });

  it('serves the file back to the owner', async () => {
    const { body: b } = await upload('a.pdf', undefined, undefined, 'bytes of a');
    const res = await call(`/salary/files/${b.slip.file_id}/download`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('bytes of a');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });
});

describe('the checks', () => {
  it('warns when gross minus the deductions misses net by more than 1 ILS, and still saves', async () => {
    const { body: b } = await upload('a.pdf');
    const near = await body(send('PATCH', `/salary/slips/${b.slip.id}`, { net: 759900 }));
    expect(near.slip).toMatchObject({ net_difference_minor: 100, net_warning: false });
    const off = await send('PATCH', `/salary/slips/${b.slip.id}`, { net: 759899, status: 'filed' });
    expect(off.status).toBe(200);
    expect((await body(off)).slip).toMatchObject({ net_warning: true, status: 'filed' });
  });

  it('marks a second payslip of one employer and month as a duplicate', async () => {
    const one = (await upload('a.pdf')).body.slip;
    const two = (await upload('a-again.pdf')).body.slip;
    expect(two).toMatchObject({ duplicate_of_id: one.id, period_month: null });
    expect((await send('PATCH', `/salary/slips/${two.id}`, { periodMonth: '2026-10' })).status).toBe(409);
    const moved = await body(send('PATCH', `/salary/slips/${two.id}`, { periodMonth: '2026-09' }));
    expect(moved.slip).toMatchObject({ period_month: '2026-09', duplicate_of_id: null });
  });

  it('files a payslip only with an employer and a month, and a filed one does not delete', async () => {
    const empty = (await upload('unknown.pdf')).body.slip;
    expect((await send('PATCH', `/salary/slips/${empty.id}`, { status: 'filed' })).status).toBe(400);
    expect((await call(`/salary/slips/${empty.id}`, { method: 'DELETE' })).status).toBe(200);
    const slip = (await upload('a.pdf')).body.slip;
    await send('PATCH', `/salary/slips/${slip.id}`, { status: 'filed' });
    expect((await call(`/salary/slips/${slip.id}`, { method: 'DELETE' })).status).toBe(409);
  });

  it('deletes an employer no payslip uses, and switches off one that is used', async () => {
    const { employer } = await body(send('POST', '/salary/employers', { name: 'Willow Sample' }));
    expect((await call(`/salary/employers/${employer.id}`, { method: 'DELETE' })).status).toBe(200);
    const slip = (await upload('a.pdf')).body.slip;
    const refused = await call(`/salary/employers/${slip.employer_id}`, { method: 'DELETE' });
    expect(refused.status).toBe(409);
    expect((await body(refused)).error.code).toBe('in_use');
    expect((await body(send('PATCH', `/salary/employers/${slip.employer_id}`, { active: false }))).employer.active).toBe(0);
  });

  it('audits the change without the amounts', async () => {
    const slip = (await upload('a.pdf')).body.slip;
    await send('PATCH', `/salary/slips/${slip.id}`, { gross: 1234567 });
    const rows = await all(env.DB, "SELECT * FROM audit_log WHERE action LIKE 'salary_slip.%' OR action LIKE 'salary_file.%'");
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(rows)).not.toContain('1234567');
  });
});

describe('Form 106', () => {
  it('replaces the payslips of its year, and shows the difference', async () => {
    await upload('a.pdf');
    const { body: b } = await upload('106.pdf', '/salary/annual/upload');
    expect(b.annual).toMatchObject({ year: 2026, slips: { count: 1, taxableMinor: 1040000 }, difference: { taxableMinor: 11360000, incomeTaxMinor: 880000 } });
    expect(await salaryYear(env.DB, 1, 2026)).toMatchObject({ taxableMinor: 12400000, incomeTaxMinor: 960000, employers: [{ from106: true, slips: 1 }] });
    const again = await upload('106.pdf', '/salary/annual/upload');
    expect(again.body.duplicateOf).toBe(b.annual.id);
    expect((await call(`/salary/annual/${b.annual.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await salaryYear(env.DB, 1, 2026))!.taxableMinor).toBe(1040000);
  });
});

describe('the dashboard', () => {
  it('totals the year, splits it by employer, and hints at tax coordination', async () => {
    await upload('a.pdf');
    await upload('b.pdf');
    const d = await body(call('/dashboard'));
    expect(d.cards.salary).toMatchObject({
      year: 2026,
      grossMinor: 1200000,
      // The second slip prints no taxable amount, so its gross counts.
      taxableMinor: 1240000,
      incomeTaxMinor: 110000,
      nationalInsuranceMinor: 75000,
      netMinor: 910000,
      overlapMonths: ['2026-10'],
    });
    expect(d.cards.salary.employers.map((e: any) => [e.name, e.grossMinor])).toEqual([
      ['Orchid Example Ltd', 1000000],
      ['Cedar Sample School', 200000],
    ]);
    const y = d.figures.yearIncome;
    expect(y).toMatchObject({ year: 2026, salaryIlsMinor: 1240000 });
    expect(y.totalIlsMinor).toBe(y.businessIlsMinor + 1240000);
  });

  it('shows nothing without payslips, and last year stays out', async () => {
    const none = await body(call('/dashboard'));
    expect(none.cards.salary).toBeNull();
    expect(none.figures.yearIncome).toBeUndefined();
    const slip = (await upload('a.pdf')).body.slip;
    await send('PATCH', `/salary/slips/${slip.id}`, { periodMonth: '2025-10' });
    expect((await body(call('/dashboard'))).cards.salary).toBeNull();
  });
});

describe('who reads payslips', () => {
  it('an accountant with income reads them and changes nothing, an assistant reads none', async () => {
    const slip = (await upload('a.pdf')).body.slip;
    const users = [
      ['noauto-sal-cpa@example.com', 'accountant'],
      ['noauto-sal-help@example.com', 'assistant'],
    ] as const;
    for (const [email, role] of users) {
      await run(env.DB, "INSERT OR IGNORE INTO users (email, role) VALUES (?, 'accountant')", email);
      const id = (await first<{ id: number }>(env.DB, 'SELECT id FROM users WHERE email = ?', email))!.id;
      await run(env.DB, 'INSERT OR IGNORE INTO user_businesses (user_id, business_id, role) VALUES (?, 1, ?)', id, role);
      if (role === 'accountant') await run(env.DB, "INSERT OR REPLACE INTO user_features (user_id, feature, enabled) VALUES (?, 'income_documents', 1)", id);
    }
    const as = (email: string, path: string, init: RequestInit = {}) => call(path, init, { DEV_AUTH_EMAIL: email });
    const [cpa, help] = users.map(([e]) => e) as [string, string];
    expect((await as(cpa, '/salary/slips')).status).toBe(200);
    expect((await as(cpa, `/salary/files/${slip.file_id}/download`)).status).toBe(200);
    expect((await as(cpa, `/salary/slips/${slip.id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await as(help, '/salary/slips')).status).toBe(403);
    expect((await as(help, `/salary/files/${slip.file_id}/download`)).status).toBe(403);
    const d = await body(as(help, '/dashboard'));
    expect(d.cards.salary).toBeUndefined();
    expect(d.figures.yearIncome).toBeUndefined();
  });
});
