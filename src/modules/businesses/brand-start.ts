import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { all, first, nowIso, run, stmt, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { BRAND_VALUE_COLUMNS } from './brand-profile';

/**
 * R56 task 3: a new brand "starts from" another brand, and a brand becomes the default.
 *
 * Start from copies every brand-level value of the source brand that the new brand leaves empty,
 * then a copy of each of its payment methods, services, contract templates (the current version)
 * and document designs with the design per group. Ids are new. The copies point at each other:
 * the new brand's default payment methods name the copied methods, its group rows the copied
 * designs. The design tables exist in every Ledger, so the copy needs no paid code.
 */

/** The profile columns a copy fills when the new brand leaves them empty. The name is the user's own. */
const PROFILE_COLUMNS = ['tagline_en', 'tagline_he', 'logo_r2_key', 'email', 'phone', 'website', 'address_en', 'address_he'];
const SKIP = new Set(['id', 'created_at', 'updated_at']);

async function columnsOf(db: D1Database, table: string): Promise<string[]> {
  return (await all<{ name: string }>(db, `SELECT name FROM pragma_table_info('${table}')`)).map((r) => r.name);
}

/** Copies one row of a table, with some columns set. Returns the new id. */
async function copyRow(db: D1Database, table: string, cols: string[], id: number, set: Record<string, string | number | null>): Promise<number> {
  const keep = cols.filter((c) => !SKIP.has(c) && !(c in set));
  const fixed = Object.keys(set);
  const res = await run(
    db,
    `INSERT INTO ${table} (${[...keep, ...fixed].join(', ')}) SELECT ${[...keep, ...fixed.map(() => '?')].join(', ')} FROM ${table} WHERE id = ?`,
    ...fixed.map((k) => set[k]!),
    id,
  );
  return res.lastRowId;
}

export interface StartFromCounts {
  paymentMethods: number;
  services: number;
  templates: number;
  designs: number;
}

export async function startBrandFrom(db: D1Database, actor: AuditActor, brandId: number, fromId: number): Promise<StartFromCounts> {
  const businessId = actorBiz(actor);
  const from = await first<Record<string, string | number | null>>(db, 'SELECT * FROM brands WHERE id = ? AND business_id = ?', fromId, businessId);
  if (!from) throw new NotFoundError('Brand', fromId);
  const target = await first<{ id: number }>(db, 'SELECT id FROM brands WHERE id = ? AND business_id = ?', brandId, businessId);
  if (!target) throw new NotFoundError('Brand', brandId);
  const isDefaultSource = Number(from.is_default) === 1;
  // Rows with no brand belong to the default brand.
  const ofSource = isDefaultSource ? '(brand_id = ? OR brand_id IS NULL)' : 'brand_id = ?';

  // 1. Brand-level values and the profile, where the new brand has none.
  const valueCols = [...PROFILE_COLUMNS, ...Object.values(BRAND_VALUE_COLUMNS).filter((c) => c !== 'payment_method_ids')];
  await run(
    db,
    `UPDATE brands SET ${valueCols.map((c) => `${c} = COALESCE(NULLIF(${c}, ''), (SELECT s.${c} FROM brands s WHERE s.id = ?))`).join(', ')}, updated_at = ?
     WHERE id = ? AND business_id = ?`,
    ...valueCols.map(() => fromId),
    nowIso(),
    brandId,
    businessId,
  );

  // 2. Payment methods, then the default picks pointed at the copies.
  const pmCols = await columnsOf(db, 'payment_methods');
  const methods = await all<{ id: number }>(db, `SELECT id FROM payment_methods WHERE business_id = ? AND ${ofSource} ORDER BY sort_order, id`, businessId, fromId);
  const methodMap = new Map<number, number>();
  for (const m of methods) methodMap.set(m.id, await copyRow(db, 'payment_methods', pmCols, m.id, { brand_id: brandId }));
  const picks = (() => {
    try {
      return (JSON.parse(String(from.payment_method_ids ?? '[]')) as number[]).map((id) => methodMap.get(id)).filter((id): id is number => id !== undefined);
    } catch {
      return [];
    }
  })();
  if (picks.length > 0) {
    await run(db, "UPDATE brands SET payment_method_ids = ? WHERE id = ? AND (payment_method_ids IS NULL OR payment_method_ids = '')", JSON.stringify(picks), brandId);
  }

  // 3. Services.
  const itemCols = await columnsOf(db, 'items');
  const items = await all<{ id: number }>(db, `SELECT id FROM items WHERE business_id = ? AND ${ofSource} ORDER BY sort_order, id`, businessId, fromId);
  for (const i of items) await copyRow(db, 'items', itemCols, i.id, { brand_id: brandId });

  // 4. Contract templates: the template and its current version, as version 1 of the copy.
  const tplCols = await columnsOf(db, 'contract_templates');
  const verCols = await columnsOf(db, 'contract_template_versions');
  const templates = await all<{ id: number; current_version: number }>(
    db,
    `SELECT id, current_version FROM contract_templates WHERE business_id = ? AND active = 1 AND ${ofSource} ORDER BY id`,
    businessId,
    fromId,
  );
  for (const tpl of templates) {
    const copy = await copyRow(db, 'contract_templates', tplCols, tpl.id, { brand_id: brandId, current_version: 1 });
    const version = await first<{ id: number }>(db, 'SELECT id FROM contract_template_versions WHERE template_id = ? AND version = ?', tpl.id, tpl.current_version);
    if (version) await copyRow(db, 'contract_template_versions', verCols, version.id, { template_id: copy, version: 1 });
  }

  // 5. Designs, and the design per group and the default pointed at the copies.
  const designCols = await columnsOf(db, 'document_designs');
  const designs = await all<{ id: number }>(db, 'SELECT id FROM document_designs WHERE business_id = ? AND brand_id = ? AND archived_at IS NULL ORDER BY id', businessId, fromId);
  const designMap = new Map<number, number>();
  for (const d of designs) designMap.set(d.id, await copyRow(db, 'document_designs', designCols, d.id, { brand_id: brandId }));
  const groups = await all<{ group_key: string; design_id: number | null }>(db, 'SELECT group_key, design_id FROM document_design_brand_groups WHERE brand_id = ?', fromId);
  for (const g of groups) {
    const design = g.design_id === null ? null : (designMap.get(g.design_id) ?? null);
    if (design === null) continue;
    await run(
      db,
      `INSERT INTO document_design_brand_groups (business_id, brand_id, group_key, design_id) VALUES (?, ?, ?, ?)
       ON CONFLICT(brand_id, group_key) DO UPDATE SET design_id = excluded.design_id`,
      businessId,
      brandId,
      g.group_key,
      design,
    );
  }

  const counts = { paymentMethods: methods.length, services: items.length, templates: templates.length, designs: designs.length };
  await transaction(db, [auditStatement(db, actor, 'brand.start_from', 'brand', brandId, { from: fromId, ...counts })]);
  return counts;
}

/**
 * R56: another brand becomes the default. Rows with no brand belonged to the old default, so they
 * move to it by name first. The new default fills its empty brand-level values from the old one,
 * so no document prints an empty field after the switch.
 */
export async function setDefaultBrand(db: D1Database, actor: AuditActor, brandId: number): Promise<void> {
  const businessId = actorBiz(actor);
  const brand = await first<{ id: number; active: number; is_default: number }>(db, 'SELECT id, active, is_default FROM brands WHERE id = ? AND business_id = ?', brandId, businessId);
  if (!brand) throw new NotFoundError('Brand', brandId);
  if (brand.is_default === 1) return;
  if (brand.active !== 1) throw new ValidationError('Turn this brand on before you make it the default.');
  const old = await first<{ id: number }>(db, 'SELECT id FROM brands WHERE business_id = ? AND is_default = 1', businessId);
  if (!old) throw new ConflictError('no_default_brand', 'This business has no default brand.');
  const cols = [...PROFILE_COLUMNS, ...Object.values(BRAND_VALUE_COLUMNS)];
  await transaction(db, [
    stmt(db, 'UPDATE contract_templates SET brand_id = ? WHERE business_id = ? AND brand_id IS NULL', old.id, businessId),
    stmt(db, "UPDATE contracts SET brand_id = ? WHERE business_id = ? AND brand_id IS NULL AND status = 'draft'", old.id, businessId),
    stmt(
      db,
      `UPDATE brands SET ${cols.map((c) => `${c} = COALESCE(NULLIF(${c}, ''), (SELECT s.${c} FROM brands s WHERE s.id = ?))`).join(', ')}, updated_at = ?
       WHERE id = ? AND business_id = ?`,
      ...cols.map(() => old.id),
      nowIso(),
      brandId,
      businessId,
    ),
    stmt(db, 'UPDATE brands SET is_default = 0, updated_at = ? WHERE id = ?', nowIso(), old.id),
    stmt(db, 'UPDATE brands SET is_default = 1, updated_at = ? WHERE id = ?', nowIso(), brandId),
    auditStatement(db, actor, 'brand.set_default', 'brand', brandId, { from: old.id }),
  ]);
}
