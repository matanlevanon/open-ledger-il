import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { buildDashboard } from '../../../src/modules/dashboard';
import { runReport } from '../../../src/modules/reports/catalog';
import { beforeVat } from '../../../src/modules/reports/net-income';
import { profitLossReport } from '../../../src/modules/reports';
import { OWNER_ACTOR } from '../../helpers';

/** R71 task 2: income before VAT for a business that charges it. Business 1 is פטור, 2 is מורשה, 3 is a company. */
const db = () => env.DB;

async function issue(biz: number, d: { type: string; total: number; vat?: number; month?: string }): Promise<number> {
  const { lastRowId } = await run(
    db(),
    `INSERT INTO documents (business_id, type, series_id, date, currency, subtotal_minor, vat_amount_minor, total_minor)
     VALUES (?, ?, (SELECT id FROM series WHERE business_id = ? AND doc_type = ? AND closed_at IS NULL), ?, 'ILS', ?, ?, ?)`,
    biz,
    d.type,
    biz,
    d.type,
    `${d.month ?? '2026-10'}-05`,
    d.total - (d.vat ?? 0),
    d.vat ?? 0,
    d.total,
  );
  await run(db(), "INSERT INTO document_lines (document_id, position, description_en, unit_price_minor, line_total_minor) VALUES (?, 1, 'Work', ?, ?)", lastRowId, d.total - (d.vat ?? 0), d.total - (d.vat ?? 0));
  await finalizeDocument(db(), lastRowId, { actor: OWNER_ACTOR });
  return lastRowId;
}
const link = (source: number, target: number, kind: string, amount: number) =>
  run(db(), "INSERT INTO document_links (source_id, target_id, kind, amount_minor, currency) VALUES (?, ?, ?, ?, 'ILS')", source, target, kind, amount);

const pl = async (biz: number, month: string) => (await profitLossReport(db(), `${month}-01`, `${month}-31`, biz)).incomeIlsMinor;
const annual = async (biz: number) =>
  (await runReport(db(), 'annual-summary', { from: '2026-01-01', to: '2026-12-31', businessId: biz, today: '2026-12-31', filters: {} })).rows.find((r) => r.cells.line === 'Total income')?.cells.ils;
const yearIncome = async (biz: number) => (await buildDashboard(db(), '2026-12-31', biz, { withSummary: true, withSalary: true })).figures?.yearIncome?.businessIlsMinor;

beforeAll(async () => {
  await run(db(), 'INSERT OR IGNORE INTO businesses (id) VALUES (1)');
  await run(db(), "INSERT INTO businesses (id, name_en, entity_type) VALUES (2, 'Murshe', 'osek_murshe'), (3, 'Company', 'company')");
  await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (2, 'murshe', '2020-01-01'), (3, 'murshe', '2020-01-01')");
  for (const biz of [1, 2, 3]) {
    for (const t of ['400', '405', '305', '320', '330']) {
      await run(db(), 'INSERT OR IGNORE INTO series (id, business_id, doc_type, name_en) VALUES (?, ?, ?, ?)', `t${biz}-${t}`, biz, t, t);
    }
    const { lastRowId } = await run(db(), "INSERT INTO employers (business_id, name) VALUES (?, 'Orchid Example Ltd')", biz);
    await run(db(), "INSERT INTO salary_slips (business_id, employer_id, period_month, status, gross_minor, taxable_minor) VALUES (?, ?, '2026-10', 'filed', 100000, 100000)", biz, lastRowId);
  }
});

describe('R71: P&L income before VAT', () => {
  it('osek patur: income is the document total, as before', async () => {
    await issue(1, { type: '400', total: 100_000 });
    expect(await pl(1, '2026-10')).toBe(100_000);
    expect(await annual(1)).toBe(100_000);
    expect(await yearIncome(1)).toBe(100_000);
  });

  for (const [biz, name] of [
    [2, 'osek murshe'],
    [3, 'company'],
  ] as const) {
    it(`${name}: the VAT comes off, and a credit note follows the same rule`, async () => {
      await issue(biz, { type: '320', total: 118_000, vat: 18_000 });
      await issue(biz, { type: '305', total: 236_000, vat: 36_000 });
      await issue(biz, { type: '330', total: -59_000, vat: -9_000 });
      expect(await pl(biz, '2026-10')).toBe(250_000);
      expect(await annual(biz)).toBe(250_000);
      expect(await yearIncome(biz)).toBe(250_000);
    });
  }

  it('a receipt that pays a tax invoice, and its credit, add nothing', async () => {
    const invoice = await issue(2, { type: '305', total: 118_000, vat: 18_000, month: '2026-11' });
    const receipt = await issue(2, { type: '400', total: 118_000, month: '2026-11' });
    await link(invoice, receipt, 'payment', 118_000);
    expect(await pl(2, '2026-11')).toBe(100_000);
    const refund = await issue(2, { type: '405', total: -118_000, month: '2026-11' });
    await link(receipt, refund, 'credit', 118_000);
    expect(await pl(2, '2026-11')).toBe(100_000);
  });

  it('a receipt with no tax invoice behind it still counts', async () => {
    await issue(2, { type: '400', total: 50_000, month: '2026-12' });
    expect(await pl(2, '2026-12')).toBe(50_000);
  });

  it('a foreign document loses the VAT share of its shekel total', () => {
    expect(beforeVat(43_660, 11_800, 1_800)).toBe(37_000);
    expect(beforeVat(-43_660, -11_800, -1_800)).toBe(-37_000);
    expect(beforeVat(37_000, 10_000, 0)).toBe(37_000);
  });
});
