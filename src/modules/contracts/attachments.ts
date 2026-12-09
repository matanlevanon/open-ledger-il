import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { all, first, nowIso, stmt, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { Env } from '../../env';
import { assertClientCopyMayRelease, latestStored } from '../pdf/store';
import { loadAttachmentPdf } from './attachments-pdf';
import { appendixName } from './render';
import { type ContractAttachmentRow, type ContractRow, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from './types';

/**
 * R65: PDFs agreed earlier, attached to a contract or work order so the signature covers them.
 * A draft adds, renames, reorders and deletes them. Once sent they are locked with the contract,
 * and the D1 triggers refuse any change.
 */

export interface AttachmentView {
  id: number;
  position: number;
  /** "Appendix A". */
  name: string;
  nameHe: string;
  title: string;
  source: 'upload' | 'document';
  documentId: number | null;
  fileName: string | null;
  sizeBytes: number;
  pageCount: number;
  sha256: string;
}

export interface AttachmentCandidate {
  id: number;
  type: string;
  typeName: string;
  number: number | null;
  date: string;
  totalMinor: number;
  currency: string;
  /** False when no PDF is stored yet, or a tax invoice still waits for its allocation number. */
  ready: boolean;
}

async function sha256Hex(bytes: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function attachmentKey(businessId: number, sha256: string): string {
  return `business/${businessId}/contracts/attachments/${sha256}.pdf`;
}

export function toAttachmentView(row: ContractAttachmentRow, index: number): AttachmentView {
  return {
    id: row.id,
    position: index + 1,
    name: appendixName(index, 'en'),
    nameHe: appendixName(index, 'he'),
    title: row.title,
    source: row.source,
    documentId: row.document_id,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    pageCount: row.page_count,
    sha256: row.sha256,
  };
}

export async function attachmentRows(db: D1Database, businessId: number, contractId: number): Promise<ContractAttachmentRow[]> {
  return all<ContractAttachmentRow>(db, 'SELECT * FROM contract_attachments WHERE contract_id = ? AND business_id = ? ORDER BY position, id', contractId, businessId);
}

export async function listAttachments(db: D1Database, businessId: number, contractId: number): Promise<AttachmentView[]> {
  return (await attachmentRows(db, businessId, contractId)).map(toAttachmentView);
}

async function draftContract(db: D1Database, businessId: number, contractId: number): Promise<ContractRow> {
  const row = await first<ContractRow>(db, 'SELECT * FROM contracts WHERE id = ? AND business_id = ?', contractId, businessId);
  if (!row) throw new NotFoundError('Contract', contractId);
  if (row.status !== 'draft') throw new ConflictError('contract_fixed', 'The attachments are locked once the contract is sent.');
  return row;
}

async function nextPosition(db: D1Database, contractId: number): Promise<number> {
  const row = await first<{ n: number; max: number | null }>(db, 'SELECT COUNT(*) AS n, MAX(position) AS max FROM contract_attachments WHERE contract_id = ?', contractId);
  if (Number(row?.n ?? 0) >= MAX_ATTACHMENTS) throw new ValidationError(`A contract holds up to ${MAX_ATTACHMENTS} attachments.`);
  return Number(row?.max ?? 0) + 1;
}

const cleanTitle = (title: string | null | undefined, fallback: string) => (title ?? '').trim().slice(0, 200) || fallback.slice(0, 200);

async function insertAttachment(
  db: D1Database,
  actor: AuditActor,
  contractId: number,
  values: { title: string; source: 'upload' | 'document'; documentId: number | null; r2Key: string; fileName: string | null; size: number; pages: number; sha256: string },
): Promise<AttachmentView[]> {
  const businessId = actorBiz(actor);
  const position = await nextPosition(db, contractId);
  await transaction(db, [
    stmt(
      db,
      `INSERT INTO contract_attachments (contract_id, business_id, position, title, source, document_id, r2_key, file_name, size_bytes, page_count, sha256, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      contractId,
      businessId,
      position,
      values.title,
      values.source,
      values.documentId,
      values.r2Key,
      values.fileName,
      values.size,
      values.pages,
      values.sha256,
      actor.userId,
    ),
    auditStatement(db, actor, 'contract.attachment.add', 'contract', contractId, { title: values.title, source: values.source, documentId: values.documentId, sha256: values.sha256 }),
  ]);
  return listAttachments(db, businessId, contractId);
}

/** Upload a PDF from the computer: PDF only, up to 10 MB, stored write-once in the files bucket. */
export async function addUploadedAttachment(env: Env, actor: AuditActor, contractId: number, file: { name: string; bytes: Uint8Array }, title?: string | null): Promise<AttachmentView[]> {
  const businessId = actorBiz(actor);
  await draftContract(env.DB, businessId, contractId);
  if (file.bytes.length > MAX_ATTACHMENT_BYTES) throw new ValidationError('An attachment is up to 10 MB.');
  if (file.bytes.length === 0) throw new ValidationError('The file is empty.');
  const doc = await loadAttachmentPdf(file.bytes);
  const sha256 = await sha256Hex(file.bytes);
  const key = attachmentKey(businessId, sha256);
  // Same key, same bytes. The files bucket never overwrites.
  if (!(await env.FILES.head(key))) await env.FILES.put(key, file.bytes, { httpMetadata: { contentType: 'application/pdf' } });
  const name = file.name.replace(/[\\/]/g, '').slice(0, 200) || 'attachment.pdf';
  return insertAttachment(env.DB, actor, contractId, {
    title: cleanTitle(title, name.replace(/\.pdf$/i, '')),
    source: 'upload',
    documentId: null,
    r2Key: key,
    fileName: name,
    size: file.bytes.length,
    pages: doc.getPageCount(),
    sha256,
  });
}

interface DocRow {
  id: number;
  type: string;
  number: number | null;
  status: string;
  client_id: number | null;
  date: string;
  total_minor: number;
  currency: string;
  type_name_en: string;
}

const docName = (d: Pick<DocRow, 'type_name_en' | 'number'>) => `${d.type_name_en}${d.number !== null ? ` ${d.number}` : ''}`;

/**
 * Pick a document already issued in this Ledger for the same client: a quote, a payment request,
 * a pro forma, any final document. Its stored PDF is used as is. A tax invoice that waits for its
 * allocation number cannot leave the Ledger, so it cannot be attached either.
 */
export async function addDocumentAttachment(env: Env, actor: AuditActor, contractId: number, documentId: number, title?: string | null): Promise<AttachmentView[]> {
  const businessId = actorBiz(actor);
  const contract = await draftContract(env.DB, businessId, contractId);
  const doc = await first<DocRow>(
    env.DB,
    `SELECT d.id, d.type, d.number, d.status, d.client_id, d.date, d.total_minor, d.currency, COALESCE(dt.name_en, d.type) AS type_name_en
     FROM documents d LEFT JOIN document_types dt ON dt.code = d.type WHERE d.id = ? AND d.business_id = ?`,
    documentId,
    businessId,
  );
  if (!doc) throw new NotFoundError('Document', documentId);
  if (doc.client_id !== contract.client_id) throw new ValidationError('Pick a document of the same client.');
  if (doc.status !== 'final') throw new ValidationError('Pick a final document. Drafts and cancelled documents cannot be attached.');
  await assertClientCopyMayRelease(env.DB, doc.id, 'client');
  const stored = await latestStored(env.DB, env.FILES, doc.id, 'client');
  if (!stored) throw new ValidationError('This document has no stored PDF yet. Open its PDF once, then attach it.');
  if (stored.bytes.length > MAX_ATTACHMENT_BYTES) throw new ValidationError('An attachment is up to 10 MB.');
  const pdf = await loadAttachmentPdf(stored.bytes);
  return insertAttachment(env.DB, actor, contractId, {
    title: cleanTitle(title, docName(doc)),
    source: 'document',
    documentId: doc.id,
    r2Key: stored.key,
    fileName: null,
    size: stored.bytes.length,
    pages: pdf.getPageCount(),
    sha256: await sha256Hex(stored.bytes),
  });
}

/** The final documents of the contract's client, newest first, for the picker. */
export async function attachmentCandidates(db: D1Database, businessId: number, contractId: number): Promise<AttachmentCandidate[]> {
  const contract = await first<ContractRow>(db, 'SELECT * FROM contracts WHERE id = ? AND business_id = ?', contractId, businessId);
  if (!contract) throw new NotFoundError('Contract', contractId);
  const rows = await all<DocRow & { pdf_hashes: string | null }>(
    db,
    `SELECT d.id, d.type, d.number, d.status, d.client_id, d.date, d.total_minor, d.currency, d.pdf_hashes, COALESCE(dt.name_en, d.type) AS type_name_en
     FROM documents d LEFT JOIN document_types dt ON dt.code = d.type
     WHERE d.business_id = ? AND d.client_id = ? AND d.status = 'final' ORDER BY d.date DESC, d.id DESC LIMIT 100`,
    businessId,
    contract.client_id,
  );
  return rows.map((d) => ({
    id: d.id,
    type: d.type,
    typeName: d.type_name_en,
    number: d.number,
    date: d.date,
    totalMinor: d.total_minor,
    currency: d.currency,
    ready: typeof d.pdf_hashes === 'string' && d.pdf_hashes.includes('"client"'),
  }));
}

async function attachmentOf(db: D1Database, businessId: number, contractId: number, id: number): Promise<ContractAttachmentRow> {
  const row = await first<ContractAttachmentRow>(db, 'SELECT * FROM contract_attachments WHERE id = ? AND contract_id = ? AND business_id = ?', id, contractId, businessId);
  if (!row) throw new NotFoundError('Attachment', id);
  return row;
}

export async function renameAttachment(db: D1Database, actor: AuditActor, contractId: number, id: number, title: string): Promise<AttachmentView[]> {
  const businessId = actorBiz(actor);
  await draftContract(db, businessId, contractId);
  const row = await attachmentOf(db, businessId, contractId, id);
  const clean = title.trim().slice(0, 200);
  if (!clean) throw new ValidationError('Give the attachment a title.');
  await transaction(db, [
    stmt(db, 'UPDATE contract_attachments SET title = ?, updated_at = ? WHERE id = ?', clean, nowIso(), id),
    auditStatement(db, actor, 'contract.attachment.rename', 'contract', contractId, { attachmentId: id, from: row.title, to: clean }),
  ]);
  return listAttachments(db, businessId, contractId);
}

/** The new order: every attachment id of the contract, once each. */
export async function reorderAttachments(db: D1Database, actor: AuditActor, contractId: number, ids: number[]): Promise<AttachmentView[]> {
  const businessId = actorBiz(actor);
  await draftContract(db, businessId, contractId);
  const rows = await attachmentRows(db, businessId, contractId);
  const have = rows.map((r) => r.id).sort((a, b) => a - b);
  const want = [...ids].sort((a, b) => a - b);
  if (have.length !== want.length || have.some((v, i) => v !== want[i])) throw new ValidationError('List every attachment of this contract once.');
  const now = nowIso();
  await transaction(db, [
    ...ids.map((id, i) => stmt(db, 'UPDATE contract_attachments SET position = ?, updated_at = ? WHERE id = ?', i + 1, now, id)),
    auditStatement(db, actor, 'contract.attachment.reorder', 'contract', contractId, { order: ids }),
  ]);
  return listAttachments(db, businessId, contractId);
}

/** Every attachment has a Delete while the contract is a draft. An uploaded file no other row uses leaves the bucket. */
export async function deleteAttachment(env: Env, actor: AuditActor, contractId: number, id: number): Promise<AttachmentView[]> {
  const db = env.DB;
  const businessId = actorBiz(actor);
  await draftContract(db, businessId, contractId);
  const row = await attachmentOf(db, businessId, contractId, id);
  await transaction(db, [
    stmt(db, 'DELETE FROM contract_attachments WHERE id = ?', id),
    auditStatement(db, actor, 'contract.attachment.delete', 'contract', contractId, { attachmentId: id, title: row.title, source: row.source, documentId: row.document_id, sha256: row.sha256 }),
  ]);
  if (row.source === 'upload' && !(await first(db, 'SELECT 1 AS x FROM contract_attachments WHERE r2_key = ?', row.r2_key))) await env.FILES.delete(row.r2_key);
  // Close the gap the delete left, so the letters run A, B, C.
  const rest = await attachmentRows(db, businessId, contractId);
  if (rest.some((r, i) => r.position !== i + 1)) {
    const now = nowIso();
    await transaction(db, rest.map((r, i) => stmt(db, 'UPDATE contract_attachments SET position = ?, updated_at = ? WHERE id = ?', i + 1, now, r.id)));
  }
  return listAttachments(db, businessId, contractId);
}

/** The bytes of every attachment, in order. At send each one must still match its SHA-256. */
export async function attachmentBytes(env: Env, rows: ContractAttachmentRow[]): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  for (const row of rows) {
    const object = await env.FILES.get(row.r2_key);
    if (!object) throw new ConflictError('attachment_missing', `The file of ${row.title} is missing. Delete it and attach it again.`);
    const bytes = new Uint8Array(await object.arrayBuffer());
    if ((await sha256Hex(bytes)) !== row.sha256) throw new ConflictError('attachment_changed', `The file of ${row.title} changed since it was attached. Delete it and attach it again.`);
    out.push(bytes);
  }
  return out;
}

/** One attachment's PDF, for the owner's screen and the signing page. */
export async function attachmentFile(env: Env, businessId: number, contractId: number, id: number): Promise<{ row: ContractAttachmentRow; object: R2ObjectBody }> {
  const row = await attachmentOf(env.DB, businessId, contractId, id);
  const object = await env.FILES.get(row.r2_key);
  if (!object) throw new NotFoundError('Attachment file', id);
  return { row, object };
}
