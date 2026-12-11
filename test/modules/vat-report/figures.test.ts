import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import type { Env } from '../../../src/env';
import { buildPcn874 } from '../../../src/modules/exports/pcn874/build';
import { fieldChanges, fieldValues, vatFigures } from '../../../src/modules/vat-report/figures';
import { periodFromKey, periodOn } from '../../../src/modules/vat-report/periods';
import { inputsIn, periodData, ratesIn, salesIn, vatDueIn } from '../../../src/modules/vat-report/source';
import { OWNER_ACTOR, db } from '../../helpers';

const sale = (beforeVatMinor: number, vatMinor: number, rateBp: number | null = 1800) => ({ beforeVatMinor, vatMinor, rateBp });

describe('R74: the figures of the periodic VAT report', () => {
  it('bimonthly period reports the even month', () => {
    expect(periodOn('2026-03-09', 'bimonthly')).toEqual({ key: '202604', from: '2026-03-01', to: '2026-04-30' });
    expect(periodFromKey('202603', 'bimonthly')!.key).toBe('202604');
    expect(periodOn('2026-03-09', 'monthly').key).toBe('202603');
  });

  it('total is never negative and the type follows the sign', () => {
    const pay = vatFigures([sale(100_000, 18_000)], [{ vatMinor: 5_000, asset: false }], [1800]);
    expect(pay).toMatchObject({ totalVat: 130, signedTotal: 130, reportType: 1 });
    const refund = vatFigures([sale(100_000, 18_000)], [{ vatMinor: 5_000, asset: false }, { vatMinor: 20_000, asset: true }], [1800]);
    expect(refund).toMatchObject({ totalVat: 70, signedTotal: -70, reportType: 2, assetVat: 200, expenseVat: 50 });
    expect(vatFigures([], [], [1800])).toMatchObject({ totalVat: 0, reportType: 3, incomeItems: [{ income: 0, vatRate: 18, incomeVat: 0 }] });
  });

  it('the total is the sum of the rounded fields, and a rounding gap shows', () => {
    const f = vatFigures([sale(1_050, 189), sale(1_050, 189), sale(1_050, 189)], [{ vatMinor: 149, asset: false }], [1800]);
    expect(f.incomeItems).toEqual([{ income: 32, vatRate: 18, incomeVat: 6, expectedVat: 6 }]);
    expect(f.signedTotal).toBe(6 - 1);
    expect(vatFigures([sale(1_250, 225), sale(1_299, 234)], [], [1800]).incomeItems[0]).toMatchObject({ income: 25, incomeVat: 5, expectedVat: 5 });
    expect(vatFigures([sale(1_961, 353)], [], [1800]).incomeItems[0]).toMatchObject({ income: 20, incomeVat: 4, expectedVat: 4 });
    expect(vatFigures([sale(1_950, 349)], [], [1800]).incomeItems[0]).toMatchObject({ income: 20, incomeVat: 3, expectedVat: 4 });
  });

  it('credits above the sales give negative income, and exempt income is never negative', () => {
    const f = vatFigures([sale(-100_000, -18_000), sale(-5_000, 0)], [], [1800]);
    expect(f).toMatchObject({ incomeItems: [{ income: -1000, incomeVat: -180 }], exemptIncome: 0, exemptBelowZero: 50, reportType: 2, totalVat: 180 });
  });

  it('two rates only when the rate changed in the period', async () => {
    expect(await ratesIn(db(), { from: '2026-09-01', to: '2026-10-31' })).toEqual([1800]);
    await run(db(), "INSERT INTO vat_rates (rate_bp, effective_from) VALUES (1900, '2031-02-01')");
    const rates = await ratesIn(db(), { from: '2031-01-01', to: '2031-02-28' });
    expect(rates).toEqual([1800, 1900]);
    expect(await ratesIn(db(), { from: '2031-03-01', to: '2031-04-30' })).toEqual([1900]);
    const two = vatFigures([sale(100_000, 18_000, 1800), sale(100_000, 19_000, 1900)], [], rates);
    expect(two.incomeItems.map((i) => [i.vatRate, i.income, i.incomeVat])).toEqual([
      [18, 1000, 180],
      [19, 1000, 190],
    ]);
    // A rate that was not in force in the period goes with the latest one.
    expect(vatFigures([sale(100_000, 17_000, 1700), sale(100_000, 18_000, 1800)], [], [1800]).incomeItems).toHaveLength(1);
  });

  it('figures changed after filing', () => {
    const filed = fieldValues(vatFigures([sale(100_000, 18_000)], [], [1800]));
    const now = fieldValues(vatFigures([sale(100_000, 18_000)], [{ vatMinor: 5_000, asset: false }], [1800]));
    expect(fieldChanges(filed, filed)).toEqual([]);
    expect(fieldChanges(filed, now)).toEqual([
      { field: 'expenseVat', filed: 0, now: 50 },
      { field: 'signedTotal', filed: 180, now: 130 },
    ]);
  });
});

describe('R74: the same totals everywhere', () => {
  beforeAll(async () => {
    await run(db(), "INSERT INTO businesses (id, name_en, entity_type, tax_id) VALUES (2, 'Murshe', 'osek_murshe', '514713288')");
    await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (2, 'patur', '2020-01-01'), (2, 'murshe', '2026-09-10')");
    for (const t of ['305', '330']) await run(db(), 'INSERT INTO series (id, business_id, doc_type, name_en) VALUES (?, 2, ?, ?)', `p2-${t}`, t, t);
    const { lastRowId: acme } = await run(db(), "INSERT INTO clients (business_id, name_en, vat_number) VALUES (2, 'Acme', '516179157')");
    const { lastRowId: shop } = await run(db(), "INSERT INTO suppliers (business_id, name, tax_id, country) VALUES (2, 'Office Shop', '515555555', 'IL')");
    const asset = (await first<{ id: number }>(db(), 'SELECT id FROM expense_categories WHERE fixed_asset = 1 ORDER BY id LIMIT 1'))!.id;
    const doc = async (type: string, date: string, beforeVat: number, vat: number) => {
      const { lastRowId } = await run(
        db(),
        `INSERT INTO documents (business_id, type, series_id, date, currency, subtotal_minor, vat_rate_bp, vat_amount_minor, total_minor, client_id) VALUES (2, ?, ?, ?, 'ILS', ?, ?, ?, ?, ?)`,
        type,
        `p2-${type}`,
        date,
        beforeVat,
        vat === 0 ? null : 1800,
        vat,
        beforeVat + vat,
        acme,
      );
      await run(db(), "INSERT INTO document_lines (document_id, position, description_en, unit_price_minor, line_total_minor) VALUES (?, 1, 'Work', ?, ?)", lastRowId, beforeVat, beforeVat);
      await finalizeDocument(db(), lastRowId, { actor: OWNER_ACTOR });
    };
    await doc('305', '2026-09-20', 400_000, 72_000);
    await doc('305', '2026-10-05', 1_000_000, 180_000);
    await doc('305', '2026-10-06', 500_000, 0);
    await doc('330', '2026-10-20', -100_000, -18_000);
    const expense = (date: string, n: string, vat: number, category: number | null, status = 'filed') =>
      run(
        db(),
        `INSERT INTO expenses (business_id, supplier_id, category_id, status, document_number, document_date, currency, amount_minor, vat_amount_minor, amount_ils_minor, rates_source, vat_deductible_minor, recognized_it_minor)
         VALUES (2, ?, ?, ?, ?, ?, 'ILS', ?, ?, ?, 'category', ?, 0)`,
        shop,
        category,
        status,
        n,
        date,
        vat * 8,
        vat,
        vat * 8,
        vat,
      );
    await expense('2026-09-21', '1', 9_000, null);
    // Before the switch: not in the report.
    await expense('2026-09-01', '2', 9_000, null);
    await expense('2026-10-12', '3', 18_000, null);
    await expense('2026-10-14', '4', 36_000, asset);
    await expense('2026-10-15', '5', 500_000, null, 'duplicate');
  });

  const month = async (m: string) => (await buildPcn874({ ...env } as Env, m, 2)).report.totals;

  it('report totals equal the pcn874 header', async () => {
    const { figures } = await periodData(db(), 2, { from: '2026-10-01', to: '2026-10-31' });
    const t = await month('2026-10');
    expect(fieldValues(figures)).toEqual({ income: t.taxableSales, incomeVat: t.salesVat, exemptIncome: t.zeroSales, assetVat: t.equipmentInputVat, expenseVat: t.otherInputVat, signedTotal: t.due });
    expect(t).toMatchObject({ salesVat: 1620, otherInputVat: 180, equipmentInputVat: 360 });
  });

  it('a bimonthly report is the sum of its two months in pcn874', async () => {
    const { figures } = await periodData(db(), 2, { from: '2026-09-10', to: '2026-10-31' });
    const [a, b] = [await month('2026-09'), await month('2026-10')];
    expect(fieldValues(figures)).toEqual({
      income: a.taxableSales + b.taxableSales,
      incomeVat: a.salesVat + b.salesVat,
      exemptIncome: a.zeroSales + b.zeroSales,
      assetVat: a.equipmentInputVat + b.equipmentInputVat,
      expenseVat: a.otherInputVat + b.otherInputVat,
      signedTotal: a.due + b.due,
    });
  });

  it('a period with the switch date counts from that date', async () => {
    const period = { from: '2026-09-01', to: '2026-10-31' };
    expect(await vatDueIn(db(), period, 2)).toEqual({ outputMinor: 234_000, inputMinor: 63_000, amountMinor: 171_000 });
    expect(await vatDueIn(db(), { from: '2026-07-01', to: '2026-08-31' }, 2)).toEqual({ outputMinor: 0, inputMinor: 0, amountMinor: 0 });
    expect(await salesIn(db(), 2, period)).toHaveLength(4);
    expect((await inputsIn(db(), 2, period)).filter((i) => i.asset)).toHaveLength(1);
  });
});
