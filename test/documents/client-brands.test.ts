import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, first, run } from '../../src/core/db';
import migration from '../../migrations/5101_client_brands.sql?raw';
import { api, line, makeClient, ok } from './helpers';

/**
 * R53 task 2: a client's home brand. The backfill gives each client the brand most of its
 * documents and contracts use. The Clients page filters by it, and a new document starts with it.
 */

const BACKFILL = migration.slice(migration.indexOf('WITH uses AS'));

let defaultBrand = 0;
let olBrand = 0;
let otherBizBrand = 0;

async function doc(clientId: number, brandId: number | null) {
  const { document } = await ok('POST', '/documents', { type: 'PR', clientId, lines: [line(1000)], brandId });
  return document.id as number;
}

beforeAll(async () => {
  defaultBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
  await run(env.DB, "INSERT INTO brands (business_id, name_en) VALUES (1, 'Open Ledger IL')");
  olBrand = (await first<{ id: number }>(env.DB, "SELECT id FROM brands WHERE business_id = 1 AND name_en = 'Open Ledger IL'"))!.id;
  await run(env.DB, "INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (532, 'Other Ltd', 'אחר', 'company')");
  await run(env.DB, "INSERT INTO brands (business_id, name_en, is_default) VALUES (532, 'Other brand', 1)");
  otherBizBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 532'))!.id;
});

describe('R53 the home brand backfill', () => {
  it('picks the most-used brand, and leaves ties, the default brand and no items on the default', async () => {
    const mostlyOl = await makeClient({ nameEn: 'Mostly OL' });
    await doc(mostlyOl, olBrand);
    await doc(mostlyOl, olBrand);
    await doc(mostlyOl, null);
    const mostlyDefault = await makeClient({ nameEn: 'Mostly default' });
    await doc(mostlyDefault, olBrand);
    await doc(mostlyDefault, null);
    await doc(mostlyDefault, defaultBrand);
    const tie = await makeClient({ nameEn: 'Tie' });
    await doc(tie, olBrand);
    await doc(tie, defaultBrand);
    const none = await makeClient({ nameEn: 'No items' });

    await run(env.DB, 'UPDATE clients SET brand_id = NULL');
    await env.DB.prepare(BACKFILL).run();
    const rows = await all<{ id: number; brand_id: number | null }>(env.DB, 'SELECT id, brand_id FROM clients WHERE id IN (?, ?, ?, ?)', mostlyOl, mostlyDefault, tie, none);
    const brandOf = new Map(rows.map((r) => [r.id, r.brand_id]));
    expect(brandOf.get(mostlyOl)).toBe(olBrand);
    expect(brandOf.get(mostlyDefault)).toBeNull();
    expect(brandOf.get(tie)).toBeNull();
    expect(brandOf.get(none)).toBeNull();
  });
});

describe('R53 clients by brand', () => {
  it('the filter lists the clients of the chosen brand, the default brand includes clients with none', async () => {
    const ol = await makeClient({ nameEn: 'OL client', brandId: olBrand });
    const plain = await makeClient({ nameEn: 'Plain client' });
    const olList = (await ok('GET', `/clients?brand=${olBrand}`)).clients.map((c: { id: number }) => c.id);
    expect(olList).toContain(ol);
    expect(olList).not.toContain(plain);
    const defList = (await ok('GET', `/clients?brand=${defaultBrand}`)).clients.map((c: { id: number }) => c.id);
    expect(defList).toContain(plain);
    expect(defList).not.toContain(ol);
    const everyone = (await ok('GET', '/clients')).clients.map((c: { id: number }) => c.id);
    expect(everyone).toEqual(expect.arrayContaining([ol, plain]));
  });

  it('the client form sets and clears the home brand, another business brand is refused', async () => {
    const id = await makeClient({ nameEn: 'Switching client' });
    expect((await ok('PATCH', `/clients/${id}`, { brandId: olBrand })).client.brand_id).toBe(olBrand);
    expect((await ok('PATCH', `/clients/${id}`, { notes: 'kept' })).client.brand_id).toBe(olBrand);
    expect((await ok('PATCH', `/clients/${id}`, { brandId: null })).client.brand_id).toBeNull();
    expect((await api('PATCH', `/clients/${id}`, { brandId: otherBizBrand })).status).toBe(404);
    expect((await api('POST', '/clients', { nameEn: 'Stray', brandId: otherBizBrand })).status).toBe(404);
    await expect(env.DB.prepare('UPDATE clients SET brand_id = ? WHERE id = ?').bind(otherBizBrand, id).run()).rejects.toThrow(/business_mismatch/);
  });

  it('a new document starts with the client home brand, an explicit brand wins', async () => {
    const id = await makeClient({ nameEn: 'OL buyer', brandId: olBrand });
    const { document } = await ok('POST', '/documents', { type: 'PR', clientId: id, lines: [line(500)] });
    expect((await first<{ brand_id: number }>(env.DB, 'SELECT brand_id FROM documents WHERE id = ?', document.id))!.brand_id).toBe(olBrand);
    const chosen = await ok('POST', '/documents', { type: 'PR', clientId: id, lines: [line(500)], brandId: defaultBrand });
    expect((await first<{ brand_id: number }>(env.DB, 'SELECT brand_id FROM documents WHERE id = ?', chosen.document.id))!.brand_id).toBe(defaultBrand);
    // A turned-off home brand falls back to the default brand.
    await run(env.DB, 'UPDATE brands SET active = 0 WHERE id = ?', olBrand);
    const off = await ok('POST', '/documents', { type: 'PR', clientId: id, lines: [line(500)] });
    expect((await first<{ brand_id: number }>(env.DB, 'SELECT brand_id FROM documents WHERE id = ?', off.document.id))!.brand_id).toBe(defaultBrand);
    await run(env.DB, 'UPDATE brands SET active = 1 WHERE id = ?', olBrand);
  });

  it('the documents list filters by brand, a document with no brand counts as the default brand', async () => {
    const id = await makeClient({ nameEn: 'Listed client' });
    const olDoc = await doc(id, olBrand);
    const defDoc = await doc(id, null);
    const olIds = (await ok('GET', `/documents?brand=${olBrand}&clientId=${id}`)).items.map((d: { id: number }) => d.id);
    expect(olIds).toEqual([olDoc]);
    const defIds = (await ok('GET', `/documents?brand=${defaultBrand}&clientId=${id}`)).items.map((d: { id: number }) => d.id);
    expect(defIds).toEqual([defDoc]);
  });
});
