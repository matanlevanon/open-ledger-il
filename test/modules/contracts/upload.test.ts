import { env } from 'cloudflare:workers';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, StandardFonts } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { accessModule } from '../../../src/modules/access';
import { contractsList } from '../../../src/modules/api/contracts';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, createContractsPublicModule, FakeContractPdfEngine, readFields, type ContractsOptions, type UploadField } from '../../../src/modules/contracts';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { FakeMailer } from '../../../src/modules/sending';
import { RATES } from '../../fixtures/documents/rates';
import { pngDataUri, testPng } from '../../fixtures/contracts/png';

/**
 * R67: send your own PDF for signature. Upload limits and the locked-PDF refusal, no Send without a
 * client signature field, fields added, moved and deleted, locked after send, the signed PDF keeps
 * every original page and stamps each field, the certificate hashes, save and reuse as a template,
 * and Sign all places ticked and unticked.
 */

const OWNER = 'owner@example.com';
const TODAY = '2026-12-09';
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

async function call(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { 'X-Business-Id': '1' };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await app.request(`/api${path}`, { method, headers, body: payload }, appEnv(OWNER));
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // a PDF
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
    appEnv(),
  );
}

/** A PDF of `pages` pages, each with its own marker text, letter size. */
async function samplePdf(marker: string, pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) doc.addPage([612, 792]).drawText(`${marker} page ${i}`, { x: 60, y: 700, size: 14, font });
  return doc.save();
}

/** A PDF whose trailer says it is encrypted, as a password-protected PDF does. */
async function lockedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard', V: 1, R: 2, P: -4, O: PDFString.of('x'.repeat(32)), U: PDFString.of('y'.repeat(32)) }));
  return doc.save();
}

async function sha256(bytes: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The content streams of a page, whether it holds one or an array of them. */
function streamsOf(doc: PDFDocument, index: number): PDFRawStream[] {
  const contents = doc.getPages()[index]!.node.Contents();
  if (!contents) return [];
  if (contents instanceof PDFArray) return contents.asArray().map((r) => doc.context.lookup(r) as PDFRawStream).filter((s) => s instanceof PDFRawStream);
  return contents instanceof PDFRawStream ? [contents] : [];
}

const dataBytes = (uri: string) => Uint8Array.from(atob(uri.split(',')[1]!), (c) => c.charCodeAt(0));

function uploadForm(bytes: Uint8Array, fields: Record<string, string>) {
  const form = new FormData();
  form.append('file', new File([bytes], 'agreement.pdf', { type: 'application/pdf' }));
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return form;
}

const SIG_A = pngDataUri(testPng(60, 20, 10));
const SIG_B = pngDataUri(testPng(60, 20, 200));
const SIG_C = pngDataUri(testPng(64, 24, 90));

const f = (id: string, kind: UploadField['kind'], page: number, y: number, extra: Partial<UploadField> = {}): UploadField => ({ id, kind, page, x: 0.1, y, w: 0.3, h: 0.06, required: false, ...extra });

let clientId = 0;
let otherClientId = 0;

async function startUpload(pages = 3, client = clientId) {
  const pdf = await samplePdf('Agreement', pages);
  const { contract } = await ok('POST', '/contracts/upload', uploadForm(pdf, { clientId: String(client), docKind: 'contract', title: 'Agreement, Acme', language: 'en' }));
  return { id: contract.id as number, pdf, contract };
}

const draftBody = (fields: UploadField[]) => ({ title: 'Agreement, Acme', docKind: 'contract', language: 'en', signer: { name: 'Dana Cohen', email: 'dana@acme.example' }, linkDays: 14, fields });

async function codeFor(url: string): Promise<string> {
  await publicCall(`${url}/code`, 'POST');
  return /(\d{6})/.exec(mailer.sent[mailer.sent.length - 1]!.text)![1]!;
}

async function signedPdf(id: number): Promise<PDFDocument> {
  const row = (await first<{ signed_pdf_r2_key: string }>(env.DB, 'SELECT signed_pdf_r2_key FROM contracts WHERE id = ?', id))!;
  return PDFDocument.load(new Uint8Array(await (await env.FILES.get(row.signed_pdf_r2_key))!.arrayBuffer()));
}

/** Each client signature or initials widget of the signed PDF in page order, with its image's first bytes. */
async function markWidgets(id: number) {
  const doc = await signedPdf(id);
  const pages = doc.getPages();
  const out: { name: string; page: number; image: string; width: number }[] = [];
  for (const [fld] of doc.catalog.getOrCreateAcroForm().getAllFields()) {
    const t = fld.dict.lookup(PDFName.of('T'));
    const name = t instanceof PDFString || t instanceof PDFHexString ? t.decodeText() : '';
    if (name !== 'sig_client' && name !== 'sig_initials') continue;
    for (const k of fld.dict.lookup(PDFName.of('Kids'), PDFArray).asArray()) {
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
  otherClientId = (await ok('POST', '/clients', { nameEn: 'Beta Ltd', companyId: '516666666', country: 'IL', email: 'office@beta.example' })).client.id;
});

describe('R67: upload limits', () => {
  it('takes a PDF and stores it with its SHA-256, pages and sizes', async () => {
    const { pdf, contract } = await startUpload(3);
    expect(contract.source).toBe('upload');
    expect(contract.upload).toMatchObject({ docKind: 'contract', fileName: 'agreement.pdf', pageCount: 3, sha256: await sha256(pdf), fields: [] });
    expect(contract.upload.pages).toEqual([{ w: 612, h: 792 }, { w: 612, h: 792 }, { w: 612, h: 792 }]);
    const row = (await first<{ upload_r2_key: string }>(env.DB, 'SELECT upload_r2_key FROM contracts WHERE id = ?', contract.id))!;
    expect(row.upload_r2_key).toBe(`business/1/contracts/uploads/${await sha256(pdf)}.pdf`);
  });

  it('refuses a file that is not a PDF, one over 10 MB, one over 50 pages, and a locked one, in plain words', async () => {
    const base = { clientId: String(clientId), docKind: 'contract', title: 'X' };
    const notPdf = await call('POST', '/contracts/upload', uploadForm(new TextEncoder().encode('hello there, not a pdf'), base));
    expect(notPdf.status).toBe(400);
    expect(notPdf.text).toContain('Upload a PDF file.');
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set([0x25, 0x50, 0x44, 0x46]);
    const tooBig = await call('POST', '/contracts/upload', uploadForm(big, base));
    expect(tooBig.status).toBe(400);
    expect(tooBig.text).toContain('larger than 10 MB');
    const tooLong = await call('POST', '/contracts/upload', uploadForm(await samplePdf('Long', 51), base));
    expect(tooLong.status).toBe(400);
    expect(tooLong.text).toContain('This PDF has 51 pages. Upload one with 50 pages or fewer.');
    const locked = await call('POST', '/contracts/upload', uploadForm(await lockedPdf(), base));
    expect(locked.status).toBe(400);
    expect(locked.text).toContain('This PDF has a password or is locked.');
  });
});

describe('R67: placing fields', () => {
  it('no Send without a client signature field', async () => {
    const { id } = await startUpload(2);
    await ok('PUT', `/contracts/${id}/upload`, draftBody([f('n1', 'client_name', 0, 0.5)]));
    const res = await call('POST', `/contracts/${id}/send`, { channel: 'link' });
    expect(res.status).toBe(400);
    expect(res.text).toContain('Place at least one client signature field before you send.');
  });

  it('adds, moves and deletes fields, and refuses one on a page the PDF does not have', async () => {
    const { id } = await startUpload(2);
    let res = await ok('PUT', `/contracts/${id}/upload`, draftBody([f('s1', 'client_signature', 1, 0.8), f('t1', 'text', 0, 0.3, { label: 'Company number', required: true })]));
    expect(res.contract.upload.fields).toHaveLength(2);
    res = await ok('PUT', `/contracts/${id}/upload`, draftBody([f('s1', 'client_signature', 1, 0.7, { x: 0.5 }), f('t1', 'text', 0, 0.3, { label: 'Company number', required: true })]));
    expect(res.contract.upload.fields.find((x: UploadField) => x.id === 's1')).toMatchObject({ x: 0.5, y: 0.7 });
    res = await ok('PUT', `/contracts/${id}/upload`, draftBody([f('s1', 'client_signature', 1, 0.7, { x: 0.5 })]));
    expect(res.contract.upload.fields.map((x: UploadField) => x.id)).toEqual(['s1']);
    const off = await call('PUT', `/contracts/${id}/upload`, draftBody([f('s9', 'client_signature', 2, 0.7)]));
    expect(off.status).toBe(400);
    expect(off.text).toContain('A field sits on page 3, and the PDF has 2 pages.');
    const outside = await call('PUT', `/contracts/${id}/upload`, draftBody([f('s8', 'client_signature', 0, 0.98)]));
    expect(outside.status).toBe(400);
  });

  it('a draft replaces its PDF, and fields beyond the new pages are cleared', async () => {
    const { id } = await startUpload(3);
    await ok('PUT', `/contracts/${id}/upload`, draftBody([f('s1', 'client_signature', 0, 0.8), f('s2', 'client_signature', 2, 0.8)]));
    const res = await ok('POST', `/contracts/${id}/upload/pdf`, uploadForm(await samplePdf('Shorter', 2), {}));
    expect(res.cleared).toBe(1);
    expect(res.contract.upload.pageCount).toBe(2);
    expect(res.contract.upload.fields.map((x: UploadField) => x.id)).toEqual(['s1']);
  });

  it('My signature needs a saved signature to send', async () => {
    const { id } = await startUpload(1);
    await ok('PUT', `/contracts/${id}/upload`, draftBody([f('s1', 'client_signature', 0, 0.8), f('m1', 'my_signature', 0, 0.6)]));
    const res = await call('POST', `/contracts/${id}/send`, { channel: 'link' });
    expect(res.status).toBe(400);
    expect(res.text).toContain('or delete the My signature fields.');
  });
});

describe('R67: send, lock and sign', () => {
  async function sendUpload(fields: UploadField[], pages = 2) {
    const { id, pdf } = await startUpload(pages);
    await ok('PUT', `/contracts/${id}/upload`, draftBody(fields));
    const sent = await ok('POST', `/contracts/${id}/send`, { channel: 'email' });
    return { id, pdf, url: sent.url as string };
  }

  it('after send the PDF and its fields are locked: the routes refuse, and so do the triggers', async () => {
    const { id } = await sendUpload([f('s1', 'client_signature', 0, 0.8)]);
    expect((await call('PUT', `/contracts/${id}/upload`, draftBody([]))).status).toBe(409);
    expect((await call('POST', `/contracts/${id}/upload/pdf`, uploadForm(await samplePdf('Other', 1), {}))).status).toBe(409);
    await expect(env.DB.prepare("UPDATE contracts SET upload_fields_json = '[]' WHERE id = ?").bind(id).run()).rejects.toThrow(/contract_fixed/);
    await expect(env.DB.prepare("UPDATE contracts SET upload_sha256 = 'x' WHERE id = ?").bind(id).run()).rejects.toThrow(/contract_fixed/);
    const ev = (await first<{ details_json: string }>(env.DB, "SELECT details_json FROM contract_events WHERE contract_id = ? AND kind = 'sent'", id))!;
    expect(JSON.parse(ev.details_json).upload.pages).toBe(2);
  });

  it('the signing page shows the pages through pdf.js with the fields on top, and asks for the text boxes', async () => {
    const { url } = await sendUpload([f('s1', 'client_signature', 1, 0.8), f('n1', 'client_name', 1, 0.7), f('t1', 'text', 0, 0.3, { label: 'Company number', required: true })]);
    const page = await (await publicCall(url)).text();
    expect(page).toContain('Company number');
    expect(page).not.toContain('id="all-places"');
    const view = await (await publicCall(`${url}/view`)).text();
    expect(view).toContain("import(D.base + 'pdf.min.mjs')");
    expect(view).toContain('"base":"/vendor/pdfjs/"');
    expect(view).toContain('/pdf?plain=1');
    expect(view).toContain('"name":"sig_client"');
    const plain = await publicCall(`${url}/pdf?plain=1`);
    expect(plain.headers.get('content-type')).toBe('application/pdf');
  });

  it('the signed PDF keeps every original page, stamps each field and carries the certificate hashes', async () => {
    const fields = [f('s1', 'client_signature', 1, 0.8), f('n1', 'client_name', 1, 0.7), f('d1', 'date_signed', 1, 0.6), f('t1', 'text', 0, 0.3, { label: 'Company number', required: true })];
    const { id, pdf, url } = await sendUpload(fields);
    await publicCall(url);
    const missing = await publicCall(`${url}/sign`, 'POST', { values: { client_name: 'Dana Cohen' }, code: await codeFor(url), signaturePng: SIG_A, consent: true });
    expect(missing.status).toBe(400);
    const res = await publicCall(`${url}/sign`, 'POST', { values: { client_name: 'Dana Cohen', text_t1: '515555555' }, code: await codeFor(url), signaturePng: SIG_A, consent: true });
    expect(res.status).toBe(200);

    const original = await PDFDocument.load(pdf);
    const signed = await signedPdf(id);
    expect(signed.getPageCount()).toBeGreaterThan(original.getPageCount());
    // Each original page is in place, its own content stream untouched under the stamps.
    for (let i = 0; i < original.getPageCount(); i++) {
      const own = streamsOf(original, i).map((s) => s.contents.join(','));
      const kept = streamsOf(signed, i).map((s) => s.contents.join(','));
      expect(own.length).toBeGreaterThan(0);
      for (const c of own) expect(kept).toContain(c);
      expect(signed.getPages()[i]!.getSize()).toEqual({ width: 612, height: 792 });
    }
    // Every field stamped and locked.
    const read = await readFields(await signed.save());
    expect(read.find((x) => x.name === 'sig_client')).toMatchObject({ type: 'signature', readOnly: true, hasAppearance: true });
    expect(read.find((x) => x.name === 'client_name')).toMatchObject({ value: 'Dana Cohen', readOnly: true });
    expect(read.find((x) => x.name === 'text_t1')).toMatchObject({ value: '515555555', readOnly: true });
    expect(read.find((x) => x.name === 'date_signed')!.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The text went through the engine, so Hebrew and mixed text lay out as in any contract.
    const stamp = engine.renders.filter((h) => h.includes('<title>stamp</title>')).pop()!;
    expect(stamp).toContain('>Dana Cohen</div>');
    expect(stamp).toContain('>515555555</div>');

    // The certificate page: the uploaded file's SHA-256, the sent PDF, the signature's hash.
    const row = (await first<{ sent_pdf_sha256: string }>(env.DB, 'SELECT sent_pdf_sha256 FROM contracts WHERE id = ?', id))!;
    const cert = engine.renders[engine.renders.length - 1]!;
    expect(cert).toContain(`<tr><th>Uploaded PDF SHA-256</th><td class="hash">${await sha256(pdf)}</td></tr>`);
    expect(cert).toContain('<span dir="auto">agreement.pdf</span>, 2 pages');
    expect(cert).toContain(`<tr><th>Sent PDF SHA-256</th><td class="hash">${row.sent_pdf_sha256}</td></tr>`);
    expect(cert).toContain(`<tr><th>Signature image SHA-256</th><td class="hash">${await sha256(dataBytes(SIG_A))}</td></tr>`);
    expect(cert).toContain('IP 84.229.1.2');
    expect(cert).not.toContain('<tr><th>Template</th>');
  });

  it('Sign all places, ticked: one signature in every signature and initials place', async () => {
    const { id, url } = await sendUpload([f('s1', 'client_signature', 1, 0.8), f('i1', 'client_initials', 0, 0.9), f('s2', 'client_signature', 1, 0.5)]);
    const page = await (await publicCall(url)).text();
    expect(page).toContain('Use this signature in all 3 signature places');
    expect(page).toContain('<span class="pl-label">1. Initials, page 1</span>');
    expect(page).toContain('<span class="pl-label">2. Signature, page 2</span>');
    const he = await (await publicCall(`${url}?lang=he`)).text();
    expect(he).toContain('ראשי תיבות, עמוד 1');
    const res = await publicCall(`${url}/sign`, 'POST', { values: {}, code: await codeFor(url), signaturePng: SIG_A, signatureMode: 'all', consent: true });
    expect(res.status).toBe(200);
    const widgets = await markWidgets(id);
    expect(widgets).toHaveLength(3);
    expect(new Set(widgets.map((w) => w.image)).size).toBe(1);
    expect(engine.renders[engine.renders.length - 1]!).toContain('One signature, used in all 3 signature places.');
  });

  it('Sign all places, unticked: each place its own drawing, in reading order', async () => {
    const { id, url } = await sendUpload([f('s1', 'client_signature', 1, 0.8), f('i1', 'client_initials', 0, 0.9), f('s2', 'client_signature', 1, 0.5)]);
    await publicCall(url);
    const res = await publicCall(`${url}/sign`, 'POST', { values: {}, code: await codeFor(url), signatureMode: 'each', placeSignatures: [SIG_A, SIG_B, SIG_C], consent: true });
    expect(res.status).toBe(200);
    const widgets = await markWidgets(id);
    expect(widgets.find((w) => w.name === 'sig_initials')).toMatchObject({ page: 0 });
    expect(new Set(widgets.map((w) => w.image)).size).toBe(3);
    // Place 3 is the lower signature on page 2 (y 0.8), drawn with the wider image C.
    const html = engine.renders[engine.renders.length - 1]!;
    expect(html).toContain(`<tr><th>Signature 3 SHA-256</th><td>Signature, page 2<br><span class="hash">${await sha256(dataBytes(SIG_C))}</span></td></tr>`);
    expect(widgets.filter((w) => w.name === 'sig_client').map((w) => w.width).sort()).toEqual([60, 64]);
  });

  it('the read-only API reports source upload', async () => {
    const { data: contracts } = await contractsList(env.DB, 1, { limit: 200 });
    expect(contracts.some((c: { source: string }) => c.source === 'upload')).toBe(true);
    expect(contracts.some((c: { source: string }) => c.source === 'template')).toBe(false);
  });
});

describe('R67: save as template', () => {
  it('keeps the PDF and the fields, lists with a PDF badge, starts a draft for another client, duplicates and deletes', async () => {
    const { id, pdf } = await startUpload(2);
    const fields = [f('s1', 'client_signature', 1, 0.8), f('t1', 'text', 0, 0.3, { label: 'PO number' })];
    await ok('PUT', `/contracts/${id}/upload`, draftBody(fields));
    const { template } = await ok('POST', `/contracts/${id}/save-template`, { name: 'Our NDA' });
    expect(template).toMatchObject({ name: 'Our NDA', format: 'pdf', pdf: { pageCount: 2, sha256: await sha256(pdf), fieldCount: 2, docKind: 'contract' } });
    const list = await ok('GET', '/contracts/templates');
    expect(list.templates.find((t: { id: number }) => t.id === template.id).format).toBe('pdf');
    expect(list.templates.some((t: { name: string }) => t.name === 'Your own PDF')).toBe(false);

    const { contract } = await ok('POST', '/contracts/from-pdf-template', { clientId: otherClientId, templateId: template.id });
    expect(contract).toMatchObject({ clientId: otherClientId, source: 'upload', title: 'Our NDA, Beta Ltd' });
    expect(contract.upload.sha256).toBe(await sha256(pdf));
    expect(contract.upload.fields).toEqual(fields);

    // The text editor does not start a PDF template.
    const wrong = await call('POST', '/contracts', { clientId, templateId: template.id, language: 'en', values: {}, signer: {} });
    expect(wrong.status).toBe(400);
    expect(wrong.text).toContain('This is a PDF template.');

    const copy = (await ok('POST', `/contracts/templates/${template.id}/duplicate`)).template;
    expect(copy).toMatchObject({ name: 'Our NDA (copy)', format: 'pdf', pdf: { sha256: await sha256(pdf), fieldCount: 2 } });
    await ok('DELETE', `/contracts/templates/${copy.id}`);
    expect((await ok('GET', '/contracts/templates')).templates.some((t: { id: number }) => t.id === copy.id)).toBe(false);
    // Renaming keeps the PDF.
    const renamed = (await ok('PUT', `/contracts/templates/${template.id}`, { name: 'Our NDA 2026', kind: 'contract', active: true })).template;
    expect(renamed).toMatchObject({ name: 'Our NDA 2026', format: 'pdf', pdf: { fieldCount: 2 } });
  });
});
