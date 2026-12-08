import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';

/**
 * R57 task 1: copy from another brand. Chosen payment methods, services, work order services,
 * contract templates and designs come across as new, independent items of the target brand. The
 * Profile tab brings the logo and the signature image only when saved. Another business's brand is
 * refused.
 */

const app = createApp();
const ENV = { ...env, DEV_AUTH_EMAIL: 'owner@example.com' };

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(
    `/api${path}`,
    { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    ENV,
  );
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function ok(method: string, path: string, body?: unknown): Promise<any> {
  const r = await call(method, path, body);
  if (r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

let mtn = 0;
let ol = 0;
const copy = (kind: string, ids: number[], target = ol, source = mtn) => call('POST', `/businesses/brands/${target}/copy-from`, { sourceBrandId: source, kind, ids });
const source = async (kind: string, target = ol, from = mtn) => (await ok('GET', `/businesses/brands/${target}/copy-from?source=${from}&kind=${kind}`)).items as { id: number; name: string; alreadyHere: boolean }[];

beforeAll(async () => {
  mtn = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
  await run(env.DB, "UPDATE brands SET name_en = 'MTN' WHERE id = ?", mtn);
  ol = (await ok('POST', '/businesses/brands', { nameEn: 'Open Ledger IL' })).brandId;
});

describe('R57 copy from another brand', () => {
  it('copies two of three payment methods with their details, and the source stays as it was', async () => {
    for (const [name, iban] of [
      ['MTN bank', 'IL01'],
      ['MTN bit', 'IL02'],
      ['MTN cash', 'IL03'],
    ]) {
      await ok('POST', '/payment-methods', { displayName: name, type: 'bank_transfer', details: { iban }, brandIds: [mtn] });
    }
    const items = await source('paymentMethods');
    const pick = items.filter((i) => i.name !== 'MTN cash').map((i) => i.id);
    expect(pick).toHaveLength(2);
    const before = await all(env.DB, 'SELECT * FROM payment_methods WHERE brand_id = ? ORDER BY id', mtn);

    const res = await copy('paymentMethods', pick);
    expect(res.status).toBe(201);
    expect(res.body.copied.ids).toHaveLength(2);
    const copies = await all<{ id: number; display_name: string; details: string }>(env.DB, 'SELECT id, display_name, details FROM payment_methods WHERE brand_id = ? ORDER BY id', ol);
    expect(copies.map((m) => m.display_name)).toEqual(['MTN bank', 'MTN bit']);
    expect(JSON.parse(copies[0]!.details)).toEqual({ iban: 'IL01' });
    expect(copies.every((m) => !pick.includes(m.id))).toBe(true);
    expect(await all(env.DB, 'SELECT * FROM payment_methods WHERE brand_id = ? ORDER BY id', mtn)).toEqual(before);

    const audit = await all<{ details: string }>(env.DB, "SELECT details FROM audit_log WHERE action = 'brand.copy_from' AND entity_id = ?", String(ol));
    expect(audit.length).toBeGreaterThanOrEqual(1);

    // A name already here starts unticked.
    const again = await source('paymentMethods');
    expect(again.find((i) => i.name === 'MTN bank')!.alreadyHere).toBe(true);
    expect(again.find((i) => i.name === 'MTN cash')!.alreadyHere).toBe(false);
  });

  it('editing a copy leaves the source as it was', async () => {
    const copyId = (await first<{ id: number }>(env.DB, "SELECT id FROM payment_methods WHERE brand_id = ? AND display_name = 'MTN bank'", ol))!.id;
    await ok('PATCH', `/payment-methods/${copyId}`, { displayName: 'OL bank', type: 'bank_transfer', details: { iban: 'IL99' } });
    const src = await first<{ display_name: string; details: string }>(env.DB, "SELECT display_name, details FROM payment_methods WHERE brand_id = ? AND display_name = 'MTN bank'", mtn);
    expect(src).not.toBeNull();
    expect(JSON.parse(src!.details)).toEqual({ iban: 'IL01' });
  });

  it('a service copies with its price and description', async () => {
    await ok('POST', '/services', { nameEn: 'Strategy day', descriptionEn: 'One day on site', unitPriceMinor: 500000, brandIds: [mtn] });
    const id = (await source('services')).find((i) => i.name === 'Strategy day')!.id;
    expect((await copy('services', [id])).status).toBe(201);
    const row = await first(env.DB, "SELECT description_en, unit_price_minor, currency FROM items WHERE brand_id = ? AND name_en = 'Strategy day'", ol);
    expect(row).toEqual({ description_en: 'One day on site', unit_price_minor: 500000, currency: 'ILS' });
  });

  it('a work order service copies with its items', async () => {
    await ok('POST', '/contracts/services', {
      nameEn: 'Growth audit',
      model: 'fixed_fee',
      items: [{ labelEn: 'Interviews' }, { labelEn: 'Report' }],
      brandIds: [mtn],
    });
    const id = (await source('workOrderServices')).find((i) => i.name === 'Growth audit')!.id;
    const res = await copy('workOrderServices', [id]);
    expect(res.status).toBe(201);
    const newId = res.body.copied.ids[0];
    expect(await first(env.DB, 'SELECT brand_id FROM contract_services WHERE id = ?', newId)).toEqual({ brand_id: ol });
    const items = await all<{ label_en: string }>(env.DB, 'SELECT label_en FROM contract_service_items WHERE service_id = ? ORDER BY sort_order, id', newId);
    expect(items.map((i) => i.label_en)).toEqual(['Interviews', 'Report']);
    expect(await all(env.DB, 'SELECT id FROM contract_service_items WHERE service_id = ?', id)).toHaveLength(2);
  });

  it('a template copies its current version and fields as version 1', async () => {
    const tpl = (await ok('POST', '/contracts/templates', { name: 'MTN retainer', kind: 'contract', bodyEn: 'Version one.', bodyHe: '', fields: [], brandId: mtn })).template;
    const fields = JSON.stringify([{ key: 'fee', labelEn: 'Fee', labelHe: 'שכר', kind: 'text', required: true, party: 'owner' }]);
    await run(
      env.DB,
      "INSERT INTO contract_template_versions (template_id, business_id, version, name, kind, body_en, body_he, fields_json) VALUES (?, 1, 2, 'MTN retainer', 'contract', 'Version two.', '', ?)",
      tpl.id,
      fields,
    );
    await run(env.DB, 'UPDATE contract_templates SET current_version = 2 WHERE id = ?', tpl.id);
    const res = await copy('templates', [tpl.id]);
    expect(res.status).toBe(201);
    const newId = res.body.copied.ids[0];
    expect(await first(env.DB, 'SELECT name, brand_id, current_version FROM contract_templates WHERE id = ?', newId)).toEqual({ name: 'MTN retainer', brand_id: ol, current_version: 1 });
    const versions = await all<{ version: number; body_en: string; fields_json: string }>(env.DB, 'SELECT version, body_en, fields_json FROM contract_template_versions WHERE template_id = ?', newId);
    expect(versions).toEqual([{ version: 1, body_en: 'Version two.', fields_json: fields }]);
  });

  it('a design copies without storing its files again', async () => {
    const json = JSON.stringify({ logo: { sha256: 'abc', type: 'png' }, font: 'Heebo' });
    await run(env.DB, "INSERT INTO document_designs (business_id, brand_id, name, json) VALUES (1, ?, 'MTN look', ?)", mtn, json);
    const filesBefore = (await env.FILES.list()).objects.length;
    const id = (await source('designs')).find((i) => i.name === 'MTN look')!.id;
    const res = await copy('designs', [id]);
    expect(res.status).toBe(201);
    expect(await first(env.DB, 'SELECT name, json, brand_id FROM document_designs WHERE id = ?', res.body.copied.ids[0])).toEqual({ name: 'MTN look', json, brand_id: ol });
    expect((await env.FILES.list()).objects.length).toBe(filesBefore);
  });

  it('refuses an item of another brand, the same brand, and an empty list', async () => {
    const olItem = (await first<{ id: number }>(env.DB, 'SELECT id FROM payment_methods WHERE brand_id = ?', ol))!.id;
    expect((await copy('paymentMethods', [olItem])).status).toBe(404);
    expect((await copy('paymentMethods', [olItem], ol, ol)).status).toBe(400);
    expect((await copy('paymentMethods', [])).status).toBe(400);
  });

  it('Profile saved after a copy brings the logo and the signature image, and only then', async () => {
    await run(env.DB, "UPDATE brands SET logo_r2_key = 'brands/side-logo.png', signature_r2_key = 'brands/mtn-sig.png' WHERE id = ?", mtn);
    // Reading the source for the form changes nothing.
    await ok('GET', '/businesses/brands');
    expect(await first(env.DB, 'SELECT logo_r2_key, signature_r2_key FROM brands WHERE id = ?', ol)).toEqual({ logo_r2_key: null, signature_r2_key: null });
    await ok('PATCH', `/businesses/brands/${ol}`, { nameEn: 'Open Ledger IL', taglineEn: 'Growth', imagesFrom: mtn });
    expect(await first(env.DB, 'SELECT tagline_en, logo_r2_key, signature_r2_key FROM brands WHERE id = ?', ol)).toEqual({
      tagline_en: 'Growth',
      logo_r2_key: 'brands/side-logo.png',
      signature_r2_key: 'brands/mtn-sig.png',
    });
  });

  it("another business's brand is refused", async () => {
    await run(env.DB, "INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (571, 'Other Ltd', 'אחר', 'company')");
    await run(env.DB, "INSERT INTO brands (business_id, name_en, is_default) VALUES (571, 'Other brand', 1)");
    const other = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 571'))!.id;
    const mtnItem = (await first<{ id: number }>(env.DB, 'SELECT id FROM payment_methods WHERE brand_id = ?', mtn))!.id;
    expect((await copy('paymentMethods', [mtnItem], ol, other)).status).toBe(404);
    expect((await copy('paymentMethods', [mtnItem], other, mtn)).status).toBe(404);
    expect((await call('GET', `/businesses/brands/${ol}/copy-from?source=${other}&kind=services`)).status).toBe(404);
    expect((await call('PATCH', `/businesses/brands/${ol}`, { imagesFrom: other })).status).toBe(404);
  });
});
