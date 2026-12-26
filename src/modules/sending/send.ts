import { withDemoWatermark } from '../demo/watermark';
import { first, run } from '../../core/db';
import { ConfigError, ConsentRequiredError, ValidationError } from '../../core/errors';
import type { Env } from '../../env';
import { clientDisplayName } from '../clients/display';
import { getDoc } from '../documents/repo';
import { displayNumber } from '../documents/types';
import { BrowserRenderingPdfEngine, type PdfEngine, assertSigningForSend, pdfForSend, resolveSigningIdentity } from '../pdf';
import { finalCc, splitCc } from './cc';
import { isConsentGranted } from './consent';
import type { Mailer } from './mailer';
import { timesheetAttachment } from '../time/timesheet';
import { brandProfile } from '../businesses/brand-profile';
import { documentEmailHtml, documentEmailText } from './templates';

function engineFor(env: Env): PdfEngine {
  if (!env.BROWSER) throw new ConfigError('Browser Rendering is not configured (the BROWSER binding is missing).');
  return withDemoWatermark(new BrowserRenderingPdfEngine(env.BROWSER), env);
}

export interface SendDeps {
  db: D1Database;
  files: R2Bucket;
  env: Env;
  mailer: Mailer;
  /** Overrides the real Browser Rendering engine. Tests pass a fake that renders a real, signable PDF. */
  engine?: PdfEngine;
  /** Origin used to build the consent link, e.g. "https://ledger.example.com". */
  baseUrl: string;
  /** R24: the business of the request. A document of another business reads as not found. */
  businessId: number;
}

export interface SendActor {
  userId: number | null;
  email: string | null;
}

export interface SendEmailInput {
  documentId: number;
  actor: SendActor;
  /** Overrides the client's email on file. */
  to?: string | null;
  /**
   * Copies for this send. Given (even empty): exactly these. Omitted: the account list in
   * Settings > Email plus the client's own copy list.
   */
  cc?: string[] | null;
  /** Blind copies for this send. Given (even empty): exactly these. Omitted: the account list in Settings > Email. */
  bcc?: string[] | null;
  message?: string | null;
}

/** The To and CC a send would use by default, to prefill the send form. */
export async function sendDefaults(db: D1Database, documentId: number, businessId: number): Promise<{ to: string | null; cc: string[]; bcc: string[] }> {
  const doc = await getDoc(db, documentId, businessId);
  const client =
    doc.client_id === null ? null : await first<{ email: string | null; cc_emails: string | null }>(db, 'SELECT email, cc_emails FROM clients WHERE id = ?', doc.client_id);
  const to = client?.email ?? null;
  const cc = finalCc(to ?? '', splitCc(client?.cc_emails));
  const profile = await brandProfile(db, businessId, doc.brand_id ?? null);
  const bcc = finalCc(to ?? '', profile.bcc).filter((a) => !cc.some((c) => c.toLowerCase() === a.toLowerCase()));
  return { to, cc, bcc };
}

export type SendEmailResult = { status: 'sent'; messageId: string | null };

async function recordSentEvent(db: D1Database, documentId: number, channel: string, to: string | null, actor: SendActor, cc: string[] = [], bcc: string[] = []): Promise<void> {
  await run(
    db,
    `INSERT INTO document_events (document_id, kind, user_id, user_email, details) VALUES (?, 'sent', ?, ?, ?)`,
    documentId,
    actor.userId,
    actor.email,
    JSON.stringify({ channel, to, ...(cc.length > 0 ? { cc } : {}), ...(bcc.length > 0 ? { bcc } : {}) }),
  );
}

async function isDemand(db: D1Database, type: string): Promise<boolean> {
  const row = await first<{ kind: string }>(db, 'SELECT kind FROM document_types WHERE code = ?', type);
  return row?.kind === 'demand';
}

/**
 * Sends a finalized document by email: renders and signs the client-copy PDF (blocked by R12's
 * allocation gate inside `renderAndStore` for a qualifying tax invoice, CLAUDE.md rule 3), also
 * files the filed copy, attaches the client PDF, and logs the attempt. A client with no granted
 * consent (instruction 18ב) blocks the send with a typed `consent_required` error; the caller
 * offers to send a consent request or record consent manually (R16 task 2), rather than this
 * function silently emailing a request on the caller's behalf.
 */
export async function sendDocumentEmail(deps: SendDeps, input: SendEmailInput): Promise<SendEmailResult> {
  const { db, files, env, mailer, baseUrl, businessId } = deps;
  const doc = await getDoc(db, input.documentId, businessId);
  if (doc.status !== 'final') throw new ValidationError('Finalize the document before you send it.');
  if (doc.client_id === null) throw new ValidationError('This document has no client to send to.');
  await assertSigningForSend(db, businessId);

  if (!(await isConsentGranted(db, doc.client_id))) {
    const consentClient = await first<{ name_en: string | null; name_he: string | null }>(
      db,
      'SELECT name_en, name_he FROM clients WHERE id = ?',
      doc.client_id,
    );
    await run(
      db,
      `INSERT INTO send_log (document_id, client_id, channel, to_address, status, reason) VALUES (?, ?, 'email', ?, 'blocked', 'consent_required')`,
      doc.id,
      doc.client_id,
      input.to ?? null,
    );
    throw new ConsentRequiredError(consentClient ? clientDisplayName(consentClient, 'en') || 'This client' : 'This client', doc.client_id);
  }

  const client = await first<{ email: string | null; cc_emails: string | null; name_en: string | null; name_he: string | null }>(
    db,
    'SELECT email, cc_emails, name_en, name_he FROM clients WHERE id = ?',
    doc.client_id,
  );
  const to = input.to ?? client?.email ?? null;
  if (!to) throw new ValidationError('This client has no email address on file. Provide one.');
  // R56: the email goes out under the document's brand: its sender, BCC list, links and text.
  const profile = await brandProfile(db, businessId, doc.brand_id ?? null);
  // CC: the client's copy list. BCC: the brand's list in Settings > Email, so the client never sees it.
  const cc = input.cc != null ? finalCc(to, input.cc) : finalCc(to, splitCc(client?.cc_emails));
  const bcc = (input.bcc != null ? finalCc(to, input.bcc) : finalCc(to, profile.bcc)).filter(
    (a) => !cc.some((c) => c.toLowerCase() === a.toLowerCase()),
  );

  const engine = deps.engine ?? engineFor(env);
  const signing = await resolveSigningIdentity(db, env, businessId, { require: true });
  const options = { ownerTaxId: env.OWNER_TAX_ID ?? null, files: env.FILES, env };
  const clientPdf = await pdfForSend(db, files, engine, doc.id, 'client', options, signing);
  await pdfForSend(db, files, engine, doc.id, 'filed', options, signing);
  // R84: the timesheet of a document made from hours.
  const timesheet = await timesheetAttachment(db, { FILES: files }, engine, businessId, doc);

  const links = (await isDemand(db, doc.type)) ? profile.paymentLinks : { stripe: null, paypal: null };
  const sender = profile.senderName;
  const note = input.message ?? profile.texts.documentEmail;
  const number = displayNumber(doc.type, doc.number);
  const clientName = client ? clientDisplayName(client, 'en') : '';

  let messageId: string | null = null;
  let status: 'sent' | 'failed' = 'sent';
  let reason: string | null = null;
  try {
    const sent = await mailer.send({
      to,
      cc,
      bcc,
      subject: number ? `${number} from ${sender}` : `Your document from ${sender}`,
      fromName: sender,
      ...(profile.senderEmail ? { fromAddress: profile.senderEmail } : {}),
      ...(profile.replyTo ? { replyTo: profile.replyTo } : {}),
      html: documentEmailHtml(clientName, number, links, note, sender),
      text: documentEmailText(clientName, number, links, note, sender),
      attachments: [{ filename: `${number ?? doc.id}.pdf`, content: clientPdf.bytes, contentType: 'application/pdf' }, ...(timesheet ? [timesheet] : [])],
    });
    messageId = sent.id;
  } catch (err) {
    status = 'failed';
    reason = err instanceof Error ? err.message : String(err);
  }

  await run(
    db,
    `INSERT INTO send_log (document_id, client_id, channel, to_address, cc_addresses, bcc_addresses, status, reason, provider_message_id) VALUES (?, ?, 'email', ?, ?, ?, ?, ?, ?)`,
    doc.id,
    doc.client_id,
    to,
    cc.length > 0 ? cc.join(', ') : null,
    bcc.length > 0 ? bcc.join(', ') : null,
    status,
    reason,
    messageId,
  );

  if (status === 'failed') throw new Error(`Could not send the document: ${reason}`);

  await recordSentEvent(db, doc.id, 'email', to, input.actor, cc, bcc);
  return { status: 'sent', messageId };
}
