import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { all, first, run } from '../../src/core/db';
import migration from '../../migrations/5200_service_brands.sql?raw';
import { api, issue, line, makeClient, ok } from './helpers';

/**
 * R54 task 1: each document line service belongs to one brand. Creating one in a multi-brand
 * business asks all brands or one. The line dropdown lists the document brand's services.
 * A finalized document never changes when its service moves or changes.
 */

const BACKFILL = migration.slice(migration.indexOf('UPDATE items'), migration.indexOf('-- A brand of another business'));

const brandOf = async (id: number) => (await first<{ brand_id: number | null }>(env.DB, 'SELECT brand_id FROM items WHERE id = ?', id))!.brand_id;

let defaultBrand = 0;
let olBrand = 0;
let offBrand = 0;
let otherBizBrand = 0;

describe('R54 document line services by brand', () => {
  it('a one-brand business creates without a choice, on its only brand', async () => {
    defaultBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
    const active = await all(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND active = 1');
    expect(active).toHaveLength(1);
    const body = await ok('POST', '/services', { nameEn: 'One brand service', unitPriceMinor: 1000 });
    const row = body.services.find((s: any) => s.name_en === 'One brand service');
    expect(row.brand_id).toBe(defaultBrand);
  });

  it('the backfill puts every service on the default brand', async () => {
    await run(env.DB, "INSERT INTO items (name_en, business_id) VALUES ('Old service', 1)");
    // A trigger refuses to clear a brand, so the pre-5200 state is built on a copy of items.
    await run(env.DB, 'CREATE TABLE t_items AS SELECT id, business_id, NULL AS brand_id FROM items');
    const pre = await all<{ id: number; business_id: number }>(env.DB, 'SELECT id, business_id FROM t_items');
    await env.DB.prepare(BACKFILL.replace(/\bitems\b/g, 't_items')).run();
    const after = await all<{ id: number; brand_id: number | null; business_id: number }>(env.DB, 'SELECT id, brand_id, business_id FROM t_items');
    expect(after).toHaveLength(pre.length);
    for (const r of after.filter((x) => x.business_id === 1)) expect(r.brand_id).toBe(defaultBrand);
    await run(env.DB, 'DROP TABLE t_items');
    await expect(run(env.DB, 'UPDATE items SET brand_id = NULL WHERE business_id = 1')).rejects.toThrow();
    // And the live rows: an insert with no brand took the default brand.
    const missing = await all(env.DB, 'SELECT id FROM items WHERE business_id = 1 AND brand_id IS NULL');
    expect(missing).toHaveLength(0);
  });

  it('a multi-brand business must choose: one brand, all active brands, or a refusal', async () => {
    await run(env.DB, "INSERT INTO brands (business_id, name_en) VALUES (1, 'Open Ledger IL')");
    olBrand = (await first<{ id: number }>(env.DB, "SELECT id FROM brands WHERE business_id = 1 AND name_en = 'Open Ledger IL'"))!.id;
    await run(env.DB, "INSERT INTO brands (business_id, name_en, active) VALUES (1, 'Old brand', 0)");
    offBrand = (await first<{ id: number }>(env.DB, "SELECT id FROM brands WHERE business_id = 1 AND name_en = 'Old brand'"))!.id;

    const refused = await api('POST', '/services', { nameEn: 'No choice', unitPriceMinor: 100 });
    expect(refused.status).toBe(400);

    const one = await ok('POST', '/services', { nameEn: 'Setup', unitPriceMinor: 5000, brandIds: [olBrand] });
    expect(one.services.filter((s: any) => s.name_en === 'Setup').map((s: any) => s.brand_id)).toEqual([olBrand]);

    const both = await ok('POST', '/services', { nameEn: 'Support hour', unitPriceMinor: 300, allBrands: true });
    const copies = both.services.filter((s: any) => s.name_en === 'Support hour');
    expect(copies.map((s: any) => s.brand_id).sort()).toEqual([defaultBrand, olBrand].sort());
    expect(copies.some((s: any) => s.brand_id === offBrand)).toBe(false);

    const audit = await first<{ details: string }>(env.DB, "SELECT details FROM audit_log WHERE action = 'service.create' ORDER BY id DESC LIMIT 1");
    expect(JSON.parse(audit!.details).ids).toEqual(copies.map((s: any) => s.id).sort((a: number, b: number) => a - b));

    const off = await api('POST', '/services', { nameEn: 'Off', unitPriceMinor: 100, brandIds: [offBrand] });
    expect(off.status).toBe(400);
  });

  it("another business's brand is refused, on create and on a move", async () => {
    await run(env.DB, "INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (542, 'Other Ltd', 'אחר', 'company')");
    await run(env.DB, "INSERT INTO brands (business_id, name_en, is_default) VALUES (542, 'Other brand', 1)");
    otherBizBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 542'))!.id;
    const create = await api('POST', '/services', { nameEn: 'Stray', unitPriceMinor: 100, brandIds: [otherBizBrand] });
    expect(create.status).toBe(404);
    const svc = (await ok('GET', `/services?brand=${olBrand}`)).services[0];
    const move = await api('PATCH', `/services/${svc.id}`, { brandId: otherBizBrand });
    expect(move.status).toBe(404);
    expect(await brandOf(svc.id)).toBe(olBrand);
    // The trigger holds even past the service code.
    await expect(run(env.DB, 'UPDATE items SET brand_id = ? WHERE id = ?', otherBizBrand, svc.id)).rejects.toThrow(/another business/);
  });

  it("a brand's list, as the line dropdown of a brand B document reads it, holds only B's services", async () => {
    const ol = await ok('GET', `/services?active=1&brand=${olBrand}`);
    expect(ol.services.length).toBeGreaterThan(0);
    expect(ol.services.every((s: any) => s.brand_id === olBrand)).toBe(true);
    const def = await ok('GET', `/services?active=1&brand=${defaultBrand}`);
    expect(def.services.every((s: any) => s.brand_id === defaultBrand)).toBe(true);
    expect(def.services.some((s: any) => s.name_en === 'Setup')).toBe(false);
  });

  it('a finalized document is unchanged after its service is edited or moved', async () => {
    const svc = (await ok('GET', `/services?brand=${olBrand}`)).services.find((s: any) => s.name_en === 'Setup');
    const clientId = await makeClient();
    const doc = await issue('PR', { clientId, brandId: olBrand, lines: [{ ...line(5000, 'Setup'), itemId: svc.id }] });
    const id = doc.document.id;
    const before = await ok('GET', `/documents/${id}`);
    await ok('PATCH', `/services/${svc.id}`, { nameEn: 'Setup, renamed', unitPriceMinor: 9999 });
    await ok('PATCH', `/services/${svc.id}`, { brandId: defaultBrand });
    expect(await brandOf(svc.id)).toBe(defaultBrand);
    const after = await ok('GET', `/documents/${id}`);
    expect(after.document).toEqual(before.document);
    expect(after.lines).toEqual(before.lines);
  });
});
