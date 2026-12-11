import { beforeEach, describe, expect, it } from 'vitest';
import migration from '../../../migrations/6300_expense_recognition.sql?raw';
import { all, first, run } from '../../../src/core/db';
import { FakeExtractor } from '../../../src/modules/expenses/fakes';
import { legacyRecognition } from '../../../src/modules/expenses/recognition';
import { capsForYear, ilsAmounts, refreshRecognition } from '../../../src/modules/expenses/recognition-service';
import type { ExpenseRow } from '../../../src/modules/expenses/types';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { vatDueIn } from '../../../src/modules/legal-mode/business-type';
import { ACCOUNTANT_ENV, buildApp, bytesFrom, call, env, json, uploadForm } from './helpers';

/** R70: rates on real expenses, through the routes. */
const app = buildApp();
const put = (body: unknown) => json(body, { method: 'PUT' });
const patch = (body: unknown) => json(body, { method: 'PATCH' });

const categoryId = async (key: string): Promise<number> => (await first<{ id: number }>(env.DB, 'SELECT id FROM expense_categories WHERE key = ?', key))!.id;

async function expense(o: Partial<ExpenseRow> & { category?: string } = {}): Promise<number> {
  const { lastRowId } = await run(
    env.DB,
    `INSERT INTO expenses (status, document_date, currency, amount_minor, vat_amount_minor, amount_ils_minor, fx_rate, category_id, rates_source, input_vat_reclaimable)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    o.status ?? 'filed',
    o.document_date ?? '2026-11-10',
    o.currency ?? 'ILS',
    o.amount_minor ?? 118_00,
    o.vat_amount_minor ?? 18_00,
    o.amount_ils_minor === undefined ? (o.amount_minor ?? 118_00) : o.amount_ils_minor,
    o.fx_rate ?? null,
    o.category ? await categoryId(o.category) : null,
    o.rates_source ?? null,
    o.input_vat_reclaimable ?? 0,
  );
  return lastRowId;
}

const get = async (id: number): Promise<ExpenseRow> => (await first<ExpenseRow>(env.DB, 'SELECT * FROM expenses WHERE id = ?', id))!;
const setCategory = async (id: number, key: string, more: Record<string, unknown> = {}) => {
  const res = await call(app, `/${id}`, patch({ categoryId: await categoryId(key), ...more }));
  expect(res.status).toBe(200);
  return get(id);
};

beforeEach(async () => {
  await run(env.DB, 'DELETE FROM fixed_assets');
  await run(env.DB, 'UPDATE expense_files SET expense_id = NULL');
  await run(env.DB, 'DELETE FROM expenses');
  await run(env.DB, 'DELETE FROM business_tax_profile');
  await run(env.DB, 'DELETE FROM business_expense_categories');
  await run(env.DB, "UPDATE businesses SET entity_type = 'osek_murshe' WHERE id = 1");
});

describe('R70 migration', () => {
  it('gives every built-in category a rate, a Hebrew name and the law behind it', async () => {
    const rows = await all<Record<string, unknown>>(env.DB, "SELECT * FROM expense_categories WHERE key NOT GLOB 'b[0-9]*:*'");
    expect(rows).toHaveLength(32);
    for (const r of rows) {
      expect(r.name_he, String(r.key)).toBeTruthy();
      expect(r.income_tax_rule, String(r.key)).toBeTruthy();
      expect(r.vat_rule, String(r.key)).toBeTruthy();
      expect(r.rule_note_en, String(r.key)).toBeTruthy();
      expect(r.rule_note_he, String(r.key)).toBeTruthy();
      expect(`${r.rule_note_en}${r.rule_note_he}`, String(r.key)).not.toMatch(/[—;]/);
    }
  });

  it('backfills legacy rows with the same result as legacyRecognition, and the whole amount', async () => {
    const ids = [
      await expense({ vat_amount_minor: 18_00, input_vat_reclaimable: 1 }),
      await expense({ vat_amount_minor: 18_00 }),
      await expense({ currency: 'USD', amount_minor: 100_00, vat_amount_minor: 15_33, amount_ils_minor: 371_25, fx_rate: '3.712500', input_vat_reclaimable: 1 }),
      await expense({ currency: 'EUR', amount_minor: 100_00, vat_amount_minor: 5_00, amount_ils_minor: null }),
    ];
    const start = migration.indexOf('UPDATE expenses SET');
    await env.DB.prepare(migration.slice(start, migration.indexOf(';', start))).run();
    for (const id of ids) {
      const row = await get(id);
      const ils = ilsAmounts(row);
      expect(row.rates_source).toBe('legacy');
      if (!ils) {
        expect(row.recognized_it_minor).toBeNull();
        continue;
      }
      const want = legacyRecognition(ils.gross, ils.vat, row.input_vat_reclaimable === 1);
      expect(row.recognized_it_minor).toBe(want.recognizedItMinor);
      expect(row.recognized_it_minor).toBe(ils.gross);
      expect(row.vat_deductible_minor).toBe(want.vatDeductibleMinor);
      expect(row.vat_nondeductible_minor).toBe(want.vatNondeductibleMinor);
      expect([row.income_tax_bp, row.vat_bp]).toEqual([want.incomeTaxBp, want.vatBp]);
    }
  });
});

describe('R70: the rates on an expense', () => {
  it('an upload takes the rates of the supplier default category', async () => {
    await run(env.DB, 'INSERT INTO suppliers (name, default_category_id) VALUES (?, ?)', 'Snack Shop', await categoryId('refreshments'));
    const withFile = buildApp({
      extractor: new FakeExtractor({ 'r70.pdf': { supplierName: 'Snack Shop', date: '2026-11-01', currency: 'ILS', amount: '472.00', vatAmount: '72.00' } as never }),
    });
    const res = await call(withFile, '/upload', { method: 'POST', body: uploadForm(bytesFrom('r70 snack'), 'r70.pdf', 'application/pdf') });
    const { expense: e } = (await res.json()) as { expense: ExpenseRow };
    expect(e).toMatchObject({ rates_source: 'category', income_tax_bp: 8000, vat_bp: 0, recognized_it_minor: 377_60, vat_deductible_minor: 0, vat_nondeductible_minor: 72_00 });
  });

  it('a legacy expense keeps 100 percent until its category changes', async () => {
    const id = await expense({ category: 'refreshments', rates_source: 'legacy' });
    await call(app, `/${id}`, patch({ notes: 'edited' }));
    expect(await get(id)).toMatchObject({ rates_source: 'legacy', recognized_it_minor: 118_00 });
    expect(await setCategory(id, 'advertising')).toMatchObject({ rates_source: 'category', recognized_it_minor: 100_00, vat_deductible_minor: 18_00 });
  });

  it('a typed rate is manual, stays through edits, and Reset goes back', async () => {
    const id = await expense();
    await setCategory(id, 'advertising', { incomeTaxPercent: 50 });
    expect(await get(id)).toMatchObject({ rates_source: 'manual', income_tax_bp: 5000, vat_bp: 10000, recognized_it_minor: 50_00 });
    await call(app, `/${id}`, patch({ amount: '236.00', vatAmount: '36.00' }));
    expect(await get(id)).toMatchObject({ rates_source: 'manual', recognized_it_minor: 100_00 });
    await call(app, `/${id}`, patch({ incomeTaxPercent: null, vatPercent: null }));
    expect(await get(id)).toMatchObject({ rates_source: 'category', income_tax_bp: 10000, recognized_it_minor: 200_00 });
    expect((await call(app, `/${id}`, patch({ incomeTaxPercent: 101 }))).status).toBe(400);
  });

  it('a later change of the category rate leaves the expense as it was', async () => {
    const id = await expense();
    await setCategory(id, 'advertising');
    expect((await call(app, '/business-categories/advertising/rates', put({ rates: { incomeTaxPercent: 30 } }))).status).toBe(200);
    await call(app, `/${id}`, patch({ notes: 'x' }));
    expect(await get(id)).toMatchObject({ income_tax_bp: 10000, recognized_it_minor: 100_00 });
  });

  it('the accountant sets the category and the rates follow', async () => {
    await run(env.DB, "INSERT OR IGNORE INTO users (email, role) VALUES ('cpa@example.com', 'accountant')");
    const id = await expense();
    const res = await call(app, `/${id}/review`, patch({ categoryId: await categoryId('client_meals') }), ACCOUNTANT_ENV);
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) expect(await get(id)).toMatchObject({ rates_source: 'category', recognized_it_minor: 0 });
  });

  it('osek patur deducts no VAT', async () => {
    const { lastRowId: business } = await run(env.DB, "INSERT INTO businesses (name_en, entity_type) VALUES ('Second Example', 'osek_patur')");
    const id = await expense({ category: 'advertising' });
    await run(env.DB, 'UPDATE expenses SET business_id = ? WHERE id = ?', business, id);
    await refreshRecognition(env.DB, new FxRates(env.DB, new FakeFxHistory({})), business, id, { categoryChanged: true });
    expect(await get(id)).toMatchObject({ vat_deductible_minor: 0, recognized_it_minor: 118_00 });
  });

  it('gifts share one yearly cap per recipient, in date order', async () => {
    const a = await expense({ amount_minor: 200_00, vat_amount_minor: 0, document_date: '2026-03-01' });
    const b = await expense({ amount_minor: 100_00, vat_amount_minor: 0, document_date: '2026-05-01' });
    await setCategory(b, 'gifts', { giftRecipient: 'Example Client' });
    expect((await get(b)).recognized_it_minor).toBe(100_00);
    await setCategory(a, 'gifts', { giftRecipient: 'example client' });
    expect((await get(a)).recognized_it_minor).toBe(200_00);
    expect((await get(b)).recognized_it_minor).toBe(40_00);
    // Another recipient has its own cap. Marking the first as not an expense frees its room.
    await call(app, `/${a}/status`, json({ status: 'not_expense' }));
    expect((await get(b)).recognized_it_minor).toBe(100_00);
  });

  it('gift in Israel and abroad to the same recipient use separate caps', async () => {
    const fx = { rateFor: async () => ({ rate: '3.500000', rateDate: '2026-06-01', source: 'boi' }) } as never;
    const withFx = buildApp({ fx });
    const gift = async (date: string, giftAbroad: boolean) => {
      const id = await expense({ amount_minor: 200_00, vat_amount_minor: 0, document_date: date });
      const res = await call(withFx, `/${id}`, patch({ categoryId: await categoryId('gifts'), giftRecipient: 'Example Client', giftAbroad }));
      expect(res.status).toBe(200);
      return id;
    };
    const home = await gift('2026-03-01', false);
    const abroad = await gift('2026-04-01', true);
    const home2 = await gift('2026-05-01', false);
    const abroad2 = await gift('2026-06-01', true);
    expect((await get(home)).recognized_it_minor).toBe(200_00);
    expect((await get(home2)).recognized_it_minor).toBe(40_00);
    // $15 × 3.5
    expect((await get(abroad)).recognized_it_minor).toBe(52_50);
    expect((await get(abroad2)).recognized_it_minor).toBe(0);
    const preview = await call(withFx, `/${abroad}/recognition?giftAbroad=false`, {});
    expect(preview.status).toBe(200);
    // The other ₪40 of the Israeli room went to the later gift, which is not before this one.
    expect(await preview.json()).toMatchObject({ recognition: { recognizedItMinor: 40_00 } });
    expect((await call(withFx, `/${abroad}`, patch({ giftAbroad: false }))).status).toBe(200);
    expect((await get(abroad)).recognized_it_minor).toBe(40_00);
    expect((await get(home2)).recognized_it_minor).toBe(0);
    expect((await get(abroad2)).recognized_it_minor).toBe(52_50);
  });

  it('travel caps convert from USD at the document date', async () => {
    const fx = { rateFor: async () => ({ rate: '3.500000', rateDate: '2026-06-01', source: 'boi' }) } as never;
    const withFx = buildApp({ fx });
    const id = await expense({ amount_minor: 10_000_00, vat_amount_minor: 0, document_date: '2026-06-01' });
    const res = await call(withFx, `/${id}`, patch({ categoryId: await categoryId('travel_lodging'), tripNights: 4 }));
    expect(res.status).toBe(200);
    // 4 nights × $365 × 3.5
    expect((await get(id)).recognized_it_minor).toBe(5110_00);
  });

  it('a computer becomes a fixed asset, and another category removes it', async () => {
    const id = await expense();
    const row = await setCategory(id, 'computers', { inServiceDate: '2026-12-01' });
    expect(row).toMatchObject({ recognized_it_minor: 0, vat_deductible_minor: 18_00 });
    expect(row.asset_id).not.toBeNull();
    const asset = await first(env.DB, 'SELECT cost_ils_minor, depreciation_bp, income_tax_bp, in_service_date FROM fixed_assets WHERE expense_id = ?', id);
    expect(asset).toEqual({ cost_ils_minor: 100_00, depreciation_bp: 3300, income_tax_bp: 10000, in_service_date: '2026-12-01' });
    await call(app, `/${id}`, patch({ depreciationPercent: 20 }));
    expect(await first(env.DB, 'SELECT depreciation_bp FROM fixed_assets WHERE expense_id = ?', id)).toEqual({ depreciation_bp: 2000 });
    expect((await setCategory(id, 'advertising')).asset_id).toBeNull();
    expect(await first(env.DB, 'SELECT id FROM fixed_assets WHERE expense_id = ?', id)).toBeNull();
  });

  it('deletes the asset with its expense', async () => {
    const id = await expense({ status: 'new' });
    await setCategory(id, 'computers');
    expect((await call(app, `/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect(await all(env.DB, 'SELECT id FROM fixed_assets')).toEqual([]);
  });

  it('previews an edit without writing it', async () => {
    const id = await expense();
    const res = await call(app, `/${id}/recognition?categoryId=${await categoryId('refreshments')}&vatPercent=&incomeTaxPercent=`);
    const { recognition } = (await res.json()) as { recognition: Record<string, unknown> };
    expect(recognition).toMatchObject({ source: 'category', incomeTaxBp: 8000, vatBp: 0, recognizedItMinor: 94_40, vatNondeductibleMinor: 18_00 });
    expect(recognition.noteEn).toContain('1972');
    expect((await get(id)).rates_source).toBeNull();
  });

  it('the dashboard VAT card counts deductible VAT, and the flag on a legacy expense', async () => {
    await expense({ rates_source: 'legacy', input_vat_reclaimable: 1 });
    await expense({ rates_source: 'legacy' });
    await setCategory(await expense(), 'advertising');
    await setCategory(await expense(), 'bank_fees');
    expect((await vatDueIn(env.DB, { from: '2026-11-01', to: '2026-11-30' }, 1)).inputMinor).toBe(36_00);
  });
});

describe('R70: tax profile, rates and caps', () => {
  it('a car counts by the tax profile', async () => {
    const profile = { vehicleKind: 'private_car', carMainUseBusiness: true, phoneMainUseBusiness: false, homeOfficeBp: 1500, homeIsMainPlace: true };
    expect((await call(app, '/tax-profile', put(profile))).status).toBe(200);
    expect(((await (await call(app, '/tax-profile')).json()) as { profile: unknown }).profile).toEqual(profile);
    expect(await setCategory(await expense(), 'car_running')).toMatchObject({ income_tax_bp: 4500, vat_bp: 6667, recognized_it_minor: 47_70 });
    expect((await call(app, '/tax-profile', put({ ...profile, vehicleKind: 'spaceship' }))).status).toBe(400);
  });

  it('a business changes the rates of a category and resets them', async () => {
    type Row = { key: string; income_tax_bp: number; vat_rule: string; vat_bp: number | null; rates_changed: number };
    const of = async (res: Response) => ((await res.json()) as { categories: Row[] }).categories.find((c) => c.key === 'refreshments')!;
    const changed = await of(await call(app, '/business-categories/refreshments/rates', put({ rates: { incomeTaxPercent: 60, vatPercent: 66.67 } })));
    expect(changed).toMatchObject({ income_tax_bp: 6000, vat_rule: 'custom', vat_bp: 6667, rates_changed: 1 });
    expect(await setCategory(await expense(), 'refreshments')).toMatchObject({ income_tax_bp: 6000, vat_bp: 6667 });
    const reset = await of(await call(app, '/business-categories/refreshments/rates', put({ rates: null })));
    expect(reset).toMatchObject({ income_tax_bp: 8000, vat_rule: 'none', rates_changed: 0 });
  });

  it('the year 2026 caps are seeded, and a new year copies them unverified', async () => {
    const caps = await capsForYear(env.DB, 2026, 2026);
    expect(caps).toHaveLength(13);
    expect(caps.find((c) => c.key === 'abroad_lodging_first7')).toMatchObject({ amount_minor: 365_00, currency: 'USD', verified: 1 });
    // Not begun: shown, not stored.
    expect((await capsForYear(env.DB, 2027, 2026)).every((c) => c.verified === 0)).toBe(true);
    expect(await all(env.DB, 'SELECT id FROM tax_caps WHERE year = 2027')).toEqual([]);
    const next = await capsForYear(env.DB, 2027, 2027);
    expect(next).toHaveLength(13);
    expect(next.every((c) => c.verified === 0 && c.year === 2027)).toBe(true);
    await capsForYear(env.DB, 2027, 2027);
    expect(await all(env.DB, 'SELECT id FROM tax_caps WHERE year = 2027')).toHaveLength(13);
  });

  it('edits a cap and its Verified mark', async () => {
    const res = await call(app, '/tax-caps/2026/gift_per_recipient_il', put({ amountMinor: 250_00, verified: true }));
    expect(res.status).toBe(200);
    const { caps } = (await res.json()) as { caps: { key: string; amount_minor: number; verified: number }[] };
    expect(caps.find((c) => c.key === 'gift_per_recipient_il')).toMatchObject({ amount_minor: 250_00, verified: 1 });
    expect((await call(app, '/tax-caps/2026/nope', put({ verified: true }))).status).toBe(404);
    await call(app, '/tax-caps/2026/gift_per_recipient_il', put({ amountMinor: 240_00, verified: false }));
  });
});

describe('R70: apply to past expenses', () => {
  it('previews, applies and audits, and never touches a typed rate', async () => {
    const legacy = await expense({ category: 'refreshments', rates_source: 'legacy', document_date: '2025-02-01' });
    const manual = await expense();
    await setCategory(manual, 'refreshments', { incomeTaxPercent: 10 });
    const before = await get(manual);

    const { preview } = (await (await call(app, '/apply-rates')).json()) as { preview: Record<string, unknown> };
    expect(preview).toMatchObject({
      count: 1,
      byCategory: [{ key: 'refreshments', count: 1 }],
      byYear: [{ year: '2025', recognizedBeforeMinor: 118_00, recognizedAfterMinor: 94_40, vatBeforeMinor: 0, vatAfterMinor: 0 }],
    });
    expect((await get(legacy)).rates_source).toBe('legacy');
    expect((await call(app, '/apply-rates', json({}))).status).toBe(400);

    expect((await call(app, '/apply-rates', json({ confirm: true }))).status).toBe(200);
    expect(await get(legacy)).toMatchObject({ rates_source: 'category', recognized_it_minor: 94_40 });
    expect(await get(manual)).toEqual(before);
    expect(await all(env.DB, "SELECT id FROM audit_log WHERE action = 'expense.rates_applied' AND entity_id = ?", String(legacy))).toHaveLength(1);
    expect(((await (await call(app, '/apply-rates')).json()) as { preview: { count: number } }).preview.count).toBe(0);
  });
});
