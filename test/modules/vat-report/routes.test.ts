import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { createDashboardModule } from '../../../src/modules/dashboard';
import { FakePdfEngine } from '../../../src/modules/pdf';
import { buildAccountantPack } from '../../../src/modules/reports/pack';
import { createVatReportModule } from '../../../src/modules/vat-report';
import { OWNER } from '../businesses/helpers';
import { db } from '../../helpers';
import { invoice, vatBusiness, vatExpense } from './helpers';

const TODAY = '2026-11-10';
const CPA = 'noauto-vat-cpa@example.com';
const app = createApp({ modules: [createVatReportModule({ today: () => TODAY, engineFor: () => new FakePdfEngine() }), createDashboardModule({ today: () => TODAY })] });

async function call(method: string, path: string, body?: unknown, email = OWNER, businessId = 1) {
  const headers: Record<string, string> = { 'X-Business-Id': String(businessId) };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  return app.request(`/api${path}`, { method, headers, body: payload }, { ...env, DEV_AUTH_EMAIL: email });
}
const json = async (method: string, path: string, body?: unknown, email = OWNER, businessId = 1) => {
  const res = await call(method, path, body, email, businessId);
  return { status: res.status, body: (await res.json()) as any };
};
const form = (fields: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeAll(async () => {
  await run(db(), "INSERT INTO businesses (id, name_en, entity_type, tax_id) VALUES (3, 'Patur', 'osek_patur', '123456782')");
  await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (3, 'patur', '2020-01-01')");
  await json('GET', '/vat-report/filings');
  await run(db(), "INSERT INTO user_businesses (user_id, business_id, role) SELECT id, 3, 'owner' FROM users WHERE email = ? AND NOT EXISTS (SELECT 1 FROM user_businesses WHERE business_id = 3)", OWNER);
  const { lastRowId: cpa } = await run(db(), "INSERT INTO users (email, name, role) VALUES (?, 'CPA', 'accountant')", CPA);
  await run(db(), "INSERT OR IGNORE INTO user_businesses (user_id, business_id, role) VALUES (?, 1, 'accountant')", cpa);
  await run(db(), "INSERT OR REPLACE INTO user_features (user_id, feature, enabled) VALUES (?, 'reports', 1)", cpa);
  await vatBusiness(1);
  await invoice(1, '2026-09-20', 400_000, 72_000);
  await invoice(1, '2026-10-05', 600_000, 108_000);
  await vatExpense(1, '2026-10-12', 18_000);
  await vatExpense(1, '2026-10-13', 9_000, 'new');
});

describe('R74: the VAT report routes', () => {
  it('shows the last period that ended, with its figures, due date and warnings', async () => {
    const { status, body } = await json('GET', '/vat-report');
    expect(status).toBe(200);
    expect(body.report).toMatchObject({
      period: { key: '202610', from: '2026-09-01', to: '2026-10-31', reporting: 'bimonthly', ended: true },
      corporateNumber: '514713288',
      figures: { incomeItems: [{ income: 10000, vatRate: 18, incomeVat: 1800 }], expenseVat: 270, totalVat: 1530, reportType: 1 },
      deadline: { date: '2026-11-16', estimated: false },
      filing: null,
      changes: [],
    });
    expect(body.report.warnings.map((w: any) => w.code)).toEqual(['new_expenses']);
    expect(body.report.sales).toHaveLength(2);
    expect(body.report.inputs).toHaveLength(2);
    expect(body.periods[0]).toMatchObject({ key: '202612', ended: false });
    expect(body.periods).toHaveLength(7);
  });

  it('warns about a period that has not ended', async () => {
    const { body } = await json('GET', '/vat-report?period=202611');
    expect(body.report.period).toMatchObject({ key: '202612', ended: false });
    expect(body.report.warnings.map((w: any) => w.code)).toContain('period_open');
  });

  it('warns on a refund and for the detailed report', async () => {
    await run(db(), 'UPDATE businesses SET vat_detailed_track = 1 WHERE id = 1');
    await vatExpense(1, '2026-07-02', 50_000);
    const { body } = await json('GET', '/vat-report?period=202608');
    expect(body.report.figures).toMatchObject({ reportType: 2, totalVat: 500 });
    expect(body.report.warnings.map((w: any) => w.code)).toEqual(['detailed_track', 'refund_detail']);
    await run(db(), 'UPDATE businesses SET vat_detailed_track = 0 WHERE id = 1');
  });

  it('a patur business has no report', async () => {
    expect((await json('GET', '/vat-report', undefined, OWNER, 3)).status).toBe(409);
  });

  it('refuses a bad period', async () => {
    expect((await json('GET', '/vat-report?period=2026-10')).status).toBe(400);
  });

  it('exports the exact input of the API for the accountant software', async () => {
    const res = await call('GET', '/vat-report/report.json?period=202610');
    expect(res.headers.get('content-disposition')).toContain('vat-report-202610.json');
    expect(await res.json()).toEqual({
      BookkeepingCorporateNumber: 0,
      CorporateNumber: 514713288,
      ReportPeriod: 202610,
      ReportType: 1,
      TotalVAT: 1530,
      ExemptIncome: 0,
      AssetVAT: 0,
      ExpenseVAT: 270,
      PaymentMethod: 0,
      NumberOfPayments: 0,
      IncomeItems: [{ Income: 10000, VATRate: 18, IncomeVAT: 1800 }],
    });
  });

  it('exports CSV, XLSX and PDF in both languages', async () => {
    const csv = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(await (await call('GET', '/vat-report/report.csv?lang=he')).arrayBuffer());
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('עסקאות חייבות,10000');
    expect((await call('GET', '/vat-report/report.xlsx')).status).toBe(200);
    const pdf = await (await call('GET', '/vat-report/report.pdf?lang=he')).text();
    expect(pdf).toContain('dir="rtl"');
    expect(pdf).toContain('₪1,530');
    expect(await (await call('GET', '/vat-report/report.pdf')).text()).toContain('Total to pay');
  });

  it('marks a period as filed with the figures, the reference and a file, once', async () => {
    const file = new File([new Uint8Array([37, 80, 68, 70])], 'receipt.pdf', { type: 'application/pdf' });
    const done = await json('POST', '/vat-report/filings', form({ period: '202610', filedOn: '2026-11-09', reference: '12345', paymentMinor: '153000', file }));
    expect(done.status).toBe(201);
    expect(done.body.report.filing).toMatchObject({ filedOn: '2026-11-09', reference: '12345', paymentMinor: 153000, fileName: 'receipt.pdf', figures: { income: 10000, signedTotal: 1530 } });
    const again = await json('POST', '/vat-report/filings', form({ period: '202610', filedOn: '2026-11-09' }));
    expect(again.status).toBe(409);
    const got = await call('GET', `/vat-report/filings/${done.body.report.filing.id}/file`);
    expect(got.headers.get('content-type')).toBe('application/pdf');
    await got.arrayBuffer();
    expect((await first<{ action: string }>(db(), "SELECT action FROM audit_log WHERE action = 'vat_report.filed'"))?.action).toBe('vat_report.filed');
  });

  it('figures changed after filing', async () => {
    await vatExpense(1, '2026-10-20', 10_000);
    const { body } = await json('GET', '/vat-report?period=202610');
    expect(body.report.changes).toEqual([
      { field: 'expenseVat', filed: 270, now: 370 },
      { field: 'signedTotal', filed: 1530, now: 1430 },
    ]);
    const dash = await json('GET', '/dashboard');
    expect(dash.body.vatReport).toMatchObject({ filed: true, changed: [{ period: '202610' }] });
    expect(dash.body.vatDue.period).toMatchObject({ key: '202612', reportDue: '2027-01-18', estimated: false });
  });

  it('refuses to file an open period, a future date, or a wrong file', async () => {
    expect((await json('POST', '/vat-report/filings', form({ period: '202612', filedOn: '2026-11-10' }))).status).toBe(409);
    expect((await json('POST', '/vat-report/filings', form({ period: '202608', filedOn: '2026-11-11' }))).status).toBe(400);
    const file = new File(['x'], 'a.exe', { type: 'application/x-msdownload' });
    expect((await json('POST', '/vat-report/filings', form({ period: '202608', filedOn: '2026-09-11', file }))).status).toBe(400);
  });

  it('an accountant reads the report and never marks it as filed', async () => {
    expect((await json('GET', '/vat-report', undefined, CPA)).status).toBe(200);
    expect((await json('POST', '/vat-report/filings', form({ period: '202608', filedOn: '2026-09-11' }), CPA)).status).toBe(403);
    expect((await json('PUT', '/vat-report/settings', { alerts: false }, CPA)).status).toBe(403);
    expect((await json('POST', '/vat-report/deadlines', { period: '202701', kind: 'withholding', dueDate: '2027-02-16' }, CPA)).status).toBe(403);
  });

  it('undo removes the mark and its file', async () => {
    const { id, file_key } = (await first<{ id: number; file_key: string }>(db(), 'SELECT id, file_key FROM vat_report_filings'))!;
    expect((await json('DELETE', `/vat-report/filings/${id}`, undefined, OWNER, 3)).status).toBe(404);
    expect((await json('DELETE', `/vat-report/filings/${id}`)).status).toBe(200);
    expect(await all(db(), 'SELECT id FROM vat_report_filings')).toEqual([]);
    expect(await env.FILES.head(file_key)).toBeNull();
  });

  it('saves the settings, and an advance needs a rate', async () => {
    const saved = await json('PUT', '/vat-report/settings', { alerts: false, alertDays: [2, 10], detailedTrack: true, advance: { on: true, reporting: 'monthly', rate: 6.5 } });
    expect(saved.body).toMatchObject({ alerts: false, alertDays: [10, 2], detailedTrack: true, next: { deadline: { date: '2026-11-23' } }, advance: { on: true, reporting: 'monthly', rate: 6.5 } });
    expect((await json('PUT', '/vat-report/settings', { advance: { on: true, reporting: 'monthly', rate: null } })).status).toBe(400);
    await json('PUT', '/vat-report/settings', { alerts: true, alertDays: [7, 3], detailedTrack: false, advance: { on: false, reporting: 'monthly', rate: null } });
  });

  it('adds, edits and deletes a deadline', async () => {
    const add = await json('POST', '/vat-report/deadlines', { period: '202701', kind: 'vat_periodic', dueDate: '2027-02-15', sourceUrl: 'https://www.gov.il/x' });
    expect(add.body).toMatchObject({ year: 2027, canEdit: true });
    const id = add.body.deadlines[0].id;
    expect((await json('POST', '/vat-report/deadlines', { period: '202701', kind: 'vat_periodic', dueDate: '2027-02-16' })).status).toBe(409);
    const edit = await json('PATCH', `/vat-report/deadlines/${id}`, { period: '202701', kind: 'vat_periodic', dueDate: '2027-02-17' });
    expect(edit.body.deadlines[0].due_date).toBe('2027-02-17');
    expect((await json('DELETE', `/vat-report/deadlines/${id}`)).status).toBe(200);
    expect((await json('GET', '/vat-report/deadlines?year=2027')).body.deadlines).toEqual([]);
  });

  it('the accountant pack holds the report of the period that ended in the month', async () => {
    const size = async (period: string) => {
      const { xlsxKey } = await buildAccountantPack({ ...env } as any, period, 1);
      return new TextDecoder('latin1').decode(await (await env.FILES.get(xlsxKey))!.arrayBuffer());
    };
    const [end, middle] = [await size('2026-10'), await size('2026-09')];
    const sheets = (zip: string) => new Set(zip.match(/xl\/worksheets\/sheet\d+\.xml/g)).size;
    expect(sheets(end)).toBe(sheets(middle) + 1);
  });
});
