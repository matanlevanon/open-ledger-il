import { auditStatement } from '../../core/audit';
import { all, stmt, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { type Ctx, bizOf, createDraft, deleteDraft } from '../documents/service';
import { draftInput } from '../documents/schemas';
import { ENTRY_SQL, type EntryRow, type EntryView, entryView, hoursAmount, hoursMilli, rounding } from './service';

/** The document hours are billed on. The owner turns it into a receipt or an invoice as usual. */
const BILL_TYPE = 'PR';

export interface UnbilledGroup {
  key: string;
  clientId: number;
  clientNameEn: string | null;
  clientNameHe: string | null;
  brandId: number | null;
  currency: string;
  minutes: number;
  amountMinor: number;
  entries: EntryView[];
}

const groupKey = (e: EntryRow) => `${e.client_id}:${e.brand_id ?? 0}:${e.currency}`;

export interface BillLine {
  itemId: number;
  minutes: number;
  rateMinor: number;
  amountMinor: number;
}

/** One line per service. The amount is the document line's own, so the preview and the draft agree. */
export function billLines(entries: Pick<EntryView, 'itemId' | 'billMinutes' | 'rateMinor'>[]): BillLine[] {
  const byItem = new Map<number, BillLine>();
  for (const e of entries) {
    const line = byItem.get(e.itemId) ?? { itemId: e.itemId, minutes: 0, rateMinor: e.rateMinor, amountMinor: 0 };
    line.minutes += e.billMinutes;
    line.amountMinor = hoursAmount(line.minutes, line.rateMinor);
    byItem.set(e.itemId, line);
  }
  return [...byItem.values()];
}

/** Every billable hour with no document, by client, brand and currency: what one document can hold. */
export async function unbilledGroups(db: D1Database, businessId: number, showPeople: boolean): Promise<UnbilledGroup[]> {
  const rule = await rounding(db, businessId);
  const rows = await all<EntryRow>(db, `${ENTRY_SQL} WHERE e.business_id = ? AND e.billable = 1 AND e.billed_document_id IS NULL ORDER BY e.work_date DESC, e.id DESC`, businessId);
  const groups = new Map<string, UnbilledGroup>();
  for (const r of rows) {
    const key = groupKey(r);
    const g = groups.get(key) ?? {
      key,
      clientId: r.client_id,
      clientNameEn: r.client_name_en,
      clientNameHe: r.client_name_he,
      brandId: r.brand_id,
      currency: r.currency,
      minutes: 0,
      amountMinor: 0,
      entries: [],
    };
    const view = entryView(r, rule, showPeople);
    g.entries.push(view);
    g.minutes += view.billMinutes;
    groups.set(key, g);
  }
  for (const g of groups.values()) g.amountMinor = billLines(g.entries).reduce((s, l) => s + l.amountMinor, 0);
  return [...groups.values()].sort((a, b) => b.amountMinor - a.amountMinor);
}

/** The named entries of this business, in work order. A list goes in as JSON, past D1's limit of 100 values. */
export async function entriesByIds(db: D1Database, businessId: number, ids: number[]): Promise<EntryRow[]> {
  return all<EntryRow>(db, `${ENTRY_SQL} WHERE e.business_id = ? AND e.id IN (SELECT value FROM json_each(?)) ORDER BY e.work_date, e.started_at, e.id`, businessId, JSON.stringify(ids));
}

/** Makes a payment request draft from the ticked hours and locks them to it. */
export async function billHours(ctx: Ctx, input: { entryIds: number[]; attachTimesheet: boolean }): Promise<number> {
  const { db, actor } = ctx;
  const businessId = bizOf(ctx);
  const ids = [...new Set(input.entryIds)];
  const rows = await entriesByIds(db, businessId, ids);
  if (rows.length !== ids.length) throw new NotFoundError('Time entry', ids.find((id) => !rows.some((r) => r.id === id)) ?? '');
  if (rows.some((r) => r.billed_document_id !== null)) throw changed();
  if (rows.some((r) => r.billable !== 1)) throw new ValidationError('Hours marked not billable stay out of a document.');
  if (new Set(rows.map(groupKey)).size !== 1) throw new ValidationError('One document holds the hours of one client, in one brand and one currency.');

  const rule = await rounding(db, businessId);
  const views = rows.map((r) => entryView(r, rule));
  const one = rows[0]!;
  const services = await all<{ id: number; name_en: string; name_he: string | null; description_en: string | null; description_he: string | null }>(
    db,
    'SELECT id, name_en, name_he, description_en, description_he FROM items WHERE business_id = ?',
    businessId,
  );
  const lines = billLines(views).map((l) => {
    const s = services.find((x) => x.id === l.itemId)!;
    return {
      description: s.name_en,
      descriptionHe: s.name_he,
      detail: s.description_en,
      detailHe: s.description_he,
      itemId: l.itemId,
      quantityMilli: hoursMilli(l.minutes),
      unitPriceMinor: l.rateMinor,
    };
  });
  const documentId = await createDraft(ctx, draftInput.parse({ type: BILL_TYPE, clientId: one.client_id, currency: one.currency, brandId: one.brand_id, lines }));

  // The entries lock only while they are still open and still what was priced. Anything else, and the draft goes.
  const priced = JSON.stringify(views.map((v) => ({ id: v.id, m: v.minutes, b: v.billMinutes, r: v.rateMinor, i: v.itemId, c: v.clientId })));
  try {
    const [locked] = await transaction(db, [
      stmt(
        db,
        `UPDATE time_entries SET billed_document_id = ?, billed_minutes = p.b, billed_rate_minor = p.r
           FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.m') AS m, json_extract(value, '$.b') AS b, json_extract(value, '$.r') AS r,
                        json_extract(value, '$.i') AS i, json_extract(value, '$.c') AS c FROM json_each(?)) AS p
          WHERE time_entries.id = p.id AND time_entries.billed_document_id IS NULL AND time_entries.billable = 1
            AND time_entries.minutes = p.m AND time_entries.item_id = p.i AND time_entries.client_id = p.c`,
        documentId,
        priced,
      ),
      stmt(db, 'INSERT INTO document_timesheets (document_id, attach) VALUES (?, ?)', documentId, input.attachTimesheet),
      auditStatement(db, actor, 'time.bill', 'document', documentId, { entries: ids.length, minutes: views.reduce((s, v) => s + v.billMinutes, 0) }),
    ]);
    if (locked?.meta.changes !== ids.length) throw changed();
  } catch (err) {
    // Deleting the draft opens whatever it did lock.
    await deleteDraft(ctx, documentId);
    throw err;
  }
  return documentId;
}

const changed = () => new ConflictError('time_changed', 'Some of these hours changed or are already on a document. Reload and try again.');
