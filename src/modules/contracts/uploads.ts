import { z } from 'zod';
import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { first, nowIso, stmt, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { Env } from '../../env';
import { clientDisplayName } from '../clients/display';
import { getClient } from '../clients/service';
import { checkLayout, layoutOf } from './upload-fields';
import { loadUploadPdf } from './upload-pdf';
import { contractBrand, eventStatement, fromAudit, getContract, sha256Hex } from './service';
import { getTemplate, templateView, type TemplateView } from './templates';
import { DOC_KINDS, type ContractRow, type DocKind, kindOfDoc, type TemplateKind, type TemplateRow, type UploadDraftInput } from './types';
import { suggestedSigner } from './values';

/**
 * R67: a contract made from the owner's own PDF. The owner uploads it, places the fields and sends
 * it like any contract. The PDF is stored write-once and content-addressed. A draft may swap it for
 * another PDF. Once sent, the PDF and its fields are fixed by the triggers of migration 6200.
 */

export const BASE_TEMPLATE_NAME = 'Your own PDF';

export const uploadStartInput = z.object({
  clientId: z.coerce.number().int().positive(),
  brandId: z.preprocess((v) => (v === '' || v === undefined || v === 'null' ? null : v), z.coerce.number().int().positive().nullable()).optional(),
  docKind: z.enum(DOC_KINDS),
  title: z.string().trim().min(1, 'Add a title.').max(200),
  language: z.enum(['en', 'he']).default('en'),
});
export type UploadStartInput = z.infer<typeof uploadStartInput>;

export const fromPdfTemplateInput = z.object({
  clientId: z.number().int().positive(),
  templateId: z.number().int().positive(),
  title: z.string().trim().max(200).nullish(),
  brandId: z.number().int().positive().nullish(),
  language: z.enum(['en', 'he']).default('en'),
});

export interface UploadFile {
  name: string;
  bytes: Uint8Array;
}

export function uploadKey(businessId: number, sha256: string): string {
  return `business/${businessId}/contracts/uploads/${sha256}.pdf`;
}

interface StoredUpload {
  key: string;
  sha256: string;
  fileName: string;
  size: number;
  pageCount: number;
  pagesJson: string;
}

/** Checks the PDF and stores it once. The same bytes always land under the same key. */
async function storeUpload(env: Env, businessId: number, file: UploadFile): Promise<StoredUpload> {
  const { pages } = await loadUploadPdf(file.bytes);
  const sha256 = await sha256Hex(file.bytes);
  const key = uploadKey(businessId, sha256);
  if (!(await env.FILES.head(key))) await env.FILES.put(key, file.bytes, { httpMetadata: { contentType: 'application/pdf' } });
  const fileName = (file.name || 'document.pdf').replace(/[\\/]/g, '-').slice(0, 200);
  return { key, sha256, fileName, size: file.bytes.byteLength, pageCount: pages.length, pagesJson: JSON.stringify(pages) };
}

/** The hidden template a fresh upload points at, one per kind, made on first use. Never listed. */
async function baseTemplate(db: D1Database, businessId: number, kind: TemplateKind): Promise<TemplateRow> {
  const find = () => first<TemplateRow>(db, "SELECT * FROM contract_templates WHERE business_id = ? AND kind = ? AND format = 'pdf_base' ORDER BY id LIMIT 1", businessId, kind);
  const found = await find();
  if (found) return found;
  await transaction(db, [
    stmt(db, "INSERT INTO contract_templates (business_id, name, kind, current_version, active, format) VALUES (?, ?, ?, 1, 1, 'pdf_base')", businessId, BASE_TEMPLATE_NAME, kind),
    stmt(
      db,
      `INSERT INTO contract_template_versions (template_id, business_id, version, name, kind)
       VALUES ((SELECT MAX(id) FROM contract_templates WHERE business_id = ? AND format = 'pdf_base' AND kind = ?), ?, 1, ?, ?)`,
      businessId,
      kind,
      businessId,
      BASE_TEMPLATE_NAME,
      kind,
    ),
  ]);
  return (await find())!;
}

async function insertUploadContract(
  env: Env,
  actor: AuditActor,
  opts: { clientId: number; template: TemplateRow; docKind: DocKind; title: string; language: 'en' | 'he'; brandId?: number | null; stored: StoredUpload; fieldsJson: string },
): Promise<number> {
  const db = env.DB;
  const businessId = actorBiz(actor);
  const client = await getClient(db, opts.clientId, businessId);
  const brandId = await contractBrand(db, businessId, opts.brandId === undefined ? undefined : opts.brandId, opts.template, client);
  const signer = await suggestedSigner(db, client);
  const { stored } = opts;
  const res = await transaction(db, [
    stmt(
      db,
      `INSERT INTO contracts (business_id, client_id, template_id, template_version, kind, title, language, field_values_json, signer_name, signer_email, signer_phone,
         link_days, owner_sign, created_by, brand_id, source, doc_kind, upload_r2_key, upload_sha256, upload_file_name, upload_size_bytes, upload_page_count, upload_pages_json, upload_fields_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, 14, ?, ?, ?, 'upload', ?, ?, ?, ?, ?, ?, ?, ?)`,
      businessId,
      client.id,
      opts.template.id,
      opts.template.current_version,
      kindOfDoc(opts.docKind),
      opts.title || `${stored.fileName}, ${clientDisplayName(client, 'en')}`,
      opts.language,
      signer.name || null,
      signer.email || null,
      signer.phone || null,
      opts.fieldsJson.includes('"my_signature"') ? 1 : 0,
      actor.userId,
      brandId,
      opts.docKind,
      stored.key,
      stored.sha256,
      stored.fileName,
      stored.size,
      stored.pageCount,
      stored.pagesJson,
      opts.fieldsJson,
    ),
    auditStatement(db, actor, 'contract.create', 'contract', null, { clientId: client.id, source: 'upload', sha256: stored.sha256, pages: stored.pageCount, templateId: opts.template.id }),
  ]);
  const id = Number(res[0]!.meta.last_row_id);
  await transaction(db, [eventStatement(db, { id, business_id: businessId }, 'created', fromAudit(actor), { source: 'upload', sha256: stored.sha256, pages: stored.pageCount })]);
  return id;
}

/** Upload your own PDF: a new draft with the PDF and no fields yet. */
export async function createUploadContract(env: Env, actor: AuditActor, input: UploadStartInput, file: UploadFile): Promise<number> {
  const businessId = actorBiz(actor);
  await getClient(env.DB, input.clientId, businessId);
  const stored = await storeUpload(env, businessId, file);
  const template = await baseTemplate(env.DB, businessId, kindOfDoc(input.docKind));
  return insertUploadContract(env, actor, { ...input, template, stored, fieldsJson: '[]' });
}

/** A saved PDF template: a new draft with its PDF and its fields, for another client. */
export async function createFromPdfTemplate(env: Env, actor: AuditActor, input: z.infer<typeof fromPdfTemplateInput>): Promise<number> {
  const businessId = actorBiz(actor);
  const template = await getTemplate(env.DB, businessId, input.templateId);
  if (template.format !== 'pdf' || !template.pdf_r2_key || !template.pdf_sha256) throw new NotFoundError('PDF template', input.templateId);
  if (template.active !== 1) throw new ValidationError('This template is turned off.');
  const object = await env.FILES.get(template.pdf_r2_key);
  if (!object) throw new ConflictError('attachment_missing', 'The PDF of this template is missing. Upload it again.');
  const stored: StoredUpload = {
    key: template.pdf_r2_key,
    sha256: template.pdf_sha256,
    fileName: template.pdf_file_name ?? 'document.pdf',
    size: template.pdf_size_bytes ?? 0,
    pageCount: template.pdf_page_count ?? 0,
    pagesJson: template.pdf_pages_json ?? '[]',
  };
  const client = await getClient(env.DB, input.clientId, businessId);
  return insertUploadContract(env, actor, {
    clientId: input.clientId,
    template,
    docKind: template.pdf_doc_kind ?? (template.kind === 'work_order' ? 'work_order' : 'contract'),
    title: input.title?.trim() || `${template.name}, ${clientDisplayName(client, 'en')}`,
    language: input.language,
    brandId: input.brandId,
    stored,
    fieldsJson: template.pdf_fields_json ?? '[]',
  });
}

async function uploadDraft(db: D1Database, businessId: number, id: number): Promise<ContractRow> {
  const row = await getContract(db, businessId, id);
  if (row.source !== 'upload') throw new ValidationError('This contract was made from a template.');
  if (row.status !== 'draft') throw new ConflictError('contract_fixed', 'Sent: the PDF and its fields are locked.');
  return row;
}

/** Saves the draft: title, kind, signer, link, brand and the placed fields. */
export async function updateUploadDraft(env: Env, actor: AuditActor, id: number, input: UploadDraftInput): Promise<void> {
  const db = env.DB;
  const businessId = actorBiz(actor);
  const row = await uploadDraft(db, businessId, id);
  if (kindOfDoc(input.docKind) !== row.kind) throw new ValidationError('A work order stays a work order, and a contract stays a contract. Upload the PDF again as a new one.');
  const problem = checkLayout(input.fields, row.upload_page_count ?? 0);
  if (problem) throw new ValidationError(problem);
  const client = await getClient(db, row.client_id, businessId);
  const template = await getTemplate(db, businessId, row.template_id);
  const brandId = input.brandId === undefined ? (row.brand_id ?? null) : await contractBrand(db, businessId, input.brandId, template, client);
  const fieldsJson = JSON.stringify(input.fields);
  await transaction(db, [
    stmt(
      db,
      `UPDATE contracts SET title = ?, doc_kind = ?, language = ?, signer_name = ?, signer_email = ?, signer_phone = ?, link_days = ?, brand_id = ?,
         owner_sign = ?, upload_fields_json = ?, updated_at = ? WHERE id = ? AND status = 'draft'`,
      input.title,
      input.docKind,
      input.language,
      input.signer.name?.trim() || null,
      input.signer.email?.trim() || null,
      input.signer.phone?.trim() || null,
      input.linkDays,
      brandId,
      input.fields.some((f) => f.kind === 'my_signature') ? 1 : 0,
      fieldsJson,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'contract.update', 'contract', id, { source: 'upload', fields: input.fields.length }),
  ]);
}

/**
 * A draft takes another PDF. Fields on pages the new PDF has stay where they were. Fields on pages
 * it does not have are cleared. Returns how many were cleared.
 */
export async function replaceUploadPdf(env: Env, actor: AuditActor, id: number, file: UploadFile): Promise<{ cleared: number }> {
  const db = env.DB;
  const businessId = actorBiz(actor);
  const row = await uploadDraft(db, businessId, id);
  const stored = await storeUpload(env, businessId, file);
  const { fields } = layoutOf(row);
  const kept = fields.filter((f) => f.page < stored.pageCount);
  await transaction(db, [
    stmt(
      db,
      `UPDATE contracts SET upload_r2_key = ?, upload_sha256 = ?, upload_file_name = ?, upload_size_bytes = ?, upload_page_count = ?, upload_pages_json = ?,
         upload_fields_json = ?, owner_sign = ?, updated_at = ? WHERE id = ? AND status = 'draft'`,
      stored.key,
      stored.sha256,
      stored.fileName,
      stored.size,
      stored.pageCount,
      stored.pagesJson,
      JSON.stringify(kept),
      kept.some((f) => f.kind === 'my_signature') ? 1 : 0,
      nowIso(),
      id,
    ),
    eventStatement(db, row, 'pdf_replaced', fromAudit(actor), { sha256: stored.sha256, pages: stored.pageCount, cleared: fields.length - kept.length }),
    auditStatement(db, actor, 'contract.replace_pdf', 'contract', id, { sha256: stored.sha256, pages: stored.pageCount, cleared: fields.length - kept.length }),
  ]);
  return { cleared: fields.length - kept.length };
}

/** Save as template: the PDF and its field layout, to reuse with another client. Owner only. */
export async function saveUploadAsTemplate(env: Env, actor: AuditActor, id: number, name: string): Promise<TemplateView> {
  const db = env.DB;
  const businessId = actorBiz(actor);
  const row = await getContract(db, businessId, id);
  if (row.source !== 'upload' || !row.upload_r2_key || !row.upload_sha256) throw new ValidationError('Only a contract made from your own PDF saves as a PDF template.');
  const clean = name.trim().slice(0, 200);
  if (!clean) throw new ValidationError('Name the template.');
  const res = await transaction(db, [
    stmt(
      db,
      `INSERT INTO contract_templates (business_id, name, kind, current_version, active, brand_id, format, pdf_r2_key, pdf_sha256, pdf_file_name, pdf_size_bytes, pdf_page_count, pdf_pages_json, pdf_fields_json, pdf_doc_kind)
       VALUES (?, ?, ?, 1, 1, ?, 'pdf', ?, ?, ?, ?, ?, ?, ?, ?)`,
      businessId,
      clean,
      row.kind,
      row.brand_id ?? null,
      row.upload_r2_key,
      row.upload_sha256,
      row.upload_file_name,
      row.upload_size_bytes,
      row.upload_page_count,
      row.upload_pages_json,
      row.upload_fields_json ?? '[]',
      row.doc_kind ?? null,
    ),
    stmt(
      db,
      `INSERT INTO contract_template_versions (template_id, business_id, version, name, kind, created_by)
       VALUES ((SELECT MAX(id) FROM contract_templates WHERE business_id = ? AND format = 'pdf'), ?, 1, ?, ?, ?)`,
      businessId,
      businessId,
      clean,
      row.kind,
      actor.userId,
    ),
    auditStatement(db, actor, 'contract_template.create', 'contract_template', null, { name: clean, kind: row.kind, format: 'pdf', fromContract: id, sha256: row.upload_sha256 }),
  ]);
  return templateView(db, businessId, Number(res[0]!.meta.last_row_id));
}
