import { beforeAll, describe, expect, it } from 'vitest';
import { all, run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { ceilingMeter, createCeilingGuard, evaluateCeilingAlerts } from '../../../src/modules/ceiling';
import { buildDashboard, turnoverIls } from '../../../src/modules/dashboard';
import { findTool } from '../../../src/modules/mcp/tools';
import { incomeReport } from '../../../src/modules/reports';
import { incomeByService } from '../../../src/modules/reports/aggregates';
import { runReport } from '../../../src/modules/reports/catalog';
import { incomeCsv, incomeSheet } from '../../../src/modules/reports/exporters';
import { countedSql, netIncomeByMonth } from '../../../src/modules/reports/net-income';
import { OWNER_ACTOR, db } from '../../helpers';

/** R72: income counts once. Business 2 is מורשה, 3 switched from פטור on 2026-11-01, 4 is מורשה with odd payments. */
async function issue(biz: number, type: string, date: string, total: number, vat = 0): Promise<number> {
  const { lastRowId } = await run(
    db(),
    `INSERT INTO documents (business_id, type, series_id, date, currency, subtotal_minor, vat_amount_minor, total_minor) VALUES (?, ?, ?, ?, 'ILS', ?, ?, ?)`,
    biz,
    type,
    `o${biz}-${type}`,
    date,
    total - vat,
    vat,
    total,
  );
  await run(db(), "INSERT INTO document_lines (document_id, position, description_en, unit_price_minor, line_total_minor) VALUES (?, 1, 'Work', ?, ?)", lastRowId, total - vat, total - vat);
  await finalizeDocument(db(), lastRowId, { actor: OWNER_ACTOR });
  return lastRowId;
}
const link = (source: number, target: number, kind: 'payment' | 'credit', amount: number) =>
  run(db(), "INSERT INTO document_links (source_id, target_id, kind, amount_minor, currency) VALUES (?, ?, ?, ?, 'ILS')", source, target, kind, amount);
const net = async (biz: number, month: string) =>
  (await netIncomeByMonth(db(), `${month}-01`, `${month}-31`, biz)).reduce((s, m) => s + m.issuedIlsMinor, 0);

beforeAll(async () => {
  await run(db(), "INSERT INTO businesses (id, name_en, entity_type) VALUES (2, 'Murshe', 'osek_murshe'), (3, 'Switched', 'osek_patur'), (4, 'Odd', 'osek_murshe')");
  await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (2, 'murshe', '2020-01-01'), (3, 'patur', '2020-01-01'), (4, 'murshe', '2020-01-01')");
  for (const biz of [2, 3, 4]) {
    for (const t of ['PR', '400', '405', '305', '320', '330']) {
      await run(db(), 'INSERT INTO series (id, business_id, doc_type, name_en) VALUES (?, ?, ?, ?)', `o${biz}-${t}`, biz, t, t);
    }
  }
});

describe('R72: the income rule', () => {
  it('a receipt that pays part of a tax invoice adds nothing', async () => {
    const invoice = await issue(4, '305', '2026-01-05', 236_000, 36_000);
    const receipt = await issue(4, '400', '2026-01-06', 100_000);
    await link(invoice, receipt, 'payment', 100_000);
    expect(await net(4, '2026-01')).toBe(200_000);
  });

  it('a receipt that pays several tax invoices adds nothing', async () => {
    const a = await issue(4, '305', '2026-02-05', 118_000, 18_000);
    const b = await issue(4, '305', '2026-02-05', 59_000, 9_000);
    const receipt = await issue(4, '400', '2026-02-06', 177_000);
    await link(a, receipt, 'payment', 118_000);
    await link(b, receipt, 'payment', 59_000);
    expect(await net(4, '2026-02')).toBe(150_000);
  });

  it('the part of a receipt beyond the tax invoice stays income, and so does that part of its credit', async () => {
    const invoice = await issue(4, '305', '2026-03-05', 118_000, 18_000);
    const receipt = await issue(4, '400', '2026-03-06', 168_000);
    await link(invoice, receipt, 'payment', 118_000);
    expect(await net(4, '2026-03')).toBe(150_000);
    const refund = await issue(4, '405', '2026-03-07', -168_000);
    await link(receipt, refund, 'credit', 168_000);
    expect(await net(4, '2026-03')).toBe(100_000);
  });

  it('partial receipt rounds half up', async () => {
    const counted = async (amount: number, part: number, total: number) =>
      (await all<{ n: number }>(db(), `SELECT ${countedSql('a.v')} AS n FROM (SELECT ${amount} AS v) a, (SELECT 1 AS id, ${part} AS counted, ${total} AS total) inv`))[0]!.n;
    expect(await counted(101, 1, 2)).toBe(51);
    expect(await counted(-101, 1, 2)).toBe(-51);
    expect(await counted(100, 1, 3)).toBe(33);
    expect(await counted(200, 1, 3)).toBe(67);
    expect(await counted(-200, 1, 3)).toBe(-67);
    expect(await counted(0, 1, 3)).toBe(0);
    // A large receipt keeps its agorot.
    expect(await counted(1_000_000_001, 500_000_000, 1_000_000_001)).toBe(500_000_000);
  });

  it('a receipt for a payment request with no tax invoice stays income', async () => {
    const request = await issue(4, 'PR', '2026-04-05', 50_000);
    const receipt = await issue(4, '400', '2026-04-06', 50_000);
    await link(request, receipt, 'payment', 50_000);
    expect(await net(4, '2026-04')).toBe(50_000);
  });

  it('a receipt without a tax invoice stays income', async () => {
    await issue(4, '400', '2026-05-06', 70_000);
    expect(await net(4, '2026-05')).toBe(70_000);
  });
});

const FROM = '2026-01-01';
const TO = '2026-12-31';

/** Every reader of income for a business in 2026: printed totals, then before VAT. */
async function readers(biz: number) {
  const d = await buildDashboard(db(), TO, biz, { withSummary: true, ranges: { profitLoss: { from: FROM, to: TO }, incomeByMonth: { from: FROM, to: TO } } });
  const inc = await incomeReport(db(), FROM, TO, biz);
  const mcp = (await findTool('income_report')!.handler({ db: db(), businessId: biz } as never, { from: FROM, to: TO })) as {
    byCurrency: { total_minor: number; total_ils_minor: number; before_vat_minor: number; before_vat_ils_minor: number }[];
  };
  const annual = await runReport(db(), 'annual-summary', { from: FROM, to: TO, businessId: biz, today: TO, filters: {} });
  return {
    printed: {
      report: inc.totalIlsMinor,
      sheet: inc.rows.reduce((s, r) => s + (r.incomeIlsMinor ?? 0), 0),
      byMonth: d.cards.incomeByMonth!.totalIlsMinor,
      profitLoss: d.cards.profitLoss!.months.reduce((s, m) => s + m.incomeIlsMinor, 0),
      topClients: d.cards.topClients!.totalIlsMinor,
      yearToDate: d.cards.yearComparison!.yearToDate.incomeIlsMinor,
      mcp: mcp.byCurrency[0]?.total_ils_minor ?? 0,
      turnover: await turnoverIls(db(), FROM, TO, biz),
    },
    beforeVat: {
      report: inc.totalBeforeVatIlsMinor,
      annual: annual.rows.find((r) => r.key === '2026:income')!.cells.ils as number,
      mcp: mcp.byCurrency[0]?.before_vat_ils_minor ?? 0,
      services: (await incomeByService(db(), biz, FROM, TO)).totalIlsMinor,
    },
  };
}
const expectAll = (got: Record<string, number>, want: number) => expect(got).toEqual(Object.fromEntries(Object.keys(got).map((k) => [k, want])));

describe('R72: every reader of a מורשה business', () => {
  let invoice: number;
  let receipt: number;

  it('a receipt paying a tax invoice is not income twice', async () => {
    invoice = await issue(2, '305', '2026-10-05', 118_000, 18_000);
    receipt = await issue(2, '400', '2026-10-06', 118_000);
    await link(invoice, receipt, 'payment', 118_000);
    const got = await readers(2);
    expectAll(got.printed, 118_000);
    expectAll(got.beforeVat, 100_000);
  });

  it('the paid receipt stays in the Income report, marked, with no income', async () => {
    const report = await incomeReport(db(), FROM, TO, 2);
    const row = report.rows.find((r) => r.documentId === receipt)!;
    expect(row).toMatchObject({ amountIlsMinor: 118_000, incomeIlsMinor: 0, beforeVatIlsMinor: 0, paidInvoices: ['305-0001'] });
    const csv = incomeCsv(report);
    expect(csv).toContain('Income before VAT ILS');
    expect(csv).toContain('1180.00,1180.00,0.00,0.00,paid invoice 305-0001');
    // R79: header, two documents and the Total row.
    expect(incomeSheet(report).rows).toHaveLength(4);
  });

  it('credit of an invoice receipt is not income twice', async () => {
    const credit = await issue(2, '405', '2026-10-07', -118_000);
    await link(receipt, credit, 'credit', 118_000);
    const got = await readers(2);
    expectAll(got.printed, 118_000);
    expectAll(got.beforeVat, 100_000);
  });

  it('income report equals annual summary, imported documents included', async () => {
    await run(
      db(),
      `INSERT INTO external_documents (business_id, source, original_number, doc_type, issue_date, client_name_text, currency, amount_before_vat_minor, vat_amount_minor, total_minor, total_ils_minor, paid_status, r2_key, sha256)
       VALUES (2, 'sumit', 'r72-1', 'Tax Invoice', '2026-02-06', 'Old Client', 'ILS', 50000, 9000, 59000, 59000, 'paid', 'k', 'h')`,
    );
    const got = await readers(2);
    expect(got.beforeVat.report).toBe(150_000);
    expect(got.beforeVat.annual).toBe(got.beforeVat.report);
    expect(got.printed.report).toBe(177_000);
  });

  it('osek patur: no income columns, and both amounts are the same', async () => {
    await issue(3, '400', '2026-10-05', 100_000);
    const report = await incomeReport(db(), FROM, TO, 3);
    expect(report.vatRegistered).toBe(false);
    expect(report.totalBeforeVatIlsMinor).toBe(report.totalIlsMinor);
    expect(incomeCsv(report).split(/\r?\n/)[0]).toBe('Date,Type,Number,Client,Currency,Amount,Amount ILS');
  });
});

describe('R72: a switch to מורשה in mid-year', () => {
  it('mid-year switch keeps patur receipts', async () => {
    await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (3, 'murshe', '2026-11-01')");
    await run(db(), "UPDATE businesses SET entity_type = 'osek_murshe' WHERE id = 3");
    const invoice = await issue(3, '305', '2026-11-05', 236_000, 36_000);
    const receipt = await issue(3, '400', '2026-11-06', 236_000);
    await link(invoice, receipt, 'payment', 236_000);
    const got = await readers(3);
    expectAll(got.printed, 336_000);
    expectAll(got.beforeVat, 300_000);
  });

  it('ceiling meter counts once, on the documents issued while פטור', async () => {
    const meter = await ceilingMeter(db(), TO, 3);
    expect(meter).toMatchObject({ turnoverMinor: 100_000, openRequestsMinor: 0, currentMinor: 100_000, legalMode: 'murshe', endsOn: '2026-11-01' });
    expect((await buildDashboard(db(), TO, 3)).ceiling).toMatchObject({ currentMinor: 100_000, endsOn: '2026-11-01' });
    expect(await ceilingMeter(db(), '2026-10-20', 3)).toMatchObject({ turnoverMinor: 100_000, legalMode: 'patur', endsOn: '2026-11-01' });
  });

  it('the alerts and the guard stay quiet after the switch', async () => {
    const sent: string[] = [];
    const notifier = { send: async (text: string) => void sent.push(text) };
    expect(await evaluateCeilingAlerts(db(), TO, notifier as never, 3)).toEqual([]);
    await createCeilingGuard(db(), notifier as never).check(99_999_999, TO, 3);
    expect(sent).toEqual([]);
  });
});

describe('R73: a receipt that pays an imported tax invoice', () => {
  const importInvoice = async (number: string, total: number, vat: number) =>
    (
      await run(
        db(),
        `INSERT INTO external_documents (business_id, source, original_number, doc_type, issue_date, client_name_text, currency, amount_before_vat_minor, vat_amount_minor, total_minor, total_ils_minor, paid_status, r2_key, sha256)
         VALUES (5, 'sumit', ?, 'Tax Invoice', '2026-02-06', 'Old Client', 'ILS', ?, ?, ?, ?, 'unpaid', 'k', 'h')`,
        number,
        total - vat,
        vat,
        total,
        total,
      )
    ).lastRowId;
  const pays = (external: number, receipt: number) => run(db(), 'INSERT INTO external_document_receipts (external_id, document_id) VALUES (?, ?)', external, receipt);

  beforeAll(async () => {
    await run(db(), "INSERT INTO businesses (id, name_en, entity_type) VALUES (5, 'Imports', 'osek_patur')");
    await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (5, 'patur', '2020-01-01')");
    for (const t of ['400', '405']) await run(db(), 'INSERT INTO series (id, business_id, doc_type, name_en) VALUES (?, 5, ?, ?)', `o5-${t}`, t, t);
  });

  it('receipt paying an imported tax invoice is not income twice', async () => {
    const x = await importInvoice('r73-1', 118_000, 0);
    const receipt = await issue(5, '400', '2026-03-06', 118_000);
    const before = (await ceilingMeter(db(), '2026-12-31', 5))!.turnoverMinor;
    await pays(x, receipt);
    const after = (await ceilingMeter(db(), '2026-12-31', 5))!.turnoverMinor;
    // The numbers in the R73 report.
    expect([before, after]).toEqual([236_000, 118_000]);
    const got = await readers(5);
    expectAll({ report: got.printed.report, byMonth: got.printed.byMonth, sheet: got.printed.sheet, annual: got.beforeVat.annual, beforeVat: got.beforeVat.report, services: got.beforeVat.services, yearToDate: got.printed.yearToDate, topClients: got.printed.topClients }, 118_000);
    // These readers count Ledger documents only, so the imported invoice is not in them either.
    expectAll({ turnover: got.printed.turnover, profitLoss: got.printed.profitLoss, mcp: got.printed.mcp, mcpBeforeVat: got.beforeVat.mcp }, 0);
    const row = (await incomeReport(db(), FROM, TO, 5)).rows.find((r) => r.documentId === receipt && !r.externalSource)!;
    expect(row).toMatchObject({ incomeIlsMinor: 0, paidInvoices: ['r73-1'] });
  });

  it('two receipts cover one imported invoice, and what is beyond it stays income', async () => {
    const x = await importInvoice('r73-2', 100_000, 0);
    const a = await issue(5, '400', '2026-04-06', 80_000);
    const b = await issue(5, '400', '2026-04-07', 50_000);
    await pays(x, a);
    await pays(x, b);
    expect(await net(5, '2026-04')).toBe(30_000);
  });

  it('a credited receipt leaves the imported invoice for the next receipt', async () => {
    const x = await importInvoice('r73-3', 100_000, 0);
    const a = await issue(5, '400', '2026-05-06', 100_000);
    await pays(x, a);
    await link(a, await issue(5, '405', '2026-05-07', -100_000), 'credit', 100_000);
    await pays(x, await issue(5, '400', '2026-05-08', 100_000));
    expect(await net(5, '2026-05')).toBe(0);
  });
});
