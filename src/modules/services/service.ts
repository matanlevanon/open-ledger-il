import { type AuditActor, auditStatement, actorBiz } from '../../core/audit';
import { deleteOrRefuse, ref } from '../../core/deletion';
import { all, first, nowIso, stmt, transaction } from '../../core/db';
import { NotFoundError, ValidationError } from '../../core/errors';
import { getService, listServices } from './repo';
import type { ServiceInput, ServicePatch } from './schemas';

export { listServices, getService } from './repo';
export type { ServiceRow } from './repo';

/**
 * R54: the brands a new service goes to. `allBrands` is every active brand. `brandIds` must be
 * active brands of this business. With neither, a business with one active brand gets that brand
 * and a business with more is refused.
 */
export async function brandsForCreate(
  db: D1Database,
  businessId: number,
  choice: { brandIds?: number[] | undefined; allBrands?: boolean | undefined },
): Promise<(number | null)[]> {
  const brands = await all<{ id: number; active: number; is_default: number }>(
    db,
    'SELECT id, active, is_default FROM brands WHERE business_id = ? ORDER BY is_default DESC, id',
    businessId,
  );
  const active = brands.filter((b) => b.active === 1);
  if (choice.allBrands) return active.length > 0 ? active.map((b) => b.id) : [null];
  if (choice.brandIds && choice.brandIds.length > 0) {
    const ids = [...new Set(choice.brandIds)];
    for (const id of ids) {
      const b = brands.find((x) => x.id === id);
      if (!b) throw new NotFoundError('Brand', id);
      if (b.active !== 1) throw new ValidationError('This brand is turned off. Choose an active brand.');
    }
    return ids;
  }
  if (active.length > 1) throw new ValidationError('Choose a brand, or create the service in all brands.');
  return [active[0]?.id ?? null];
}

/** R54: one row per brand, in one transaction, audited once with the new ids. Returns the first id. */
export async function createService(
  db: D1Database,
  actor: AuditActor,
  input: ServiceInput,
  choice: { brandIds?: number[] | undefined; allBrands?: boolean | undefined } = {},
): Promise<number> {
  const businessId = actorBiz(actor);
  const brandIds = await brandsForCreate(db, businessId, choice);
  const top = await first<{ id: number }>(db, 'SELECT COALESCE(MAX(id), 0) AS id FROM items');
  const ids = brandIds.map((_, i) => (top?.id ?? 0) + 1 + i);
  await transaction(db, [
    ...brandIds.map((brandId, i) =>
      stmt(
        db,
        `INSERT INTO items (id, name_en, name_he, description_en, description_he, unit_price_minor, currency,
           default_quantity_milli, unit, vat_treatment, active, sort_order, business_id, brand_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM items WHERE business_id = ?), ?, ?)`,
        ids[i]!,
        input.nameEn,
        input.nameHe ?? null,
        input.descriptionEn ?? null,
        input.descriptionHe ?? null,
        input.unitPriceMinor,
        input.currency,
        input.defaultQuantityMilli,
        input.unit,
        input.vatTreatment,
        input.active,
        businessId,
        businessId,
        brandId,
      ),
    ),
    auditStatement(db, actor, 'service.create', 'service', ids.length === 1 ? ids[0]! : null, {
      nameEn: input.nameEn,
      ids,
      brandIds,
    }),
  ]);
  return ids[0]!;
}

export async function updateService(db: D1Database, actor: AuditActor, id: number, patch: ServicePatch): Promise<void> {
  const existing = await getService(db, id, actorBiz(actor));
  let brandId = existing.brand_id;
  if (patch.brandId !== undefined && patch.brandId !== existing.brand_id) {
    // R54: a move. Only to an active brand of this business. Sent documents keep their own lines.
    const b = await first<{ id: number; active: number }>(db, 'SELECT id, active FROM brands WHERE id = ? AND business_id = ?', patch.brandId, actorBiz(actor));
    if (!b) throw new NotFoundError('Brand', patch.brandId);
    if (b.active !== 1) throw new ValidationError('This brand is turned off. Choose an active brand.');
    brandId = b.id;
  }
  // R84: hours are priced from the hourly price. Another unit would turn a project price into an hourly one.
  if (existing.unit === 'hour' && patch.unit !== undefined && patch.unit !== 'hour') {
    const open = await first<{ n: number }>(
      db,
      `SELECT (SELECT COUNT(*) FROM time_entries WHERE item_id = ?1 AND billed_document_id IS NULL AND billable = 1) + (SELECT COUNT(*) FROM time_timers WHERE item_id = ?1) AS n`,
      id,
    );
    if ((open?.n ?? 0) > 0) throw new ValidationError('This service has hours that are not billed yet. Bill them before you change the unit.');
  }
  await transaction(db, [
    stmt(
      db,
      `UPDATE items SET name_en = ?, name_he = ?, description_en = ?, description_he = ?, unit_price_minor = ?, currency = ?,
         default_quantity_milli = ?, unit = ?, vat_treatment = ?, active = ?, brand_id = ?, updated_at = ? WHERE id = ?`,
      patch.nameEn ?? existing.name_en,
      patch.nameHe !== undefined ? patch.nameHe : existing.name_he,
      patch.descriptionEn !== undefined ? patch.descriptionEn : existing.description_en,
      patch.descriptionHe !== undefined ? patch.descriptionHe : existing.description_he,
      patch.unitPriceMinor ?? existing.unit_price_minor,
      patch.currency ?? existing.currency,
      patch.defaultQuantityMilli ?? existing.default_quantity_milli,
      patch.unit ?? existing.unit,
      patch.vatTreatment ?? existing.vat_treatment,
      patch.active !== undefined ? (patch.active ? 1 : 0) : existing.active,
      brandId,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'service.update', 'service', id, { fields: Object.keys(patch) }),
  ]);
}

export async function setActive(db: D1Database, actor: AuditActor, id: number, active: boolean): Promise<void> {
  await getService(db, id, actorBiz(actor));
  await transaction(db, [
    stmt(db, 'UPDATE items SET active = ?, updated_at = ? WHERE id = ?', active, nowIso(), id),
    auditStatement(db, actor, active ? 'service.activate' : 'service.archive', 'service', id),
  ]);
}

/** Reassigns sort_order 0..n-1 in the order given. Every existing id must be present, once. */
export async function reorder(db: D1Database, actor: AuditActor, ids: number[]): Promise<void> {
  const existing = await listServices(db, actorBiz(actor));
  const existingIds = new Set(existing.map((r) => r.id));
  if (ids.length !== existing.length || !ids.every((id) => existingIds.has(id)) || new Set(ids).size !== ids.length) {
    throw new ValidationError('Send every service id exactly once.');
  }
  await transaction(db, [
    ...ids.map((id, i) => stmt(db, 'UPDATE items SET sort_order = ?, updated_at = ? WHERE id = ?', i, nowIso(), id)),
    auditStatement(db, actor, 'service.reorder', 'service', null, { ids }),
  ]);
}

/** R57: Delete a service no document points at. A service on a document is switched off instead. */
export async function deleteService(db: D1Database, actor: AuditActor, id: number): Promise<void> {
  const row = await getService(db, id, actorBiz(actor));
  await deleteOrRefuse(db, {
    actor,
    action: 'service.delete',
    entity: 'service',
    id,
    content: row,
    refs: [
      ref('document/documents', 'SELECT COUNT(DISTINCT document_id) AS n FROM document_lines WHERE item_id = ?', id),
      ref('time entry/time entries', 'SELECT COUNT(*) AS n FROM time_entries WHERE item_id = ?', id),
      ref('imported document/imported documents', 'SELECT COUNT(*) AS n FROM external_documents WHERE item_id = ?', id),
    ],
    deletes: [stmt(db, 'DELETE FROM items WHERE id = ? AND business_id = ?', id, actorBiz(actor))],
  });
}
