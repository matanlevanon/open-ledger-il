import { all, first } from '../../core/db';
import { NotFoundError } from '../../core/errors';
import type { FieldDef, FieldValues } from '../contracts/types';
import { scopeFees } from '../contracts/values';

/**
 * R60: contracts and work orders on the public API and MCP, read only. Enough for a CRM to follow
 * a contract's status: no field values beyond the fee total, no PDF, no signature images.
 * R65: the attachments' titles, sources and hashes, never their files.
 * R67: source says whether it was made from a template or from the owner's own PDF.
 */

interface ContractListRow {
  id: number;
  kind: 'contract' | 'work_order';
  title: string;
  status: string;
  origin: string;
  source: string | null;
  client_id: number;
  signer_name: string | null;
  signer_email: string | null;
  brand_id: number | null;
  included_template_id: number | null;
  field_values_json: string;
  fields_json: string | null;
  created_at: string;
  sent_at: string | null;
  signed_at: string | null;
  status_changed_at: string;
}

/** The time of the last status change, by status. Expired uses the link's end, which the 07:00 cron acts on. */
const STATUS_CHANGED_AT = `CASE c.status
  WHEN 'sent' THEN c.sent_at
  WHEN 'viewed' THEN COALESCE(c.viewed_at, c.sent_at)
  WHEN 'signed' THEN c.signed_at
  WHEN 'declined' THEN c.declined_at
  WHEN 'expired' THEN c.expires_at
  WHEN 'void' THEN c.void_at
  ELSE NULL END`;

const SELECT = `SELECT c.id, c.kind, c.title, c.status, c.origin, c.source, c.client_id, c.signer_name, c.signer_email, c.brand_id,
    c.included_template_id, c.field_values_json, c.created_at, c.sent_at, c.signed_at,
    COALESCE(${STATUS_CHANGED_AT}, c.created_at) AS status_changed_at,
    v.fields_json
  FROM contracts c
  LEFT JOIN contract_template_versions v ON v.template_id = c.template_id AND v.version = c.template_version AND v.business_id = c.business_id`;

/** The fee total of a work order's ticked services, one entry per currency. Empty for a contract. */
function feeTotals(row: ContractListRow): { currency: string; amountMinor: number }[] {
  if (row.kind !== 'work_order' || !row.fields_json) return [];
  let fields: FieldDef[];
  let values: FieldValues;
  try {
    fields = JSON.parse(row.fields_json) as FieldDef[];
    values = JSON.parse(row.field_values_json || '{}') as FieldValues;
  } catch {
    return [];
  }
  const totals = new Map<string, number>();
  for (const s of scopeFees(fields, values)) if (s.fee) totals.set(s.fee.currency, (totals.get(s.fee.currency) ?? 0) + s.fee.amountMinor);
  return [...totals].map(([currency, amountMinor]) => ({ currency, amountMinor }));
}

/** R65: each contract's attachments in order: title, source and the SHA-256 of the PDF. No files. */
async function attachmentsOf(db: D1Database, businessId: number, ids: number[]): Promise<Map<number, { title: string; source: string; sha256: string }[]>> {
  const out = new Map<number, { title: string; source: string; sha256: string }[]>();
  if (ids.length === 0) return out;
  const rows = await all<{ contract_id: number; title: string; source: string; sha256: string }>(
    db,
    `SELECT contract_id, title, source, sha256 FROM contract_attachments WHERE business_id = ? AND contract_id IN (${ids.map(() => '?').join(',')}) ORDER BY contract_id, position, id`,
    businessId,
    ...ids,
  );
  for (const r of rows) out.set(r.contract_id, [...(out.get(r.contract_id) ?? []), { title: r.title, source: r.source, sha256: r.sha256 }]);
  return out;
}

function contractOut(row: ContractListRow, defaultBrandId: number | null, attachments: { title: string; source: string; sha256: string }[] = []) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    status: row.status,
    origin: row.origin,
    // R67: 'upload' for a contract made from the owner's own PDF, 'template' otherwise.
    source: row.source ?? 'template',
    clientId: row.client_id,
    signerName: row.signer_name,
    signerEmail: row.signer_email,
    // A contract with no brand prints under the default brand.
    brandId: row.brand_id ?? defaultBrandId,
    createdAt: row.created_at,
    sentAt: row.sent_at,
    signedAt: row.signed_at,
    statusChangedAt: row.status_changed_at,
    fees: feeTotals(row),
    // R25b: the terms ride inside the work order as an included template, not as a second contract.
    includedTemplateId: row.included_template_id,
    attachments,
  };
}

async function defaultBrand(db: D1Database, businessId: number): Promise<number | null> {
  return (await first<{ id: number }>(db, 'SELECT id FROM brands WHERE business_id = ? AND is_default = 1', businessId))?.id ?? null;
}

/**
 * Contracts of one business. With updatedSince, those whose status changed after that time,
 * oldest change first, so a caller polls with the last statusChangedAt it saw. Without it, newest first.
 */
export async function contractsList(db: D1Database, businessId: number, q: { updatedSince?: string; limit: number }) {
  const where = ['c.business_id = ?'];
  const params: (string | number)[] = [businessId];
  let order = 'c.id DESC';
  if (q.updatedSince) {
    where.push(`COALESCE(${STATUS_CHANGED_AT}, c.created_at) > ?`);
    params.push(q.updatedSince);
    order = 'status_changed_at, c.id';
  }
  const rows = await all<ContractListRow>(db, `${SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`, ...params, q.limit + 1);
  const more = rows.length > q.limit;
  const kept = more ? rows.slice(0, q.limit) : rows;
  const def = await defaultBrand(db, businessId);
  const attachments = await attachmentsOf(db, businessId, kept.map((r) => r.id));
  return { data: kept.map((r) => contractOut(r, def, attachments.get(r.id))), hasMore: more };
}

export async function contractById(db: D1Database, businessId: number, id: number) {
  const row = await first<ContractListRow>(db, `${SELECT} WHERE c.business_id = ? AND c.id = ?`, businessId, id);
  if (!row) throw new NotFoundError('Contract', id);
  return contractOut(row, await defaultBrand(db, businessId), (await attachmentsOf(db, businessId, [row.id])).get(row.id));
}
