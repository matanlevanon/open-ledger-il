import { run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { OWNER_ACTOR, db } from '../../helpers';

/** Business `id` charges VAT, with a client and a supplier. Business 1 exists: it is switched. */
export async function vatBusiness(id: number, reporting: 'monthly' | 'bimonthly' = 'bimonthly'): Promise<void> {
  if (id !== 1) await run(db(), "INSERT INTO businesses (id, name_en, name_he, tax_id) VALUES (?, ?, 'עסק', '514713288')", id, `Business ${id}`);
  await run(db(), "UPDATE businesses SET entity_type = 'osek_murshe', vat_reporting = ?, tax_id = '514713288' WHERE id = ?", reporting, id);
  if (id !== 1) await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (?, 'patur', '2020-01-01')", id);
  await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from, note) VALUES (?, 'murshe', '2025-01-01', 'already registered')", id);
  for (const t of ['305', '330']) await run(db(), 'INSERT OR IGNORE INTO series (id, business_id, doc_type, name_en) VALUES (?, ?, ?, ?)', seriesOf(id, t), id, t, t);
}

const seriesOf = (id: number, type: string) => (id === 1 ? type : `b${id}-${type}`);

export async function invoice(id: number, date: string, beforeVat: number, vat: number, type = '305'): Promise<number> {
  const { lastRowId } = await run(
    db(),
    `INSERT INTO documents (business_id, type, series_id, date, currency, subtotal_minor, vat_rate_bp, vat_amount_minor, total_minor) VALUES (?, ?, ?, ?, 'ILS', ?, ?, ?, ?)`,
    id,
    type,
    seriesOf(id, type),
    date,
    beforeVat,
    vat === 0 ? null : 1800,
    vat,
    beforeVat + vat,
  );
  await run(db(), "INSERT INTO document_lines (document_id, position, description_en, unit_price_minor, line_total_minor) VALUES (?, 1, 'Work', ?, ?)", lastRowId, beforeVat, beforeVat);
  await finalizeDocument(db(), lastRowId, { actor: OWNER_ACTOR });
  return lastRowId;
}

export async function vatExpense(id: number, date: string, vat: number, status = 'filed'): Promise<number> {
  const { lastRowId } = await run(
    db(),
    `INSERT INTO expenses (business_id, status, document_date, currency, amount_minor, vat_amount_minor, amount_ils_minor, rates_source, vat_deductible_minor, recognized_it_minor)
     VALUES (?, ?, ?, 'ILS', ?, ?, ?, 'category', ?, 0)`,
    id,
    status,
    date,
    vat * 8,
    vat,
    vat * 8,
    vat,
  );
  return lastRowId;
}
