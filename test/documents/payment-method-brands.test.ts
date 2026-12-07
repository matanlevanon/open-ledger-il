import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { all, first, run } from '../../src/core/db';
import migration from '../../migrations/5401_payment_method_brands.sql?raw';
import { api, line, makeClient, ok } from './helpers';

/**
 * R56 task 2: each payment method belongs to one brand. Creating one in a multi-brand business
 * asks all brands or one. A brand B document offers and prints B's methods only, and a brand
 * change on a draft drops the old brand's picks.
 */

const BACKFILL = migration.slice(migration.indexOf('UPDATE payment_methods'), migration.indexOf('-- A brand of another business'));

const brandOf = async (id: number) => (await first<{ brand_id: number | null }>(env.DB, 'SELECT brand_id FROM payment_methods WHERE id = ?', id))!.brand_id;
const idOf = (body: any, name: string) => body.paymentMethods.find((m: any) => m.display_name === name).id as number;

let defaultBrand = 0;
let olBrand = 0;
let otherBizBrand = 0;
let mtnBank = 0;
let olBank = 0;

describe('R56 payment methods by brand', () => {
  it('a one-brand business creates without a choice, and the backfill puts every method on the default brand', async () => {
    defaultBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
    const body = await ok('POST', '/payment-methods', { displayName: 'MTN bank', type: 'bank_transfer', details: { bankName: 'Leumi' } });
    mtnBank = idOf(body, 'MTN bank');
    expect(await brandOf(mtnBank)).toBe(defaultBrand);

    await run(env.DB, 'CREATE TABLE t_pm AS SELECT id, business_id, NULL AS brand_id FROM payment_methods');
    await env.DB.prepare(BACKFILL.replace(/\bpayment_methods\b/g, 't_pm')).run();
    const after = await all<{ brand_id: number | null; business_id: number }>(env.DB, 'SELECT brand_id, business_id FROM t_pm');
    for (const r of after.filter((x) => x.business_id === 1)) expect(r.brand_id).toBe(defaultBrand);
    await run(env.DB, 'DROP TABLE t_pm');
    await expect(run(env.DB, 'UPDATE payment_methods SET brand_id = NULL WHERE id = ?', mtnBank)).rejects.toThrow();
  });

  it('"All brands" makes one copy per active brand, "Only in" one, no choice is refused', async () => {
    await run(env.DB, "INSERT INTO brands (business_id, name_en) VALUES (1, 'Open Ledger IL')");
    olBrand = (await first<{ id: number }>(env.DB, "SELECT id FROM brands WHERE business_id = 1 AND name_en = 'Open Ledger IL'"))!.id;
    await run(env.DB, "INSERT INTO brands (business_id, name_en, active) VALUES (1, 'Old brand', 0)");

    expect((await api('POST', '/payment-methods', { displayName: 'No choice', type: 'cash' })).status).toBe(400);

    const one = await ok('POST', '/payment-methods', { displayName: 'OL bank', type: 'bank_transfer', details: { bankName: 'Hapoalim' }, brandIds: [olBrand] });
    olBank = idOf(one, 'OL bank');
    expect(await brandOf(olBank)).toBe(olBrand);

    const both = await ok('POST', '/payment-methods', { displayName: 'Cash', type: 'cash', allBrands: true });
    const copies = both.paymentMethods.filter((m: any) => m.display_name === 'Cash');
    expect(copies.map((m: any) => m.brand_id).sort()).toEqual([defaultBrand, olBrand].sort());
  });

  it("another business's brand is refused, on create, on a move and in the database", async () => {
    await run(env.DB, "INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (561, 'Other Ltd', 'אחר', 'company')");
    await run(env.DB, "INSERT INTO brands (business_id, name_en, is_default) VALUES (561, 'Other brand', 1)");
    otherBizBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 561'))!.id;
    expect((await api('POST', '/payment-methods', { displayName: 'Stray', type: 'cash', brandIds: [otherBizBrand] })).status).toBe(404);
    expect((await api('PATCH', `/payment-methods/${olBank}`, { brandId: otherBizBrand })).status).toBe(404);
    await expect(run(env.DB, 'UPDATE payment_methods SET brand_id = ? WHERE id = ?', otherBizBrand, olBank)).rejects.toThrow(/another business/);
    expect(await brandOf(olBank)).toBe(olBrand);
  });

  it("a brand's list holds only its methods, and one brand's list reorders on its own", async () => {
    const ol = await ok('GET', `/payment-methods?active=1&brand=${olBrand}`);
    expect(ol.paymentMethods.length).toBe(2);
    expect(ol.paymentMethods.every((m: any) => m.brand_id === olBrand)).toBe(true);
    const ids = ol.paymentMethods.map((m: any) => m.id).reverse();
    await ok('PUT', '/payment-methods/reorder', { ids });
    expect((await ok('GET', `/payment-methods?brand=${olBrand}`)).paymentMethods.map((m: any) => m.id)).toEqual(ids);
  });

  it("a brand B document starts with B's methods only and refuses a pick of another brand", async () => {
    await run(env.DB, 'UPDATE brands SET payment_method_ids = ? WHERE id = ?', JSON.stringify([mtnBank]), defaultBrand);
    await run(env.DB, 'UPDATE brands SET payment_method_ids = ? WHERE id = ?', JSON.stringify([olBank]), olBrand);
    // The client's last-used picks name MTN's bank. Under brand B they are dropped.
    const clientId = await makeClient({ paymentMethodIds: [mtnBank] });
    await run(env.DB, 'UPDATE clients SET payment_method_ids = ? WHERE id = ?', JSON.stringify([mtnBank]), clientId);

    const ol = await ok('POST', '/documents', { type: 'PR', clientId, brandId: olBrand, lines: [line(1000)] });
    expect(ol.document.paymentMethodIds ?? JSON.parse(ol.document.payment_method_ids ?? '[]')).toEqual([olBank]);

    const mtn = await ok('POST', '/documents', { type: 'PR', clientId, brandId: defaultBrand, lines: [line(1000)] });
    expect(mtn.document.paymentMethodIds ?? JSON.parse(mtn.document.payment_method_ids ?? '[]')).toEqual([mtnBank]);

    const refused = await api('POST', '/documents', { type: 'PR', clientId, brandId: olBrand, lines: [line(1000)], paymentMethodIds: [mtnBank] });
    expect(refused.status).toBe(400);
    expect((await api('PATCH', `/documents/${ol.document.id}`, { paymentMethodIds: [mtnBank] })).status).toBe(400);
  });

  it("changing a draft's brand drops the old brand's payment methods", async () => {
    const clientId = await makeClient();
    const draft = await ok('POST', '/documents', { type: 'PR', clientId, brandId: defaultBrand, lines: [line(1000)], paymentMethodIds: [mtnBank] });
    await ok('PATCH', `/documents/${draft.document.id}`, { brandId: olBrand });
    const row = (await first<{ payment_method_ids: string | null; brand_id: number }>(env.DB, 'SELECT payment_method_ids, brand_id FROM documents WHERE id = ?', draft.document.id))!;
    expect(row.brand_id).toBe(olBrand);
    expect(JSON.parse(row.payment_method_ids ?? '[]')).toEqual([]);
  });
});
