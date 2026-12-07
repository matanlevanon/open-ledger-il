import { all, first } from '../../core/db';
import { NotFoundError } from '../../core/errors';
import type { ServiceUnit, VatTreatment } from './schemas';

/**
 * A row in `items` (0001_core.sql), extended by migrations/1702_services.sql. The table name
 * stays `items` (document_lines.item_id already references it); "services" is the product name
 * for this screen, per docs/ui-direction.md and the R17 task 5 spec.
 */
export interface ServiceRow {
  id: number;
  name_en: string;
  name_he: string | null;
  description_en: string | null;
  description_he: string | null;
  unit_price_minor: number;
  currency: string;
  default_quantity_milli: number;
  unit: ServiceUnit;
  vat_treatment: VatTreatment;
  active: number;
  sort_order: number;
  /** R54: the brand this service belongs to. Set on every row by migration 5200. */
  brand_id: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * R24: each business has its own services catalog. R54: each service belongs to one brand.
 * With `brandId`, only that brand's services. A row with no brand counts as the default brand.
 */
export async function listServices(db: D1Database, businessId: number, activeOnly = false, brandId?: number | null): Promise<ServiceRow[]> {
  const where = activeOnly ? 'AND active = 1' : '';
  if (brandId) {
    return all<ServiceRow>(
      db,
      `SELECT * FROM items WHERE business_id = ? ${where}
         AND COALESCE(brand_id, (SELECT b.id FROM brands b WHERE b.business_id = items.business_id AND b.is_default = 1)) = ?
       ORDER BY sort_order, id`,
      businessId,
      brandId,
    );
  }
  return all<ServiceRow>(db, `SELECT * FROM items WHERE business_id = ? ${where} ORDER BY sort_order, id`, businessId);
}

export async function getService(db: D1Database, id: number, businessId: number): Promise<ServiceRow> {
  const row = await first<ServiceRow>(db, 'SELECT * FROM items WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Service', id);
  return row;
}
