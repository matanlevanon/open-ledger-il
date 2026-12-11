import { beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { findTool } from '../../../src/modules/mcp/tools';
import { env, makeKey, v1 } from '../api/helpers';
import { invoice, vatBusiness, vatExpense } from './helpers';

describe('R74: the VAT report in the API and MCP', () => {
  let key = '';
  const tool = (args: unknown) =>
    findTool('vat_report')!.handler({ db: env.DB, bindings: env as any, actor: { userId: null, email: 'mcp', role: 'owner', ip: null, userAgent: null }, businessId: 1 }, args) as Promise<any>;

  beforeAll(async () => {
    key = (await makeKey('read')).key;
  });

  it('a business that charges no VAT gets a clear refusal', async () => {
    const r = await v1('/vat-report', { key });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('not_vat_registered');
    await expect(tool({})).rejects.toThrow('VAT report');
  });

  it('GET /vat-report and vat_report give the figures, the warnings and the filed state', async () => {
    await vatBusiness(1);
    await invoice(1, '2026-01-05', 600_000, 108_000);
    await vatExpense(1, '2026-02-12', 18_000, 'new');
    await run(env.DB, "INSERT INTO vat_report_filings (business_id, period, from_date, to_date, figures, filed_on, reference) VALUES (1, '202602', '2026-01-01', '2026-02-28', ?, '2026-03-10', '777')", JSON.stringify({ income: 6000, incomeVat: 1080, exemptIncome: 0, assetVat: 0, expenseVat: 0, signedTotal: 1080 }));
    const r = await v1('/vat-report?period=202601', { key });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      period: '202602',
      figures: { incomeItems: [{ income: 6000, vatRate: 18, incomeVat: 1080 }], expenseVat: 180, totalVat: 900, reportType: 1 },
      dueDate: '2026-03-16',
      filed: true,
      filing: { reference: '777' },
      warnings: [{ code: 'new_expenses' }],
      changedSinceFiling: [{ field: 'expenseVat', filed: 0, now: 180 }, { field: 'signedTotal', filed: 1080, now: 900 }],
    });
    expect(await tool({ period: '202601' })).toEqual(r.body);
    expect((await v1('/vat-report/filings', { key })).body.data).toMatchObject([{ period: '202602', filedOn: '2026-03-10' }]);
    expect((await v1('/vat-report?period=2026', { key })).status).toBe(422);
  });
});
