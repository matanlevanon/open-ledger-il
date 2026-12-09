import { env } from 'cloudflare:workers';
import * as forgeModule from 'node-forge';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { createApp } from '../../../src/index';
import { accessModule } from '../../../src/modules/access';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, createContractsPublicModule, FakeContractPdfEngine, renderContract, type ContractsOptions, type FieldDef } from '../../../src/modules/contracts';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { FakeMailer } from '../../../src/modules/sending';
import { RATES } from '../../fixtures/documents/rates';
import { pngDataUri, testPng } from '../../fixtures/contracts/png';
import { OWNER_ACTOR, makeDraft, makeSeries } from '../../helpers';

/**
 * R65 task 1: PDFs agreed earlier, attached to a work order package so the signature covers them.
 * Upload and pick, the order in the preview, the sent PDF, the signing page and the signed PDF,
 * delete in draft, locked after send, the hashes on the certificate, and the API list.
 */

const forge = (forgeModule as unknown as { default?: typeof forgeModule }).default ?? forgeModule;
function makeIdentity() {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date('2026-01-01T00:00:00Z');
  cert.validity.notAfter = new Date('2030-01-01T00:00:00Z');
  const subject = [{ name: 'commonName', value: 'Sample Business' }];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return { SIGNING_KEY_PEM: forge.pki.privateKeyToPem(keys.privateKey), SIGNING_CERT_PEM: forge.pki.certificateToPem(cert) };
}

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
let identity: { SIGNING_KEY_PEM: string; SIGNING_CERT_PEM: string };
const envFor = (email: string) => ({ ...env, ...identity, DEV_AUTH_EMAIL: email, PUBLIC_APP_URL: 'https://ledger.test' });

async function call(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { 'X-Business-Id': '1' };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await app.request(`/api${path}`, { method, headers, body: payload }, envFor(OWNER));
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // HTML or PDF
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
    { ...env, ...identity, PUBLIC_APP_URL: 'https://ledger.test' },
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

/** A PDF of `pages` pages, each with its own marker text, so the merged pages can be told apart. */
async function samplePdf(marker: string, pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) doc.addPage([400, 500]).drawText(`${marker} page ${i}`, { x: 40, y: 400, size: 14, font });
  doc.setTitle(marker);
  return doc.save();
}

async function sha256(bytes: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function upload(bytes: Uint8Array, name: string, title?: string) {
  const form = new FormData();
  form.append('file', new File([bytes], name, { type: 'application/pdf' }));
  if (title) form.append('title', title);
  return form;
}

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: '', labelHe: '', required: false, options: [], multiple: false, allowOther: false, ...f });
const SIGNATURE = pngDataUri(testPng(60, 20, 10));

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

const WORK_ORDER = {
  name: 'Work Order',
  kind: 'work_order',
  bodyEn: '# Work Order\n\nFee {{fee}}.\n\nThe appendices:\n\n{{attachments}}\n\nName: {{signer_name}}\n\n{{client_signature}}',
  bodyHe: '',
  attachmentReminder: 'Attach the accepted quote',
  fields: [
    field({ key: 'fee', kind: 'owner_input', inputType: 'money', labelEn: 'Fee', required: true, mapsTo: 'amount' }),
    field({ key: 'signer_name', kind: 'signer_input', inputType: 'name', labelEn: 'Signer name', required: true }),
    field({ key: 'client_signature', kind: 'signature', party: 'client', labelEn: 'Client signature', required: true }),
  ],
};

let clientId = 0;
let otherClientId = 0;
let termsId = 0;
let workOrderId = 0;
const values = { fee: { amountMinor: 500000, currency: 'ILS' }, terms_place: 'Tel Aviv' };

async function draft(): Promise<number> {
  const res = await ok('POST', '/contracts', {
    clientId,
    templateId: workOrderId,
    includeTemplateId: termsId,
    language: 'en',
    values,
    signer: { name: 'Dana Cohen', email: 'dana@acme.example' },
  });
  return res.contract.id as number;
}

/** A final document of a client, with a stored client PDF, as finalize leaves it. */
async function finalDocument(forClient: number, marker: string, withPdf = true): Promise<{ id: number; bytes: Uint8Array }> {
  const seriesId = await makeSeries();
  const id = await makeDraft({ seriesId });
  await run(env.DB, 'UPDATE documents SET client_id = ? WHERE id = ?', forClient, id);
  await finalizeDocument(env.DB, id, { actor: OWNER_ACTOR });
  const bytes = await samplePdf(marker, 2);
  if (withPdf) {
    const key = `docs/2026/${seriesId}/1-client.pdf`;
    await env.FILES.put(key, bytes, { httpMetadata: { contentType: 'application/pdf' } });
    await run(env.DB, 'UPDATE documents SET pdf_hashes = ? WHERE id = ?', JSON.stringify([{ variant: 'client', sha256: await sha256(bytes), at: '2026-11-01T00:00:00Z', key }]), id);
  }
  return { id, bytes };
}

async function storedPdf(id: number, which: 'sent' | 'signed'): Promise<Uint8Array> {
  const row = (await first<{ sent_pdf_r2_key: string; signed_pdf_r2_key: string }>(env.DB, 'SELECT sent_pdf_r2_key, signed_pdf_r2_key FROM contracts WHERE id = ?', id))!;
  const object = await env.FILES.get(which === 'sent' ? row.sent_pdf_r2_key : row.signed_pdf_r2_key);
  return new Uint8Array(await object!.arrayBuffer());
}

/** Page sizes in order: the fake engine prints A4 (595 wide), the attachments here are 400 wide. */
async function pageWidths(pdf: Uint8Array): Promise<number[]> {
  return (await PDFDocument.load(pdf)).getPages().map((p) => Math.round(p.getWidth()));
}

let quote: { id: number; bytes: Uint8Array };
const upA = samplePdf('Scope A', 3);

beforeAll(async () => {
  identity = makeIdentity();
  await run(env.DB, "UPDATE businesses SET name_en = 'Sample Business', name_he = 'עסק לדוגמה', tax_id = '123456782', address_en = 'Tel Aviv', email = 'hello@sample.example' WHERE id = 1");
  await ok('GET', '/businesses');
  clientId = (await ok('POST', '/clients', { nameEn: 'Acme Ltd', companyId: '515555555', country: 'IL', addressEn: '1 Rothschild Blvd', email: 'office@acme.example' })).client.id;
  otherClientId = (await ok('POST', '/clients', { nameEn: 'Other Ltd', companyId: '516666666', country: 'IL', email: 'office@other.example' })).client.id;
  termsId = (await ok('POST', '/contracts/templates', TERMS)).template.id;
  workOrderId = (await ok('POST', '/contracts/templates', WORK_ORDER)).template.id;
  quote = await finalDocument(clientId, 'Quote');
});

describe('R65 task 1: add attachments to a draft', () => {
  it('uploads a PDF: title from the file name, page count, SHA-256, stored in the files bucket', async () => {
    const id = await draft();
    const bytes = await upA;
    const { attachments } = await ok('POST', `/contracts/${id}/attachments`, upload(bytes, 'Scope of work.pdf'));
    expect(attachments).toHaveLength(1);
    expect(attachments[0]).toMatchObject({ name: 'Appendix A', nameHe: 'נספח א', title: 'Scope of work', source: 'upload', pageCount: 3, sha256: await sha256(bytes) });
    const row = (await first<{ r2_key: string }>(env.DB, 'SELECT r2_key FROM contract_attachments WHERE id = ?', attachments[0].id))!;
    expect(row.r2_key).toBe(`business/1/contracts/attachments/${await sha256(bytes)}.pdf`);
    expect(await env.FILES.head(row.r2_key)).not.toBeNull();
  });

  it('refuses a file that is not a PDF and a PDF over 10 MB', async () => {
    const id = await draft();
    const notPdf = await call('POST', `/contracts/${id}/attachments`, upload(new TextEncoder().encode('hello'), 'note.pdf'));
    expect(notPdf.status).toBe(400);
    expect(notPdf.text).toContain('Attach a PDF file.');
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set([0x25, 0x50, 0x44, 0x46]);
    const tooBig = await call('POST', `/contracts/${id}/attachments`, upload(big, 'big.pdf'));
    expect(tooBig.status).toBe(400);
    expect(tooBig.text).toContain('up to 10 MB');
  });

  it('picks a final document of the same client and uses its stored PDF as is', async () => {
    const id = await draft();
    const { documents } = await ok('GET', `/contracts/${id}/attachments/candidates`);
    expect(documents.map((d: any) => d.id)).toContain(quote.id);
    expect(documents.find((d: any) => d.id === quote.id).ready).toBe(true);
    const { attachments } = await ok('POST', `/contracts/${id}/attachments`, { documentId: quote.id, title: 'Accepted quote' });
    expect(attachments[0]).toMatchObject({ title: 'Accepted quote', source: 'document', documentId: quote.id, pageCount: 2, sha256: await sha256(quote.bytes) });
  });

  it('refuses a document of another client, and one with no stored PDF', async () => {
    const id = await draft();
    const other = await finalDocument(otherClientId, 'Other');
    const res = await call('POST', `/contracts/${id}/attachments`, { documentId: other.id });
    expect(res.status).toBe(400);
    expect(res.text).toContain('same client');
    const bare = await finalDocument(clientId, 'Bare', false);
    const none = await call('POST', `/contracts/${id}/attachments`, { documentId: bare.id });
    expect(none.status).toBe(400);
    expect(none.text).toContain('no stored PDF');
  });

  it('renames, reorders, and Delete closes the gap so the letters run A, B', async () => {
    const id = await draft();
    await ok('POST', `/contracts/${id}/attachments`, upload(await samplePdf('One', 1), 'one.pdf'));
    await ok('POST', `/contracts/${id}/attachments`, upload(await samplePdf('Two', 1), 'two.pdf'));
    let { attachments } = await ok('POST', `/contracts/${id}/attachments`, upload(await samplePdf('Three', 1), 'three.pdf'));
    const [a, b, c] = attachments.map((x: any) => x.id);
    ({ attachments } = await ok('PUT', `/contracts/${id}/attachments/${b}`, { title: 'Second, renamed' }));
    expect(attachments[1].title).toBe('Second, renamed');
    ({ attachments } = await ok('PUT', `/contracts/${id}/attachments/order`, { ids: [c, a, b] }));
    expect(attachments.map((x: any) => [x.name, x.title])).toEqual([
      ['Appendix A', 'three'],
      ['Appendix B', 'one'],
      ['Appendix C', 'Second, renamed'],
    ]);
    expect((await call('PUT', `/contracts/${id}/attachments/order`, { ids: [c, a] })).status).toBe(400);
    ({ attachments } = await ok('DELETE', `/contracts/${id}/attachments/${a}`));
    expect(attachments.map((x: any) => [x.name, x.title])).toEqual([
      ['Appendix A', 'three'],
      ['Appendix B', 'Second, renamed'],
    ]);
    // The uploaded file no other attachment uses left the bucket.
    expect(await env.FILES.head(`business/1/contracts/attachments/${await sha256(await samplePdf('One', 1))}.pdf`)).toBeNull();
  });

  it('the contract detail lists the attachments and the template reminder line, and a deleted draft takes its attachments', async () => {
    const id = await draft();
    await ok('POST', `/contracts/${id}/attachments`, { documentId: quote.id });
    const { contract } = await ok('GET', `/contracts/${id}`);
    expect(contract.attachmentReminder).toBe('Attach the accepted quote');
    expect(contract.attachments).toHaveLength(1);
    await ok('DELETE', `/contracts/${id}`);
    expect((await first<{ n: number }>(env.DB, 'SELECT COUNT(*) AS n FROM contract_attachments WHERE contract_id = ?', id))!.n).toBe(0);
  });
});

describe('R65 task 1: the package order and the lock', () => {
  let id = 0;
  let url = '';
  let scope: Uint8Array;

  it('the preview prints the work order, the terms, then a cover per appendix with its page count', async () => {
    id = await draft();
    scope = await samplePdf('Scope', 3);
    await ok('POST', `/contracts/${id}/attachments`, { documentId: quote.id, title: 'Accepted quote' });
    await ok('POST', `/contracts/${id}/attachments`, upload(scope, 'scope.pdf', 'Scope of work'));
    const res = await call('POST', '/contracts/preview', { contractId: id, clientId, templateId: workOrderId, includeTemplateId: termsId, language: 'en', values, signer: { name: 'Dana Cohen' } });
    const html = res.text;
    const at = (s: string) => html.indexOf(s);
    expect(at('<h1>Work Order</h1>')).toBeLessThan(at('<h1>Standard Terms</h1>'));
    expect(at('<h1>Standard Terms</h1>')).toBeLessThan(at('Appendix A</h1>'));
    expect(at('Appendix A</h1>')).toBeLessThan(at('Appendix B</h1>'));
    expect(html).toContain('2 pages follow here in the PDF.');
    expect(html).toContain('3 pages follow here in the PDF.');
    // {{attachments}} lists the letters and titles in the work order text.
    expect(html).toContain('<li><strong>Appendix A</strong>: <span dir="auto">Accepted quote</span></li>');
    expect(at('<strong>Appendix B</strong>')).toBeLessThan(at('<h1>Standard Terms</h1>'));
  });

  it('the sent PDF merges each attachment after its cover page, pages as they are', async () => {
    const sent = await ok('POST', `/contracts/${id}/send`, { channel: 'email' });
    url = sent.url;
    const html = engine.renders[engine.renders.length - 1]!;
    expect(html.indexOf('<h1>Work Order</h1>')).toBeLessThan(html.indexOf('<h1>Standard Terms</h1>'));
    expect(html.indexOf('<h1>Standard Terms</h1>')).toBeLessThan(html.indexOf('Appendix A</h1>'));
    const widths = await pageWidths(await storedPdf(id, 'sent'));
    // Work order, terms, cover A, the quote's 2 pages, cover B, the scope's 3 pages.
    expect(widths).toEqual([595, 595, 595, 400, 400, 595, 400, 400, 400]);
    const doc = await PDFDocument.load(await storedPdf(id, 'sent'));
    expect(doc.getPage(3).getSize()).toEqual((await PDFDocument.load(quote.bytes)).getPage(0).getSize());
    const ev = (await first<{ details_json: string }>(env.DB, "SELECT details_json FROM contract_events WHERE contract_id = ? AND kind = 'sent'", id))!;
    expect(JSON.parse(ev.details_json).attachments).toEqual([
      { title: 'Accepted quote', sha256: await sha256(quote.bytes) },
      { title: 'Scope of work', sha256: await sha256(scope) },
    ]);
  });

  it('after send the attachments are locked: the screen refuses, and so do the triggers', async () => {
    const aid = (await ok('GET', `/contracts/${id}/attachments`)).attachments[0].id;
    expect((await call('DELETE', `/contracts/${id}/attachments/${aid}`)).status).toBe(409);
    expect((await call('PUT', `/contracts/${id}/attachments/${aid}`, { title: 'x' })).status).toBe(409);
    expect((await call('POST', `/contracts/${id}/attachments`, { documentId: quote.id })).status).toBe(409);
    expect(await sqlError('DELETE FROM contract_attachments WHERE id = ?', aid)).toMatch(/contract_fixed/);
    expect(await sqlError("UPDATE contract_attachments SET title = 'x' WHERE id = ?", aid)).toMatch(/contract_fixed/);
    expect(await sqlError("UPDATE contract_attachments SET sha256 = 'x' WHERE id = ?", aid)).toMatch(/contract_fixed/);
    expect(
      await sqlError(
        "INSERT INTO contract_attachments (contract_id, business_id, position, title, source, r2_key, size_bytes, page_count, sha256) VALUES (?, 1, 9, 'x', 'upload', 'k', 1, 1, 'h')",
        id,
      ),
    ).toMatch(/contract_fixed/);
  });

  it('the signing page shows every appendix with a link to its PDF, after the terms', async () => {
    const html = await (await publicCall(`${url}/view`)).text();
    expect(html.indexOf('<h1>Standard Terms</h1>')).toBeLessThan(html.indexOf('Appendix A</h1>'));
    expect(html).toContain(`href="${url}/attachment/1"`);
    expect(html).toContain(`data="${url}/attachment/2"`);
    expect(html).not.toContain('appendix.ledger.invalid');
    const file = await publicCall(`${url}/attachment/2`);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    expect(await sha256(new Uint8Array(await file.arrayBuffer()))).toBe(await sha256(scope));
    expect((await publicCall(`${url}/attachment/3`)).status).toBe(404);
  });

  it('the signed PDF holds the appendices, and the certificate prints each title and SHA-256', async () => {
    await publicCall(url);
    await publicCall(`${url}/code`, 'POST');
    const code = /(\d{6})/.exec(mailer.sent[mailer.sent.length - 1]!.text)![1]!;
    const res = await publicCall(`${url}/sign`, 'POST', { values: { signer_name: 'Dana Cohen' }, code, signaturePng: SIGNATURE, consent: true });
    expect(res.status).toBe(200);
    const html = engine.renders[engine.renders.length - 1]!;
    expect(html.indexOf('<h1>Work Order</h1>')).toBeLessThan(html.indexOf('<h1>Standard Terms</h1>'));
    expect(html.indexOf('Appendix B</h1>')).toBeLessThan(html.indexOf('Evidence of signing'));
    expect(html).toContain(`<th>Appendix A SHA-256</th><td><span dir="auto">Accepted quote</span><br><span class="hash">${await sha256(quote.bytes)}</span></td>`);
    expect(html).toContain(`<th>Appendix B SHA-256</th><td><span dir="auto">Scope of work</span><br><span class="hash">${await sha256(scope)}</span></td>`);
    const widths = await pageWidths(await storedPdf(id, 'signed'));
    // The same package, then the evidence page.
    expect(widths).toEqual([595, 595, 595, 400, 400, 595, 400, 400, 400, 595]);
  });

  it('the API lists the attachments: title, source and SHA-256, no files', async () => {
    const { contractById } = await import('../../../src/modules/api/contracts');
    const out = await contractById(env.DB, 1, id);
    expect(out.attachments).toEqual([
      { title: 'Accepted quote', source: 'document', sha256: await sha256(quote.bytes) },
      { title: 'Scope of work', source: 'upload', sha256: await sha256(scope) },
    ]);
  });
});

describe('R65 task 1: rendering', () => {
  const base = {
    title: 'x',
    kind: 'work_order' as const,
    language: 'he' as const,
    bodyEn: '',
    bodyHe: '# הזמנת עבודה\n\n{{attachments}}',
    fields: [],
    values: {},
    identity: { nameEn: 'Sample Business', nameHe: '' },
    mode: 'pdf' as const,
  };

  it('Hebrew covers read נספח א, ב, and {{attachments}} lists them', () => {
    const { html } = renderContract({ ...base, attachments: [{ title: 'הצעת מחיר' }, { title: 'תכולה' }] });
    expect(html).toContain('<h1 class="ax-head" dir="auto">נספח א</h1>');
    expect(html).toContain('<h1 class="ax-head" dir="auto">נספח ב</h1>');
    expect(html).toContain('<section class="appendix-cover" dir="rtl" lang="he">');
    expect(html).toContain('<strong>נספח א</strong>: <span dir="auto">הצעת מחיר</span>');
  });

  it('a contract without attachments renders as before', () => {
    const input = { ...base, bodyHe: '# הזמנת עבודה' };
    expect(renderContract({ ...input, attachments: [] }).html).toBe(renderContract(input).html);
    expect(renderContract(input).html).not.toContain('appendix');
  });
});
