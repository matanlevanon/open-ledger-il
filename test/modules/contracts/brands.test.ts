import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, createContractsPublicModule, FakeContractPdfEngine, type ContractsOptions, type FieldDef } from '../../../src/modules/contracts';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { FakeMailer } from '../../../src/modules/sending';
import { RATES } from '../../fixtures/documents/rates';
import { pngDataUri, testPng } from '../../fixtures/contracts/png';

/**
 * R53 task 1: contracts and work orders print, mail and sign under a brand. The template brings
 * it, a draft may change it, the send fixes it. A brand of another business is refused.
 */

const OWNER = 'owner@example.com';
const TODAY = '2026-11-20';
const engine = new FakeContractPdfEngine();
const mailer = new FakeMailer();
let mailOn = true;
const fx = new FxRates(env.DB, new FakeFxHistory(RATES));
const documentsOptions: DocumentsModuleOptions = { fx: () => fx, ceiling: { async check() {} }, today: () => TODAY };
const options: ContractsOptions = { documentsOptions, engineFor: () => engine, mailerFor: () => (mailOn ? mailer : null), now: () => new Date() };
const app = createApp({
  modules: [
    createClientsModule({ today: () => TODAY }),
    createDocumentsModule(documentsOptions),
    createBusinessesModule(documentsOptions),
    createContractsModule(options),
    createContractsPublicModule(options),
  ],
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
    // HTML
  }
  return { status: res.status, body: parsed, text };
}

async function ok(method: string, path: string, body?: unknown) {
  const res = await call(method, path, body);
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${res.text}`);
  return res.body;
}

async function publicCall(url: string, method = 'GET', body?: unknown) {
  return app.request(
    url.replace('https://ledger.test', ''),
    { method, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '84.229.1.2', 'User-Agent': 'Mozilla/5.0 (iPhone) Safari' }, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, PUBLIC_APP_URL: 'https://ledger.test' },
  );
}

async function sqlError(sql: string, ...params: (string | number | null)[]) {
  try {
    await env.DB.prepare(sql).bind(...params).run();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: f.key, labelHe: f.key, required: false, options: [], multiple: false, allowOther: false, ...f });
const FIELDS: FieldDef[] = [
  field({ key: 'biz_name', kind: 'business', source: 'name' }),
  field({ key: 'biz_email', kind: 'business', source: 'email' }),
  field({ key: 'biz_tax', kind: 'business', source: 'tax_id' }),
  field({ key: 'client_name', kind: 'client', source: 'name' }),
  field({ key: 'scope_text', kind: 'owner_input', inputType: 'multiline', mapsTo: 'description' }),
  field({ key: 'fee', kind: 'owner_input', inputType: 'money', required: true, mapsTo: 'amount' }),
  field({ key: 'signer_name', kind: 'signer_input', inputType: 'name', required: true }),
  field({ key: 'client_signature', kind: 'signature', party: 'client', required: true }),
];
const BODY = 'Between {{biz_name}} ({{biz_email}}, {{biz_tax}}) and {{client_name}}.\n\n{{scope_text}}\n\nFee {{fee}}.\n\nName: {{signer_name}}\n\n{{client_signature}}';

const OL_LOGO = testPng(30, 30, 200);
const olLogoUri = pngDataUri(OL_LOGO);
let olBrand = 0;
let otherBrand = 0;
let clientId = 0;
let olTemplate = 0;

const values = { scope_text: 'Install Open Ledger', fee: { amountMinor: 250000, currency: 'ILS' } };
const signer = { name: 'Noa Bar', email: 'noa@client.example' };

async function newDraft(templateId: number, extra: Record<string, unknown> = {}) {
  const res = await ok('POST', '/contracts', { clientId, templateId, language: 'en', values, signer, ...extra });
  return res.contract.id as number;
}

async function sendDraft(id: number) {
  return ok('POST', `/contracts/${id}/send`, { channel: mailOn ? 'email' : 'link' });
}

beforeAll(async () => {
  await run(env.DB, "UPDATE businesses SET name_en = 'MTN Consulting', name_he = 'MTN ייעוץ', tax_id = '123456782', address_en = 'Tel Aviv', email = 'hello@mtn.example' WHERE id = 1");
  await ok('GET', '/businesses');
  const created = await ok('POST', '/businesses/brands', { nameEn: 'Open Ledger IL', email: 'install@ol.example', website: 'ol.example' });
  olBrand = created.brandId;
  await env.FILES.put('brand/r53-ol.png', OL_LOGO, { httpMetadata: { contentType: 'image/png' } });
  await run(env.DB, "UPDATE brands SET logo_r2_key = 'brand/r53-ol.png' WHERE id = ?", olBrand);
  // A second business and its brand, for the isolation checks.
  await run(env.DB, "INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (531, 'Other Ltd', 'אחר', 'company')");
  await run(env.DB, "INSERT INTO brands (business_id, name_en, is_default) VALUES (531, 'Other brand', 1)");
  otherBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 531'))!.id;
  clientId = (await ok('POST', '/clients', { nameEn: 'Client Co', country: 'IL', email: 'office@client.example' })).client.id;
  olTemplate = (await ok('POST', '/contracts/templates', { name: 'Open Ledger installation', kind: 'work_order', bodyEn: BODY, bodyHe: '', fields: FIELDS, brandId: olBrand })).template.id;
});

describe('R53 brand on contract templates', () => {
  it('a template keeps the brand it was set to, and the editor can change it without a new version', async () => {
    const { template } = await ok('GET', `/contracts/templates/${olTemplate}`);
    expect(template.brandId).toBe(olBrand);
    const saved = await ok('PUT', `/contracts/templates/${olTemplate}`, { name: template.name, kind: template.kind, bodyEn: template.bodyEn, bodyHe: template.bodyHe, fields: template.fields, active: true, brandId: null });
    expect(saved.template.brandId).toBeNull();
    expect(saved.template.version).toBe(template.version);
    const back = await ok('PUT', `/contracts/templates/${olTemplate}`, { name: template.name, kind: template.kind, bodyEn: template.bodyEn, bodyHe: template.bodyHe, fields: template.fields, active: true, brandId: olBrand });
    expect(back.template.brandId).toBe(olBrand);
  });

  it("another business's brand is refused on a template", async () => {
    const res = await call('POST', '/contracts/templates', { name: 'Stray', kind: 'contract', bodyEn: 'x', bodyHe: '', fields: [], brandId: otherBrand });
    expect(res.status).toBe(404);
    expect(await sqlError('UPDATE contract_templates SET brand_id = ? WHERE id = ?', otherBrand, olTemplate)).toMatch(/business_mismatch/);
  });
});

describe('R53 a contract takes its template brand', () => {
  it('the new-contract defaults and the draft carry the template brand, business fields read the brand', async () => {
    const defaults = await ok('GET', `/contracts/new?clientId=${clientId}&templateId=${olTemplate}`);
    expect(defaults.brandId).toBe(olBrand);
    expect(defaults.values.biz_name).toBe('Open Ledger IL');
    expect(defaults.values.biz_email).toBe('install@ol.example');
    // The tax id always comes from the business.
    expect(defaults.values.biz_tax).toBe('123456782');
    const id = await newDraft(olTemplate);
    const row = (await first<{ brand_id: number; field_values_json: string }>(env.DB, 'SELECT brand_id, field_values_json FROM contracts WHERE id = ?', id))!;
    expect(row.brand_id).toBe(olBrand);
    expect(JSON.parse(row.field_values_json).biz_email).toBe('install@ol.example');
    const { contract } = await ok('GET', `/contracts/${id}`);
    expect(contract.brandId).toBe(olBrand);
  });

  it('a draft can change its brand, and its business fields follow', async () => {
    const id = await newDraft(olTemplate);
    await ok('PUT', `/contracts/${id}`, { clientId, templateId: olTemplate, language: 'en', values, signer, brandId: null });
    const row = (await first<{ brand_id: number | null; field_values_json: string }>(env.DB, 'SELECT brand_id, field_values_json FROM contracts WHERE id = ?', id))!;
    expect(row.brand_id).toBeNull();
    expect(JSON.parse(row.field_values_json).biz_email).toBe('hello@mtn.example');
    // Leaving brandId out keeps the brand the draft has.
    await ok('PUT', `/contracts/${id}`, { clientId, templateId: olTemplate, language: 'en', values, signer, brandId: olBrand });
    await ok('PUT', `/contracts/${id}`, { clientId, templateId: olTemplate, language: 'en', values, signer });
    expect((await first<{ brand_id: number }>(env.DB, 'SELECT brand_id FROM contracts WHERE id = ?', id))!.brand_id).toBe(olBrand);
  });

  it('the preview prints the brand name and logo', async () => {
    const html = String(await ok('POST', '/contracts/preview', { clientId, templateId: olTemplate, language: 'en', values, signer }));
    expect(html).toContain('Open Ledger IL');
    expect(html).toContain(olLogoUri);
    expect(html).not.toContain('MTN Consulting');
  });

  it("another business's brand is refused on a contract", async () => {
    const res = await call('POST', '/contracts', { clientId, templateId: olTemplate, language: 'en', values, signer, brandId: otherBrand });
    expect(res.status).toBe(404);
    const id = await newDraft(olTemplate);
    expect(await sqlError('UPDATE contracts SET brand_id = ? WHERE id = ?', otherBrand, id)).toMatch(/business_mismatch/);
  });
});

describe('R53 the send fixes the brand', () => {
  it('the sent PDF, the email From name, the signing page and the signed PDF use the brand', async () => {
    mailOn = true;
    const id = await newDraft(olTemplate);
    const sent = await sendDraft(id);
    const sentHtml = engine.renders[engine.renders.length - 1]!;
    expect(sentHtml).toContain('Open Ledger IL');
    expect(sentHtml).toContain(olLogoUri);
    const mail = mailer.sent[mailer.sent.length - 1]!;
    expect(mail.fromName).toBe('Open Ledger IL');
    expect(mail.subject).toContain('Open Ledger IL');

    const page = await (await publicCall(sent.url)).text();
    expect(page).toContain('Open Ledger IL');
    expect(page).not.toContain('MTN Consulting');
    const view = await (await publicCall(`${sent.url}/view`)).text();
    expect(view).toContain(olLogoUri);

    // Update refused once sent.
    expect(await sqlError('UPDATE contracts SET brand_id = NULL WHERE id = ?', id)).toMatch(/contract_fixed/);
    expect((await call('PUT', `/contracts/${id}`, { clientId, templateId: olTemplate, language: 'en', values, signer, brandId: null })).status).toBe(409);

    mailOn = false;
    const linkOnly = await newDraft(olTemplate);
    const link = await sendDraft(linkOnly);
    const signed = await publicCall(`${link.url}/sign`, 'POST', { values: { signer_name: 'Noa Bar' }, signaturePng: pngDataUri(testPng(60, 20, 10)), consent: true });
    expect(signed.status).toBe(200);
    const signedHtml = engine.renders[engine.renders.length - 1]!;
    expect(signedHtml).toContain('Open Ledger IL');
    expect(signedHtml).toContain(olLogoUri);
    mailOn = true;
  });

  it('a signed work order hands its brand to the draft pro forma', async () => {
    mailOn = false;
    const id = await newDraft(olTemplate);
    const link = await sendDraft(id);
    expect((await publicCall(`${link.url}/sign`, 'POST', { values: { signer_name: 'Noa Bar' }, signaturePng: pngDataUri(testPng(60, 20, 10)), consent: true })).status).toBe(200);
    const pf = await ok('POST', `/contracts/${id}/proforma`, {});
    const doc = (await first<{ brand_id: number }>(env.DB, 'SELECT brand_id FROM documents WHERE id = ?', pf.documentId))!;
    expect(doc.brand_id).toBe(olBrand);
    mailOn = true;
  });

  it('the Standard Terms included in a work order print under the work order brand', async () => {
    const terms = await ok('POST', '/contracts/templates', { name: 'Terms R53', kind: 'contract', bodyEn: 'Terms of {{t_biz}}.', bodyHe: '', fields: [field({ key: 't_biz', kind: 'business', source: 'name' })] });
    const html = String(await ok('POST', '/contracts/preview', { clientId, templateId: olTemplate, includeTemplateId: terms.template.id, language: 'en', values, signer }));
    expect(html).toMatch(/Terms of[\s\S]{0,400}Open Ledger IL/);
    expect(html).not.toContain('MTN Consulting');
  });
});

describe('R53 a contract starts with the client home brand', () => {
  it('a template with no brand takes the client home brand, a template brand wins over it', async () => {
    const plainTemplate = (await ok('POST', '/contracts/templates', { name: 'Plain agreement', kind: 'contract', bodyEn: BODY, bodyHe: '', fields: FIELDS })).template.id;
    const olClient = (await ok('POST', '/clients', { nameEn: 'OL home client', country: 'IL', brandId: olBrand })).client.id;
    const defaults = await ok('GET', `/contracts/new?clientId=${olClient}&templateId=${plainTemplate}`);
    expect(defaults.brandId).toBe(olBrand);
    const { contract } = await ok('POST', '/contracts', { clientId: olClient, templateId: plainTemplate, language: 'en', values, signer });
    expect((await first<{ brand_id: number }>(env.DB, 'SELECT brand_id FROM contracts WHERE id = ?', contract.id))!.brand_id).toBe(olBrand);
    // A client with no home brand, on a template with no brand: the default brand.
    const plain = await ok('POST', '/contracts', { clientId, templateId: plainTemplate, language: 'en', values, signer });
    expect((await first<{ brand_id: number | null }>(env.DB, 'SELECT brand_id FROM contracts WHERE id = ?', plain.contract.id))!.brand_id).toBeNull();
  });
});
