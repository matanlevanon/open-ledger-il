import { all, first } from '../../core/db';
import { NotFoundError } from '../../core/errors';

/**
 * R55: a client group or a brand name typed by a person or a tool, matched to a brand. The same
 * rule as migration 5500: case and spaces ignored, and a name matches a brand when one starts with
 * the other ("Open Ledger" matches "Open Ledger IL"). An exact match wins over a prefix, then the
 * closest length, then the oldest brand. Only turned-on brands match.
 */

export interface NamedBrand {
  id: number;
  name_en: string | null;
  name_he: string | null;
}

const norm = (s: string | null | undefined) => (s ?? '').trim().replace(/ /g, '').toLowerCase();

export function matchBrandName(brands: readonly NamedBrand[], name: string): number | null {
  const want = norm(name);
  if (!want) return null;
  let best: { id: number; exact: boolean; gap: number } | null = null;
  for (const b of brands) {
    for (const raw of [b.name_en, b.name_he]) {
      const have = norm(raw);
      if (!have || !(have.startsWith(want) || want.startsWith(have))) continue;
      const cand = { id: b.id, exact: have === want, gap: Math.abs(have.length - want.length) };
      const better =
        !best ||
        (cand.exact && !best.exact) ||
        (cand.exact === best.exact && (cand.gap < best.gap || (cand.gap === best.gap && cand.id < best.id)));
      if (better) best = cand;
    }
  }
  return best?.id ?? null;
}

export async function activeBrands(db: D1Database, businessId: number): Promise<NamedBrand[]> {
  return all<NamedBrand>(db, 'SELECT id, name_en, name_he FROM brands WHERE business_id = ? AND active = 1 ORDER BY id', businessId);
}

/** A brand by name, or null. */
export async function brandByName(db: D1Database, businessId: number, name: string): Promise<number | null> {
  return matchBrandName(await activeBrands(db, businessId), name);
}

/** A brand by id or by name. An id of another business, or a name with no match, is not found. */
export async function brandByIdOrName(db: D1Database, businessId: number, ref: string | number): Promise<number> {
  const asId = typeof ref === 'number' ? ref : /^\d+$/.test(ref.trim()) ? Number(ref.trim()) : null;
  if (asId !== null) {
    const row = await first<{ id: number }>(db, 'SELECT id FROM brands WHERE id = ? AND business_id = ?', asId, businessId);
    if (row) return row.id;
  }
  const byName = typeof ref === 'string' ? await brandByName(db, businessId, ref) : null;
  if (byName === null) throw new NotFoundError('Brand', String(ref));
  return byName;
}

/** The warning a client create or update gives for a group that names no brand. */
export function unmatchedGroupWarning(group: string): string {
  return `No brand matches the group "${group}". The client keeps its brand.`;
}

/**
 * R55: the SQL condition for "clients of these brands". A client with no home brand belongs to the
 * default brand. Empty list: every brand, no condition.
 */
export async function brandsCondition(db: D1Database, businessId: number, ids: readonly number[]): Promise<{ sql: string; params: number[] } | null> {
  if (ids.length === 0) return null;
  const def = await first<{ id: number }>(db, 'SELECT id FROM brands WHERE business_id = ? AND is_default = 1', businessId);
  const marks = ids.map(() => '?').join(', ');
  const withDefault = def !== null && ids.includes(def.id);
  return { sql: withDefault ? `(brand_id IN (${marks}) OR brand_id IS NULL)` : `brand_id IN (${marks})`, params: [...ids] };
}

/** "1,2,3" to ids. Anything not a positive whole number is dropped. */
export function parseBrandIds(raw: string | undefined | null): number[] {
  return (raw ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
}
