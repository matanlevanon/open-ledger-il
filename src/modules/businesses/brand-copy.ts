import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { all, first, nowIso, stmt, transaction } from '../../core/db';
import { NotFoundError, ValidationError } from '../../core/errors';

/**
 * R57 task 1: copy chosen items from another brand of the same business. A copy is a new,
 * independent row of the target brand. Nothing links back to the source, so editing either side
 * never changes the other. Design files are content-addressed in R2, so a copied design shares
 * them and nothing is stored twice. One batch per copy action, audited once.
 *
 * New ids are picked before the batch (the highest id plus one, and up). A write that lands in
 * between makes the batch fail on the primary key, and nothing is copied.
 */

export const COPY_KINDS = ['paymentMethods', 'services', 'workOrderServices', 'templates', 'designs'] as const;
export type CopyKind = (typeof COPY_KINDS)[number];

interface KindDef {
  table: string;
  /** The SQL that gives an item's name. */
  name: string;
  /** Extra condition for the items a brand lists. */
  where: string;
}

const KINDS: Record<CopyKind, KindDef> = {
  paymentMethods: { table: 'payment_methods', name: 'display_name', where: '1 = 1' },
  services: { table: 'items', name: "COALESCE(NULLIF(name_en, ''), name_he, '')", where: 'active = 1' },
  workOrderServices: { table: 'contract_services', name: "COALESCE(NULLIF(name_en, ''), name_he, '')", where: 'active = 1' },
  templates: { table: 'contract_templates', name: 'name', where: 'active = 1' },
  designs: { table: 'document_designs', name: 'name', where: 'archived_at IS NULL' },
};

const SKIP = new Set(['id', 'created_at', 'updated_at']);

export interface CopyItem {
  id: number;
  name: string;
  /** The target brand already has an item of this name. The list starts with it unticked. */
  alreadyHere: boolean;
}

interface BrandRow {
  id: number;
  is_default: number;
}

async function brandOf(db: D1Database, businessId: number, id: number): Promise<BrandRow> {
  const brand = await first<BrandRow>(db, 'SELECT id, is_default FROM brands WHERE id = ? AND business_id = ?', id, businessId);
  if (!brand) throw new NotFoundError('Brand', id);
  return brand;
}

/** Rows with no brand belong to the default brand. */
const ofBrand = (b: BrandRow) => (b.is_default === 1 ? '(brand_id = ? OR brand_id IS NULL)' : 'brand_id = ?');

async function columnsOf(db: D1Database, table: string): Promise<string[]> {
  return (await all<{ name: string }>(db, `SELECT name FROM pragma_table_info('${table}')`)).map((r) => r.name);
}

async function itemsOf(db: D1Database, businessId: number, brand: BrandRow, kind: CopyKind): Promise<{ id: number; name: string }[]> {
  const k = KINDS[kind];
  return all<{ id: number; name: string }>(
    db,
    `SELECT id, ${k.name} AS name FROM ${k.table} WHERE business_id = ? AND ${ofBrand(brand)} AND ${k.where} ORDER BY ${kind === 'templates' || kind === 'designs' ? 'id' : 'sort_order, id'}`,
    businessId,
    brand.id,
  );
}

const norm = (s: string) => s.trim().toLowerCase();

/** The source brand's items of one kind, each marked when the target already has its name. */
export async function listCopySource(db: D1Database, businessId: number, targetId: number, sourceId: number, kind: CopyKind): Promise<CopyItem[]> {
  if (targetId === sourceId) throw new ValidationError('Pick another brand to copy from.');
  const target = await brandOf(db, businessId, targetId);
  const source = await brandOf(db, businessId, sourceId);
  const here = new Set((await itemsOf(db, businessId, target, kind)).map((i) => norm(i.name)));
  return (await itemsOf(db, businessId, source, kind)).map((i) => ({ id: i.id, name: i.name, alreadyHere: here.has(norm(i.name)) }));
}

async function nextId(db: D1Database, table: string): Promise<number> {
  const row = await first<{ n: number | null }>(db, `SELECT MAX(id) AS n FROM ${table}`);
  return (row?.n ?? 0) + 1;
}

/** One INSERT ... SELECT that copies a row with a new id and some columns set. */
function copyStmt(db: D1Database, table: string, cols: string[], id: number, set: Record<string, string | number | null>): D1PreparedStatement {
  const keep = cols.filter((c) => !SKIP.has(c) && !(c in set));
  const fixed = Object.keys(set);
  return stmt(
    db,
    `INSERT INTO ${table} (${[...keep, ...fixed].join(', ')}) SELECT ${[...keep, ...fixed.map(() => '?')].join(', ')} FROM ${table} WHERE id = ?`,
    ...fixed.map((k) => set[k]!),
    id,
  );
}

export interface CopyResult {
  kind: CopyKind;
  /** The new ids, in the order of the source ids. */
  ids: number[];
}

/** Copies the ticked items of one kind from the source brand to the target brand. */
export async function copyFromBrand(db: D1Database, actor: AuditActor, targetId: number, sourceId: number, kind: CopyKind, ids: number[]): Promise<CopyResult> {
  const businessId = actorBiz(actor);
  if (targetId === sourceId) throw new ValidationError('Pick another brand to copy from.');
  await brandOf(db, businessId, targetId);
  const source = await brandOf(db, businessId, sourceId);
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) throw new ValidationError('Tick at least one item to copy.');
  const offered = new Set((await itemsOf(db, businessId, source, kind)).map((i) => i.id));
  const foreign = wanted.filter((id) => !offered.has(id));
  if (foreign.length > 0) throw new NotFoundError('Item', foreign[0]!);

  const k = KINDS[kind];
  const cols = await columnsOf(db, k.table);
  const statements: D1PreparedStatement[] = [];
  const newIds: number[] = [];
  let id = await nextId(db, k.table);

  if (kind === 'templates') {
    const verCols = await columnsOf(db, 'contract_template_versions');
    let verId = await nextId(db, 'contract_template_versions');
    for (const src of wanted) {
      const tpl = (await first<{ current_version: number }>(db, 'SELECT current_version FROM contract_templates WHERE id = ?', src))!;
      const version = await first<{ id: number }>(db, 'SELECT id FROM contract_template_versions WHERE template_id = ? AND version = ?', src, tpl.current_version);
      statements.push(copyStmt(db, k.table, cols, src, { id, brand_id: targetId, current_version: 1 }));
      if (version) statements.push(copyStmt(db, 'contract_template_versions', verCols, version.id, { id: verId++, template_id: id, version: 1 }));
      newIds.push(id++);
    }
  } else if (kind === 'workOrderServices') {
    const itemCols = await columnsOf(db, 'contract_service_items');
    let itemId = await nextId(db, 'contract_service_items');
    for (const src of wanted) {
      statements.push(copyStmt(db, k.table, cols, src, { id, brand_id: targetId }));
      const items = await all<{ id: number }>(db, 'SELECT id FROM contract_service_items WHERE service_id = ? ORDER BY sort_order, id', src);
      for (const item of items) statements.push(copyStmt(db, 'contract_service_items', itemCols, item.id, { id: itemId++, service_id: id }));
      newIds.push(id++);
    }
  } else {
    for (const src of wanted) {
      statements.push(copyStmt(db, k.table, cols, src, { id, brand_id: targetId }));
      newIds.push(id++);
    }
  }

  statements.push(auditStatement(db, actor, 'brand.copy_from', 'brand', targetId, { from: sourceId, kind, sourceIds: wanted, newIds }));
  await transaction(db, statements);
  return { kind, ids: newIds };
}

/**
 * R57: the Profile tab's "Copy from another brand" fills the form, and Save brings the logo and
 * the signature image along. The image files are shared, so only the keys are copied. An image
 * the source has none of leaves this brand's own.
 */
export async function copyBrandImages(db: D1Database, actor: AuditActor, targetId: number, sourceId: number): Promise<void> {
  const businessId = actorBiz(actor);
  if (targetId === sourceId) return;
  await brandOf(db, businessId, targetId);
  await brandOf(db, businessId, sourceId);
  await transaction(db, [
    stmt(
      db,
      `UPDATE brands SET
         logo_r2_key = COALESCE((SELECT s.logo_r2_key FROM brands s WHERE s.id = ?), logo_r2_key),
         signature_r2_key = COALESCE((SELECT s.signature_r2_key FROM brands s WHERE s.id = ?), signature_r2_key),
         updated_at = ?
       WHERE id = ? AND business_id = ?`,
      sourceId,
      sourceId,
      nowIso(),
      targetId,
      businessId,
    ),
    auditStatement(db, actor, 'brand.copy_images', 'brand', targetId, { from: sourceId }),
  ]);
}
