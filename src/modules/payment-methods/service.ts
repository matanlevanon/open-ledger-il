import { type AuditActor, auditStatement, actorBiz } from '../../core/audit';
import { deleteOrRefuse, ref } from '../../core/deletion';
import { all, first, nowIso, stmt, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { brandsForCreate } from '../services/service';
import { getPaymentMethod, listPaymentMethods, type PaymentMethodRow } from './repo';
import { bankDetails, genericDetails, type PaymentMethodInput, type PaymentMethodPatch } from './schemas';

export { listPaymentMethods, getPaymentMethod, getPaymentMethods } from './repo';
export type { PaymentMethodRow } from './repo';

/**
 * R56: create asks where, as services do (R54). `allBrands` makes one copy per active brand,
 * `brandIds` names the brands. One row per brand in one transaction. Returns the first id.
 */
export async function createPaymentMethod(
  db: D1Database,
  actor: AuditActor,
  input: PaymentMethodInput,
  choice: { brandIds?: number[] | undefined; allBrands?: boolean | undefined } = {},
): Promise<number> {
  const businessId = actorBiz(actor);
  const brandIds = await brandsForCreate(db, businessId, choice);
  const top = await first<{ id: number }>(db, 'SELECT COALESCE(MAX(id), 0) AS id FROM payment_methods');
  const ids = brandIds.map((_, i) => (top?.id ?? 0) + 1 + i);
  await transaction(db, [
    ...brandIds.map((brandId, i) =>
      stmt(
        db,
        `INSERT INTO payment_methods (id, display_name, type, currency, details, active, sort_order, business_id, brand_id)
         VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM payment_methods WHERE business_id = ?), ?, ?)`,
        ids[i]!,
        input.displayName,
        input.type,
        input.currency ?? null,
        JSON.stringify(input.details),
        input.active,
        businessId,
        businessId,
        brandId,
      ),
    ),
    auditStatement(db, actor, 'payment_method.create', 'payment_method', ids.length === 1 ? ids[0]! : null, {
      displayName: input.displayName,
      type: input.type,
      ids,
      brandIds,
    }),
  ]);
  return ids[0]!;
}

function coerceDetails(type: string, details: unknown): string {
  const parsed = type === 'bank_transfer' ? bankDetails.parse(details ?? {}) : genericDetails.parse(details ?? {});
  return JSON.stringify(parsed);
}

export async function updatePaymentMethod(db: D1Database, actor: AuditActor, id: number, patch: PaymentMethodPatch): Promise<void> {
  const existing = await getPaymentMethod(db, id, actorBiz(actor));
  const type = patch.type ?? existing.type;
  const details = patch.details !== undefined ? coerceDetails(type, patch.details) : patch.type !== undefined ? coerceDetails(type, JSON.parse(existing.details)) : existing.details;
  let brandId = existing.brand_id;
  if (patch.brandId !== undefined && patch.brandId !== existing.brand_id) {
    // R56: a move. Only to an active brand of this business. Sent documents keep their own copy.
    const b = await first<{ id: number; active: number }>(db, 'SELECT id, active FROM brands WHERE id = ? AND business_id = ?', patch.brandId, actorBiz(actor));
    if (!b) throw new NotFoundError('Brand', patch.brandId);
    if (b.active !== 1) throw new ValidationError('This brand is turned off. Choose an active brand.');
    brandId = b.id;
  }
  await transaction(db, [
    stmt(
      db,
      'UPDATE payment_methods SET display_name = ?, type = ?, currency = ?, details = ?, active = ?, brand_id = ?, updated_at = ? WHERE id = ?',
      patch.displayName ?? existing.display_name,
      type,
      patch.currency !== undefined ? patch.currency : existing.currency,
      details,
      patch.active !== undefined ? (patch.active ? 1 : 0) : existing.active,
      brandId,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'payment_method.update', 'payment_method', id, { fields: Object.keys(patch) }),
  ]);
}

export async function setActive(db: D1Database, actor: AuditActor, id: number, active: boolean): Promise<void> {
  await getPaymentMethod(db, id, actorBiz(actor));
  await transaction(db, [
    stmt(db, 'UPDATE payment_methods SET active = ?, updated_at = ? WHERE id = ?', active, nowIso(), id),
    auditStatement(db, actor, active ? 'payment_method.activate' : 'payment_method.deactivate', 'payment_method', id),
  ]);
}

/**
 * Reassigns sort_order 0..n-1 in the order given. Every existing id must be present, once: every
 * method of the business, or (R56) every method of one brand, as the list a brand shows.
 */
export async function reorder(db: D1Database, actor: AuditActor, ids: number[]): Promise<void> {
  const every = await listPaymentMethods(db, actorBiz(actor));
  const brands = new Set(every.filter((r) => ids.includes(r.id)).map((r) => r.brand_id));
  const existing = brands.size === 1 && ids.length !== every.length ? every.filter((r) => brands.has(r.brand_id)) : every;
  const existingIds = new Set(existing.map((r) => r.id));
  if (ids.length !== existing.length || !ids.every((id) => existingIds.has(id)) || new Set(ids).size !== ids.length) {
    throw new ValidationError('Send every payment method id exactly once.');
  }
  await transaction(db, [
    ...ids.map((id, i) => stmt(db, 'UPDATE payment_methods SET sort_order = ?, updated_at = ? WHERE id = ?', i, nowIso(), id)),
    auditStatement(db, actor, 'payment_method.reorder', 'payment_method', null, { ids }),
  ]);
}

/** Parses a document or client's `payment_method_ids` JSON column, dropping anything malformed. */
export function parseMethodIds(raw: string | null | undefined): number[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is number => typeof v === 'number') : [];
  } catch {
    return [];
  }
}

/**
 * R56: the ids that belong to one brand, in the order given. A null brand is the default brand.
 * Used to drop picks of another brand from a document's defaults and on a brand change.
 */
export async function methodIdsOfBrand(db: D1Database, ids: number[], businessId: number, brandId: number | null): Promise<number[]> {
  if (ids.length === 0) return [];
  const rows = await all<{ id: number }>(
    db,
    `SELECT id FROM payment_methods WHERE business_id = ? AND id IN (${ids.map(() => '?').join(',')})
       AND brand_id = COALESCE(?, (SELECT id FROM brands WHERE business_id = ? AND is_default = 1))`,
    businessId,
    ...ids,
    brandId,
    businessId,
  );
  const mine = new Set(rows.map((r) => r.id));
  return ids.filter((id) => mine.has(id));
}

/** R56: a document of one brand prints that brand's payment methods only. */
export async function assertMethodIdsOfBrand(db: D1Database, ids: number[], businessId: number, brandId: number | null): Promise<void> {
  const mine = await methodIdsOfBrand(db, ids, businessId, brandId);
  if (mine.length !== new Set(ids).size) {
    throw new ValidationError('A payment method belongs to another brand. Choose the payment methods of this document\'s brand.');
  }
}

/** Every id must exist; inactive is allowed (a document already using a method that was since deactivated stays valid). */
export async function assertMethodIdsExist(db: D1Database, ids: number[], businessId: number): Promise<void> {
  for (const id of ids) {
    const exists = await getPaymentMethod(db, id, businessId).catch(() => null);
    if (!exists) throw new ConflictError('payment_method_not_found', `Payment method ${id} does not exist.`);
  }
}

/** Legacy bucket for `payments.method` (CHECK constraint, instruction 18ב(ד) check), derived from a chosen catalog entry. */
export function legacyMethodBucket(row: Pick<PaymentMethodRow, 'type'>): 'bank_transfer' | 'card' | 'cheque' | 'cash' | 'other' {
  if (row.type === 'bank_transfer' || row.type === 'card' || row.type === 'cheque' || row.type === 'cash') return row.type;
  return 'other';
}

/**
 * R57: Delete a payment method no document or payment points at. One on a document is switched off
 * instead. Brand and client defaults drop the id.
 */
export async function deletePaymentMethod(db: D1Database, actor: AuditActor, id: number): Promise<void> {
  const businessId = actorBiz(actor);
  const row = await getPaymentMethod(db, id, businessId);
  const drop = (table: string, col: string, scope = 'business_id') =>
    stmt(
      db,
      `UPDATE ${table} SET ${col} = (SELECT json_group_array(value) FROM json_each(${table}.${col}) WHERE value <> ?)
       WHERE ${scope} = ? AND json_valid(${col}) AND EXISTS (SELECT 1 FROM json_each(${table}.${col}) WHERE value = ?)`,
      id,
      businessId,
      id,
    );
  await deleteOrRefuse(db, {
    actor,
    action: 'payment_method.delete',
    entity: 'payment_method',
    id,
    content: row,
    refs: [
      ref('document/documents', 'SELECT COUNT(*) AS n FROM documents d WHERE json_valid(d.payment_method_ids) AND EXISTS (SELECT 1 FROM json_each(d.payment_method_ids) WHERE value = ?)', id),
      ref('payment/payments', 'SELECT COUNT(*) AS n FROM payments WHERE method_id = ?', id),
    ],
    deletes: [
      drop('businesses', 'payment_method_ids', 'id'),
      drop('brands', 'payment_method_ids'),
      drop('clients', 'payment_method_ids'),
      drop('clients', 'default_payment_method_ids'),
      stmt(db, 'DELETE FROM payment_methods WHERE id = ? AND business_id = ?', id, businessId)],
  });
}
