import { z } from 'zod';
import { type AuditActor, actorBiz, auditAs, auditStatement } from '../../core/audit';
import { all, first, nowIso, run, stmt, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { assertCurrency, parseMajor } from '../../core/money';
import type { Env } from '../../env';
import type { RateSource } from './fx';
import { deleteExpense, getExpense, recordFile, recordGivenExpense, updateExpenseCategoryAndNotes } from './service';
import type { ExpenseFileRow, ExpenseRow } from './types';

/**
 * R75 task 3b: an expense typed by hand, with no file or a file added later, and a series that
 * repeats monthly (home rent paid with post-dated checks). Every month is its own expense and goes
 * through the same recognition as an upload. Every Add has a Delete: one month, or the series.
 */

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const ManualExpenseSchema = z.object({
  supplierName: z.string().trim().min(1, 'Type the supplier.').max(200),
  date: DATE,
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Type an amount, for example 4500.'),
  currency: z.string().default('ILS'),
  categoryId: z.number().int().positive().nullable().optional(),
  description: z.string().trim().max(700).nullable().optional(),
  checkNumber: z.string().trim().max(40).nullable().optional(),
  repeat: z
    .object({
      day: z.number().int().min(1).max(31),
      months: z.number().int().min(1).max(24),
      startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'),
    })
    .nullable()
    .optional(),
});
export type ManualExpenseInput = z.infer<typeof ManualExpenseSchema>;

export interface ManualFile {
  bytes: ArrayBuffer;
  filename: string;
  contentType: string;
}

/** The month `i` months after `start` (YYYY-MM), on `day`, or the month's last day when shorter. */
export function depositDate(start: string, i: number, day: number): string {
  const [y, m] = start.split('-').map(Number) as [number, number];
  const index = y * 12 + (m - 1) + i;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** The check number of month `i`: the first one plus `i`, keeping leading zeros. Not a number: the same text. */
export function checkNumberFor(first: string | null | undefined, i: number): string | null {
  const text = first?.trim();
  if (!text) return null;
  if (!/^\d+$/.test(text)) return i === 0 ? text : null;
  return String(BigInt(text) + BigInt(i)).padStart(text.length, '0');
}

async function oneExpense(env: Env, fx: RateSource, input: ManualExpenseInput, date: string, checkNumber: string | null, actor: AuditActor): Promise<ExpenseRow> {
  const result = await recordGivenExpense(
    env,
    fx,
    { fields: { supplierName: input.supplierName, date, currency: input.currency, amount: input.amount, documentNumber: checkNumber, documentType: checkNumber ? 'check' : null }, note: input.description ?? null, source: 'manual' },
    actor,
  );
  if (result.kind !== 'created') throw new ConflictError('expense_duplicate', 'This expense is already recorded.');
  if (input.categoryId) return updateExpenseCategoryAndNotes(env.DB, result.expense.id, { categoryId: input.categoryId }, actor, { fx });
  return result.expense;
}

async function linkFile(db: D1Database, file: ExpenseFileRow, expenseIds: number[]): Promise<void> {
  if (expenseIds.length === 0) return;
  await transaction(db, [
    ...expenseIds.map((id) => stmt(db, 'UPDATE expenses SET file_id = ?, updated_at = ? WHERE id = ?', file.id, nowIso(), id)),
    stmt(db, 'UPDATE expense_files SET expense_id = ? WHERE id = ?', expenseIds[0], file.id),
  ]);
}

/** Saves one expense, or one per month when `repeat` is given. Returns what it made. */
export async function createManualExpense(
  env: Env,
  fx: RateSource,
  input: ManualExpenseInput,
  file: ManualFile | null,
  actor: AuditActor,
): Promise<{ expenses: ExpenseRow[]; seriesId: number | null }> {
  const currency = assertCurrency(input.currency);
  const amountMinor = parseMajor(input.amount, currency);
  if (amountMinor <= 0) throw new ValidationError('Type an amount above zero.');
  const stored = file ? await recordFile(env, { ...file, source: 'upload' }, actor) : null;

  if (!input.repeat) {
    const expense = await oneExpense(env, fx, input, input.date, input.checkNumber ?? null, actor);
    if (stored) await linkFile(env.DB, stored, [expense.id]);
    return { expenses: [stored ? await getExpense(env.DB, expense.id, actorBiz(actor)) : expense], seriesId: null };
  }

  const { day, months, startMonth } = input.repeat;
  const { lastRowId: seriesId } = await run(
    env.DB,
    `INSERT INTO recurring_expense_series (business_id, supplier_name, amount_minor, currency, day_of_month, months, start_month, file_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    actorBiz(actor),
    input.supplierName,
    amountMinor,
    currency,
    day,
    months,
    startMonth,
    stored?.id ?? null,
  );
  const made: ExpenseRow[] = [];
  for (let i = 0; i < months; i++) made.push(await oneExpense(env, fx, input, depositDate(startMonth, i, day), checkNumberFor(input.checkNumber, i), actor));
  if (stored) await linkFile(env.DB, stored, made.map((e) => e.id));
  // Linked last, so the steps above do not count as an edit of a month.
  await transaction(env.DB, [
    ...made.map((e) => stmt(env.DB, 'UPDATE expenses SET recurring_series_id = ? WHERE id = ?', seriesId, e.id)),
    auditStatement(env.DB, actor, 'expense.series_create', 'recurring_expense_series', seriesId, { months, day, startMonth, amountMinor, currency, file: stored !== null }),
  ]);
  const ids = made.map((e) => e.id);
  const rows = await all<ExpenseRow>(env.DB, `SELECT * FROM expenses WHERE id IN (${ids.map(() => '?').join(', ')}) ORDER BY document_date`, ...ids);
  return { expenses: rows, seriesId };
}

/** Adds a file to an expense that has none. */
export async function attachExpenseFile(env: Env, id: number, file: ManualFile, actor: AuditActor): Promise<ExpenseRow> {
  const expense = await getExpense(env.DB, id, actorBiz(actor));
  if (expense.file_id) throw new ConflictError('expense_has_file', 'This expense already has a file.');
  const stored = await recordFile(env, { ...file, source: 'upload' }, actor);
  if (!stored) throw new ConflictError('expense_file_failed', 'The file could not be stored.');
  await linkFile(env.DB, stored, [id]);
  await auditAs(env.DB, actor, 'expense.file_attach', 'expense', id, { filename: file.filename });
  return getExpense(env.DB, id, actorBiz(actor));
}

export interface SeriesMonth {
  id: number;
  date: string | null;
  status: string;
  edited: boolean;
  checkNumber: string | null;
}

export interface SeriesView {
  id: number;
  supplierName: string;
  amountMinor: number;
  currency: string;
  day: number;
  months: SeriesMonth[];
}

export async function getSeries(db: D1Database, id: number, businessId: number): Promise<SeriesView> {
  const row = await first<{ id: number; supplier_name: string; amount_minor: number; currency: string; day_of_month: number }>(
    db,
    'SELECT id, supplier_name, amount_minor, currency, day_of_month FROM recurring_expense_series WHERE id = ? AND business_id = ?',
    id,
    businessId,
  );
  if (!row) throw new NotFoundError('Series');
  const months = await all<{ id: number; document_date: string | null; status: string; series_edited: number; document_number: string | null }>(
    db,
    'SELECT id, document_date, status, series_edited, document_number FROM expenses WHERE recurring_series_id = ? AND business_id = ? ORDER BY document_date, id',
    id,
    businessId,
  );
  return {
    id: row.id,
    supplierName: row.supplier_name,
    amountMinor: row.amount_minor,
    currency: row.currency,
    day: row.day_of_month,
    months: months.map((m) => ({ id: m.id, date: m.document_date, status: m.status, edited: m.series_edited === 1, checkNumber: m.document_number })),
  };
}

/**
 * Deletes the series. Months not changed on their own go. Months changed on their own stay, as
 * plain expenses. A month that cannot be deleted (filed) stays too, and is listed.
 */
export async function deleteSeries(db: D1Database, fx: RateSource, id: number, actor: AuditActor): Promise<{ deleted: number[]; kept: number[] }> {
  const series = await getSeries(db, id, actorBiz(actor));
  const deleted: number[] = [];
  const kept: number[] = [];
  for (const m of series.months) {
    if (m.edited) {
      kept.push(m.id);
      continue;
    }
    try {
      await deleteExpense(db, m.id, actor, fx);
      deleted.push(m.id);
    } catch (err) {
      if (err instanceof ConflictError) kept.push(m.id);
      else throw err;
    }
  }
  await transaction(db, [
    stmt(db, 'UPDATE expenses SET recurring_series_id = NULL WHERE recurring_series_id = ?', id),
    stmt(db, 'DELETE FROM recurring_expense_series WHERE id = ?', id),
    auditStatement(db, actor, 'expense.series_delete', 'recurring_expense_series', id, { deleted, kept }),
  ]);
  return { deleted, kept };
}
