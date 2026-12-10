import { beforeEach, describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { expenseReport, profitLossReport } from '../../../src/modules/reports';
import { type ReportResult, reportCsv, runReport } from '../../../src/modules/reports/catalog';
import { expenseCsv, profitLossCsv } from '../../../src/modules/reports/exporters';
import { db } from '../../helpers';

/** R70 task 7: what the reports read of expense recognition. */
const FROM = '2026-01-01';
const TO = '2026-12-31';

const categoryId = async (key: string) => (await first<{ id: number }>(db(), 'SELECT id FROM expense_categories WHERE key = ?', key))!.id;

interface Seed {
  category: string;
  date?: string;
  paid: number;
  vat?: number;
  source?: 'category' | 'manual' | null;
  recognized?: number;
  deductible?: number;
  status?: string;
}

async function expense(s: Seed): Promise<number> {
  const { lastRowId } = await run(
    db(),
    `INSERT INTO expenses (business_id, status, document_date, currency, amount_minor, vat_amount_minor, amount_ils_minor, category_id, rates_source, recognized_it_minor, vat_deductible_minor, input_vat_reclaimable)
     VALUES (1, ?, ?, 'ILS', ?, ?, ?, ?, ?, ?, ?, 0)`,
    s.status ?? 'filed',
    s.date ?? '2026-05-10',
    s.paid,
    s.vat ?? 0,
    s.paid,
    await categoryId(s.category),
    s.source ?? null,
    s.recognized ?? null,
    s.deductible ?? null,
  );
  return lastRowId;
}

async function asset(expenseId: number, cost: number, bp: number, itBp: number, inService: string) {
  await run(
    db(),
    'INSERT INTO fixed_assets (business_id, expense_id, name, cost_ils_minor, depreciation_bp, income_tax_bp, in_service_date) VALUES (1, ?, ?, ?, ?, ?, ?)',
    expenseId,
    'Laptop',
    cost,
    bp,
    itBp,
    inService,
  );
}

const catalog = (id: string, from = FROM, to = TO): Promise<ReportResult> => runReport(db(), id, { from, to, today: '2026-12-10', filters: {}, businessId: 1 });
const row = (r: ReportResult, label: string) => r.rows.find((x) => Object.values(x.cells).includes(label))?.cells;

beforeEach(async () => {
  await run(db(), 'DELETE FROM fixed_assets');
  await run(db(), 'DELETE FROM expenses');
});

describe('R70 reports', () => {
  it('a ledger that never applied rates reads as it did before', async () => {
    await expense({ category: 'client_meals', paid: 118_00, vat: 18_00 });
    const pl = await profitLossReport(db(), FROM, TO, 1);
    expect(pl).toMatchObject({ paidIlsMinor: 118_00, vatPaidIlsMinor: 18_00, vatDeductibleIlsMinor: 0, recognizedIlsMinor: 118_00, expensesIlsMinor: 118_00, netIlsMinor: -118_00 });
    expect(row(await catalog('annual-summary'), 'Total expenses')?.ils).toBe(118_00);
  });

  it('the expense report carries paid, VAT paid, VAT deductible and recognized, in the CSV too', async () => {
    await expense({ category: 'car_running', paid: 1180_00, vat: 180_00, source: 'category', recognized: 510_75, deductible: 45_00 });
    const report = await expenseReport(db(), FROM, TO, 1);
    expect(report.rows[0]).toMatchObject({ amountIlsMinor: 1180_00, vatIlsMinor: 180_00, vatDeductibleIlsMinor: 45_00, recognizedIlsMinor: 510_75 });
    expect(report).toMatchObject({ totalIlsMinor: 1180_00, vatIlsMinor: 180_00, vatDeductibleIlsMinor: 45_00, recognizedIlsMinor: 510_75 });
    const [head, line] = expenseCsv(report).trim().split(/\r?\n/);
    expect(head).toContain('Amount ILS,VAT paid ILS,VAT deductible ILS,Recognized for income tax ILS');
    expect(line).toContain('1180.00,180.00,45.00,510.75');
  });

  it('P&L nets the recognized amount, the depreciation and the phone cap', async () => {
    await expense({ category: 'office_supplies', date: '2026-03-01', paid: 118_00, vat: 18_00, source: 'category', recognized: 100_00, deductible: 18_00 });
    const laptop = await expense({ category: 'computers', date: '2026-07-01', paid: 11_800_00, vat: 1_800_00, source: 'category', recognized: 0, deductible: 1_800_00 });
    await asset(laptop, 10_000_00, 3300, 10_000, '2026-07-01');
    // Half of 6,000 is 3,000. The cap leaves 1,380 out, so 1,620 comes back in December.
    await expense({ category: 'mobile_phone', date: '2026-02-01', paid: 6_000_00, source: 'category', recognized: 3_000_00, deductible: 0 });

    const pl = await profitLossReport(db(), FROM, TO, 1);
    expect(pl.depreciationIlsMinor).toBe(1_650_00);
    expect(pl.capAdjustmentIlsMinor).toBe(1_620_00);
    expect(pl.expensesIlsMinor).toBe(100_00 + 3_000_00 + 1_650_00 + 1_620_00);
    expect(pl.netIlsMinor).toBe(-pl.expensesIlsMinor);
    expect(pl.months.find((m) => m.month === '2026-07')).toMatchObject({ paidIlsMinor: 11_800_00, recognizedIlsMinor: 0, depreciationIlsMinor: 275_00, expensesIlsMinor: 275_00 });
    expect(pl.months.find((m) => m.month === '2026-12')).toMatchObject({ capAdjustmentIlsMinor: 1_620_00, depreciationIlsMinor: 275_00 });
    expect(profitLossCsv(pl)).toContain('Depreciation ILS,Yearly cap adjustment ILS,Expenses ILS,Net ILS');

    const summary = await catalog('annual-summary');
    expect(row(summary, 'Depreciation')?.ils).toBe(1_650_00);
    expect(row(summary, 'Mobile phone, yearly cap')?.ils).toBe(1_620_00);
    expect(row(summary, 'Total expenses')?.ils).toBe(pl.expensesIlsMinor);
  });

  it('the phone cap waits for the end of the year', async () => {
    await expense({ category: 'mobile_phone', date: '2026-02-01', paid: 6_000_00, source: 'category', recognized: 3_000_00, deductible: 0 });
    expect((await profitLossReport(db(), FROM, '2026-11-30', 1)).capAdjustmentIlsMinor).toBe(0);
  });

  it('recognition by category adds up', async () => {
    await expense({ category: 'car_running', paid: 1180_00, vat: 180_00, source: 'category', recognized: 510_75, deductible: 45_00 });
    const laptop = await expense({ category: 'computers', date: '2026-07-01', paid: 11_800_00, vat: 1_800_00, source: 'category', recognized: 0, deductible: 1_800_00 });
    await asset(laptop, 10_000_00, 3300, 10_000, '2026-07-01');
    const r = await catalog('recognition-by-category');
    expect(r.rows.find((x) => x.cells.paid === 1180_00)?.cells).toMatchObject({ vat: 180_00, vatDeductible: 45_00, recognized: 510_75, notRecognized: 624_25 });
    expect(r.rows.find((x) => x.cells.paid === 11_800_00)?.cells).toMatchObject({ vatDeductible: 1_800_00, recognized: 0, notRecognized: 0 });
    expect(row(r, 'Depreciation')).toMatchObject({ paid: 0, recognized: 1_650_00 });
    expect(r.totals).toMatchObject({ paid: 12_980_00, recognized: 2_160_75, notRecognized: 624_25 });
    expect(reportCsv(r)).toContain('Not recognized ILS');
  });

  it('fixed assets show the year, the total so far and the book value', async () => {
    const laptop = await expense({ category: 'computers', date: '2025-07-01', paid: 11_800_00, source: 'category', recognized: 0, deductible: 1_800_00 });
    await asset(laptop, 10_000_00, 3300, 10_000, '2025-07-01');
    const r = await catalog('fixed-assets');
    expect(r.rows[0]?.cells).toMatchObject({ asset: 'Laptop', cost: 10_000_00, rate: '33%', depreciation: 3_300_00, accumulated: 4_950_00, book: 5_050_00 });
    expect(r.rows[0]?.link).toEqual({ kind: 'expense', id: laptop });
    expect((await catalog('fixed-assets', '2024-01-01', '2024-12-31')).rows).toEqual([]);
    await run(db(), "UPDATE expenses SET status = 'not_expense'");
    expect((await catalog('fixed-assets')).rows).toEqual([]);
  });

  it('input VAT lists the deductible VAT by the VAT period of the business', async () => {
    await expense({ category: 'office_supplies', date: '2026-04-20', paid: 118_00, vat: 18_00, source: 'category', recognized: 100_00, deductible: 18_00 });
    await expense({ category: 'client_meals', date: '2026-04-21', paid: 118_00, vat: 18_00, source: 'category', recognized: 0, deductible: 0 });
    await run(db(), "UPDATE businesses SET vat_reporting = 'bimonthly' WHERE id = 1");
    const r = await catalog('input-vat');
    expect(r.rows.map((x) => x.cells)).toMatchObject([{ period: '2026-03 / 2026-04', vat: 18_00, vatDeductible: 18_00 }]);
    expect(r.totals).toEqual({ vat: 18_00, vatDeductible: 18_00 });
    await run(db(), "UPDATE businesses SET vat_reporting = 'monthly' WHERE id = 1");
    expect((await catalog('input-vat')).rows[0]?.cells.period).toBe('2026-04');
  });
});
