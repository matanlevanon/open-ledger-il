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
 * R56 task 1: a contract or work order under brand B carries B's owner signature image, sender,
 * Reply-To and contract text, on the sent PDF, the email and the signing page. A signed contract
 * never changes after its brand does.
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

async function ok(method: string, path: string, body?: unknown): Promise<any> {
  const res = await app.request(
    `/api${path}`,
    { method, headers: { 'X-Business-Id': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, DEV_AUTH_EMAIL: OWNER, PUBLIC_APP_URL: 'https://ledger.test' },
  );
  const text = await res.text();
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function publicCall(url: string, method = 'GET', body?: unknown) {
  return app.request(
    url.replace('https://ledger.test', ''),
    { method, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '84.229.1.2', 'User-Agent': 'Mozilla/5.0 (iPhone) Safari' }, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, PUBLIC_APP_URL: 'https://ledger.test' },
  );
}

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: f.key, labelHe: f.key, required: false, options: [], multiple: false, allowOther: false, ...f });
const FIELDS: FieldDef[] = [
  field({ key: 'biz_name', kind: 'business', source: 'name' }),
  field({ key: 'client_name', kind: 'client', source: 'name' }),
  field({ key: 'fee', kind: 'owner_input', inputType: 'money', required: true }),
  field({ key: 'signer_name', kind: 'signer_input', inputType: 'name', required: true }),
  field({ key: 'owner_signature', kind: 'signature', party: 'owner', labelEn: 'Our signature', required: true }),
  field({ key: 'client_signature', kind: 'signature', party: 'client', required: true }),
];
const BODY = 'Between {{biz_name}} and {{client_name}}.\n\nFee {{fee}}.\n\nName: {{signer_name}}\n\n{{owner_signature}}\n\n{{client_signature}}';

const DEFAULT_SIG = testPng(50, 20, 40);
const OL_SIG = testPng(50, 20, 220);
let olBrand = 0;
let clientId = 0;
let olTemplate = 0;

async function sendOl(channel: 'email' | 'link') {
  const { contract } = await ok('POST', '/contracts', {
    clientId,
    templateId: olTemplate,
    language: 'en',
    values: { fee: { amountMinor: 250000, currency: 'ILS' } },
    signer: { name: 'Noa Bar', email: 'noa@client.example' },
    ownerSign: true,
  });
  const sent = await ok('POST', `/contracts/${contract.id}/send`, { channel });
  return { id: contract.id as number, url: sent.url as string };
}

beforeAll(async () => {
  await run(env.DB, "UPDATE businesses SET name_en = 'MTN Consulting', name_he = 'MTN ייעוץ', tax_id = '123456782', address_en = 'Tel Aviv', email = 'hello@mtn.example' WHERE id = 1");
  await ok('GET', '/businesses');
  await env.FILES.put('sig/r56c-default.png', DEFAULT_SIG, { httpMetadata: { contentType: 'image/png' } });
  await env.FILES.put('sig/r56c-ol.png', OL_SIG, { httpMetadata: { contentType: 'image/png' } });
  await run(env.DB, "UPDATE brands SET signature_r2_key = 'sig/r56c-default.png', text_contract_email = 'MTN contract note' WHERE business_id = 1 AND is_default = 1");
  olBrand = (await ok('POST', '/businesses/brands', { nameEn: 'Open Ledger IL', email: 'install@ol.example' })).brandId;
  await run(
    env.DB,
    "UPDATE brands SET signature_r2_key = 'sig/r56c-ol.png', sender_email = 'hello@ledger.test', reply_to = 'support@ol.example', text_contract_email = 'Open Ledger contract note' WHERE id = ?",
    olBrand,
  );
  clientId = (await ok('POST', '/clients', { nameEn: 'Client Co', country: 'IL', email: 'office@client.example' })).client.id;
  olTemplate = (await ok('POST', '/contracts/templates', { name: 'Open Ledger installation', kind: 'work_order', bodyEn: BODY, bodyHe: '', fields: FIELDS, brandId: olBrand })).template.id;
});

describe('R56 contracts under brand B', () => {
  it("the sent PDF, the email and the signing page carry B's signature image, sender and text", async () => {
    const preview = await app.request(
      '/api/contracts/preview',
      {
        method: 'POST',
        headers: { 'X-Business-Id': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ clientId, templateId: olTemplate, language: 'en', values: { fee: { amountMinor: 250000, currency: 'ILS' } }, signer: { name: 'Noa Bar' }, ownerSign: true }),
      },
      { ...env, DEV_AUTH_EMAIL: OWNER, PUBLIC_APP_URL: 'https://ledger.test' },
    );
    const previewHtml = await preview.text();
    expect(previewHtml).toContain(pngDataUri(OL_SIG));
    expect(previewHtml).not.toContain(pngDataUri(DEFAULT_SIG));
    const { url } = await sendOl('email');
    const mail = mailer.sent[mailer.sent.length - 1]!;
    expect(mail).toMatchObject({ fromName: 'Open Ledger IL', fromAddress: 'hello@ledger.test', replyTo: 'support@ol.example' });
    expect(mail.text).toContain('Open Ledger contract note');
    expect(mail.text).not.toContain('MTN');
    const view = await (await publicCall(`${url}/view`)).text();
    expect(view).toContain(pngDataUri(OL_SIG));
    expect(view).not.toContain(pngDataUri(DEFAULT_SIG));
  });

  it('a signed contract keeps its signed PDF byte for byte after its brand changes', async () => {
    // With email off, the signer signs without an emailed code.
    mailOn = false;
    const { id, url } = await sendOl('link');
    const signed = await publicCall(`${url}/sign`, 'POST', { values: { signer_name: 'Noa Bar' }, signaturePng: pngDataUri(testPng(60, 20, 10)), consent: true });
    expect(signed.status, await signed.clone().text()).toBe(200);
    const row = (await first<{ signed_pdf_r2_key: string; signed_pdf_sha256: string | null }>(env.DB, 'SELECT signed_pdf_r2_key, signed_pdf_sha256 FROM contracts WHERE id = ?', id))!;
    const before = new Uint8Array(await (await env.FILES.get(row.signed_pdf_r2_key))!.arrayBuffer());
    await run(env.DB, "UPDATE brands SET name_en = 'Renamed', signature_r2_key = 'sig/r56c-default.png', text_contract_email = 'Changed' WHERE id = ?", olBrand);
    const pdf = await publicCall(`${url}/pdf`);
    const after = new Uint8Array(await (await env.FILES.get(row.signed_pdf_r2_key))!.arrayBuffer());
    expect(after).toEqual(before);
    if (pdf.status === 200) expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(before);
    const again = (await first<{ signed_pdf_sha256: string | null }>(env.DB, 'SELECT signed_pdf_sha256 FROM contracts WHERE id = ?', id))!;
    expect(again.signed_pdf_sha256).toBe(row.signed_pdf_sha256);
    await run(env.DB, "UPDATE brands SET name_en = 'Open Ledger IL', signature_r2_key = 'sig/r56c-ol.png', text_contract_email = 'Open Ledger contract note' WHERE id = ?", olBrand);
    mailOn = true;
  });
});
