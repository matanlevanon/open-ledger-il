import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, FakeContractPdfEngine, type ContractsOptions, type FieldDef } from '../../../src/modules/contracts';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import migration from '../../../migrations/5201_contract_service_brands.sql?raw';
import { RATES } from '../../fixtures/documents/rates';

/**
 * R54 task 2: each work order service belongs to one brand. All brands copies it with its items.
 * The scope picker of a brand B work order offers B's services only. A sent work order keeps the
 * PDF it was sent with, whatever happens to the services later.
 */

const OWNER = 'owner@example.com';
const TODAY = '2026-11-20';
const engine = new FakeContractPdfEngine();
const fx = new FxRates(env.DB, new FakeFxHistory(RATES));
const documentsOptions: DocumentsModuleOptions = { fx: () => fx, ceiling: { async check() {} }, today: () => TODAY };
const options: ContractsOptions = { documentsOptions, engineFor: () => engine, mailerFor: () => null, now: () => new Date() };
const app = createApp({
  modules: [createClientsModule({ today: () => TODAY }), createDocumentsModule(documentsOptions), createBusinessesModule(documentsOptions), createContractsModule(options)],
});
const appEnv = { ...env, DEV_AUTH_EMAIL: OWNER, PUBLIC_APP_URL: 'https://ledger.test' };

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(
    `/api${path}`,
    { method, headers: { 'X-Business-Id': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    appEnv,
  );
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // a PDF
  }
  return { status: res.status, body: parsed, bytes: text };
}

async function ok(method: string, path: string, body?: unknown) {
  const res = await call(method, path, body);
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${res.bytes}`);
  return res.body;
}

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: f.key, labelHe: f.key, required: false, options: [], multiple: false, allowOther: false, ...f });
const FIELDS: FieldDef[] = [
  field({ key: 'client_name', kind: 'client', source: 'name' }),
  field({ key: 'scope', kind: 'choice', binding: 'services', multiple: true }),
  field({ key: 'signer_name', kind: 'signer_input', inputType: 'name', required: true }),
  field({ key: 'client_signature', kind: 'signature', party: 'client', required: true }),
];
const BODY = 'Work order for {{client_name}}.\n\n{{scope}}\n\nName: {{signer_name}}\n\n{{client_signature}}';
const signer = { name: 'Noa Bar', email: 'noa@client.example' };

let defaultBrand = 0;
let olBrand = 0;
let clientId = 0;
let templateId = 0;

const service = (name: string, items: string[]) => ({
  nameEn: name,
  nameHe: '',
  model: 'fixed_fee',
  descriptionEn: `${name} description`,
  descriptionHe: '',
  sortOrder: 50,
  active: true,
  items: items.map((labelEn) => ({ labelEn, labelHe: '', active: true })),
});

beforeAll(async () => {
  defaultBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
  clientId = (await ok('POST', '/clients', { nameEn: 'Client Co', country: 'IL', email: 'office@client.example' })).client.id;
  templateId = (await ok('POST', '/contracts/templates', { name: 'Installation', kind: 'work_order', bodyEn: BODY, bodyHe: '', fields: FIELDS })).template.id;
});

describe('R54 work order services by brand', () => {
  it('a one-brand business creates without a choice, on its only brand, and the backfill used the default brand', async () => {
    const body = await ok('POST', '/contracts/services', service('One brand audit', ['Kickoff']));
    const row = body.services.find((s: any) => s.nameEn === 'One brand audit');
    expect(row.brandId).toBe(defaultBrand);
    // The seeded services sit on the default brand.
    expect(body.services.every((s: any) => s.brandId === defaultBrand)).toBe(true);
    // The backfill statement on a copy: every service gets its business's default brand.
    await run(env.DB, 'CREATE TABLE t_cs AS SELECT id, business_id, NULL AS brand_id FROM contract_services');
    const backfill = migration.slice(migration.indexOf('UPDATE contract_services'), migration.indexOf('-- A brand of another business'));
    await env.DB.prepare(backfill.replace(/\bcontract_services\b/g, 't_cs')).run();
    const copied = await all<{ brand_id: number | null }>(env.DB, 'SELECT brand_id FROM t_cs WHERE business_id = 1');
    expect(copied.length).toBeGreaterThan(0);
    expect(copied.every((r) => r.brand_id === defaultBrand)).toBe(true);
    await run(env.DB, 'DROP TABLE t_cs');
  });

  it('all brands copies the service with its items, one brand makes one, no choice is refused', async () => {
    olBrand = (await ok('POST', '/businesses/brands', { nameEn: 'Open Ledger IL' })).brandId;
    expect((await call('POST', '/contracts/services', service('No choice', []))).status).toBe(400);

    const both = await ok('POST', '/contracts/services', { ...service('Support', ['Email support', 'Calls']), allBrands: true });
    const copies = both.services.filter((s: any) => s.nameEn === 'Support');
    expect(copies.map((s: any) => s.brandId).sort()).toEqual([defaultBrand, olBrand].sort());
    for (const c of copies) expect(c.items.map((i: any) => i.labelEn)).toEqual(['Email support', 'Calls']);
    // Each copy owns its own items.
    expect(new Set(copies.flatMap((c: any) => c.items.map((i: any) => i.id))).size).toBe(4);

    const one = await ok('POST', '/contracts/services', { ...service('Ledger install', ['Server', 'Training']), brandIds: [olBrand] });
    expect(one.services.filter((s: any) => s.nameEn === 'Ledger install').map((s: any) => s.brandId)).toEqual([olBrand]);
  });

  it("the scope picker of a brand B work order lists only B's services, and the server refuses another brand's", async () => {
    const ol = await ok('GET', `/contracts/services?brand=${olBrand}`);
    expect(ol.services.length).toBeGreaterThan(0);
    expect(ol.services.every((s: any) => s.brandId === olBrand)).toBe(true);
    const mtnService = (await ok('GET', `/contracts/services?brand=${defaultBrand}`)).services[0];
    const res = await call('POST', '/contracts', { clientId, templateId, language: 'en', brandId: olBrand, signer, values: { scope: { services: [{ serviceId: mtnService.id, itemIds: [] }] } } });
    expect(res.status).toBe(400);
  });

  it('a sent work order keeps its PDF and scope after its services are edited or moved', async () => {
    const install = (await ok('GET', `/contracts/services?brand=${olBrand}`)).services.find((s: any) => s.nameEn === 'Ledger install');
    const values = { scope: { services: [{ serviceId: install.id, itemIds: [install.items[0].id], other: 'Remote', note: null, fee: null }] } };
    const draft = await ok('POST', '/contracts', { clientId, templateId, language: 'en', brandId: olBrand, signer, values });
    const id = draft.contract.id;
    await ok('POST', `/contracts/${id}/send`, { channel: 'link' });
    const pdfBefore = (await call('GET', `/contracts/${id}/pdf`)).bytes;
    const valuesBefore = (await first<{ field_values_json: string }>(env.DB, 'SELECT field_values_json FROM contracts WHERE id = ?', id))!.field_values_json;
    expect(valuesBefore).toContain('Ledger install');

    await ok('PUT', `/contracts/services/${install.id}`, { ...service('Ledger install, renamed', ['Other item']), brandId: defaultBrand });
    const moved = await first<{ brand_id: number; name_en: string }>(env.DB, 'SELECT brand_id, name_en FROM contract_services WHERE id = ?', install.id);
    expect(moved).toEqual({ brand_id: defaultBrand, name_en: 'Ledger install, renamed' });

    const pdfAfter = (await call('GET', `/contracts/${id}/pdf`)).bytes;
    expect(pdfAfter).toBe(pdfBefore);
    const valuesAfter = (await first<{ field_values_json: string }>(env.DB, 'SELECT field_values_json FROM contracts WHERE id = ?', id))!.field_values_json;
    expect(valuesAfter).toBe(valuesBefore);
  });

  it("another business's brand is refused on a work order service", async () => {
    await run(env.DB, "INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (543, 'Other Ltd', 'אחר', 'company')");
    await run(env.DB, "INSERT INTO brands (business_id, name_en, is_default) VALUES (543, 'Other brand', 1)");
    const other = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 543'))!.id;
    expect((await call('POST', '/contracts/services', { ...service('Stray', []), brandIds: [other] })).status).toBe(404);
    const any = (await ok('GET', `/contracts/services?brand=${olBrand}`)).services[0];
    expect((await call('PUT', `/contracts/services/${any.id}`, { ...service(any.nameEn, []), brandId: other })).status).toBe(404);
    await expect(run(env.DB, 'UPDATE contract_services SET brand_id = ? WHERE id = ?', other, any.id)).rejects.toThrow();
  });
});
