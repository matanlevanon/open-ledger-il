import { type AuditActor, actorBiz, auditStatement, systemActorFor } from '../../core/audit';
import type { Role } from '../../core/auth';
import { all, first, nowIso, stmt, todayIsrael, transaction } from '../../core/db';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../../core/errors';
import { deleteOrRefuse } from '../../core/deletion';
import { HOME_CURRENCY, isCurrency } from '../../core/money';
import type { Env } from '../../env';
import { printedIdentity } from '../businesses/service';
import { clientDisplayName } from '../clients/display';
import { type ClientRow, getClient } from '../clients/service';
import type { Ctx as DocumentsCtx } from '../documents/service';
import { createDraft as createDocumentDraft } from '../documents/service';
import type { DraftInput } from '../documents/schemas';
import type { Notifier } from '../ita/notify';
import type { PdfEngine } from '../pdf/engine';
import { resolveSigningIdentity } from '../pdf/signing';
import { imageDataUri } from '../pdf/signature-image';
import type { Mailer } from '../sending/mailer';
import { brandProfile } from '../businesses/brand-profile';
import { signSendToken, verifySendToken } from '../sending/tokens';
import { signPdf } from '../signing';
import { placeFields } from './fields-pdf';
import { type AttachmentView, attachmentBytes, attachmentRows, toAttachmentView } from './attachments';
import { mergeAppendices, signatureWidgetPages } from './attachments-pdf';
import { layoutOf, uploadFieldDefs, uploadPlaces } from './upload-fields';
import { appendPdf, stampUpload, uploadFieldName } from './upload-pdf';
import { type DesignSnapshot, type RenderDesign, loadRenderDesign, loadSnapshotDesign } from '../design-hooks';
import { APPENDIX_LINK_PREFIX, deviceOf, type EvidenceEvent, type EvidenceView, FIELD_LINK_PREFIX, type FieldBox, formatMoney, isMoney, isScope, renderContract, renderTrailingPages, valueText } from './render';
import { getLedgerTemplate, getTemplate, templateVersion } from './templates';
import {
  CODE_MAX_TRIES,
  CODE_COOLDOWN_MS,
  CODE_TTL_MS,
  type CodeRow,
  type ContractEventRow,
  type ContractInput,
  type ContractRow,
  type ContractStatus,
  type SignatureMode,
  EXPIRING_WITHIN_DAYS,
  type FieldDef,
  type FieldValues,
  MAX_SIGNATURE_BYTES,
  type TemplateRow,
  type TemplateVersionRow,
  UNSIGNED_AFTER_DAYS,
} from './types';
import { activeFields, missingOwnerFields, normalizeOwnerValues, prefill, scopeFees, suggestedSigner } from './values';

/** R25: the life of a contract. Draft, send, view, sign or decline, void, pro forma. */

export const SIGN_PATH = '/api/sending/public/c/';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ContractDeps {
  env: Env;
  engine: PdfEngine;
  /** Null when email is not set up: no email sends, and the signing page skips the code step. */
  mailer: Mailer | null;
  notifier: Notifier;
  baseUrl: string;
  now?: () => Date;
  /** R26: demo mode shows the signing code on screen, labelled demo, instead of emailing it. */
  demoCodes?: boolean;
}

const nowOf = (deps: { now?: () => Date }) => (deps.now ? deps.now() : new Date());

export async function sha256Hex(bytes: BufferSource | string): Promise<string> {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** R2 key: content-addressed per business, write-once. */
export function contractPdfKey(businessId: number, sha256: string): string {
  return `business/${businessId}/contracts/${sha256}.pdf`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// R25b: a work order with the Standard Terms included
// ---------------------------------------------------------------------------

/**
 * The field list of a contract: the union by key of the main template and the included one. The
 * work order's definition wins on a key clash, so a field printed in both parts is one field with
 * one widget per place. With terms included, the work order's terms date field becomes the
 * client's signing date: hidden from the owner and filled at signing.
 */
export function combineFields(main: FieldDef[], included: FieldDef[] | null): FieldDef[] {
  if (!included) return main;
  const keys = new Set(main.map((f) => f.key));
  return [
    ...main.map((f): FieldDef => (f.role === 'terms_date' ? { ...f, kind: 'signed_date', party: 'client', required: false, defaultValue: null } : f)),
    ...included.filter((f) => !keys.has(f.key)),
  ];
}

export interface ContractParts {
  version: TemplateVersionRow;
  included: TemplateVersionRow | null;
  fields: FieldDef[];
}

/** The versions and the combined field list. Without versions, the current ones. */
export async function contractParts(
  db: D1Database,
  businessId: number,
  ref: { templateId: number; version?: number; includedId?: number | null; includedVersion?: number | null },
): Promise<ContractParts> {
  const version = await templateVersion(db, businessId, ref.templateId, ref.version);
  const included = ref.includedId ? await templateVersion(db, businessId, ref.includedId, ref.includedVersion ?? undefined) : null;
  return { version, included, fields: combineFields(JSON.parse(version.fields_json) as FieldDef[], included ? (JSON.parse(included.fields_json) as FieldDef[]) : null) };
}

/**
 * The parts a stored contract was made with. R50: fields used only inside a dropped optional
 * section are left out, so they are not required to send and not on the signing page.
 */
export async function rowParts(db: D1Database, row: ContractRow): Promise<ContractParts> {
  // R67: an uploaded PDF has no text. Its fields come from the placed layout.
  if (row.source === 'upload') {
    const version = await templateVersion(db, row.business_id, row.template_id, row.template_version);
    return { version, included: null, fields: uploadFieldDefs(layoutOf(row).fields) };
  }
  const parts = await contractParts(db, row.business_id, {
    templateId: row.template_id,
    version: row.template_version,
    includedId: row.included_template_id,
    includedVersion: row.included_template_version,
  });
  const bodies = [parts.version.body_en, parts.version.body_he, parts.included?.body_en ?? '', parts.included?.body_he ?? ''];
  return { ...parts, fields: activeFields(parts.fields, bodies, JSON.parse(row.field_values_json) as FieldValues) };
}

/** "Work Order + Standard Terms" for a combined contract, else the template name. */
export const combinedName = (main: string, included: string | null | undefined) => (included ? `${main} + ${included}` : main);

/** Checks the template picked to print before a work order. */
async function includedTemplateFor(db: D1Database, businessId: number, mainKind: string, includeTemplateId: number | null | undefined) {
  if (!includeTemplateId) return null;
  if (mainKind !== 'work_order') throw new ValidationError('Only a work order includes the Standard Terms.');
  const t = await getLedgerTemplate(db, businessId, includeTemplateId);
  if (t.kind !== 'contract') throw new ValidationError('Pick a contract template to include, like the Standard Terms.');
  if (t.active !== 1) throw new ValidationError('The included template is turned off.');
  return t;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function getContract(db: D1Database, businessId: number, id: number): Promise<ContractRow> {
  const row = await first<ContractRow>(db, 'SELECT * FROM contracts WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Contract', id);
  return row;
}

/** An accountant sees signed contracts only. Anything else reads as not found. */
export async function getVisibleContract(db: D1Database, businessId: number, id: number, role: Role): Promise<ContractRow> {
  const row = await getContract(db, businessId, id);
  if (role === 'accountant' && row.status !== 'signed') throw new NotFoundError('Contract', id);
  return row;
}

export interface EventView {
  id: number;
  kind: string;
  label: string;
  actor: string | null;
  role: string | null;
  ip: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
  at: string;
}

/** The line Screen D and the evidence page print for one event. */
export function eventLabel(e: Pick<ContractEventRow, 'kind' | 'actor_email' | 'details_json'>): string {
  const d = (e.details_json ? JSON.parse(e.details_json) : {}) as Record<string, string | undefined>;
  switch (e.kind) {
    case 'created':
      return `Created by ${e.actor_email ?? 'the Ledger'}`;
    case 'owner_signed':
      return `Signed by ${d.name ?? e.actor_email ?? 'the owner'} (owner)`;
    case 'sent':
      return d.channel === 'email' ? `Sent to ${d.to ?? ''} by email · hash ${(d.sha256 ?? '').slice(0, 4)}…` : `Signing link made · hash ${(d.sha256 ?? '').slice(0, 4)}…`;
    case 'reminded':
      return d.channel === 'email' ? `Reminder sent to ${d.to ?? ''}` : 'Reminder link copied';
    case 'viewed':
      return 'Opened';
    case 'code_sent':
      return `Code sent to ${d.to ?? ''}`;
    case 'code_confirmed':
      return `Code confirmed for ${d.to ?? ''}`;
    case 'code_failed':
      return 'Wrong code';
    case 'signed':
      return `Signed by ${[d.name, d.role].filter(Boolean).join(', ')}${d.templates ? ` · ${d.templates}` : ''}${d.sha256 ? ` · final hash ${d.sha256.slice(0, 4)}…` : ''}`;
    case 'signed_copy_emailed':
      return 'Signed copy emailed to both sides';
    case 'declined':
      return d.reason ? `Declined: ${d.reason}` : 'Declined';
    case 'expired':
      return 'Link expired';
    case 'voided':
      return d.reason ? `Voided: ${d.reason}` : 'Voided';
    case 'proforma_created':
      return 'Draft pro forma created';
    case 'uploaded':
      return `Signed contract filed by ${e.actor_email ?? 'the Ledger'} · hash ${(d.sha256 ?? '').slice(0, 4)}…`;
    default:
      return e.kind;
  }
}

function toEventView(e: ContractEventRow): EventView {
  return {
    id: e.id,
    kind: e.kind,
    label: eventLabel(e),
    actor: e.actor_email,
    role: e.actor_role,
    ip: e.ip,
    userAgent: e.user_agent,
    details: e.details_json ? (JSON.parse(e.details_json) as Record<string, unknown>) : null,
    at: e.created_at,
  };
}

export async function contractEvents(db: D1Database, contractId: number): Promise<EventView[]> {
  return (await all<ContractEventRow>(db, 'SELECT * FROM contract_events WHERE contract_id = ? ORDER BY id', contractId)).map(toEventView);
}

export interface ContractSummary {
  id: number;
  title: string;
  kind: ContractRow['kind'];
  templateName: string;
  status: ContractStatus;
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  expiresAt: string | null;
  signerEmail: string | null;
  /** R28: 'external' for a contract signed outside the Ledger. */
  origin: ContractRow['origin'];
  /** R53: the brand it prints under. Null: the default brand. */
  brandId: number | null;
}

export async function listClientContracts(db: D1Database, businessId: number, clientId: number, role: Role): Promise<ContractSummary[]> {
  await getClient(db, clientId, businessId);
  const rows = await all<ContractRow & { template_name: string; included_name: string | null }>(
    db,
    `SELECT c.*, t.name AS template_name, it.name AS included_name FROM contracts c JOIN contract_templates t ON t.id = c.template_id
     LEFT JOIN contract_templates it ON it.id = c.included_template_id
     WHERE c.business_id = ? AND c.client_id = ? ${role === 'accountant' ? "AND c.status = 'signed'" : ''} ORDER BY c.created_at DESC, c.id DESC`,
    businessId,
    clientId,
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    kind: r.kind,
    templateName: combinedName(r.template_name, r.included_name),
    status: r.status,
    sentAt: r.sent_at,
    viewedAt: r.viewed_at,
    signedAt: r.signed_at,
    expiresAt: r.expires_at,
    signerEmail: r.signer_email,
    origin: r.origin,
    brandId: r.brand_id ?? null,
  }));
}

export interface ContractDetail extends ContractSummary {
  clientId: number;
  clientName: string;
  templateId: number;
  templateVersion: number;
  /** R25b: the Standard Terms printed before the work order. */
  includedTemplate: { id: number; name: string; version: number } | null;
  language: ContractRow['language'];
  values: FieldValues;
  signerValues: Record<string, string> | null;
  fields: FieldDef[];
  signer: { name: string | null; email: string | null; phone: string | null };
  linkDays: number;
  ownerSign: boolean;
  declineReason: string | null;
  sentSha256: string | null;
  signedSha256: string | null;
  identityMethod: ContractRow['identity_method'];
  linkedDocumentId: number | null;
  events: EventView[];
  overview: ContractOverview;
  /** R28: what the owner entered for a contract signed outside the Ledger. Null for a Ledger contract. */
  external: ExternalRecord | null;
  /** R65: the appendices, in order. Locked once sent. */
  attachments: AttachmentView[];
  /** R65: the template's reminder line for the Attachments section, like "Attach the accepted quote". */
  attachmentReminder: string | null;
  /** R67: 'upload' for a contract made from your own PDF. */
  source: 'template' | 'upload';
  /** R67: the uploaded PDF and its placed fields. Null for a template contract. */
  upload: UploadView | null;
}

/** R67: an uploaded PDF as the editor and the contract page show it. */
export interface UploadView {
  docKind: 'contract' | 'terms' | 'work_order';
  fileName: string;
  sizeBytes: number;
  pageCount: number;
  sha256: string;
  pages: { w: number; h: number }[];
  fields: import('./types').UploadField[];
}

function uploadView(row: ContractRow): UploadView | null {
  if (row.source !== 'upload') return null;
  const { fields, pages } = layoutOf(row);
  return {
    docKind: row.doc_kind ?? (row.kind === 'work_order' ? 'work_order' : 'contract'),
    fileName: row.upload_file_name ?? '',
    sizeBytes: row.upload_size_bytes ?? 0,
    pageCount: row.upload_page_count ?? pages.length,
    sha256: row.upload_sha256 ?? '',
    pages,
    fields,
  };
}

/** The details of a contract signed elsewhere, as entered at upload. */
export interface ExternalRecord {
  signerName: string | null;
  signerRole: string | null;
  signerEmail: string | null;
  signedDate: string;
  startDate: string | null;
  endDate: string | null;
  fee: string | null;
  notes: string | null;
}

function externalRecord(row: ContractRow, values: FieldValues): ExternalRecord | null {
  if (row.origin !== 'external') return null;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  return {
    signerName: row.signer_name,
    signerRole: text(values.signer_role),
    signerEmail: row.signer_email,
    signedDate: (row.signed_at ?? '').slice(0, 10),
    startDate: text(values.start_date),
    endDate: text(values.end_date),
    fee: isMoney(values.fee) ? formatMoney(values.fee) : null,
    notes: text(values.notes),
  };
}

/** The record at a glance, without opening the PDF: services, key terms, who signed and when. */
export interface ContractOverview {
  services: { name: string; model: string; items: string[]; other: string | null; note: string | null; fee: string | null }[];
  terms: { key: string; label: string; value: string }[];
  signedBy: { name: string; role: string; at: string; ip: string | null; device: string; identity: ContractRow['identity_method'] } | null;
  ownerSignedAt: string | null;
}

/**
 * Key terms are the values you filled for this contract's main template: dates, money, choices,
 * numbers and short text. Long text, client and business details and signer fields are left out,
 * since the client name and the parties already head the page.
 */
function buildOverview(mainFields: FieldDef[], values: FieldValues, signerValues: Record<string, string> | null, events: EventView[], row: ContractRow): ContractOverview {
  const services: ContractOverview['services'] = [];
  const terms: ContractOverview['terms'] = [];
  for (const f of mainFields) {
    const v = values[f.key];
    if (isScope(v)) {
      for (const sv of v.services) {
        services.push({
          name: sv.nameEn || sv.nameHe,
          model: sv.modelEn || sv.modelHe,
          items: sv.items.map((i) => i.labelEn || i.labelHe).filter(Boolean),
          other: sv.other ?? null,
          note: sv.note ?? null,
          fee: sv.fee ? formatMoney(sv.fee) : null,
        });
      }
      continue;
    }
    if (f.kind !== 'owner_input' && f.kind !== 'choice') continue;
    if (f.inputType === 'multiline') continue;
    const text = valueText(f, v, 'en').trim();
    if (!text) continue;
    terms.push({ key: f.key, label: f.labelEn || f.labelHe || f.key, value: text });
  }
  const signed = [...events].reverse().find((e) => e.kind === 'signed') ?? null;
  const roleField = mainFields.find((f) => f.kind === 'signer_input' && f.inputType === 'role');
  return {
    services,
    terms,
    signedBy: signed
      ? {
          name: String(signed.details?.name ?? row.signer_name ?? ''),
          role: String(signed.details?.role ?? (roleField && signerValues ? signerValues[roleField.key] ?? '' : '')),
          at: signed.at,
          ip: signed.ip,
          device: deviceOf(signed.userAgent),
          identity: row.identity_method,
        }
      : null,
    ownerSignedAt: row.owner_signed_at ?? null,
  };
}

export async function contractDetail(db: D1Database, businessId: number, id: number, role: Role): Promise<ContractDetail> {
  const row = await getVisibleContract(db, businessId, id, role);
  const template = await getTemplate(db, businessId, row.template_id);
  const parts = await rowParts(db, row);
  const includedTemplate = row.included_template_id ? await getTemplate(db, businessId, row.included_template_id) : null;
  const client = await getClient(db, row.client_id, businessId);
  const events = await contractEvents(db, row.id);
  const mainVersion = await templateVersion(db, businessId, row.template_id, row.template_version);
  const values = JSON.parse(row.field_values_json) as FieldValues;
  const signerValues = row.signer_values_json ? (JSON.parse(row.signer_values_json) as Record<string, string>) : null;
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    templateName: combinedName(template.name, includedTemplate?.name),
    status: row.status,
    sentAt: row.sent_at,
    viewedAt: row.viewed_at,
    signedAt: row.signed_at,
    expiresAt: row.expires_at,
    signerEmail: row.signer_email,
    clientId: row.client_id,
    clientName: clientDisplayName(client, 'en'),
    templateId: row.template_id,
    templateVersion: row.template_version,
    includedTemplate: includedTemplate ? { id: includedTemplate.id, name: includedTemplate.name, version: row.included_template_version ?? includedTemplate.current_version } : null,
    language: row.language,
    values,
    signerValues,
    fields: parts.fields,
    signer: { name: row.signer_name, email: row.signer_email, phone: row.signer_phone },
    linkDays: row.link_days,
    ownerSign: row.owner_sign === 1,
    declineReason: row.decline_reason,
    sentSha256: row.sent_pdf_sha256,
    signedSha256: row.signed_pdf_sha256,
    identityMethod: row.identity_method,
    linkedDocumentId: row.linked_document_id,
    events,
    overview: buildOverview(JSON.parse(mainVersion.fields_json) as FieldDef[], values, signerValues, events, row),
    origin: row.origin,
    brandId: row.brand_id ?? null,
    external: externalRecord(row, values),
    attachments: (await attachmentRows(db, businessId, row.id)).map(toAttachmentView),
    attachmentReminder: template.attachment_reminder ?? null,
    source: row.source ?? 'template',
    upload: uploadView(row),
  };
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export interface EventActor {
  email: string | null;
  role: string | null;
  ip: string | null;
  userAgent: string | null;
}

export const fromAudit = (a: AuditActor): EventActor => ({ email: a.email, role: a.role, ip: a.ip, userAgent: a.userAgent });

export function eventStatement(db: D1Database, contract: Pick<ContractRow, 'id' | 'business_id'>, kind: string, actor: EventActor, details?: Record<string, unknown>, at?: string): D1PreparedStatement {
  return stmt(
    db,
    'INSERT INTO contract_events (contract_id, business_id, kind, actor_email, actor_role, ip, user_agent, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    contract.id,
    contract.business_id,
    kind,
    actor.email,
    actor.role,
    actor.ip,
    actor.userAgent?.slice(0, 300) ?? null,
    details ? JSON.stringify(details) : null,
    at ?? nowIso(),
  );
}

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

/**
 * R53: the brand a contract prints under. An explicit choice wins (null is the default brand).
 * Absent: the template's brand, else the client's home brand, else the default brand (null).
 * A brand of another business, or a turned-off brand, is refused.
 */
export async function contractBrand(
  db: D1Database,
  businessId: number,
  chosen: number | null | undefined,
  template: Pick<TemplateRow, 'brand_id'>,
  client: { brand_id?: number | null },
): Promise<number | null> {
  const id = chosen !== undefined ? chosen : (template.brand_id ?? client.brand_id ?? null);
  if (id === null) return null;
  const row = await first<{ active: number }>(db, 'SELECT active FROM brands WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Brand', id);
  if (row.active !== 1 && chosen !== undefined) throw new ValidationError('This brand is turned off.');
  return row.active === 1 ? id : null;
}

/** R67: a PDF template starts from Upload your own PDF, never from the text editor. */
function textTemplateOnly(t: Pick<TemplateRow, 'format'>): void {
  if (t.format && t.format !== 'text') throw new ValidationError('This is a PDF template. Start it from Upload your own PDF.');
}

/** What Screen B starts from: the template's fields with every value the Ledger already knows. */
export async function newContractDefaults(
  db: D1Database,
  env: Pick<Env, 'OWNER_TAX_ID'>,
  businessId: number,
  clientId: number,
  templateId: number,
  includeTemplateId?: number | null,
) {
  const client = await getClient(db, clientId, businessId);
  const main = await getLedgerTemplate(db, businessId, templateId);
  textTemplateOnly(main);
  await includedTemplateFor(db, businessId, main.kind, includeTemplateId);
  const { version, included, fields } = await contractParts(db, businessId, { templateId, includedId: includeTemplateId });
  const brandId = await contractBrand(db, businessId, undefined, main, client);
  return {
    templateId,
    brandId,
    templateVersion: version.version,
    includedTemplate: included ? { id: included.template_id, name: included.name, version: included.version } : null,
    kind: version.kind,
    title: `${version.name}, ${clientDisplayName(client, 'en')}`,
    fields,
    values: await prefill(db, businessId, client, fields, env.OWNER_TAX_ID ?? null, brandId),
    signer: await suggestedSigner(db, client),
  };
}

async function draftValues(
  db: D1Database,
  env: Pick<Env, 'OWNER_TAX_ID'>,
  businessId: number,
  client: ClientRow,
  fields: FieldDef[],
  raw: Record<string, unknown>,
  brandId: number | null,
): Promise<FieldValues> {
  const base = await prefill(db, businessId, client, fields, env.OWNER_TAX_ID ?? null, brandId);
  return { ...base, ...(await normalizeOwnerValues(db, businessId, fields, raw, brandId)) };
}

export async function createContractDraft(db: D1Database, env: Pick<Env, 'OWNER_TAX_ID'>, actor: AuditActor, input: ContractInput): Promise<number> {
  const businessId = actorBiz(actor);
  const client = await getClient(db, input.clientId, businessId);
  const template = await getLedgerTemplate(db, businessId, input.templateId);
  if (template.active !== 1) throw new ValidationError('This template is turned off.');
  textTemplateOnly(template);
  await includedTemplateFor(db, businessId, template.kind, input.includeTemplateId);
  const { version, included, fields } = await contractParts(db, businessId, { templateId: template.id, includedId: input.includeTemplateId });
  const brandId = await contractBrand(db, businessId, input.brandId, template, client);
  const values = await draftValues(db, env, businessId, client, fields, input.values, brandId);
  const title = input.title?.trim() || `${version.name}, ${clientDisplayName(client, 'en')}`;
  const res = await transaction(db, [
    stmt(
      db,
      `INSERT INTO contracts (business_id, client_id, template_id, template_version, included_template_id, included_template_version, kind, title, language, field_values_json,
         signer_name, signer_email, signer_phone, link_days, owner_sign, created_by, brand_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      businessId,
      client.id,
      template.id,
      version.version,
      included?.template_id ?? null,
      included?.version ?? null,
      template.kind,
      title,
      input.language,
      JSON.stringify(values),
      input.signer.name?.trim() || null,
      input.signer.email?.trim() || null,
      input.signer.phone?.trim() || null,
      input.linkDays,
      input.ownerSign ? 1 : 0,
      actor.userId,
      brandId,
    ),
    auditStatement(db, actor, 'contract.create', 'contract', null, { clientId: client.id, templateId: template.id, version: version.version, ...(included ? { includedTemplateId: included.template_id, includedVersion: included.version } : {}) }),
  ]);
  const id = Number(res[0]!.meta.last_row_id);
  await transaction(db, [eventStatement(db, { id, business_id: businessId }, 'created', fromAudit(actor), { templateVersion: version.version, ...(included ? { includedTemplateId: included.template_id, includedVersion: included.version } : {}) })]);
  return id;
}

/** A draft follows the current template version until it is sent. */
export async function updateContractDraft(db: D1Database, env: Pick<Env, 'OWNER_TAX_ID'>, actor: AuditActor, id: number, input: ContractInput): Promise<void> {
  const businessId = actorBiz(actor);
  const row = await getContract(db, businessId, id);
  if (row.status !== 'draft') throw new ConflictError('contract_fixed', 'Only a draft can change. Void it and make a new one.');
  if (row.source === 'upload') throw new ValidationError('This contract was made from your own PDF. Edit its fields on the PDF.');
  if (input.clientId !== row.client_id) throw new ValidationError('A contract keeps its client.');
  const client = await getClient(db, row.client_id, businessId);
  const template = await getLedgerTemplate(db, businessId, input.templateId);
  textTemplateOnly(template);
  if (template.kind !== row.kind) throw new ValidationError('Pick a template of the same kind, or make a new contract.');
  await includedTemplateFor(db, businessId, template.kind, input.includeTemplateId);
  const { version, included, fields } = await contractParts(db, businessId, { templateId: template.id, includedId: input.includeTemplateId });
  // R53: a draft keeps its brand unless the form sends another.
  const brandId = input.brandId === undefined ? (row.brand_id ?? null) : await contractBrand(db, businessId, input.brandId, template, client);
  const values = await draftValues(db, env, businessId, client, fields, input.values, brandId);
  await transaction(db, [
    stmt(
      db,
      `UPDATE contracts SET template_id = ?, template_version = ?, included_template_id = ?, included_template_version = ?, title = ?, language = ?, field_values_json = ?,
         signer_name = ?, signer_email = ?, signer_phone = ?, link_days = ?, owner_sign = ?, brand_id = ?, updated_at = ? WHERE id = ? AND status = 'draft'`,
      template.id,
      version.version,
      included?.template_id ?? null,
      included?.version ?? null,
      input.title?.trim() || row.title,
      input.language,
      JSON.stringify(values),
      input.signer.name?.trim() || null,
      input.signer.email?.trim() || null,
      input.signer.phone?.trim() || null,
      input.linkDays,
      input.ownerSign ? 1 : 0,
      brandId,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'contract.update', 'contract', id, { version: version.version, ...(included ? { includedTemplateId: included.template_id, includedVersion: included.version } : {}) }),
  ]);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/** R50: the contracts group's design now, for a draft and its preview, and the snapshot a send stores. */
async function contractDesignNow(env: Env, businessId: number, brandId: number | null): Promise<RenderDesign | null> {
  return loadRenderDesign(env.DB, env.FILES, env, businessId, 'contracts', brandId);
}

/** R50: the design a sent contract was sent with. The signing page and the signed PDF use the same look. */
async function contractDesignOf(env: Env, row: ContractRow): Promise<RenderDesign | null> {
  if (!row.design_json) return null;
  return loadSnapshotDesign(env.DB, env.FILES, row.business_id, JSON.parse(row.design_json) as DesignSnapshot);
}

/** R53: the name and logo a contract prints, its brand over its business. Null: the default brand. */
async function identityFor(env: Env, businessId: number, brandId: number | null) {
  const identity = await printedIdentity(env.DB, businessId, brandId);
  return { nameEn: identity.nameEn, nameHe: identity.nameHe, logoDataUri: await imageDataUri(env.FILES, identity.logoR2Key) };
}

/** The owner's saved signature image (Settings > Signature), as bytes and a data URI. PNG or JPEG only. */
export async function ownerSignatureImage(env: Env, businessId: number, brandId: number | null): Promise<{ bytes: Uint8Array; dataUri: string } | null> {
  // R56: the signature image belongs to the brand.
  const key = (await brandProfile(env.DB, businessId, brandId)).signatureR2Key;
  if (!key) return null;
  const object = await env.FILES.get(key);
  if (!object) return null;
  const type = object.httpMetadata?.contentType ?? '';
  if (type !== 'image/png' && type !== 'image/jpeg') return null;
  const bytes = new Uint8Array(await object.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return { bytes, dataUri: `data:${type};base64,${btoa(binary)}` };
}

/** The live preview: the HTML the PDF uses, with the field boxes tinted. Nothing is stored. */
export async function previewHtml(env: Env, actor: AuditActor, input: ContractInput, contractId: number | null = null): Promise<string> {
  const businessId = actorBiz(actor);
  const client = await getClient(env.DB, input.clientId, businessId);
  const main = await getLedgerTemplate(env.DB, businessId, input.templateId);
  textTemplateOnly(main);
  await includedTemplateFor(env.DB, businessId, main.kind, input.includeTemplateId);
  const { version, included, fields } = await contractParts(env.DB, businessId, { templateId: input.templateId, includedId: input.includeTemplateId });
  const brandId = await contractBrand(env.DB, businessId, input.brandId, main, client);
  const values = await draftValues(env.DB, env, businessId, client, fields, input.values, brandId);
  const owner = input.ownerSign ? await ownerSignatureImage(env, businessId, brandId) : null;
  // R65: a saved draft previews with its attachments, each a cover page with its page count.
  const attachments = contractId ? await attachmentRows(env.DB, businessId, contractId) : [];
  return renderContract({
    title: input.title?.trim() || version.name,
    kind: version.kind,
    language: input.language,
    bodyEn: version.body_en,
    bodyHe: version.body_he,
    included: included ? { bodyEn: included.body_en, bodyHe: included.body_he } : null,
    workOrderFirst: true,
    fields,
    values: { ...values, ...signerNameValues(fields, input.signer.name ?? '') },
    identity: await identityFor(env, businessId, brandId),
    mode: 'preview',
    signatureImages: owner ? { owner: owner.dataUri } : {},
    design: await contractDesignNow(env, businessId, brandId),
    attachments: attachments.map((a) => ({ title: a.title, pages: a.page_count })),
  }).html;
}

/** The signer's name, shown in signer name fields of the preview so the owner sees who signs. */
function signerNameValues(fields: FieldDef[], name: string): FieldValues {
  const out: FieldValues = {};
  for (const f of fields) if (f.kind === 'signer_input' && f.inputType === 'name') out[f.key] = name;
  return out;
}

async function renderPdfWithFields(
  deps: Pick<ContractDeps, 'engine'>,
  html: string,
  boxes: FieldBox[],
  lock: (box: FieldBox) => boolean,
  signatureImages: Record<string, Uint8Array>,
  attachments: Uint8Array[] = [],
  placeImages: Record<string, Uint8Array[]> = {},
): Promise<Uint8Array> {
  const raw = new Uint8Array(await deps.engine.renderPdf(html));
  const { bytes } = await placeFields(raw, boxes, { lock, signatureImages, placeImages });
  // R65: the attachment pages after their cover pages, merged as they are.
  return mergeAppendices(bytes, attachments);
}

/** R67: the uploaded PDF, checked against the SHA-256 taken when it was added. */
export async function uploadBytes(env: Pick<Env, 'FILES'>, row: Pick<ContractRow, 'id' | 'upload_r2_key' | 'upload_sha256'>): Promise<Uint8Array> {
  const object = row.upload_r2_key ? await env.FILES.get(row.upload_r2_key) : null;
  if (!object) throw new ConflictError('attachment_missing', 'The uploaded PDF is missing. Upload it again.');
  const bytes = new Uint8Array(await object.arrayBuffer());
  if ((await sha256Hex(bytes)) !== row.upload_sha256) throw new ConflictError('attachment_changed', 'The uploaded PDF changed since it was added. Upload it again.');
  return bytes;
}

/** R67: the pages after an uploaded PDF: the appendix covers with their attachments, then the evidence page. */
async function trailingPdf(
  deps: Pick<ContractDeps, 'engine'>,
  row: Pick<ContractRow, 'title' | 'language'>,
  attachments: { title: string }[],
  attachFiles: Uint8Array[],
  evidence: EvidenceView | null,
): Promise<Uint8Array | null> {
  const html = renderTrailingPages({ title: row.title, language: row.language === 'he' ? 'he' : 'en', attachments, evidence });
  if (!html) return null;
  return mergeAppendices(new Uint8Array(await deps.engine.renderPdf(html)), attachFiles);
}

async function storeWriteOnce(env: Env, businessId: number, bytes: Uint8Array): Promise<{ key: string; sha256: string }> {
  const sha256 = await sha256Hex(bytes);
  const key = contractPdfKey(businessId, sha256);
  // Same key means same bytes. The files bucket never overwrites.
  if (!(await env.FILES.head(key))) await env.FILES.put(key, bytes, { httpMetadata: { contentType: 'application/pdf' } });
  return { key, sha256 };
}

// ---------------------------------------------------------------------------
// Send, remind, void
// ---------------------------------------------------------------------------

export async function signingUrl(env: Pick<Env, 'SEND_LINK_KEY'>, baseUrl: string, row: Pick<ContractRow, 'id' | 'expires_at'>): Promise<string> {
  if (!row.expires_at) throw new ValidationError('This contract has no signing link yet.');
  const exp = Math.floor(Date.parse(row.expires_at) / 1000);
  const token = await signSendToken(env, { kind: 'contract', contractId: row.id, exp });
  return `${baseUrl}${SIGN_PATH}${token}`;
}

export function whatsappUrl(phone: string | null, message: string): string {
  const digits = (phone ?? '').replace(/\D/g, '').replace(/^0/, '972');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/** R53: the name a contract goes out under, its brand over its business. */
async function senderLabel(db: D1Database, businessId: number, brandId: number | null): Promise<string> {
  return (await brandProfile(db, businessId, brandId)).senderName;
}

/** R56: the brand's From address and Reply-To on every contract email. */
async function brandMail(db: D1Database, businessId: number, brandId: number | null): Promise<{ fromAddress?: string; replyTo?: string }> {
  const p = await brandProfile(db, businessId, brandId);
  return { ...(p.senderEmail ? { fromAddress: p.senderEmail } : {}), ...(p.replyTo ? { replyTo: p.replyTo } : {}) };
}

function inviteEmail(sender: string, title: string, url: string, expiresAt: string, reminder: boolean, note: string | null = null) {
  const lead = reminder ? `A reminder: ${sender} sent you ${title} to sign.` : `${sender} sent you ${title} to sign.`;
  // R56: the brand's contract email text, when it has one, sits under the link.
  const noteHtml = note ? `<p>${escapeHtml(note)}</p>` : '';
  return {
    subject: reminder ? `Reminder: ${title} is waiting for your signature` : `${sender} sent you ${title} to sign`,
    html: `<!doctype html><html><body style="font-family:sans-serif;line-height:1.5"><p>${escapeHtml(lead)}</p><p><a href="${escapeHtml(url)}">Open and sign</a></p><p>The link works until ${escapeHtml(expiresAt.slice(0, 10))}.</p>${noteHtml}</body></html>`,
    text: `${lead}\n\nOpen and sign: ${url}\nThe link works until ${expiresAt.slice(0, 10)}.\n${note ? `\n${note}\n` : ''}`,
  };
}

async function contractText(db: D1Database, businessId: number, brandId: number | null): Promise<string | null> {
  return (await brandProfile(db, businessId, brandId)).texts.contractEmail;
}

export interface SendResult {
  url: string;
  whatsappUrl: string;
  expiresAt: string;
  emailed: boolean;
  sha256: string;
}

/**
 * Sends a draft: renders the PDF with its fields, stores it write-once, freezes the values and the
 * template version, makes the signed link and emails it when email is set up.
 */
export async function sendContract(deps: ContractDeps, actor: AuditActor & { name?: string | null }, id: number, opts: { channel: 'email' | 'link' }): Promise<SendResult> {
  const { env } = deps;
  const db = env.DB;
  const businessId = actorBiz(actor);
  const row = await getContract(db, businessId, id);
  if (row.status !== 'draft') throw new ConflictError('contract_fixed', 'This contract was already sent.');
  const { version, included, fields } = await rowParts(db, row);
  const values = JSON.parse(row.field_values_json) as FieldValues;
  const missing = missingOwnerFields(fields, values);
  if (missing.length > 0) throw new ValidationError(`Fill these fields first: ${missing.join(', ')}.`);
  if (!row.signer_name || !row.signer_email) throw new ValidationError('Add the signer name and email.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.signer_email)) throw new ValidationError('The signer email is not valid.');
  if (opts.channel === 'email' && !deps.mailer) throw new ValidationError('Email is not set up. Copy the link or share it on WhatsApp.');
  // R67: an uploaded PDF goes out only with a place for the client to sign.
  if (row.source === 'upload' && !layoutOf(row).fields.some((f) => f.kind === 'client_signature')) throw new ValidationError('Place at least one client signature field before you send.');

  const now = nowOf(deps);
  const today = todayIsrael(now);
  const ownerSigns = row.owner_sign === 1;
  let ownerImage: Uint8Array | null = null;
  if (ownerSigns) {
    if (actor.role !== 'owner') throw new ForbiddenError('Only the owner signs for the business.');
    const image = await ownerSignatureImage(env, businessId, row.brand_id ?? null);
    if (!image)
      throw new ValidationError(
        row.source === 'upload'
          ? 'Upload your signature as PNG or JPG in Settings > Signature, or delete the My signature fields.'
          : 'Upload your signature as PNG or JPG in Settings > Signature, or send without signing.',
      );
    ownerImage = image.bytes;
    for (const f of fields) if (f.kind === 'signed_date' && f.party === 'owner') values[f.key] = today;
  }

  const design = row.source === 'upload' ? null : await contractDesignNow(env, businessId, row.brand_id ?? null);
  // R65: every attachment must still match the SHA-256 taken when it was added.
  const attachRows = await attachmentRows(db, businessId, row.id);
  const attachFiles = await attachmentBytes(env, attachRows);
  let pdf: Uint8Array;
  if (row.source === 'upload') {
    // R67: the uploaded pages as they are, My signature stamped, the client's fields open.
    const stamped = await stampUpload(deps.engine, await uploadBytes(env, row), layoutOf(row).fields, {
      values: {},
      signatureImages: ownerImage ? { [uploadFieldName({ kind: 'my_signature', id: '' })]: ownerImage } : {},
      lock: (name) => name === uploadFieldName({ kind: 'my_signature', id: '' }) && ownerSigns,
    });
    pdf = await appendPdf(stamped, await trailingPdf(deps, row, attachRows.map((a) => ({ title: a.title })), attachFiles, null));
  } else {
    const rendered = renderContract({
      title: row.title,
      kind: row.kind,
      language: row.language,
      bodyEn: version.body_en,
      bodyHe: version.body_he,
      included: included ? { bodyEn: included.body_en, bodyHe: included.body_he } : null,
      workOrderFirst: true,
      fields,
      values,
      identity: await identityFor(env, businessId, row.brand_id ?? null),
      mode: 'pdf',
      design,
      attachments: attachRows.map((a) => ({ title: a.title })),
    });
    const images: Record<string, Uint8Array> = {};
    if (ownerImage) for (const f of fields) if (f.kind === 'signature' && f.party === 'owner') images[f.key] = ownerImage;
    // Values the owner filled lock now. Signer fields stay open in the sent copy. The owner's
    // signature field locks once the owner signed.
    pdf = await renderPdfWithFields(deps, rendered.html, rendered.boxes, (b) => b.group === 'owner' || (b.group === 'owner_signature' && ownerSigns), images, attachFiles);
  }
  const stored = await storeWriteOnce(env, businessId, pdf);

  const sentAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + row.link_days * DAY_MS).toISOString();
  const url = await signingUrl(env, deps.baseUrl, { id: row.id, expires_at: expiresAt });
  const ev = fromAudit(actor);
  const statements: D1PreparedStatement[] = [
    stmt(
      db,
      `UPDATE contracts SET status = 'sent', work_order_first = 1, design_json = ?, field_values_json = ?, sent_at = ?, expires_at = ?, sent_pdf_r2_key = ?, sent_pdf_sha256 = ?,
         owner_signed_at = ?, owner_signed_by = ?, updated_at = ? WHERE id = ? AND status = 'draft'`,
      design ? JSON.stringify({ id: design.id, hash: design.hash, spec: design.spec }) : null,
      JSON.stringify(values),
      sentAt,
      expiresAt,
      stored.key,
      stored.sha256,
      ownerSigns ? sentAt : null,
      ownerSigns ? actor.userId : null,
      sentAt,
      row.id,
    ),
  ];
  if (ownerSigns) statements.push(eventStatement(db, row, 'owner_signed', ev, { name: actor.name || actor.email }, sentAt));
  statements.push(
    eventStatement(
      db,
      row,
      'sent',
      ev,
      {
        channel: opts.channel,
        to: opts.channel === 'email' ? row.signer_email : null,
        sha256: stored.sha256,
        expiresAt,
        ...(attachRows.length ? { attachments: attachRows.map((a) => ({ title: a.title, sha256: a.sha256 })) } : {}),
        ...(row.source === 'upload' ? { upload: { sha256: row.upload_sha256, pages: row.upload_page_count } } : {}),
      },
      sentAt,
    ),
    auditStatement(db, actor, 'contract.send', 'contract', row.id, { channel: opts.channel, sha256: stored.sha256, ownerSigned: ownerSigns, templateVersion: row.template_version, attachments: attachRows.length, ...(included ? { includedTemplateId: included.template_id, includedVersion: included.version } : {}) }),
  );
  await transaction(db, statements);

  const sender = await senderLabel(db, businessId, row.brand_id ?? null);
  let emailed = false;
  if (opts.channel === 'email' && deps.mailer) {
    const mail = inviteEmail(sender, row.title, url, expiresAt, false, await contractText(db, businessId, row.brand_id ?? null));
    await deps.mailer.send({ to: row.signer_email, fromName: sender, ...(await brandMail(db, businessId, row.brand_id ?? null)), ...mail });
    emailed = true;
  }
  return {
    url,
    whatsappUrl: whatsappUrl(row.signer_phone, `${sender} sent you ${row.title} to sign: ${url}`),
    expiresAt,
    emailed,
    sha256: stored.sha256,
  };
}

/** Re-sends the same link. Logged every time. */
export async function remindContract(deps: ContractDeps, actor: AuditActor, id: number, opts: { channel: 'email' | 'link' }): Promise<SendResult> {
  const { env } = deps;
  const businessId = actorBiz(actor);
  const row = await getContract(env.DB, businessId, id);
  if (row.status !== 'sent' && row.status !== 'viewed') throw new ConflictError('contract_not_open', 'Only a sent contract that is not signed gets a reminder.');
  const now = nowOf(deps);
  if (!row.expires_at || Date.parse(row.expires_at) <= now.getTime()) throw new ConflictError('contract_expired', 'The link expired. Void this contract and send a new one.');
  if (opts.channel === 'email' && !deps.mailer) throw new ValidationError('Email is not set up. Copy the link or share it on WhatsApp.');
  const url = await signingUrl(env, deps.baseUrl, row);
  await transaction(env.DB, [
    eventStatement(env.DB, row, 'reminded', fromAudit(actor), { channel: opts.channel, to: opts.channel === 'email' ? row.signer_email : null }),
    auditStatement(env.DB, actor, 'contract.remind', 'contract', row.id, { channel: opts.channel }),
  ]);
  const sender = await senderLabel(env.DB, businessId, row.brand_id ?? null);
  let emailed = false;
  if (opts.channel === 'email' && deps.mailer && row.signer_email) {
    await deps.mailer.send({
      to: row.signer_email,
      fromName: sender,
      ...(await brandMail(env.DB, businessId, row.brand_id ?? null)),
      ...inviteEmail(sender, row.title, url, row.expires_at, true, await contractText(env.DB, businessId, row.brand_id ?? null)),
    });
    emailed = true;
  }
  return { url, whatsappUrl: whatsappUrl(row.signer_phone, `${sender} sent you ${row.title} to sign: ${url}`), expiresAt: row.expires_at, emailed, sha256: row.sent_pdf_sha256 ?? '' };
}

/**
 * Void keeps the row and its history. Only an unsigned contract can be voided, or a contract filed
 * from outside the Ledger (R28), which stays on record with its PDF.
 */
export async function voidContract(db: D1Database, actor: AuditActor, id: number, reason: string | null): Promise<void> {
  const row = await getContract(db, actorBiz(actor), id);
  if (row.status === 'signed' && row.origin !== 'external') throw new ConflictError('contract_fixed', 'A signed contract is never voided.');
  if (row.status === 'void') return;
  const at = nowIso();
  await transaction(db, [
    stmt(db, "UPDATE contracts SET status = 'void', void_at = ?, updated_at = ? WHERE id = ?", at, at, id),
    eventStatement(db, row, 'voided', fromAudit(actor), { reason }, at),
    auditStatement(db, actor, 'contract.void', 'contract', id, { reason }),
  ]);
}

/** Opens a stored PDF for a signed-in person. Every opening is audited. */
export async function openContractPdf(env: Env, actor: AuditActor, id: number, which: 'sent' | 'signed', disposition: 'inline' | 'attachment') {
  const row = await getVisibleContract(env.DB, actorBiz(actor), id, (actor.role ?? 'owner') as Role);
  const key = which === 'signed' ? row.signed_pdf_r2_key : row.sent_pdf_r2_key;
  if (!key) throw new NotFoundError(which === 'signed' ? 'Signed PDF' : 'Sent PDF', id);
  const object = await env.FILES.get(key);
  if (!object) throw new NotFoundError('Contract file', id);
  await transaction(env.DB, [auditStatement(env.DB, actor, disposition === 'inline' ? 'contract.view' : 'contract.download', 'contract', id, { which })]);
  return { row, object };
}

// ---------------------------------------------------------------------------
// The public signing link
// ---------------------------------------------------------------------------

export type LinkState = { state: 'open'; row: ContractRow } | { state: 'signed'; row: ContractRow } | { state: 'closed'; row: ContractRow | null; message: string };

/** Signature, kind, row, status and expiry all have to agree. A forged or edited token opens nothing. */
export async function contractFromToken(deps: Pick<ContractDeps, 'env' | 'now'>, token: string): Promise<LinkState> {
  let payload;
  try {
    payload = await verifySendToken(deps.env, token);
  } catch (err) {
    if (err instanceof UnauthorizedError) return { state: 'closed', row: null, message: err.message };
    throw err;
  }
  if (payload.kind !== 'contract') return { state: 'closed', row: null, message: 'This link is not valid.' };
  const row = await first<ContractRow>(deps.env.DB, 'SELECT * FROM contracts WHERE id = ?', payload.contractId);
  if (!row || !row.expires_at || Math.floor(Date.parse(row.expires_at) / 1000) !== payload.exp) return { state: 'closed', row: null, message: 'This link is not valid.' };
  if (row.status === 'signed') return { state: 'signed', row };
  if (row.status === 'void') return { state: 'closed', row, message: 'The sender withdrew this document.' };
  if (row.status === 'declined') return { state: 'closed', row, message: 'This document was declined.' };
  if (row.status === 'expired' || Date.parse(row.expires_at) <= nowOf(deps).getTime()) return { state: 'closed', row, message: 'This link has expired.' };
  if (row.status !== 'sent' && row.status !== 'viewed') return { state: 'closed', row, message: 'This link is not valid.' };
  return { state: 'open', row };
}

export interface PublicRequest {
  ip: string | null;
  userAgent: string | null;
}

const signerActor = (row: ContractRow, req: PublicRequest): EventActor => ({ email: row.signer_email, role: 'signer', ip: req.ip, userAgent: req.userAgent });

/** Opening the page logs `viewed` with IP and user agent. The first opening moves sent to viewed. */
export async function markViewed(db: D1Database, row: ContractRow, req: PublicRequest): Promise<void> {
  const at = nowIso();
  const statements = [eventStatement(db, row, 'viewed', signerActor(row, req), undefined, at)];
  if (row.status === 'sent') statements.unshift(stmt(db, "UPDATE contracts SET status = 'viewed', viewed_at = ? WHERE id = ? AND status = 'sent'", at, row.id));
  await transaction(db, statements);
}

async function codeHash(env: Pick<Env, 'SEND_LINK_KEY'>, contractId: number, code: string): Promise<string> {
  return sha256Hex(`${env.SEND_LINK_KEY ?? ''}:${contractId}:${code}`);
}

function sixDigits(): string {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(n[0]! % 1_000_000).padStart(6, '0');
}

/** Emails a new 6-digit code. Earlier codes stop working. */
/** R80: at most this many codes per contract and signer in 24 hours. */
export const CODE_MAX_PER_DAY = 5;

export async function requestCode(deps: ContractDeps, row: ContractRow, req: PublicRequest, opts: { code?: string } = {}): Promise<{ sentTo: string; demoCode?: string }> {
  if (!deps.mailer && !deps.demoCodes) throw new ConflictError('code_not_needed', 'No code is needed for this link.');
  if (!row.signer_email) throw new ValidationError('This contract has no signer email.');
  const db = deps.env.DB;
  const now = nowOf(deps);
  const nowText = now.toISOString();
  const cooldownFrom = new Date(now.getTime() - CODE_COOLDOWN_MS).toISOString();
  const dayFrom = new Date(now.getTime() - DAY_MS).toISOString();
  // Earlier codes stay valid until they expire: emails arrive late or out of order, so whichever
  // one reaches the inbox works. A locked code (too many tries) never comes back.
  // R80: one statement checks the cooldown (after a lock too) and the daily cap, then inserts. Two
  // requests at once cannot both pass, so the signer gets at most one email per cooldown.
  const code = opts.code ?? sixDigits();
  const minutes = Math.round(CODE_TTL_MS / 60000);
  const inserted = await db
    .prepare(
      `INSERT INTO contract_codes (contract_id, code_hash, sent_to, expires_at, created_at)
       SELECT ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM contract_codes WHERE contract_id = ? AND created_at > ?)
          AND (SELECT COUNT(*) FROM contract_codes WHERE contract_id = ? AND sent_to = ? AND created_at > ?) < ?
       RETURNING id`,
    )
    .bind(
      row.id,
      await codeHash(deps.env, row.id, code),
      row.signer_email,
      new Date(now.getTime() + CODE_TTL_MS).toISOString(),
      nowText,
      row.id,
      cooldownFrom,
      row.id,
      row.signer_email,
      dayFrom,
      CODE_MAX_PER_DAY,
    )
    .first<{ id: number }>();
  if (!inserted) {
    const today = await first<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM contract_codes WHERE contract_id = ? AND sent_to = ? AND created_at > ?', row.id, row.signer_email, dayFrom);
    if ((today?.n ?? 0) >= CODE_MAX_PER_DAY) throw new ValidationError('Too many codes today. Try again tomorrow, or ask the sender for a new link.');
    throw new ValidationError('A code is on its way. Check your inbox and spam, and ask again in a minute.');
  }
  await transaction(db, [eventStatement(db, row, 'code_sent', signerActor(row, req), { to: row.signer_email })]);
  if (deps.demoCodes) return { sentTo: row.signer_email, demoCode: code };
  const sender = await senderLabel(db, row.business_id, row.brand_id ?? null);
  await deps.mailer!.send({
    to: row.signer_email,
    fromName: sender,
    ...(await brandMail(db, row.business_id, row.brand_id ?? null)),
    subject: `Your code to sign ${row.title}`,
    html: `<!doctype html><html><body style="font-family:sans-serif;line-height:1.5"><p>Your code to sign ${escapeHtml(row.title)} from ${escapeHtml(sender)}:</p><p style="font-size:24px;font-weight:700;letter-spacing:4px">${code}</p><p>It works for ${minutes} minutes.</p></body></html>`,
    text: `Your code to sign ${row.title} from ${sender}: ${code}\nIt works for ${minutes} minutes.\n`,
  });
  return { sentTo: row.signer_email };
}

/**
 * Checks a typed code: any unexpired code works, 5 wrong tries lock them all, then a new code.
 * R80: the try is counted before the compare, in one statement on the newest code. Parallel
 * guesses each take one of the 5 counts, and a guess that gets no count is never compared.
 */
async function checkCode(deps: ContractDeps, row: ContractRow, code: string, req: PublicRequest): Promise<void> {
  const db = deps.env.DB;
  const latest = await first<CodeRow>(db, 'SELECT * FROM contract_codes WHERE contract_id = ? ORDER BY id DESC LIMIT 1', row.id);
  if (!latest) throw new ValidationError('Ask for a code first.');
  const nowIsoText = nowOf(deps).toISOString();
  const counted = await db
    .prepare('UPDATE contract_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ? AND superseded = 0 AND expires_at > ? RETURNING attempts')
    .bind(latest.id, CODE_MAX_TRIES, nowIsoText)
    .first<{ attempts: number }>();
  if (!counted) {
    if (latest.attempts >= CODE_MAX_TRIES || latest.superseded) throw new ValidationError('Too many tries. Ask for a new code.');
    throw new ValidationError('The code expired. Ask for a new one.');
  }
  const live = await all<CodeRow>(
    db,
    'SELECT * FROM contract_codes WHERE contract_id = ? AND superseded = 0 AND expires_at > ? ORDER BY id DESC',
    row.id,
    nowIsoText,
  );
  const hash = await codeHash(deps.env, row.id, code.replace(/\s+/g, ''));
  const match = live.find((c) => c.code_hash === hash);
  if (!match) {
    const lock = counted.attempts >= CODE_MAX_TRIES;
    await transaction(db, [
      ...(lock ? [stmt(db, 'UPDATE contract_codes SET superseded = 1 WHERE contract_id = ? AND id <> ? AND superseded = 0', row.id, latest.id)] : []),
      eventStatement(db, row, 'code_failed', signerActor(row, req), { attempt: counted.attempts }),
    ]);
    const left = CODE_MAX_TRIES - counted.attempts;
    throw new ValidationError(left > 0 ? `The code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many tries. Ask for a new code.');
  }
  await transaction(db, [
    stmt(db, 'UPDATE contract_codes SET confirmed_at = ? WHERE id = ?', nowIso(), match.id),
    eventStatement(db, row, 'code_confirmed', signerActor(row, req), { to: match.sent_to }),
  ]);
}

function decodePngDataUri(dataUri: string): Uint8Array {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUri);
  if (!m) throw new ValidationError('Draw or type your signature.');
  const binary = atob(m[1]!);
  if (binary.length > MAX_SIGNATURE_BYTES) throw new ValidationError('The signature image is too large.');
  if (binary.length < 100) throw new ValidationError('Draw or type your signature.');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (!(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)) throw new ValidationError('The signature image is not a PNG.');
  return bytes;
}

export interface SignInput {
  values: Record<string, string>;
  code?: string | null;
  /** The one signature, for mode 'all'. */
  signaturePng?: string | null;
  consent: boolean;
  /** R65: 'all' puts one signature in every place. 'each' signs every place on its own. */
  signatureMode?: SignatureMode;
  /** R65, mode 'each': one image per place, in the order signaturePlaces gives. */
  placeSignatures?: string[] | null;
}

/** R65: one place the client signs in the sent package. */
export interface SignPlace {
  key: string;
  /** Its order among the widgets of that signature field. */
  index: number;
  part: 'main' | 'included';
  /** The template name of its part: the work order or the terms. */
  partName: string;
  /** R67: the Hebrew name, when it differs. */
  partNameHe?: string;
  /** Page number, from 1. */
  page: number;
}

/**
 * R65: every place the client signs, in page order: its signature field, the part it prints in and
 * its page. The parts come from the render, the pages from the sent PDF the client signs.
 */
export async function signaturePlaces(env: Env, row: ContractRow): Promise<SignPlace[]> {
  // R67: on an uploaded PDF, every signature and initials field, in reading order.
  if (row.source === 'upload') {
    return uploadPlaces(layoutOf(row).fields).map((p) => ({
      key: p.key,
      index: p.index,
      part: 'main' as const,
      partName: p.kind === 'client_initials' ? 'Initials' : 'Signature',
      partNameHe: p.kind === 'client_initials' ? 'ראשי תיבות' : 'חתימה',
      page: p.page,
    }));
  }
  const { version, included, fields } = await rowParts(env.DB, row);
  const rendered = renderContract({
    title: row.title,
    kind: row.kind,
    language: row.language,
    bodyEn: version.body_en,
    bodyHe: version.body_he,
    included: included ? { bodyEn: included.body_en, bodyHe: included.body_he } : null,
    workOrderFirst: row.work_order_first === 1,
    fields,
    values: JSON.parse(row.field_values_json) as FieldValues,
    identity: { nameEn: '', nameHe: '' },
    mode: 'pdf',
  });
  const clientKeys = [...new Set(rendered.signaturePlaces.map((p) => p.key))];
  const object = row.sent_pdf_r2_key ? await env.FILES.get(row.sent_pdf_r2_key) : null;
  const widgets = object ? await signatureWidgetPages(new Uint8Array(await object.arrayBuffer()), clientKeys) : [];
  const seen = new Map<string, number>();
  const places = rendered.signaturePlaces.map((p, order) => {
    const index = seen.get(p.key) ?? 0;
    seen.set(p.key, index + 1);
    const page = widgets.filter((w) => w.name === p.key)[index]?.page ?? -1;
    return { key: p.key, index, part: p.part, partName: p.part === 'included' ? (included?.name ?? '') : version.name, page: page + 1, order };
  });
  return places.sort((a, b) => a.page - b.page || a.order - b.order).map(({ order: _order, ...p }) => p);
}

/** "Work Order, page 2" or "הזמנת עבודה, עמוד 2". */
export function placeLabel(p: SignPlace, lang: 'en' | 'he'): string {
  return lang === 'he' ? `${p.partNameHe ?? p.partName}, עמוד ${p.page}` : `${p.partName}, page ${p.page}`;
}

/**
 * The signature. Renders the final PDF from the sent version plus what the signer typed, puts the
 * signature images in their fields, locks every field, appends the evidence page, then applies the
 * Ledger's certificate signature as a certifying signature. Stored write-once. The sent PDF stays.
 */
export async function signContract(deps: ContractDeps, row: ContractRow, req: PublicRequest, input: SignInput): Promise<{ sha256: string }> {
  const { env } = deps;
  const db = env.DB;
  if (!input.consent) throw new ValidationError('Tick the box to agree to sign electronically.');
  const { version, included, fields } = await rowParts(db, row);
  const signerValues: Record<string, string> = {};
  for (const f of fields.filter((x) => x.kind === 'signer_input')) {
    const v = (input.values[f.key] ?? '').toString().trim().slice(0, 500);
    if (f.inputType === 'date' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ValidationError(`Use a date like 2026-11-01 for ${f.labelEn || f.key}.`);
    if (f.required && !v) throw new ValidationError(`Fill in ${f.labelEn || f.key}.`);
    signerValues[f.key] = v;
  }
  // R65: one signature in every place, or every place on its own. One place has no choice.
  const places = await signaturePlaces(env, row);
  const mode: SignatureMode = places.length > 1 && input.signatureMode === 'each' ? 'each' : 'all';
  let placeImages: Uint8Array[];
  if (mode === 'each') {
    const list = input.placeSignatures ?? [];
    if (list.length !== places.length) throw new ValidationError(`Sign all ${places.length} signature places.`);
    placeImages = list.map((png) => decodePngDataUri(png));
  } else {
    const one = decodePngDataUri(input.signaturePng ?? '');
    placeImages = places.length > 0 ? places.map(() => one) : [one];
  }
  const signature = placeImages[0]!;
  const placeHashes = await Promise.all(placeImages.map((b) => sha256Hex(b)));

  const identityMethod: 'email_code' | 'link_only' = deps.mailer || deps.demoCodes ? 'email_code' : 'link_only';
  if (deps.mailer || deps.demoCodes) {
    if (!input.code) throw new ValidationError('Type the code we emailed you.');
    await checkCode(deps, row, input.code, req);
  }

  const now = nowOf(deps);
  const signedAt = now.toISOString();
  // Every signing date is the date in Israel, so a contract signed after midnight Israel time gets that day.
  const today = todayIsrael(now);
  const values = { ...(JSON.parse(row.field_values_json) as FieldValues), ...signerValues };
  for (const f of fields) if (f.kind === 'signed_date' && f.party === 'client') values[f.key] = today;

  const signerName = signerValues[fields.find((f) => f.kind === 'signer_input' && f.inputType === 'name')?.key ?? ''] || row.signer_name || '';
  const signerRole = signerValues[fields.find((f) => f.kind === 'signer_input' && f.inputType === 'role')?.key ?? ''] || '';
  const signedContentSha256 = await sha256Hex(
    JSON.stringify({
      sentPdfSha256: row.sent_pdf_sha256,
      signerValues,
      signatureSha256: placeHashes[0],
      ...(places.length > 1 ? { signatureMode: mode, signatureSha256s: placeHashes } : {}),
      signedAt,
    }),
  );
  const template = await getTemplate(db, row.business_id, row.template_id);
  const includedTemplate = included ? await getTemplate(db, row.business_id, included.template_id) : null;
  // R25b: the signing names both templates, in the event and on the evidence page.
  const templates = includedTemplate && included ? `${template.name} v${row.template_version} and ${includedTemplate.name} v${included.version}` : null;
  const events = await contractEvents(db, row.id);
  // R65: the attachments as sent. The triggers kept them since, and the bytes must still match.
  const attachRows = await attachmentRows(db, row.business_id, row.id);
  const attachFiles = await attachmentBytes(env, attachRows);
  const evidenceEvents: EvidenceEvent[] = [
    ...events.map((e) => ({ at: e.at, label: e.label, actor: e.actor, ip: e.ip, userAgent: e.userAgent })),
    {
      at: signedAt,
      label: `Signed by ${[signerName, signerRole].filter(Boolean).join(', ')}${templates ? ` · ${templates}` : ''}`,
      actor: row.signer_email,
      ip: req.ip,
      userAgent: req.userAgent,
    },
  ];
  const evidence: EvidenceView = {
    contractId: row.id,
    title: row.title,
    templateName: template.name,
    templateVersion: row.template_version,
    includedTemplate: includedTemplate && included ? { name: includedTemplate.name, version: included.version } : null,
    sentSha256: row.sent_pdf_sha256 ?? '',
    signedContentSha256,
    identity: identityMethod,
    signerEmail: row.signer_email,
    events: evidenceEvents,
    demo: deps.demoCodes ?? false,
    attachments: attachRows.map((a) => ({ title: a.title, sha256: a.sha256 })),
    upload: row.source === 'upload' ? { fileName: row.upload_file_name ?? '', pages: row.upload_page_count ?? 0, sha256: row.upload_sha256 ?? '' } : null,
    signing: { mode, places: places.length > 0 ? places.map((p, i) => ({ label: placeLabel(p, 'en'), sha256: placeHashes[i]! })) : [{ label: '', sha256: placeHashes[0]! }] },
  };
  const images: Record<string, Uint8Array> = {};
  const owner = row.owner_signed_at ? await ownerSignatureImage(env, row.business_id, row.brand_id ?? null) : null;
  for (const f of fields) {
    if (f.kind !== 'signature') continue;
    if (f.party === 'client') images[f.key] = signature;
    else if (owner) images[f.key] = owner.bytes;
  }
  // R65: each place gets its own image, by field and the place's order among that field's widgets.
  const perPlace: Record<string, Uint8Array[]> = {};
  places.forEach((p, i) => {
    (perPlace[p.key] ??= [])[p.index] = placeImages[i]!;
  });
  let pdf: Uint8Array;
  if (row.source === 'upload') {
    // R67: the uploaded pages as they are, with every value and signature stamped in its field,
    // then the appendices and the evidence page.
    const text: Record<string, string> = {};
    for (const f of fields) if (f.kind !== 'signature') text[f.key] = typeof values[f.key] === 'string' ? (values[f.key] as string) : '';
    const stamped = await stampUpload(deps.engine, await uploadBytes(env, row), layoutOf(row).fields, { values: text, signatureImages: images, placeImages: perPlace, lock: () => true });
    pdf = await appendPdf(stamped, await trailingPdf(deps, row, attachRows.map((a) => ({ title: a.title })), attachFiles, evidence));
  } else {
    const rendered = renderContract({
      title: row.title,
      kind: row.kind,
      language: row.language,
      bodyEn: version.body_en,
      bodyHe: version.body_he,
      included: included ? { bodyEn: included.body_en, bodyHe: included.body_he } : null,
      workOrderFirst: row.work_order_first === 1,
      fields,
      values,
      identity: await identityFor(env, row.business_id, row.brand_id ?? null),
      mode: 'pdf',
      design: await contractDesignOf(env, row),
      evidence,
      attachments: attachRows.map((a) => ({ title: a.title })),
    });
    pdf = await renderPdfWithFields(deps, rendered.html, rendered.boxes, () => true, images, attachFiles, perPlace);
  }
  const signing = await resolveSigningIdentity(db, env, row.business_id);
  if (signing) {
    pdf = await signPdf(pdf, {
      ...signing,
      certify: true,
      signedAt: now,
      fieldName: 'ledger_certification',
      signerName: (await senderLabel(db, row.business_id, row.brand_id ?? null)).slice(0, 100),
      reason: 'Signed electronically through the Ledger. Evidence page attached.',
    });
  }
  const stored = await storeWriteOnce(env, row.business_id, pdf);
  const actor = signerActor(row, req);
  await transaction(db, [
    stmt(
      db,
      `UPDATE contracts SET status = 'signed', signed_at = ?, signer_values_json = ?, signer_name = ?, signed_pdf_r2_key = ?, signed_pdf_sha256 = ?,
         signed_content_sha256 = ?, identity_method = ?, updated_at = ? WHERE id = ? AND status IN ('sent', 'viewed')`,
      signedAt,
      JSON.stringify(signerValues),
      signerName || row.signer_name,
      stored.key,
      stored.sha256,
      signedContentSha256,
      identityMethod,
      signedAt,
      row.id,
    ),
    eventStatement(
      db,
      row,
      'signed',
      actor,
      {
        name: signerName,
        role: signerRole,
        sha256: stored.sha256,
        certified: Boolean(signing),
        signedContentSha256,
        ...(templates ? { templates } : {}),
        // R65: how the client signed, and the hash of each signature image.
        signatureMode: mode,
        signaturePlaces: places.length,
        signatureSha256s: mode === 'each' ? placeHashes : placeHashes.slice(0, 1),
      },
      signedAt,
    ),
    auditStatement(db, { ...systemActorFor(row.business_id), email: row.signer_email, role: 'signer', ip: req.ip, userAgent: req.userAgent }, 'contract.sign', 'contract', row.id, {
      sha256: stored.sha256,
      identityMethod,
    }),
  ]);
  const check = await first<{ status: string }>(db, 'SELECT status FROM contracts WHERE id = ?', row.id);
  if (check?.status !== 'signed') throw new ConflictError('contract_not_open', 'This contract can no longer be signed.');

  const sender = await senderLabel(db, row.business_id, row.brand_id ?? null);
  if (deps.mailer) {
    const ownerEmails = (
      await all<{ email: string }>(db, "SELECT u.email FROM user_businesses ub JOIN users u ON u.id = ub.user_id WHERE ub.business_id = ? AND ub.role = 'owner' AND u.active = 1", row.business_id)
    ).map((r) => r.email);
    const attachment = { filename: `${row.title.replace(/[^\w.-]+/g, '-')}-signed.pdf`, content: pdf, contentType: 'application/pdf' };
    const recipients = [row.signer_email, ...ownerEmails].filter((e): e is string => Boolean(e));
    for (const to of [...new Set(recipients)]) {
      await deps.mailer.send({
        to,
        fromName: sender,
        ...(await brandMail(db, row.business_id, row.brand_id ?? null)),
        subject: `Signed: ${row.title}`,
        html: `<!doctype html><html><body style="font-family:sans-serif;line-height:1.5"><p>${escapeHtml(row.title)} is signed. The signed PDF is attached.</p></body></html>`,
        text: `${row.title} is signed. The signed PDF is attached.\n`,
        attachments: [attachment],
      });
    }
    await transaction(db, [eventStatement(db, row, 'signed_copy_emailed', { email: 'system', role: 'system', ip: null, userAgent: null }, { to: recipients })]);
  }
  await deps.notifier.send(`:white_check_mark: ${signerName || row.signer_email} signed ${row.title} for ${sender}.`);
  return { sha256: stored.sha256 };
}

export async function declineContract(deps: ContractDeps, row: ContractRow, req: PublicRequest, reason: string | null): Promise<void> {
  const db = deps.env.DB;
  const at = nowOf(deps).toISOString();
  const clean = reason?.trim().slice(0, 1000) || null;
  await transaction(db, [
    stmt(db, "UPDATE contracts SET status = 'declined', declined_at = ?, decline_reason = ?, updated_at = ? WHERE id = ? AND status IN ('sent', 'viewed')", at, clean, at, row.id),
    eventStatement(db, row, 'declined', signerActor(row, req), { reason: clean }, at),
  ]);
  const sender = await senderLabel(db, row.business_id, row.brand_id ?? null);
  await deps.notifier.send(`:x: ${row.signer_name ?? row.signer_email} declined ${row.title} for ${sender}.${clean ? ` Reason: ${clean}` : ''}`);
}

/** The PDF the signing page shows: the signed copy once signed, else the sent copy. */
/**
 * The document as a web page for the signing page, so it reads on any phone without a PDF viewer.
 * Same template version and frozen values as the sent PDF. The client's signature box is a Sign
 * button that scrolls the signing page to the signature step. The PDF stays the signed record.
 */
export async function viewHtml(env: Env, row: ContractRow, signUrl: string, lang: 'en' | 'he', attachmentUrl: (n: number) => string = () => ''): Promise<string> {
  const { version, included, fields } = await rowParts(env.DB, row);
  // R65: each appendix shows in the page, with a link that opens its PDF on any phone.
  const attachments = (await attachmentRows(env.DB, row.business_id, row.id)).map((a, i) => ({ title: a.title, viewUrl: attachmentUrl(i + 1) || null }));
  const values = JSON.parse(row.field_values_json) as FieldValues;
  let html = renderContract({
    title: row.title,
    kind: row.kind,
    language: row.language,
    bodyEn: version.body_en,
    bodyHe: version.body_he,
    included: included ? { bodyEn: included.body_en, bodyHe: included.body_he } : null,
    workOrderFirst: row.work_order_first === 1,
    fields,
    values,
    identity: await identityFor(env, row.business_id, row.brand_id ?? null),
    mode: 'pdf',
    design: await contractDesignOf(env, row),
    attachments,
  }).html;
  html = html.replace(new RegExp(` href="${APPENDIX_LINK_PREFIX.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\d+"`, 'g'), '');
  const prefix = FIELD_LINK_PREFIX.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const owner = row.owner_sign === 1 ? await ownerSignatureImage(env, row.business_id, row.brand_id ?? null) : null;
  const label = lang === 'he' ? 'לחתימה' : 'Sign';
  const jump = `try{parent.document.getElementById('signature').scrollIntoView({behavior:'smooth',block:'center'});return false}catch(e){return true}`;
  for (const f of fields) {
    if (f.kind !== 'signature') continue;
    const open = new RegExp(`<a class="f f-sig" dir="auto" href="${prefix}${encodeURIComponent(f.key)}">\\s*</a>`, 'g');
    if (f.party === 'owner' && owner) html = html.replace(open, `<a class="f f-sig"><img src="${owner.dataUri}" alt=""></a>`);
    if (f.party === 'client') html = html.replace(open, `<a class="f f-sig sign-btn" href="${escapeHtml(signUrl)}" target="_top" onclick="${jump}">${label}</a>`);
  }
  html = html.replace(new RegExp(` href="${prefix}[^"]*"`, 'g'), '');
  const extra = `<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><style>
body { max-width: 820px; margin: 0 auto; padding: 16px; }
@media (max-width: 700px) { body { font-size: 14px; padding: 12px; } a.f-sig { width: 100%; max-width: 260px; height: 64px; } }
a.sign-btn { display: inline-grid; place-items: center; background: #1f5fd1; border-color: #1f5fd1; color: #fff; font-weight: 700; font-size: 16px; text-decoration: none; cursor: pointer; }
</style>`;
  return html.replace('</head>', `${extra}</head>`);
}

export async function publicPdf(env: Env, row: ContractRow): Promise<R2ObjectBody> {
  const key = row.status === 'signed' ? row.signed_pdf_r2_key : row.sent_pdf_r2_key;
  const object = key ? await env.FILES.get(key) : null;
  if (!object) throw new NotFoundError('Contract file', row.id);
  return object;
}

// ---------------------------------------------------------------------------
// Work order to pro forma
// ---------------------------------------------------------------------------

/**
 * Opens a draft pro forma (type 300) for the client of a signed work order. Lines come from the
 * fields the template marks maps_to: one line per ticked service with its fee, or one line per
 * money field. Nothing is finalized: the owner checks the draft in the normal editor.
 */
export async function createProformaFromContract(docCtx: DocumentsCtx, actor: AuditActor, id: number): Promise<number> {
  const db = docCtx.db;
  const businessId = actorBiz(actor);
  const row = await getContract(db, businessId, id);
  if (row.kind !== 'work_order') throw new ValidationError('A pro forma comes from a work order.');
  if (row.origin === 'external') throw new ValidationError('A contract signed elsewhere has no fields to fill a pro forma. Make the pro forma in the editor.');
  if (row.status !== 'signed') throw new ValidationError('Wait until the work order is signed.');
  if (row.linked_document_id) return row.linked_document_id;
  const version = await templateVersion(db, businessId, row.template_id, row.template_version);
  const fields = JSON.parse(version.fields_json) as FieldDef[];
  const values = JSON.parse(row.field_values_json) as FieldValues;

  const lines: { description: string; descriptionHe?: string | null; unitPriceMinor: number }[] = [];
  let currency: string | null = null;
  const description = fields.find((f) => f.mapsTo === 'description');
  const descriptionText = description ? valueText(description, values[description.key], 'en') : '';
  for (const field of fields.filter((f) => f.mapsTo === 'amount')) {
    const v = values[field.key];
    if (isScope(v)) {
      for (const s of scopeFees([field], values)) {
        if (!s.fee) continue;
        if (currency && currency !== s.fee.currency) throw new ValidationError('The services use different currencies. Create the pro forma by hand.');
        currency = s.fee.currency;
        lines.push({ description: s.name, descriptionHe: s.nameHe || null, unitPriceMinor: s.fee.amountMinor });
      }
    } else if (isMoney(v)) {
      if (currency && currency !== v.currency) throw new ValidationError('The amounts use different currencies. Create the pro forma by hand.');
      currency = v.currency;
      lines.push({ description: descriptionText.split('\n')[0]?.slice(0, 2000) || row.title, unitPriceMinor: v.amountMinor });
    }
  }
  const currencyField = fields.find((f) => f.mapsTo === 'currency');
  const currencyValue = currencyField ? values[currencyField.key] : null;
  if (!currency && typeof currencyValue === 'string' && isCurrency(currencyValue)) currency = currencyValue;
  const start = fields.find((f) => f.mapsTo === 'start_date');
  const startText = start ? valueText(start, values[start.key], 'en') : '';
  // The work order number, when the template has one: the work_order_number key, or a text field labelled as a number.
  const numberField =
    fields.find((f) => f.key === 'work_order_number') ??
    fields.find((f) => f.kind === 'owner_input' && f.inputType === 'text' && /\b(number|no\.?)$/i.test(f.labelEn ?? ''));
  const numberValue = numberField ? values[numberField.key] : null;
  const numberText = typeof numberValue === 'string' ? numberValue.trim() : '';
  // The default title is "<template name>, <client>". Drop a leading template name so the note does not say "Work order" twice.
  const lead = `${version.name}, `;
  const titleText = row.title.startsWith(lead) ? row.title.slice(lead.length) : row.title;
  const notes = [numberText ? `Work order ${numberText}, ${titleText}.` : `Work order: ${titleText}.`, startText ? `Start date: ${startText}.` : '', descriptionText && lines.every((l) => l.description !== descriptionText) ? descriptionText : '']
    .filter(Boolean)
    .join('\n');

  const documentId = await createDocumentDraft(docCtx, {
    type: '300',
    clientId: row.client_id,
    currency: (currency ?? HOME_CURRENCY) as DraftInput['currency'],
    notes: notes.slice(0, 5000),
    // R53: the pro forma prints under the work order's brand.
    brandId: row.brand_id ?? null,
    lines: lines.map((l) => ({ description: l.description, descriptionHe: l.descriptionHe ?? null, quantityMilli: 1000, unitPriceMinor: l.unitPriceMinor, discountMinor: 0 })),
    paymentMethodIds: [],
    payments: [],
    showIls: false,
    latestRate: false,
    carryRate: false,
  });
  await transaction(db, [
    stmt(db, 'UPDATE contracts SET linked_document_id = ? WHERE id = ? AND linked_document_id IS NULL', documentId, row.id),
    eventStatement(db, row, 'proforma_created', fromAudit(actor), { documentId }),
    auditStatement(db, actor, 'contract.proforma', 'contract', row.id, { documentId }),
  ]);
  return documentId;
}

// ---------------------------------------------------------------------------
// Dashboard and the 07:00 cron
// ---------------------------------------------------------------------------

export interface ContractAlert {
  id: number;
  clientId: number;
  title: string;
  sentAt: string;
  expiresAt: string;
  daysSinceSent: number;
  daysLeft: number;
}

export interface ContractLines {
  unsigned: ContractAlert[];
  expiring: ContractAlert[];
}

/** Sent and not signed after 7 days, and links that end within 2 days. */
export async function contractLines(db: D1Database, businessId: number, now: Date = new Date()): Promise<ContractLines> {
  const rows = await all<ContractRow>(
    db,
    "SELECT * FROM contracts WHERE business_id = ? AND status IN ('sent', 'viewed') AND expires_at > ? ORDER BY expires_at",
    businessId,
    now.toISOString(),
  );
  const view = (r: ContractRow): ContractAlert => ({
    id: r.id,
    clientId: r.client_id,
    title: r.title,
    sentAt: r.sent_at!,
    expiresAt: r.expires_at!,
    daysSinceSent: Math.floor((now.getTime() - Date.parse(r.sent_at!)) / DAY_MS),
    daysLeft: Math.ceil((Date.parse(r.expires_at!) - now.getTime()) / DAY_MS),
  });
  return {
    unsigned: rows.filter((r) => r.sent_at && now.getTime() - Date.parse(r.sent_at) >= UNSIGNED_AFTER_DAYS * DAY_MS).map(view),
    expiring: rows.filter((r) => Date.parse(r.expires_at!) - now.getTime() <= EXPIRING_WITHIN_DAYS * DAY_MS).map(view),
  };
}

/** The 07:00 sweep: ended links turn expired, and one Slack line per contract unsigned after 7 days. */
export async function contractsCron(db: D1Database, businessId: number, notifier: Notifier, now: Date = new Date()): Promise<{ expired: number[]; alerted: number[] }> {
  const at = now.toISOString();
  const ended = await all<ContractRow>(db, "SELECT * FROM contracts WHERE business_id = ? AND status IN ('sent', 'viewed') AND expires_at <= ?", businessId, at);
  const system = { email: 'system', role: 'system', ip: null, userAgent: null };
  for (const row of ended) {
    await transaction(db, [
      stmt(db, "UPDATE contracts SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('sent', 'viewed')", at, row.id),
      eventStatement(db, row, 'expired', system, undefined, at),
    ]);
  }
  const lines = await contractLines(db, businessId, now);
  const alerted: number[] = [];
  for (const line of lines.unsigned) {
    const row = await first<{ unsigned_alerted_at: string | null }>(db, 'SELECT unsigned_alerted_at FROM contracts WHERE id = ?', line.id);
    if (row?.unsigned_alerted_at) continue;
    await transaction(db, [
      stmt(db, 'UPDATE contracts SET unsigned_alerted_at = ? WHERE id = ? AND unsigned_alerted_at IS NULL', at, line.id),
      auditStatement(db, systemActorFor(businessId), 'contract.unsigned_alert', 'contract', line.id, { daysSinceSent: line.daysSinceSent }),
    ]);
    await notifier.send(`:hourglass: ${line.title} is not signed ${line.daysSinceSent} days after sending. The link ends on ${line.expiresAt.slice(0, 10)}.`);
    alerted.push(line.id);
  }
  return { expired: ended.map((r) => r.id), alerted };
}

/**
 * R57: Delete a draft contract or work order, with its events. Once sent it never deletes: void it
 * instead. The triggers refuse a sent one too.
 */
export async function deleteDraftContract(db: D1Database, actor: AuditActor, id: number): Promise<void> {
  const businessId = actorBiz(actor);
  const row = await getContract(db, businessId, id);
  if (row.status !== 'draft') throw new ConflictError('contract_fixed', 'A sent contract never deletes. Void it instead.');
  await deleteOrRefuse(db, {
    actor,
    action: 'contract.delete',
    entity: 'contract',
    id,
    content: row,
    refs: [],
    deletes: [
      stmt(db, 'DELETE FROM contract_codes WHERE contract_id = ?', id),
      stmt(db, 'DELETE FROM contract_attachments WHERE contract_id = ? AND business_id = ?', id, businessId),
      stmt(db, 'DELETE FROM contract_events WHERE contract_id = ? AND business_id = ?', id, businessId),
      stmt(db, "DELETE FROM contracts WHERE id = ? AND business_id = ? AND status = 'draft'", id, businessId),
    ],
  });
}
