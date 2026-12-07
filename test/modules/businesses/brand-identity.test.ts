import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { brandProfile } from '../../../src/modules/businesses/brand-profile';
import { createClientsModule } from '../../../src/modules/clients';
import { createDocumentsModule } from '../../../src/modules/documents';
import { createPaymentMethodsModule } from '../../../src/modules/payment-methods';
import { loadRenderDocument, r2Key, renderDocument } from '../../../src/modules/pdf';
import { createRecurringModule } from '../../../src/modules/recurring';
import { acceptConsent } from '../../../src/modules/sending/consent';
import { FakeMailer } from '../../../src/modules/sending/mailer';
import { runReminders } from '../../../src/modules/sending/reminders';
import { sendDocumentEmail } from '../../../src/modules/sending/send';
import { pngDataUri, testPng } from '../../fixtures/contracts/png';
import { FakeSignablePdfEngine, makeTestSigningIdentity } from '../../fixtures/sending/pdf';
import { ceiling, clock, fx } from '../../documents/helpers';
import { OWNER_ACTOR } from '../../helpers';

/**
 * R56 task 1: a brand is a full identity. A document, its email, a reminder and a recurring run
 * under brand B print and send B's logo, signature image, sender, texts and payment details. An
 * empty B value takes the default brand's. A finalized document never changes. Both brands share
 * one numbering series.
 */

const identity = makeTestSigningIdentity();
const mailer = new FakeMailer();
const sendDeps = () =>
  ({
    db: env.DB,
    files: env.FILES,
    env: { ...env, SIGNING_KEY_PEM: identity.keyPem, SIGNING_CERT_PEM: identity.certPem },
    mailer,
    businessId: 1,
    engine: new FakeSignablePdfEngine(),
    baseUrl: 'https://ledger.test',
  }) as Parameters<typeof sendDocumentEmail>[0];
const actor = { userId: OWNER_ACTOR.userId, email: OWNER_ACTOR.email };

const options = { fx: () => fx, ceiling, today: () => clock.today };
const app = createApp({
  modules: [
    createClientsModule({ today: () => clock.today }),
    createDocumentsModule(options),
    createPaymentMethodsModule(),
    createRecurringModule({ documentsOptions: options, send: () => async (id) => void (await sendDocumentEmail(sendDeps(), { documentId: id, actor })) }),
  ],
});

async function ok(method: string, path: string, body?: unknown): Promise<any> {
  const res = await app.request(
    `/api${path}`,
    { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, DEV_AUTH_EMAIL: 'owner@example.com' },
  );
  const json = await res.json();
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}

const DEFAULT_SIG = testPng(50, 20, 40);
const OL_SIG = testPng(50, 20, 220);
const OL_LOGO = testPng(30, 30, 160);
let defaultBrand = 0;
let olBrand = 0;
let clientId = 0;

async function issue(brandId: number | null, dueDate?: string): Promise<number> {
  const draft = await ok('POST', '/documents', {
    type: 'PR',
    clientId,
    ...(brandId === null ? {} : { brandId }),
    ...(dueDate ? { dueDate } : {}),
    lines: [{ description: 'Setup', unitPriceMinor: 50000, quantityMilli: 1000 }],
  });
  const final = await ok('POST', `/documents/${draft.document.id}/finalize`, {});
  return final.document.id as number;
}

const html = async (id: number) => renderDocument(await loadRenderDocument(env.DB, id, 'client', { ownerTaxId: null, files: env.FILES }), 'client');

beforeAll(async () => {
  await run(env.DB, "UPDATE businesses SET name_en = 'MTN Consulting', name_he = 'MTN ייעוץ', tax_id = '123456782', address_en = 'Tel Aviv', email = 'hello@mtn.example', website = 'mtn.example' WHERE id = 1");
  defaultBrand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
  await env.FILES.put('sig/r56-default.png', DEFAULT_SIG, { httpMetadata: { contentType: 'image/png' } });
  await env.FILES.put('sig/r56-ol.png', OL_SIG, { httpMetadata: { contentType: 'image/png' } });
  await env.FILES.put('logo/r56-ol.png', OL_LOGO, { httpMetadata: { contentType: 'image/png' } });
  await run(
    env.DB,
    `UPDATE brands SET phone = '03-0000000', signature_r2_key = 'sig/r56-default.png', bcc_emails = 'books@mtn.example',
       payment_link_stripe = 'https://pay.mtn.example/card', payment_link_paypal = 'https://pay.mtn.example/paypal',
       reply_to = 'hello@mtn.example', text_document_email = 'MTN note', text_reminder_email = 'MTN reminder note' WHERE id = ?`,
    defaultBrand,
  );
  await run(
    env.DB,
    `INSERT INTO brands (business_id, name_en, name_he, email, logo_r2_key, signature_r2_key, sender_email, reply_to, bcc_emails,
       payment_instructions, payment_link_stripe, text_document_email, text_reminder_email, text_whatsapp)
     VALUES (1, 'Open Ledger IL', 'אופן לדג׳ר', 'install@ol.example', 'logo/r56-ol.png', 'sig/r56-ol.png', 'hello@ledger.test', 'support@ol.example',
       'ol-books@ol.example', 'Open Ledger: pay by transfer.', 'https://pay.ol.example/card', 'Open Ledger note', 'Open Ledger reminder note', 'Open Ledger WhatsApp note')`,
  );
  olBrand = (await first<{ id: number }>(env.DB, "SELECT id FROM brands WHERE business_id = 1 AND name_en = 'Open Ledger IL'"))!.id;
  clientId = (await ok('POST', '/clients', { nameEn: 'Client Co', country: 'IL', email: 'office@client.example' })).client.id;
  await acceptConsent(env.DB, { clientId, ip: null, userAgent: null });
});

describe('R56 brandProfile', () => {
  it("resolves B's own values, and an empty B value to the default brand's", async () => {
    const p = await brandProfile(env.DB, 1, olBrand);
    expect(p).toMatchObject({
      brandId: olBrand,
      nameEn: 'Open Ledger IL',
      email: 'install@ol.example',
      signatureR2Key: 'sig/r56-ol.png',
      senderName: 'Open Ledger IL',
      senderEmail: 'hello@ledger.test',
      replyTo: 'support@ol.example',
      bcc: ['ol-books@ol.example'],
      paymentInstructions: 'Open Ledger: pay by transfer.',
      // Empty on B: the default brand's value.
      phone: '03-0000000',
      paymentLinks: { stripe: 'https://pay.ol.example/card', paypal: 'https://pay.mtn.example/paypal' },
      // Empty on B and on the default brand: the business's own.
      website: 'mtn.example',
    });
    expect(p.texts).toEqual({ documentEmail: 'Open Ledger note', reminderEmail: 'Open Ledger reminder note', contractEmail: null, whatsapp: 'Open Ledger WhatsApp note' });
    const d = await brandProfile(env.DB, 1, null);
    expect(d).toMatchObject({ brandId: defaultBrand, nameEn: 'MTN Consulting', signatureR2Key: 'sig/r56-default.png', bcc: ['books@mtn.example'], senderEmail: null });
  });
});

describe('R56 documents under brand B', () => {
  let olDoc = 0;

  it("a B document prints B's logo and signature image and starts with B's payment instructions", async () => {
    olDoc = await issue(olBrand);
    const doc = await ok('GET', `/documents/${olDoc}`);
    expect(doc.document.payment_instructions ?? doc.document.paymentInstructions).toBe('Open Ledger: pay by transfer.');
    const page = await html(olDoc);
    expect(page).toContain('Open Ledger IL');
    expect(page).toContain(pngDataUri(OL_SIG));
    expect(page).toContain(pngDataUri(OL_LOGO));
    expect(page).not.toContain(pngDataUri(DEFAULT_SIG));
    const mtn = await html(await issue(null));
    expect(mtn).toContain(pngDataUri(DEFAULT_SIG));
    expect(mtn).not.toContain(pngDataUri(OL_SIG));
  });

  it("the email goes out under B's sender, address, Reply-To, BCC, text and links", async () => {
    await sendDocumentEmail(sendDeps(), { documentId: olDoc, actor });
    const mail = mailer.sent[mailer.sent.length - 1]!;
    expect(mail).toMatchObject({ fromName: 'Open Ledger IL', fromAddress: 'hello@ledger.test', replyTo: 'support@ol.example', bcc: ['ol-books@ol.example'] });
    expect(mail.text).toContain('Open Ledger note');
    expect(mail.text).toContain('https://pay.ol.example/card');
    expect(mail.text).toContain('https://pay.mtn.example/paypal');
    expect(mail.text).not.toContain('MTN');
  });

  it("a reminder for a B document uses B's sender and reminder text", async () => {
    const due = '2026-10-09';
    clock.today = '2026-10-06';
    const id = await issue(olBrand, due);
    const before = mailer.sent.length;
    await runReminders({ db: env.DB, mailer, today: clock.today, businessId: 1 } as Parameters<typeof runReminders>[0]);
    const mail = mailer.sent.slice(before).find((m) => m.subject.includes('Reminder'));
    expect(mail, `reminder for document ${id}`).toBeDefined();
    expect(mail).toMatchObject({ fromName: 'Open Ledger IL', fromAddress: 'hello@ledger.test', replyTo: 'support@ol.example' });
    expect(mail!.text).toContain('Open Ledger reminder note');
  });

  it("a recurring run from a B document issues and sends under B", async () => {
    const templateId = await issue(olBrand);
    const before = mailer.sent.length;
    await ok('POST', '/recurring', { templateDocumentId: templateId, frequency: 'monthly', startDate: clock.today, mode: 'auto', sendEmail: true });
    await ok('POST', '/recurring/run-due');
    const mails = mailer.sent.slice(before);
    expect(mails.length).toBeGreaterThan(0);
    for (const m of mails) expect(m).toMatchObject({ fromName: 'Open Ledger IL', fromAddress: 'hello@ledger.test' });
  });

  it('a finalized document keeps its PDF byte for byte after its brand changes', async () => {
    const row = (await first<{ date: string; series_id: string; number: number; pdf_hashes: string }>(env.DB, 'SELECT date, series_id, number, pdf_hashes FROM documents WHERE id = ?', olDoc))!;
    const key = r2Key(row.date, row.series_id, row.number, 'client');
    const original = new Uint8Array(await (await env.FILES.get(key))!.arrayBuffer());
    const originalHash = (JSON.parse(row.pdf_hashes) as { variant: string; sha256?: string }[]).find((h) => h.variant === 'client');
    await run(env.DB, "UPDATE brands SET name_en = 'Open Ledger IL renamed', signature_r2_key = NULL, text_document_email = 'Changed' WHERE id = ?", olBrand);
    await sendDocumentEmail(sendDeps(), { documentId: olDoc, actor });
    const after = new Uint8Array(await (await env.FILES.get(key))!.arrayBuffer());
    expect(after).toEqual(original);
    const hashes = (await first<{ pdf_hashes: string }>(env.DB, 'SELECT pdf_hashes FROM documents WHERE id = ?', olDoc))!.pdf_hashes;
    expect((JSON.parse(hashes) as { variant: string }[]).find((h) => h.variant === 'client')).toEqual(originalHash);
    await run(env.DB, "UPDATE brands SET name_en = 'Open Ledger IL', signature_r2_key = 'sig/r56-ol.png', text_document_email = 'Open Ledger note' WHERE id = ?", olBrand);
  });

  it('both brands share one numbering series per document type', async () => {
    const a = await issue(olBrand);
    const b = await issue(null);
    const c = await issue(olBrand);
    const rows = await Promise.all([a, b, c].map((id) => first<{ series_id: string; number: number }>(env.DB, 'SELECT series_id, number FROM documents WHERE id = ?', id)));
    expect(new Set(rows.map((r) => r!.series_id)).size).toBe(1);
    expect([rows[1]!.number - rows[0]!.number, rows[2]!.number - rows[1]!.number]).toEqual([1, 1]);
  });
});

describe('R56 the From address of a brand', () => {
  it("is refused unless its domain is the Ledger sender's or listed in MAIL_DOMAINS", async () => {
    const { allowedSenderDomains, assertSenderDomain } = await import('../../../src/modules/businesses/brand-profile');
    const allowed = allowedSenderDomains('Sample Business <billing@sample.example>', 'open-ledger.dev, @ledger.test');
    expect(allowed).toEqual(['sample.example', 'open-ledger.dev', 'ledger.test']);
    expect(() => assertSenderDomain('hello@open-ledger.dev', allowed)).not.toThrow();
    expect(() => assertSenderDomain('hello@unverified.example', allowed)).toThrow(/Verify unverified\.example with the mail service first/);
    expect(() => assertSenderDomain('not-an-address', allowed)).toThrow();
  });
});
