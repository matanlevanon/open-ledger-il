import { z } from 'zod';
import { type AuditActor, auditStatement } from '../../core/audit';
import { all, first, nowIso, run, stmt, transaction } from '../../core/db';
import { ConfigError, ConflictError, NotFoundError } from '../../core/errors';

/**
 * R74: when a report or a payment is due. The Tax Authority publishes the dates of each year, and
 * tax_deadlines holds them. A period with no published date takes the legal day of the next
 * month, moved from Friday, Saturday or Sunday to Monday, and is marked estimated. Holidays are
 * not computed.
 */
export const DEADLINE_KINDS = ['vat_periodic', 'vat_detailed', 'income_tax_advance', 'withholding'] as const;
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];

export interface Deadline {
  date: string;
  estimated: boolean;
  sourceUrl: string | null;
}

/** The legal day of the month after the period. Friday, Saturday and Sunday move to Monday. */
export function legalDeadline(period: string, day: number): string {
  const d = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(4)), day));
  const move = { 5: 3, 6: 2, 0: 1 }[d.getUTCDay()] ?? 0;
  d.setUTCDate(d.getUTCDate() + move);
  return d.toISOString().slice(0, 10);
}

/** `period` is YYYYMM. A bimonthly reporter passes its even month. */
export async function deadlineOf(db: D1Database, period: string, kind: DeadlineKind): Promise<Deadline> {
  const row = await first<{ due_date: string; source_url: string | null }>(db, 'SELECT due_date, source_url FROM tax_deadlines WHERE period = ? AND kind = ?', period, kind);
  if (row) return { date: row.due_date, estimated: false, sourceUrl: row.source_url };
  const legal = await first<{ day: number }>(
    db,
    'SELECT day FROM tax_deadline_days WHERE kind = ? AND effective_from <= ? ORDER BY effective_from DESC LIMIT 1',
    kind,
    `${period.slice(0, 4)}-${period.slice(4)}-01`,
  );
  if (!legal) throw new ConfigError(`No legal day is set for ${kind}.`);
  return { date: legalDeadline(period, legal.day), estimated: true, sourceUrl: null };
}

/** The periodic VAT report of one business. One that files the detailed report files both on its date. */
export async function vatDeadline(db: D1Database, businessId: number, period: string): Promise<Deadline> {
  const row = await first<{ vat_detailed_track: number }>(db, 'SELECT vat_detailed_track FROM businesses WHERE id = ?', businessId);
  return deadlineOf(db, period, row?.vat_detailed_track === 1 ? 'vat_detailed' : 'vat_periodic');
}

// ---------------------------------------------------------------------------
// Settings > Tax deadlines
// ---------------------------------------------------------------------------

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
export const DeadlineInput = z.object({
  period: z.string().regex(/^\d{4}(0[1-9]|1[0-2])$/, 'Use YYYYMM.'),
  kind: z.enum(DEADLINE_KINDS),
  dueDate: date,
  sourceUrl: z.string().trim().url().startsWith('https://').max(1000).nullable().optional(),
  publishedOn: date.nullable().optional(),
});
export type DeadlineInput = z.infer<typeof DeadlineInput>;

export interface DeadlineRow {
  id: number;
  period: string;
  kind: DeadlineKind;
  due_date: string;
  source_url: string | null;
  published_on: string | null;
}

export async function listDeadlines(db: D1Database, year: number): Promise<{ year: number; years: number[]; deadlines: DeadlineRow[] }> {
  const [deadlines, years] = await Promise.all([
    all<DeadlineRow>(db, 'SELECT id, period, kind, due_date, source_url, published_on FROM tax_deadlines WHERE period LIKE ? ORDER BY period, kind', `${year}%`),
    all<{ y: string }>(db, 'SELECT DISTINCT substr(period, 1, 4) AS y FROM tax_deadlines ORDER BY y DESC'),
  ]);
  return { year, years: years.map((r) => Number(r.y)), deadlines };
}

async function taken(db: D1Database, input: DeadlineInput, id: number): Promise<void> {
  if (await first(db, 'SELECT id FROM tax_deadlines WHERE period = ? AND kind = ? AND id != ?', input.period, input.kind, id)) {
    throw new ConflictError('deadline_exists', 'This month already has a date of this kind. Edit it.');
  }
}

export async function addDeadline(db: D1Database, actor: AuditActor, input: DeadlineInput): Promise<void> {
  await taken(db, input, 0);
  await transaction(db, [
    stmt(db, 'INSERT INTO tax_deadlines (period, kind, due_date, source_url, published_on) VALUES (?, ?, ?, ?, ?)', input.period, input.kind, input.dueDate, input.sourceUrl ?? null, input.publishedOn ?? null),
    auditStatement(db, actor, 'tax_deadline.add', 'tax_deadline', `${input.period}:${input.kind}`, input),
  ]);
}

export async function saveDeadline(db: D1Database, actor: AuditActor, id: number, input: DeadlineInput): Promise<void> {
  if (!(await first(db, 'SELECT id FROM tax_deadlines WHERE id = ?', id))) throw new NotFoundError('Deadline', id);
  await taken(db, input, id);
  await transaction(db, [
    stmt(
      db,
      'UPDATE tax_deadlines SET period = ?, kind = ?, due_date = ?, source_url = ?, published_on = ?, updated_at = ? WHERE id = ?',
      input.period,
      input.kind,
      input.dueDate,
      input.sourceUrl ?? null,
      input.publishedOn ?? null,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'tax_deadline.save', 'tax_deadline', `${input.period}:${input.kind}`, input),
  ]);
}

export async function deleteDeadline(db: D1Database, actor: AuditActor, id: number): Promise<void> {
  const row = await first<DeadlineRow>(db, 'SELECT id, period, kind, due_date, source_url, published_on FROM tax_deadlines WHERE id = ?', id);
  if (!row) throw new NotFoundError('Deadline', id);
  await run(db, 'DELETE FROM tax_deadlines WHERE id = ?', id);
  await transaction(db, [auditStatement(db, actor, 'tax_deadline.delete', 'tax_deadline', `${row.period}:${row.kind}`, { deleted: row })]);
}
