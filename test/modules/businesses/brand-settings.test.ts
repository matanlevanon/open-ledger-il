import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { brandProfile } from '../../../src/modules/businesses/brand-profile';

/**
 * R56 task 3: Settings by level, the API behind it. A brand's own values and the default brand's
 * values a field shows greyed. A From address only on a verified domain. Start from copies every
 * brand-level value, payment method, service, contract template and design. Set as default keeps
 * every printed value. Another business's brand is refused.
 */

const app = createApp();
const ENV = { ...env, DEV_AUTH_EMAIL: 'owner@example.com', MAIL_FROM: 'MTN <mtn@mtn.example>', MAIL_DOMAINS: 'ledger.example' };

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
let mtnBank = 0;

beforeAll(async () => {
  mtn = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
  await run(env.DB, "UPDATE brands SET name_en = 'MTN', bank_details = 'MTN bank 12-345', text_document_email = 'MTN note', tagline_en = 'Growth' WHERE id = ?", mtn);
  ol = (await ok('POST', '/businesses/brands', { nameEn: 'Open Ledger IL' })).brandId;
});

describe('R56 brand values for Settings', () => {
  it("a brand's own values are empty, and the default brand's come back as the greyed fallback", async () => {
    const body = await ok('GET', `/businesses/brands/${ol}/identity`);
    expect(body.isDefault).toBe(false);
    expect(body.defaultName).toBe('MTN');
    expect(body.own.bankDetails).toBeNull();
    expect(body.fallback.bankDetails).toBe('MTN bank 12-345');
    expect(body.senderDomains).toEqual(['mtn.example', 'ledger.example']);
    const def = await ok('GET', `/businesses/brands/${mtn}/identity`);
    expect(def.fallback).toBeNull();
  });

  it('saving writes the brand alone, and an empty value goes back to the default brand', async () => {
    await ok('PUT', `/businesses/brands/${ol}/identity`, { bankDetails: 'OL bank 99', textDocumentEmail: 'OL note', senderName: 'Open Ledger' });
    let p = await brandProfile(env.DB, 1, ol);
    expect(p).toMatchObject({ bankDetails: 'OL bank 99', senderName: 'Open Ledger', texts: { documentEmail: 'OL note' } });
    expect((await brandProfile(env.DB, 1, mtn)).bankDetails).toBe('MTN bank 12-345');
    await ok('PUT', `/businesses/brands/${ol}/identity`, { textDocumentEmail: '' });
    p = await brandProfile(env.DB, 1, ol);
    expect(p.texts.documentEmail).toBe('MTN note');
  });

  it('a From address on a domain the mail service has not verified is refused with a plain message', async () => {
    const bad = await call('PUT', `/businesses/brands/${ol}/identity`, { senderEmail: 'hello@unverified.example' });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('Verify unverified.example with the mail service first');
    await ok('PUT', `/businesses/brands/${ol}/identity`, { senderEmail: 'hello@ledger.example' });
    expect((await brandProfile(env.DB, 1, ol)).senderEmail).toBe('hello@ledger.example');
    expect((await call('PUT', `/businesses/brands/${ol}/identity`, { replyTo: 'not an address' })).status).toBe(400);
  });

  it('a brand has its own signature image, served and removed through its own route', async () => {
    const form = new FormData();
    form.set('file', new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'sig.png', { type: 'image/png' }));
    const up = await app.request(`/api/ops/brands/${ol}/signature`, { method: 'POST', body: form }, ENV);
    expect(up.status).toBe(200);
    const key = (await up.json<{ signatureR2Key: string }>()).signatureR2Key;
    expect((await brandProfile(env.DB, 1, ol)).signatureR2Key).toBe(key);
    expect((await app.request(`/api/ops/brands/${ol}/signature`, {}, ENV)).status).toBe(200);
    await app.request(`/api/ops/brands/${ol}/signature`, { method: 'DELETE' }, ENV);
    expect((await brandProfile(env.DB, 1, ol)).signatureR2Key).toBeNull();
  });

  it('Start from copies every brand-level value, payment method, service, contract template and design', async () => {
    mtnBank = (await ok('POST', '/payment-methods', { displayName: 'MTN bank', type: 'cash', brandIds: [mtn] })).paymentMethods.find((m: any) => m.display_name === 'MTN bank').id;
    await run(env.DB, 'UPDATE brands SET payment_method_ids = ? WHERE id = ?', JSON.stringify([mtnBank]), mtn);
    await ok('POST', '/services', { nameEn: 'Strategy day', unitPriceMinor: 500000, brandIds: [mtn] });
    await ok('POST', '/contracts/templates', { name: 'MTN retainer', kind: 'contract', bodyEn: 'Between us.', bodyHe: '', fields: [], brandId: mtn });
    const design = await run(env.DB, "INSERT INTO document_designs (business_id, brand_id, name, json) VALUES (1, ?, 'MTN look', '{}')", mtn);
    await run(env.DB, "INSERT INTO document_design_brand_groups (business_id, brand_id, group_key, design_id) VALUES (1, ?, 'tax', ?)", mtn, design.lastRowId);

    const created = await ok('POST', '/businesses/brands', { nameEn: 'MTN Academy', startFrom: mtn });
    const academy = created.brandId as number;
    expect(created.copied).toMatchObject({ paymentMethods: 1, services: 1, templates: 1, designs: 1 });

    const p = await brandProfile(env.DB, 1, academy);
    expect(p).toMatchObject({ nameEn: 'MTN Academy', taglineEn: 'Growth', bankDetails: 'MTN bank 12-345', texts: { documentEmail: 'MTN note' } });
    const row = (await first<{ bank_details: string | null; tagline_en: string | null }>(env.DB, 'SELECT bank_details, tagline_en FROM brands WHERE id = ?', academy))!;
    // The values are the brand's own, not a fallback.
    expect(row).toEqual({ bank_details: 'MTN bank 12-345', tagline_en: 'Growth' });

    const methods = await all<{ id: number; display_name: string }>(env.DB, 'SELECT id, display_name FROM payment_methods WHERE brand_id = ?', academy);
    expect(methods.map((m) => m.display_name)).toEqual(['MTN bank']);
    expect(p.paymentMethodIds).toEqual([methods[0]!.id]);
    expect(methods[0]!.id).not.toBe(mtnBank);
    expect(await all(env.DB, "SELECT id FROM items WHERE brand_id = ? AND name_en = 'Strategy day'", academy)).toHaveLength(1);
    const tpl = await first<{ id: number; current_version: number }>(env.DB, "SELECT id, current_version FROM contract_templates WHERE brand_id = ? AND name = 'MTN retainer'", academy);
    expect(tpl?.current_version).toBe(1);
    expect(await first(env.DB, 'SELECT id FROM contract_template_versions WHERE template_id = ? AND version = 1', tpl!.id)).not.toBeNull();
    const copiedDesign = await first<{ id: number }>(env.DB, "SELECT id FROM document_designs WHERE brand_id = ? AND name = 'MTN look'", academy);
    const group = await first<{ design_id: number }>(env.DB, "SELECT design_id FROM document_design_brand_groups WHERE brand_id = ? AND group_key = 'tax'", academy);
    expect(group?.design_id).toBe(copiedDesign!.id);
  });

  it('Empty copies nothing', async () => {
    const created = await ok('POST', '/businesses/brands', { nameEn: 'Blank brand' });
    expect(created.copied).toBeNull();
    expect(await all(env.DB, 'SELECT id FROM payment_methods WHERE brand_id = ?', created.brandId)).toHaveLength(0);
    expect((await first<{ bank_details: string | null }>(env.DB, 'SELECT bank_details FROM brands WHERE id = ?', created.brandId))!.bank_details).toBeNull();
  });

  it('Set as default keeps every printed value and moves rows with no brand to the old default', async () => {
    const blank = (await first<{ id: number }>(env.DB, "SELECT id FROM brands WHERE business_id = 1 AND name_en = 'Blank brand'"))!.id;
    await run(env.DB, "INSERT INTO contract_templates (business_id, name, kind) VALUES (1, 'Old template', 'contract')");
    const before = await brandProfile(env.DB, 1, mtn);
    const res = await ok('POST', `/businesses/brands/${blank}/default`);
    expect(res.brands.find((b: any) => b.id === blank).is_default).toBe(1);
    expect(res.brands.find((b: any) => b.id === mtn).is_default).toBe(0);
    const after = await brandProfile(env.DB, 1, blank);
    expect(after.bankDetails).toBe(before.bankDetails);
    expect(after.texts.documentEmail).toBe(before.texts.documentEmail);
    expect((await brandProfile(env.DB, 1, mtn)).bankDetails).toBe(before.bankDetails);
    const old = await first<{ brand_id: number | null }>(env.DB, "SELECT brand_id FROM contract_templates WHERE name = 'Old template'");
    expect(old?.brand_id).toBe(mtn);
    // Back to MTN for the rest of the file.
    await ok('POST', `/businesses/brands/${mtn}/default`);
  });

  it("another business's brand is refused everywhere", async () => {
    await run(env.DB, "INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (563, 'Other Ltd', 'אחר', 'company')");
    await run(env.DB, "INSERT INTO brands (business_id, name_en, is_default) VALUES (563, 'Other brand', 1)");
    const other = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 563'))!.id;
    expect((await call('GET', `/businesses/brands/${other}/identity`)).status).toBe(404);
    expect((await call('PUT', `/businesses/brands/${other}/identity`, { bankDetails: 'x' })).status).toBe(404);
    expect((await call('POST', `/businesses/brands/${other}/default`)).status).toBe(404);
    expect((await call('POST', '/businesses/brands', { nameEn: 'Copy', startFrom: other })).status).toBe(404);
    expect((await app.request(`/api/ops/brands/${other}/signature`, { method: 'DELETE' }, ENV)).status).toBe(404);
  });
});
