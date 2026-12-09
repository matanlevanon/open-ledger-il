import { env } from 'cloudflare:workers';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { accessModule } from '../../../src/modules/access';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, createContractsPublicModule, FakeContractPdfEngine, type ContractsOptions, type FieldDef } from '../../../src/modules/contracts';
import { signingPageHtml } from '../../../src/modules/contracts/public-page';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { FakeMailer } from '../../../src/modules/sending';
import { RATES } from '../../fixtures/documents/rates';
import { pngDataUri, testPng } from '../../fixtures/contracts/png';

/**
 * R65 task 2: Sign all places at once. The checkbox, ticked by default, with the real count. Ticked:
 * one signature in every place. Unticked: each place signed on its own, a different drawing each.
 * One place: no checkbox. The evidence records the way and the hash of each image. And the R60
 * order: a combined package lists the work order first on the signing page and in the signed PDF.
 */

const OWNER = 'owner@example.com';
const TODAY = '2026-11-20';
const engine = new FakeContractPdfEngine();
const mailer = new FakeMailer();
const fx = new FxRates(env.DB, new FakeFxHistory(RATES));
const documentsOptions: DocumentsModuleOptions = { fx: () => fx, ceiling: { async check() {} }, today: () => TODAY };
const options: ContractsOptions = { documentsOptions, engineFor: () => engine, mailerFor: () => mailer, fetchFn: async () => new Response('ok'), now: () => new Date() };
const app = createApp({
  modules: [
    createClientsModule({ today: () => TODAY }),
    createDocumentsModule(documentsOptions),
    createBusinessesModule(documentsOptions),
    accessModule,
    createContractsModule(options),
    createContractsPublicModule(options),
  ],
});
const appEnv = (email?: string) => ({ ...env, ...(email ? { DEV_AUTH_EMAIL: email } : {}), PUBLIC_APP_URL: 'https://ledger.test' });

async function ok(method: string, path: string, body?: unknown) {
  const res = await app.request(`/api${path}`, { method, headers: { 'X-Business-Id': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, appEnv(OWNER));
  const text = await res.text();
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return JSON.parse(text);
}

async function publicCall(url: string, method = 'GET', body?: unknown) {
  return app.request(
    url.replace('https://ledger.test', ''),
    { method, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '84.229.1.2', 'User-Agent': 'Mozilla/5.0 (iPhone) Safari' }, body: body === undefined ? undefined : JSON.stringify(body) },
    appEnv(),
  );
}

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: '', labelHe: '', required: false, options: [], multiple: false, allowOther: false, ...f });
const SIG_A = pngDataUri(testPng(60, 20, 10));
const SIG_B = pngDataUri(testPng(60, 20, 200));
const SIG_C = pngDataUri(testPng(64, 24, 90));

const TERMS = {
  name: 'Standard Terms',
  kind: 'contract',
  bodyEn: '# Standard Terms\n\nGoverning place: {{terms_place}}.\n\n{{client_signature}}',
  bodyHe: '',
  fields: [
    field({ key: 'terms_place', kind: 'owner_input', inputType: 'text', labelEn: 'Governing place', required: true }),
    field({ key: 'client_signature', kind: 'signature', party: 'client', labelEn: 'Client signature', required: true }),
  ],
};

/** Two client signature fields in the work order, one shared with the terms: three places. */
const WORK_ORDER = {
  name: 'Work Order',
  kind: 'work_order',
  bodyEn: '# Work Order\n\nFee {{fee}}.\n\nScope approved: {{scope_sig}}\n\nName: {{signer_name}}\n\n{{client_signature}}',
  bodyHe: '',
  fields: [
    field({ key: 'fee', kind: 'owner_input', inputType: 'money', labelEn: 'Fee', required: true }),
    field({ key: 'signer_name', kind: 'signer_input', inputType: 'name', labelEn: 'Signer name', required: true }),
    field({ key: 'scope_sig', kind: 'signature', party: 'client', labelEn: 'Scope approval' }),
    field({ key: 'client_signature', kind: 'signature', party: 'client', labelEn: 'Client signature', required: true }),
  ],
};

const SINGLE = {
  name: 'One Page',
  kind: 'contract',
  bodyEn: '# One Page\n\nName: {{signer_name}}\n\n{{client_signature}}',
  bodyHe: '',
  fields: [
    field({ key: 'signer_name', kind: 'signer_input', inputType: 'name', labelEn: 'Signer name', required: true }),
    field({ key: 'client_signature', kind: 'signature', party: 'client', labelEn: 'Client signature', required: true }),
  ],
};

let clientId = 0;
let termsId = 0;
let workOrderId = 0;
let singleId = 0;

async function sendPackage(): Promise<{ id: number; url: string }> {
  const { contract } = await ok('POST', '/contracts', {
    clientId,
    templateId: workOrderId,
    includeTemplateId: termsId,
    language: 'en',
    values: { fee: { amountMinor: 100000, currency: 'ILS' }, terms_place: 'Tel Aviv' },
    signer: { name: 'Dana Cohen', email: 'dana@acme.example' },
  });
  const sent = await ok('POST', `/contracts/${contract.id}/send`, { channel: 'email' });
  return { id: contract.id, url: sent.url };
}

async function codeFor(url: string): Promise<string> {
  await publicCall(`${url}/code`, 'POST');
  return /(\d{6})/.exec(mailer.sent[mailer.sent.length - 1]!.text)![1]!;
}

async function sha256(dataUri: string): Promise<string> {
  const bin = atob(dataUri.split(',')[1]!);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Each client signature widget in page order: its field, page, and the bytes of the image it draws. */
async function signedWidgets(id: number): Promise<{ name: string; page: number; image: string; width: number }[]> {
  const row = (await first<{ signed_pdf_r2_key: string }>(env.DB, 'SELECT signed_pdf_r2_key FROM contracts WHERE id = ?', id))!;
  const doc = await PDFDocument.load(new Uint8Array(await (await env.FILES.get(row.signed_pdf_r2_key))!.arrayBuffer()));
  const pages = doc.getPages();
  const out: { name: string; page: number; image: string; width: number }[] = [];
  for (const [f] of doc.catalog.getOrCreateAcroForm().getAllFields()) {
    const t = f.dict.lookup(PDFName.of('T'));
    const name = t instanceof PDFString || t instanceof PDFHexString ? t.decodeText() : '';
    if (name !== 'client_signature' && name !== 'scope_sig') continue;
    const kids = f.dict.lookup(PDFName.of('Kids'), PDFArray);
    for (const k of kids.asArray()) {
      const w = doc.context.lookup(k) as PDFDict;
      const ap = (w.lookup(PDFName.of('AP')) as PDFDict).lookup(PDFName.of('N')) as PDFRawStream;
      const im = ((ap.dict.lookup(PDFName.of('Resources')) as PDFDict).lookup(PDFName.of('XObject')) as PDFDict).lookup(PDFName.of('Im0')) as PDFRawStream;
      out.push({ name, page: pages.findIndex((p) => p.ref === w.get(PDFName.of('P'))), image: Array.from(im.contents.slice(0, 64)).join(','), width: Number(im.dict.get(PDFName.of('Width'))?.toString()) });
    }
  }
  return out.sort((a, b) => a.page - b.page);
}

beforeAll(async () => {
  await run(env.DB, "UPDATE businesses SET name_en = 'Sample Business', name_he = 'עסק לדוגמה', tax_id = '123456782', email = 'hello@sample.example' WHERE id = 1");
  await ok('GET', '/businesses');
  clientId = (await ok('POST', '/clients', { nameEn: 'Acme Ltd', companyId: '515555555', country: 'IL', email: 'office@acme.example' })).client.id;
  termsId = (await ok('POST', '/contracts/templates', TERMS)).template.id;
  workOrderId = (await ok('POST', '/contracts/templates', WORK_ORDER)).template.id;
  singleId = (await ok('POST', '/contracts/templates', SINGLE)).template.id;
});

describe('R65 task 2: the signing page', () => {
  const base = { base: '/api/sending/public/c/x', sender: 'Sample Business', title: 'Work Order', kind: 'work_order' as const, signerEmail: 'a@b.c', signerName: 'Dana', fields: [], codeRequired: false, today: TODAY };

  it('with more than one place: the checkbox, ticked, with the real count, and the line above Sign', () => {
    const html = signingPageHtml({ ...base, lang: 'en', places: ['Work Order, page 1', 'Work Order, page 1', 'Standard Terms, page 2'] });
    expect(html).toContain('<input type="checkbox" id="all-places" checked><span>Use this signature in all 3 signature places</span>');
    expect(html).toContain('<p class="fills" id="fills" aria-live="polite">Your signature goes in all 3 signature places.</p><button type="button" class="primary" id="sign" disabled>');
    expect(html).toContain('<span class="pl-label">3. Standard Terms, page 2</span>');
    // The list waits hidden until the box is unticked.
    expect(html).toContain('<div id="places-box" class="hidden">');
  });

  it('in Hebrew, right to left', () => {
    const html = signingPageHtml({ ...base, lang: 'he', places: ['הזמנת עבודה, עמוד 1', 'תנאים, עמוד 2'] });
    expect(html).toContain('<html lang="he" dir="rtl">');
    expect(html).toContain('להשתמש בחתימה הזו בכל 2 מקומות החתימה');
    expect(html).toContain('החתימה שלך תיכנס לכל 2 מקומות החתימה.');
  });

  it('with one place, no checkbox and no list', () => {
    for (const places of [['One Page, page 1'], []]) {
      const html = signingPageHtml({ ...base, lang: 'en', places });
      expect(html).not.toContain('id="all-places"');
      expect(html).not.toContain('id="places-box"');
      expect(html).not.toContain('id="fills"');
    }
  });

  it('the page script parses', () => {
    const html = signingPageHtml({ ...base, lang: 'en', places: ['A, page 1', 'B, page 2'] });
    const script = /<script>([\s\S]*)<\/script>/.exec(html)![1]!;
    expect(() => new Function(script)).not.toThrow();
  });
});

describe('R65 task 2: signing a package with three places', () => {
  it('the signing page counts every place, with its part and page, work order first', async () => {
    const { url } = await sendPackage();
    const page = await (await publicCall(url)).text();
    expect(page).toContain('Use this signature in all 3 signature places');
    expect(page).toContain('<span class="pl-label">1. Work Order, page 1</span>');
    expect(page).toContain('<span class="pl-label">2. Work Order, page 1</span>');
    expect(page).toContain('<span class="pl-label">3. Standard Terms, page 2</span>');
    // R60: the web view lists the work order first.
    const view = await (await publicCall(`${url}/view`)).text();
    expect(view.indexOf('<h1>Work Order</h1>')).toBeLessThan(view.indexOf('<h1>Standard Terms</h1>'));
  });

  it('ticked: one signature fills every place, and the evidence says so', async () => {
    const { id, url } = await sendPackage();
    await publicCall(url);
    const res = await publicCall(`${url}/sign`, 'POST', { values: { signer_name: 'Dana Cohen' }, code: await codeFor(url), signaturePng: SIG_A, signatureMode: 'all', consent: true });
    expect(res.status).toBe(200);
    const widgets = await signedWidgets(id);
    expect(widgets).toHaveLength(3);
    expect(new Set(widgets.map((w) => w.image)).size).toBe(1);
    const html = engine.renders[engine.renders.length - 1]!;
    expect(html).toContain('<tr><th>Signature</th><td>One signature, used in all 3 signature places.</td></tr>');
    expect(html).toContain(`<tr><th>Signature image SHA-256</th><td class="hash">${await sha256(SIG_A)}</td></tr>`);
    // R60: the signed PDF prints the work order first.
    expect(html.indexOf('<h1>Work Order</h1>')).toBeLessThan(html.indexOf('<h1>Standard Terms</h1>'));
    const ev = (await first<{ details_json: string }>(env.DB, "SELECT details_json FROM contract_events WHERE contract_id = ? AND kind = 'signed'", id))!;
    expect(JSON.parse(ev.details_json)).toMatchObject({ signatureMode: 'all', signaturePlaces: 3, signatureSha256s: [await sha256(SIG_A)] });
  });

  it('unticked: each place gets its own drawing, and the evidence lists each place and hash', async () => {
    const { id, url } = await sendPackage();
    await publicCall(url);
    const res = await publicCall(`${url}/sign`, 'POST', { values: { signer_name: 'Dana Cohen' }, code: await codeFor(url), signatureMode: 'each', placeSignatures: [SIG_A, SIG_B, SIG_C], consent: true });
    expect(res.status).toBe(200);
    const widgets = await signedWidgets(id);
    expect(widgets).toHaveLength(3);
    expect(new Set(widgets.map((w) => w.image)).size).toBe(3);
    // Place 1 is the scope approval, place 3 the terms box on page 2, drawn with the wider image C.
    expect(widgets.find((w) => w.name === 'scope_sig')!.width).toBe(60);
    expect(widgets.find((w) => w.page === 1)).toMatchObject({ name: 'client_signature', width: 64 });
    expect(widgets.find((w) => w.page === 0 && w.name === 'client_signature')!.width).toBe(60);
    const html = engine.renders[engine.renders.length - 1]!;
    expect(html).toContain('<tr><th>Signature</th><td>Signed each of the 3 signature places on its own.</td></tr>');
    expect(html).toContain(`<tr><th>Signature 3 SHA-256</th><td>Standard Terms, page 2<br><span class="hash">${await sha256(SIG_C)}</span></td></tr>`);
    const ev = (await first<{ details_json: string }>(env.DB, "SELECT details_json FROM contract_events WHERE contract_id = ? AND kind = 'signed'", id))!;
    expect(JSON.parse(ev.details_json)).toMatchObject({ signatureMode: 'each', signaturePlaces: 3, signatureSha256s: [await sha256(SIG_A), await sha256(SIG_B), await sha256(SIG_C)] });
  });

  it('unticked with a place missing: refused, nothing signed', async () => {
    const { id, url } = await sendPackage();
    await publicCall(url);
    const res = await publicCall(`${url}/sign`, 'POST', { values: { signer_name: 'Dana Cohen' }, code: await codeFor(url), signatureMode: 'each', placeSignatures: [SIG_A, SIG_B], consent: true });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Sign all 3 signature places.');
    expect((await first<{ status: string }>(env.DB, 'SELECT status FROM contracts WHERE id = ?', id))!.status).toBe('viewed');
  });
});

describe('R65 task 2: one place', () => {
  it('no checkbox, and the evidence says one signature place', async () => {
    const { contract } = await ok('POST', '/contracts', { clientId, templateId: singleId, language: 'en', values: {}, signer: { name: 'Dana Cohen', email: 'dana@acme.example' } });
    const { url } = await ok('POST', `/contracts/${contract.id}/send`, { channel: 'email' });
    const page = await (await publicCall(url)).text();
    expect(page).not.toContain('id="all-places"');
    const res = await publicCall(`${url}/sign`, 'POST', { values: { signer_name: 'Dana Cohen' }, code: await codeFor(url), signaturePng: SIG_A, consent: true });
    expect(res.status).toBe(200);
    expect(engine.renders[engine.renders.length - 1]!).toContain('<tr><th>Signature</th><td>One signature place.</td></tr>');
  });
});
