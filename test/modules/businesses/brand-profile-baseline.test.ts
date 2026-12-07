import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { loadRenderDocument, renderDocument } from '../../../src/modules/pdf';
import { acceptConsent } from '../../../src/modules/sending/consent';
import { FakeMailer } from '../../../src/modules/sending/mailer';
import { sendDocumentEmail } from '../../../src/modules/sending/send';
import { setCcSetting, setPaymentLinkSettings } from '../../../src/modules/sending/settings';
import { insertPaymentRequest, insertSendingClient } from '../../fixtures/sending/db';
import { FakeSignablePdfEngine, makeTestSigningIdentity } from '../../fixtures/sending/pdf';
import { testPng } from '../../fixtures/contracts/png';
import { OWNER_ACTOR, db } from '../../helpers';
import migration from '../../../migrations/5400_brand_identity.sql?raw';

/** The 5400 copy step, run after the setup below the way an upgrade runs it on existing data. */
const COPY = migration.slice(migration.indexOf('UPDATE brands SET'));

/**
 * R56 task 1: a one-brand business prints and sends exactly as before brands became full
 * identities. The hashes were taken from this same test on this repo's code before R56 (commit 3b28fc2):
 * the HTML of a payment request's client copy, and the email that sends it.
 */

const BASELINE = {
  html: '8a9235d4af75a3ba48f9a5317b0aa2db90aa8820dcc1a116a3a8511c8b4c091d',
  email: '941533e86762dc2c28ac285a1646ef6e15108e48aa4d200e758a13d73b2cd988',
};

async function sha(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let docId = 0;

beforeAll(async () => {
  await env.FILES.put('logo/r56-base.png', testPng(40, 20, 90), { httpMetadata: { contentType: 'image/png' } });
  await env.FILES.put('signature/r56-base.png', testPng(60, 20, 30), { httpMetadata: { contentType: 'image/png' } });
  await run(
    db(),
    `UPDATE businesses SET name_en = 'Baseline Business', name_he = 'עסק בסיס', tax_id = '123456782', address_en = 'Haifa',
       email = 'base@baseline.example', phone = '050-0000000', bank_details = 'Bank 12, branch 345, account 678',
       logo_r2_key = 'logo/r56-base.png', signature_r2_key = 'signature/r56-base.png',
       payment_instructions = 'Pay within 30 days.' WHERE id = 1`,
  );
  await env.DB.prepare(COPY).run();
  await setCcSetting(db(), 1, 'books@baseline.example');
  await setPaymentLinkSettings(db(), 1, { stripe: 'https://pay.example/stripe', paypal: 'https://pay.example/paypal' });
  const clientId = await insertSendingClient({ email: 'client@baseline.example' });
  await acceptConsent(db(), { clientId, ip: null, userAgent: null });
  docId = await insertPaymentRequest(clientId, { date: '2026-10-01' });
  await run(db(), "UPDATE documents SET payment_instructions = 'Pay within 30 days.' WHERE id = ?", docId);
  await finalizeDocument(db(), docId, { actor: OWNER_ACTOR });
});

describe('R56 a one-brand business prints and sends as before', () => {
  it('the client copy HTML and the email match the baseline taken before R56', async () => {
    const doc = await loadRenderDocument(db(), docId, 'client', { ownerTaxId: null, files: env.FILES });
    // The issue date is the real date of the run. It is replaced so the hash holds on any day.
    const html = renderDocument({ ...doc, issuanceDate: '2026-10-01' }, 'client');
    expect(html).toContain('Pay within 30 days.');
    expect(html).toContain('signature-image');
    expect(html).toContain('data:image/png;base64,');

    const identity = makeTestSigningIdentity();
    const mailer = new FakeMailer();
    await sendDocumentEmail(
      {
        db: db(),
        files: env.FILES,
        env: { ...env, SIGNING_KEY_PEM: identity.keyPem, SIGNING_CERT_PEM: identity.certPem },
        mailer,
        businessId: 1,
        engine: new FakeSignablePdfEngine(),
        baseUrl: 'https://ledger.test',
      } as Parameters<typeof sendDocumentEmail>[0],
      { documentId: docId, actor: { userId: OWNER_ACTOR.userId, email: OWNER_ACTOR.email } },
    );
    const sent = mailer.sent[0]!;
    const email = JSON.stringify({ subject: sent.subject, fromName: sent.fromName, fromAddress: sent.fromAddress ?? null, replyTo: sent.replyTo, bcc: sent.bcc, html: sent.html, text: sent.text });
    expect(sent.bcc).toEqual(['books@baseline.example']);
    expect({ html: await sha(html), email: await sha(email) }).toEqual(BASELINE);
  });
});
