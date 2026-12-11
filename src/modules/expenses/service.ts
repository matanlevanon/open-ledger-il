import { categoryUsableIn } from './categories';
import type { AuditActor } from '../../core/audit';
import { readBusinessSetting, settingKey } from '../../core/business';
import { auditAs, auditStatement, actorBiz } from '../../core/audit';
import { all, first, nowIso, run, stmt, todayIsrael, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { deleteOrRefuse, ref } from '../../core/deletion';
import { type Currency, assertCurrency, formatMinor, parseMajor } from '../../core/money';
import type { Env } from '../../env';
import { ProviderBusyError } from '../ai';
import type { DriveSource } from './drive';
import { htmlToText, r2KeyFor, readFile, sha256Hex, storeFile } from './files';
import { type RateSource, convertToIls, convertWithRate } from './fx';
import type { Extractor } from './extractor';
import type { Warning } from './recognition';
import { type RatesChange, type RatesSource, RecognitionContext, computeExpense, percentToBp, refreshGifts, refreshRecognition } from './recognition-service';
import {
  type CategoryInput,
  type CategoryRow,
  type ExpenseFileRow,
  type ExpenseRow,
  type ExpenseStatus,
  type ExpenseUpdate,
  type ExtractedExpense,
  type StatusUpdate,
  type SupplierInput,
  type SupplierRow,
} from './types';

export interface Deps {
  drive: DriveSource;
  extractor: Extractor;
  fx: RateSource;
  /** R35: calls to the email gateway. Tests pass a fake. */
  gatewayFetch?: typeof fetch;
}

// ---------------------------------------------------------------------------
// Suppliers and categories
// ---------------------------------------------------------------------------

/** R24: suppliers, files and expenses belong to one business. Categories are shared. */
export async function listSuppliers(db: D1Database, businessId: number): Promise<SupplierRow[]> {
  return all<SupplierRow>(db, 'SELECT * FROM suppliers WHERE business_id = ? ORDER BY name', businessId);
}

export async function createSupplier(db: D1Database, input: SupplierInput, actor: AuditActor): Promise<SupplierRow> {
  const { lastRowId } = await run(
    db,
    `INSERT INTO suppliers (name, tax_id, country, default_category_id, default_currency, notes, business_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    input.name,
    input.taxId ?? null,
    input.country ?? 'IL',
    input.defaultCategoryId ?? null,
    input.defaultCurrency ?? 'ILS',
    input.notes ?? null,
    actorBiz(actor),
  );
  const row = (await first<SupplierRow>(db, 'SELECT * FROM suppliers WHERE id = ?', lastRowId))!;
  await auditAs(db, actor, 'supplier.create', 'supplier', lastRowId, { name: input.name });
  return row;
}

export async function updateSupplier(db: D1Database, id: number, input: Partial<SupplierInput>, actor: AuditActor): Promise<SupplierRow> {
  const existing = await first<SupplierRow>(db, 'SELECT * FROM suppliers WHERE id = ? AND business_id = ?', id, actorBiz(actor));
  if (!existing) throw new NotFoundError('Supplier', id);
  await transaction(db, [
    stmt(
      db,
      `UPDATE suppliers SET name = ?, tax_id = ?, country = ?, default_category_id = ?, default_currency = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      input.name ?? existing.name,
      input.taxId !== undefined ? input.taxId : existing.tax_id,
      input.country ?? existing.country,
      input.defaultCategoryId !== undefined ? input.defaultCategoryId : existing.default_category_id,
      input.defaultCurrency ?? existing.default_currency,
      input.notes !== undefined ? input.notes : existing.notes,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'supplier.update', 'supplier', id, input),
  ]);
  return (await first<SupplierRow>(db, 'SELECT * FROM suppliers WHERE id = ?', id))!;
}

/** R48 task 6: a category the business has hidden, or another business's own, is refused. */
async function assertCategoryUsable(db: D1Database, businessId: number, categoryId: number): Promise<void> {
  if (!(await categoryUsableIn(db, businessId, categoryId))) throw new ValidationError('Pick one of this business\'s expense categories.');
}

export async function listCategories(db: D1Database, includeInactive = false): Promise<CategoryRow[]> {
  return all<CategoryRow>(
    db,
    includeInactive
      ? "SELECT * FROM expense_categories WHERE key NOT GLOB 'b[0-9]*:*' ORDER BY sort_order, name_en"
      : "SELECT * FROM expense_categories WHERE active = 1 AND key NOT GLOB 'b[0-9]*:*' ORDER BY sort_order, name_en",
  );
}

export async function createCategory(db: D1Database, input: CategoryInput, actor: AuditActor): Promise<CategoryRow> {
  const { lastRowId } = await run(
    db,
    'INSERT INTO expense_categories (key, name_en, sort_order) VALUES (?, ?, ?)',
    input.key,
    input.nameEn,
    input.sortOrder ?? 0,
  );
  await auditAs(db, actor, 'category.create', 'expense_category', lastRowId, input);
  return (await first<CategoryRow>(db, 'SELECT * FROM expense_categories WHERE id = ?', lastRowId))!;
}

export async function updateCategory(
  db: D1Database,
  id: number,
  input: { nameEn?: string; sortOrder?: number; active?: boolean },
  actor: AuditActor,
): Promise<CategoryRow> {
  const existing = await first<CategoryRow>(db, 'SELECT * FROM expense_categories WHERE id = ?', id);
  if (!existing) throw new NotFoundError('Category', id);
  await transaction(db, [
    stmt(
      db,
      'UPDATE expense_categories SET name_en = ?, sort_order = ?, active = ?, updated_at = ? WHERE id = ?',
      input.nameEn ?? existing.name_en,
      input.sortOrder ?? existing.sort_order,
      input.active === undefined ? existing.active : input.active ? 1 : 0,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'category.update', 'expense_category', id, input),
  ]);
  return (await first<CategoryRow>(db, 'SELECT * FROM expense_categories WHERE id = ?', id))!;
}

/** Matches a supplier by tax id first, then by exact name. Creates one when nothing matches. */
async function resolveSupplier(db: D1Database, extracted: ExtractedExpense, actor: AuditActor): Promise<number> {
  const taxId = extracted.supplierId?.trim() || null;
  if (taxId) {
    const byTax = await first<{ id: number }>(db, 'SELECT id FROM suppliers WHERE tax_id = ? AND business_id = ?', taxId, actorBiz(actor));
    if (byTax) return byTax.id;
  }
  const byName = await first<{ id: number }>(
    db,
    'SELECT id FROM suppliers WHERE name = ? COLLATE NOCASE AND business_id = ?',
    extracted.supplierName,
    actorBiz(actor),
  );
  if (byName) return byName.id;
  const created = await createSupplier(
    db,
    { name: extracted.supplierName, taxId, defaultCurrency: extracted.currency as Currency },
    actor,
  );
  return created.id;
}

// ---------------------------------------------------------------------------
// Duplicate detection (runs/R07-expenses.md: "on supplier plus document number, and on file hash")
// ---------------------------------------------------------------------------

export interface DuplicateCheck {
  duplicateOfId: number | null;
  reason: string | null;
}

async function checkDuplicate(
  db: D1Database,
  args: { fileSha256: string | null; fileId: number | null; supplierId: number; documentNumber: string | null; businessId: number; excludeId?: number },
): Promise<DuplicateCheck> {
  if (args.fileSha256 && args.fileId) {
    const byHash = await first<{ expense_id: number | null }>(
      db,
      `SELECT expense_id FROM expense_files WHERE sha256 = ? AND id != ? AND expense_id IS NOT NULL AND business_id = ? ORDER BY id LIMIT 1`,
      args.fileSha256,
      args.fileId,
      args.businessId,
    );
    if (byHash?.expense_id) return { duplicateOfId: byHash.expense_id, reason: 'Same file already recorded' };
  }

  if (args.documentNumber) {
    const byNumber = await first<{ id: number }>(
      db,
      `SELECT id FROM expenses WHERE supplier_id = ? AND document_number = ? AND status != 'not_expense' AND id != ? ORDER BY id LIMIT 1`,
      args.supplierId,
      args.documentNumber,
      args.excludeId ?? 0,
    );
    if (byNumber) return { duplicateOfId: byNumber.id, reason: `Same supplier and document number as expense ${byNumber.id}` };
  }
  return { duplicateOfId: null, reason: null };
}

// ---------------------------------------------------------------------------
// Ingest: file bytes in, an expense row out
// ---------------------------------------------------------------------------

export interface IngestInput {
  bytes: ArrayBuffer;
  filename: string;
  contentType: string;
  source: 'drive' | 'upload';
  driveFileId?: string | null;
}

/** Stores the file in R2, records it, and returns null when a Drive file was already ingested. */
export async function recordFile(env: Env, input: IngestInput, actor: AuditActor): Promise<ExpenseFileRow | null> {
  if (input.driveFileId) {
    const already = await first<{ id: number }>(env.DB, 'SELECT id FROM expense_files WHERE drive_file_id = ? AND business_id = ?', input.driveFileId, actorBiz(actor));
    if (already) return null;
  }
  const sha256 = await sha256Hex(input.bytes);
  const key = r2KeyFor(sha256, input.filename);
  await storeFile(env, key, input.bytes, input.contentType);
  const { lastRowId } = await run(
    env.DB,
    `INSERT INTO expense_files (source, drive_file_id, r2_key, filename, content_type, size_bytes, sha256, business_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    input.source,
    input.driveFileId ?? null,
    key,
    input.filename,
    input.contentType,
    input.bytes.byteLength,
    sha256,
    actorBiz(actor),
  );
  await auditAs(env.DB, actor, 'expense_file.ingest', 'expense_file', lastRowId, {
    source: input.source,
    filename: input.filename,
  });
  return (await first<ExpenseFileRow>(env.DB, 'SELECT * FROM expense_files WHERE id = ?', lastRowId))!;
}

/** Runs extraction, resolves the supplier, checks duplicates, converts to ILS and creates the expense. */
async function createExpenseFromExtraction(
  env: Env,
  deps: Deps,
  file: ExpenseFileRow,
  actor: AuditActor,
  readAs?: { bytes: ArrayBuffer; contentType: string },
): Promise<ExpenseRow> {
  const extracted = await deps.extractor.extract(
    readAs ? { ...readAs, filename: file.filename } : { bytes: await downloadForExtraction(env, file), contentType: file.content_type, filename: file.filename },
  );
  return insertExpense(env, deps.fx, extracted, file, actor, 'read');
}

/** R70: the rates an edit, or a new expense, may carry. */
export type RateInput = Pick<ExpenseUpdate, 'incomeTaxPercent' | 'vatPercent' | 'giftRecipient' | 'giftAbroad' | 'tripNights' | 'tripDays' | 'depreciationPercent' | 'inServiceDate'>;

export function ratesChangeOf(input: RateInput): RatesChange {
  return {
    incomeTaxBp: percentToBp(input.incomeTaxPercent),
    vatBp: percentToBp(input.vatPercent),
    depreciationBp: percentToBp(input.depreciationPercent),
    inServiceDate: input.inServiceDate,
  };
}

/** The gift recipient and the trip length, when given. */
function tripStatements(db: D1Database, id: number, input: RateInput): D1PreparedStatement[] {
  const sets: [string, string | number | null][] = [];
  if (input.giftRecipient !== undefined) sets.push(['gift_recipient', input.giftRecipient || null]);
  if (input.giftAbroad !== undefined) sets.push(['gift_abroad', input.giftAbroad ? 1 : 0]);
  if (input.tripNights !== undefined) sets.push(['trip_nights', input.tripNights]);
  if (input.tripDays !== undefined) sets.push(['trip_days', input.tripDays]);
  if (sets.length === 0) return [];
  return [stmt(db, `UPDATE expenses SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`, ...sets.map(([, v]) => v), id)];
}

/** Resolves the supplier, checks duplicates, converts to ILS and inserts the expense. `file` is null when none came with it. */
async function insertExpense(
  env: Env,
  fx: RateSource,
  extracted: ExtractedExpense,
  file: ExpenseFileRow | null,
  actor: AuditActor,
  readStatus: 'read' | 'manual',
  auditExtra: Record<string, unknown> = {},
  rates: RateInput = {},
): Promise<ExpenseRow> {
  const currency = assertCurrency(extracted.currency);
  const amountMinor = parseMajor(extracted.amount, currency);
  const vatAmountMinor = extracted.vatAmount ? parseMajor(extracted.vatAmount, currency) : 0;
  const documentDate = extracted.date ?? todayIsrael();
  const supplierId = await resolveSupplier(env.DB, extracted, actor);

  const duplicate = await checkDuplicate(env.DB, {
    fileSha256: file?.sha256 ?? null,
    fileId: file?.id ?? null,
    supplierId,
    documentNumber: extracted.documentNumber ?? null,
    businessId: actorBiz(actor),
  });
  const status: ExpenseStatus = duplicate.duplicateOfId ? 'duplicate' : 'new';

  const ils = await convertToIls(fx, currency, documentDate, amountMinor);

  const { lastRowId } = await run(
    env.DB,
    `INSERT INTO expenses (
       file_id, supplier_id, category_id, status, status_reason, duplicate_of_id,
       document_number, document_date, document_type, currency, amount_minor, vat_amount_minor,
       amount_ils_minor, fx_rate, fx_rate_date, fx_source, extracted_json, business_id,
       read_status, read_attempts, read_at
     ) VALUES (?, ?, (SELECT default_category_id FROM suppliers WHERE id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    file?.id ?? null,
    supplierId,
    supplierId,
    status,
    duplicate.reason,
    duplicate.duplicateOfId,
    extracted.documentNumber ?? null,
    documentDate,
    extracted.documentType ?? null,
    currency,
    amountMinor,
    vatAmountMinor,
    ils.amountIlsMinor,
    ils.fxRate,
    ils.fxRateDate,
    ils.fxSource,
    JSON.stringify(extracted),
    actorBiz(actor),
    readStatus,
    readStatus === 'read' ? 1 : 0,
    readStatus === 'read' ? nowIso() : null,
  );
  await transaction(env.DB, [
    ...(file ? [stmt(env.DB, 'UPDATE expense_files SET expense_id = ? WHERE id = ?', lastRowId, file.id)] : []),
    auditStatement(env.DB, actor, 'expense.create', 'expense', lastRowId, { status, supplierId, amountMinor, ...auditExtra }),
    ...tripStatements(env.DB, lastRowId, rates),
  ]);
  // R70: the rates of the supplier's default category, or the ones given.
  await refreshRecognition(env.DB, fx, actorBiz(actor), lastRowId, { ...ratesChangeOf(rates), categoryChanged: true });
  return (await first<ExpenseRow>(env.DB, 'SELECT * FROM expenses WHERE id = ?', lastRowId))!;
}

async function downloadForExtraction(env: Env, file: ExpenseFileRow): Promise<ArrayBuffer> {
  const obj = await readFile(env, file.r2_key);
  if (!obj) throw new Error(`File ${file.r2_key} is missing from R2.`);
  return obj.arrayBuffer();
}

/**
 * Ingests one file end to end. Returns null when a Drive file was already ingested before. A file
 * the reader cannot read still becomes an expense waiting for review, with the reason in its note.
 */
export async function ingestFile(env: Env, deps: Deps, input: IngestInput, actor: AuditActor): Promise<{ expense: ExpenseRow; read: boolean } | null> {
  const file = await recordFile(env, input, actor);
  if (!file) return null;
  try {
    return { expense: await createExpenseFromExtraction(env, deps, file, actor), read: true };
  } catch (err) {
    return { expense: await unreadExpense(env, file, actor, null, input.source, err), read: false };
  }
}

/** The reader's reason, on one line. The note keeps 200 characters, `read_error` 500 (R39). */
function readFailure(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').trim().slice(0, 500);
}

const NOT_READ = 'Not read automatically:';

/** The expense for a file the reader could not read: no amount, the reason in the note and the log. */
async function unreadExpense(env: Env, file: ExpenseFileRow, actor: AuditActor, notePrefix: string | null, source: string, err: unknown): Promise<ExpenseRow> {
  // No reading key, a format the reader refuses, a provider error, or an answer that does not fit.
  const error = readFailure(err);
  const reason = error.slice(0, 200);
  console.error('expense read failed', { filename: file.filename, source, reason });
  const note = `${notePrefix ? `${notePrefix} | ` : ''}${NOT_READ} ${reason}`.slice(0, 700);
  const { lastRowId } = await run(
    env.DB,
    `INSERT INTO expenses (file_id, status, document_date, notes, business_id, read_status, read_attempts, read_error)
     VALUES (?, 'new', ?, ?, ?, 'failed', 1, ?)`,
    file.id,
    todayIsrael(),
    note,
    actorBiz(actor),
    error,
  );
  await transaction(env.DB, [
    stmt(env.DB, 'UPDATE expense_files SET expense_id = ? WHERE id = ?', lastRowId, file.id),
    auditStatement(env.DB, actor, 'expense.create', 'expense', lastRowId, { status: 'new', source, read: false, reason }),
  ]);
  return (await first<ExpenseRow>(env.DB, 'SELECT * FROM expenses WHERE id = ?', lastRowId))!;
}

// ---------------------------------------------------------------------------
// R39: read an unread expense again
// ---------------------------------------------------------------------------

/** The "Not read automatically: ..." part of a note, up to the end of its line or the next "|". */
const NOT_READ_PART = /Not read automatically:[^\n|]*?(?=\s*(?:\||\n|$))/;

/** The note without the "Not read automatically" part. Anything else in it stays. */
export function noteWithoutNotRead(notes: string | null): string | null {
  if (!notes) return notes;
  const out = notes
    .replace(NOT_READ_PART, '')
    .replace(/\s*\|\s*$/, '')
    .replace(/^\s*\|\s*/, '')
    .replace(/\s*\|\s*\|\s*/, ' | ')
    .trim();
  return out || null;
}

/** The note with the "Not read automatically" part holding `reason`, added when it is missing. */
export function noteWithNotRead(notes: string | null, reason: string): string {
  const part = `${NOT_READ} ${reason.replace(/[|\n]/g, '/')}`;
  if (notes && NOT_READ_PART.test(notes)) return notes.replace(NOT_READ_PART, part).slice(0, 700);
  return (notes?.trim() ? `${notes.trim()} | ${part}` : part).slice(0, 700);
}

export interface RereadResult {
  expense: ExpenseRow;
  read: boolean;
  /** The reader's reason when it failed again. */
  message: string | null;
  /** The provider was busy (429, 503, 529). The daily retry stops on this. */
  busy: boolean;
}

/** What the reader gets for a stored file. A stored email body is read as its text, as the inbox does. */
async function readableFile(env: Env, file: ExpenseFileRow): Promise<{ bytes: ArrayBuffer; contentType: string; filename: string }> {
  const bytes = await downloadForExtraction(env, file);
  if (file.content_type !== 'text/html') return { bytes, contentType: file.content_type, filename: file.filename };
  const text = htmlToText(new TextDecoder().decode(bytes));
  return { bytes: new TextEncoder().encode(text).buffer as ArrayBuffer, contentType: 'text/plain', filename: file.filename };
}

/**
 * Reads an expense's file again when the first read failed. Allowed on status New, read status
 * failed, with a file. A good answer fills the fields a person has not typed, runs the duplicate
 * check as upload does, and removes the "Not read automatically" part of the note. A failed read
 * counts the attempt and updates the reason, and the expense stays New.
 */
export async function rereadExpense(env: Env, deps: Pick<Deps, 'extractor' | 'fx'>, id: number, actor: AuditActor): Promise<RereadResult> {
  const expense = await getExpense(env.DB, id, actorBiz(actor));
  if (expense.status !== 'new' || expense.read_status !== 'failed' || expense.file_id === null) {
    throw new ConflictError('expense_not_rereadable', 'Only an expense waiting for review that was not read automatically, and has its file, can be read again.');
  }
  if (deps.extractor.available && !deps.extractor.available()) {
    throw new ConflictError('no_reader', 'No AI key is set. Add one in Settings, or type the fields.');
  }
  const file = await getExpenseFile(env.DB, expense.file_id, actorBiz(actor));
  const attempts = expense.read_attempts + 1;

  let extracted: ExtractedExpense;
  try {
    extracted = await deps.extractor.extract(await readableFile(env, file));
  } catch (err) {
    const error = readFailure(err);
    console.error('expense read again failed', { expenseId: id, reason: error.slice(0, 200) });
    await transaction(env.DB, [
      stmt(
        env.DB,
        'UPDATE expenses SET read_attempts = ?, read_error = ?, notes = ?, updated_at = ? WHERE id = ?',
        attempts,
        error,
        noteWithNotRead(expense.notes, error.slice(0, 200)),
        nowIso(),
        id,
      ),
      auditStatement(env.DB, actor, 'expense.reread', 'expense', id, { read: false, attempts, reason: error.slice(0, 200) }),
    ]);
    return { expense: await getExpense(env.DB, id, actorBiz(actor)), read: false, message: error, busy: err instanceof ProviderBusyError };
  }

  // A field the person already typed stays. An unread expense starts with amount 0 and the upload date.
  const typed = (value: string | null) => Boolean(value?.trim());
  const amountTyped = expense.amount_minor !== 0;
  const currency = assertCurrency(amountTyped ? expense.currency : extracted.currency);
  const amountMinor = amountTyped ? expense.amount_minor : parseMajor(extracted.amount, currency);
  const vatAmountMinor = expense.vat_amount_minor !== 0 ? expense.vat_amount_minor : extracted.vatAmount ? parseMajor(extracted.vatAmount, currency) : 0;
  // The upload date is the Israel date, so compare with created_at in Israel time, not UTC.
  const dateTyped = typed(expense.document_date) && expense.document_date !== todayIsrael(new Date(expense.created_at));
  const documentDate = dateTyped ? expense.document_date! : (extracted.date ?? expense.document_date ?? todayIsrael());
  const documentNumber = typed(expense.document_number) ? expense.document_number : (extracted.documentNumber ?? null);
  const documentType = typed(expense.document_type) ? expense.document_type : (extracted.documentType ?? null);
  const supplierId = expense.supplier_id ?? (await resolveSupplier(env.DB, extracted, actor));

  const duplicate = await checkDuplicate(env.DB, {
    fileSha256: file.sha256,
    fileId: file.id,
    supplierId,
    documentNumber,
    businessId: actorBiz(actor),
    excludeId: id,
  });
  const status: ExpenseStatus = duplicate.duplicateOfId ? 'duplicate' : 'new';
  const ils = await convertToIls(deps.fx, currency, documentDate, amountMinor);

  await transaction(env.DB, [
    stmt(
      env.DB,
      `UPDATE expenses SET
         supplier_id = ?, category_id = COALESCE(category_id, (SELECT default_category_id FROM suppliers WHERE id = ?)),
         status = ?, status_reason = ?, duplicate_of_id = ?,
         document_number = ?, document_date = ?, document_type = ?, currency = ?, amount_minor = ?, vat_amount_minor = ?,
         amount_ils_minor = ?, fx_rate = ?, fx_rate_date = ?, fx_source = ?, extracted_json = ?, notes = ?,
         read_status = 'read', read_attempts = ?, read_error = NULL, read_at = ?, updated_at = ?
       WHERE id = ?`,
      supplierId,
      supplierId,
      status,
      duplicate.reason,
      duplicate.duplicateOfId,
      documentNumber,
      documentDate,
      documentType,
      currency,
      amountMinor,
      vatAmountMinor,
      ils.amountIlsMinor,
      ils.fxRate,
      ils.fxRateDate,
      ils.fxSource,
      JSON.stringify(extracted),
      noteWithoutNotRead(expense.notes),
      attempts,
      nowIso(),
      nowIso(),
      id,
    ),
    auditStatement(env.DB, actor, 'expense.reread', 'expense', id, { read: true, attempts, status, supplierId, amountMinor }),
  ]);
  await refreshRecognition(env.DB, deps.fx, actorBiz(actor), id, { categoryChanged: expense.rates_source !== 'manual' });
  return { expense: await getExpense(env.DB, id, actorBiz(actor)), read: true, message: null, busy: false };
}

/** R39: the daily retry reads an unread expense at most this many times in all, uploads included. */
export const REREAD_MAX_ATTEMPTS = 4;
/** R39: expenses read again per business per run. */
export const REREAD_BATCH = 10;
/** R39: only expenses created this many days back or less. */
export const REREAD_WINDOW_DAYS = 30;

export interface RereadBatch {
  tried: number;
  read: number;
  failed: number;
  /** The batch stopped at a busy provider, so one bad day does not spend every attempt. */
  stoppedBusy: boolean;
}

/**
 * R39: reads one business's unread expenses again, oldest first: New, read status failed, fewer
 * than 4 attempts, a file, created in the last 30 days, at most 10. Stops at the first busy
 * provider. No reader configured: tries nothing.
 */
export async function retryUnreadExpenses(env: Env, deps: Pick<Deps, 'extractor' | 'fx'>, actor: AuditActor, now: Date = new Date()): Promise<RereadBatch> {
  const batch: RereadBatch = { tried: 0, read: 0, failed: 0, stoppedBusy: false };
  if (deps.extractor.available && !deps.extractor.available()) return batch;
  const since = new Date(now.getTime() - REREAD_WINDOW_DAYS * 86_400_000).toISOString();
  const due = await all<{ id: number }>(
    env.DB,
    `SELECT id FROM expenses
      WHERE business_id = ? AND status = 'new' AND read_status = 'failed' AND read_attempts < ? AND file_id IS NOT NULL AND created_at >= ?
      ORDER BY created_at, id LIMIT ?`,
    actorBiz(actor),
    REREAD_MAX_ATTEMPTS,
    since,
    REREAD_BATCH,
  );
  for (const { id } of due) {
    batch.tried += 1;
    let result: RereadResult;
    try {
      result = await rereadExpense(env, deps, id, actor);
    } catch (err) {
      // A missing file or a row changed since the query. The next expense still gets its turn.
      batch.failed += 1;
      console.error('expense read again skipped', { expenseId: id, reason: readFailure(err).slice(0, 200) });
      continue;
    }
    if (result.read) batch.read += 1;
    else batch.failed += 1;
    if (result.busy) {
      batch.stoppedBusy = true;
      break;
    }
  }
  return batch;
}

/** R35: one file from a forwarded email. `readAs` is what the reader gets when it differs from the file. */
export interface InboxIngestInput {
  bytes: ArrayBuffer;
  filename: string;
  contentType: string;
  note: string;
  readAs?: { bytes: ArrayBuffer; contentType: string };
}

export type InboxIngestResult = { kind: 'created'; expense: ExpenseRow; read: boolean } | { kind: 'duplicate'; expenseId: number };

/**
 * R35: ingests one file from the email inbox through the Upload path: R2, SHA-256, reading. The
 * same file already on an expense makes nothing. A file the reader cannot read still becomes an
 * expense waiting for review, with the amount left for the owner. The note keeps the email's
 * sender and subject.
 */
export async function ingestInboxFile(env: Env, deps: Deps, input: InboxIngestInput, actor: AuditActor): Promise<InboxIngestResult> {
  const sha256 = await sha256Hex(input.bytes);
  const seen = await first<{ expense_id: number }>(
    env.DB,
    'SELECT expense_id FROM expense_files WHERE sha256 = ? AND business_id = ? AND expense_id IS NOT NULL ORDER BY id LIMIT 1',
    sha256,
    actorBiz(actor),
  );
  if (seen) return { kind: 'duplicate', expenseId: seen.expense_id };
  const file = (await recordFile(env, { bytes: input.bytes, filename: input.filename, contentType: input.contentType, source: 'upload' }, actor))!;
  try {
    const expense = await createExpenseFromExtraction(env, deps, file, actor, input.readAs);
    await run(env.DB, 'UPDATE expenses SET notes = ?, updated_at = ? WHERE id = ?', input.note, nowIso(), expense.id);
    return { kind: 'created', expense: { ...expense, notes: input.note }, read: true };
  } catch (err) {
    // The reason goes into the log and onto the expense, so a failed read is never silent.
    return { kind: 'created', expense: await unreadExpense(env, file, actor, input.note, 'inbox', err), read: false };
  }
}

/** An expense whose fields someone else already read, for example Claude through MCP. The file is optional. */
export interface GivenExpenseInput {
  fields: ExtractedExpense;
  file?: { bytes: ArrayBuffer; filename: string; contentType: string } | null;
  note?: string | null;
  source: string;
  /** R70: rates and trip details. Left out, the category decides. */
  rates?: RateInput;
}

/**
 * Records an expense from fields read elsewhere. It waits for review like any other (status
 * 'new', or 'duplicate' when the supplier and number or the file match one already there).
 */
export async function recordGivenExpense(env: Env, fx: RateSource, input: GivenExpenseInput, actor: AuditActor): Promise<InboxIngestResult> {
  let file: ExpenseFileRow | null = null;
  if (input.file) {
    const sha256 = await sha256Hex(input.file.bytes);
    const seen = await first<{ expense_id: number }>(
      env.DB,
      'SELECT expense_id FROM expense_files WHERE sha256 = ? AND business_id = ? AND expense_id IS NOT NULL ORDER BY id LIMIT 1',
      sha256,
      actorBiz(actor),
    );
    if (seen) return { kind: 'duplicate', expenseId: seen.expense_id };
    file = await recordFile(env, { ...input.file, source: 'upload' }, actor);
  }
  const expense = await insertExpense(env, fx, input.fields, file, actor, 'manual', { source: input.source, file: file !== null }, input.rates);
  const note = input.note?.trim() || null;
  if (note) await run(env.DB, 'UPDATE expenses SET notes = ?, updated_at = ? WHERE id = ?', note.slice(0, 700), nowIso(), expense.id);
  return { kind: 'created', expense: { ...expense, notes: note ?? expense.notes }, read: true };
}

const DRIVE_ROOT_SETTING_KEY = 'expenses.drive_root_folder_id';
/** The Drive folder id that holds the `YYYY-MM` month folders, or null until the owner sets it. */
/** R24: each business has its own Drive folder. */
export async function getDriveRootFolder(db: D1Database, businessId: number): Promise<string | null> {
  return readBusinessSetting(db, businessId, DRIVE_ROOT_SETTING_KEY, false);
}

export async function setDriveRootFolder(db: D1Database, folderId: string, actor: AuditActor): Promise<void> {
  await transaction(db, [
    stmt(
      db,
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = ?`,
      settingKey(actorBiz(actor), DRIVE_ROOT_SETTING_KEY),
      folderId,
      nowIso(),
    ),
    auditStatement(db, actor, 'settings.update', 'settings', DRIVE_ROOT_SETTING_KEY, { folderId }),
  ]);
}

// ---------------------------------------------------------------------------
// Review: status transitions and edits
// ---------------------------------------------------------------------------

export async function getExpense(db: D1Database, id: number, businessId: number): Promise<ExpenseRow> {
  const row = await first<ExpenseRow>(db, 'SELECT * FROM expenses WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Expense', id);
  return row;
}

export async function getExpenseFile(db: D1Database, id: number, businessId: number): Promise<ExpenseFileRow> {
  const row = await first<ExpenseFileRow>(db, 'SELECT * FROM expense_files WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('File', id);
  return row;
}

/** Statuses an expense can be deleted in: not reviewed yet, or marked as a duplicate. */
export const DELETABLE_STATUSES: readonly ExpenseStatus[] = ['new', 'duplicate'];

/**
 * Deletes an expense that was added by mistake, before anyone filed it. Expenses are not legal
 * documents, but a filed one is part of the books, so only New and Duplicate can go. The file
 * stays in R2: the files bucket is write-once, and an orphan object costs nothing. Its database
 * row goes, so a Drive import or the same upload adds the file again as new.
 */
export async function deleteExpense(db: D1Database, id: number, actor: AuditActor, fx?: RateSource): Promise<void> {
  const expense = await getExpense(db, id, actorBiz(actor));
  if (!DELETABLE_STATUSES.includes(expense.status)) {
    throw new ConflictError('expense_not_deletable', 'Only an expense with status New or Duplicate can be deleted. Mark it Not an expense instead.');
  }
  const files = await all<{ id: number; filename: string }>(db, 'SELECT id, filename FROM expense_files WHERE expense_id = ? OR id = ?', id, expense.file_id ?? -1);
  await transaction(db, [
    stmt(db, 'UPDATE expenses SET duplicate_of_id = NULL WHERE duplicate_of_id = ?', id),
    stmt(db, 'UPDATE inbox_events SET expense_id = NULL WHERE expense_id = ?', id),
    // R40: a bank row matched to this expense waits again.
    stmt(db, "UPDATE bank_transactions SET matched_expense_id = NULL, match_status = 'unmatched' WHERE matched_expense_id = ?", id),
    stmt(db, 'UPDATE expense_files SET expense_id = NULL WHERE expense_id = ?', id),
    stmt(db, 'DELETE FROM fixed_assets WHERE expense_id = ?', id),
    stmt(db, 'DELETE FROM expenses WHERE id = ?', id),
    ...files.map((f) => stmt(db, 'DELETE FROM expense_files WHERE id = ? AND NOT EXISTS (SELECT 1 FROM expenses WHERE file_id = ?)', f.id, f.id)),
    auditStatement(db, actor, 'expense.delete', 'expense', id, {
      status: expense.status,
      supplierId: expense.supplier_id,
      documentNumber: expense.document_number,
      documentDate: expense.document_date,
      currency: expense.currency,
      amountMinor: expense.amount_minor,
      files: files.map((f) => f.filename),
    }),
  ]);
  await refreshGiftYear(db, fx, expense, actorBiz(actor));
}

export interface ListFilter {
  status?: ExpenseStatus;
  categoryId?: number;
  supplierId?: number;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export async function listExpenses(db: D1Database, filter: ListFilter, businessId: number): Promise<ExpenseRow[]> {
  const clauses: string[] = ['e.business_id = ?'];
  const params: (string | number)[] = [businessId];
  if (filter.status) {
    clauses.push('e.status = ?');
    params.push(filter.status);
  }
  if (filter.categoryId) {
    clauses.push('e.category_id = ?');
    params.push(filter.categoryId);
  }
  if (filter.supplierId) {
    clauses.push('e.supplier_id = ?');
    params.push(filter.supplierId);
  }
  if (filter.from) {
    clauses.push('e.document_date >= ?');
    params.push(filter.from);
  }
  if (filter.to) {
    clauses.push('e.document_date <= ?');
    params.push(filter.to);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  const offset = Math.max(filter.offset ?? 0, 0);
  params.push(limit, offset);
  return all<ExpenseRow>(db, `SELECT e.*, s.name AS supplier_name, s.tax_id AS supplier_tax_id, COALESCE(NULLIF(bc.name_en, ''), c.name_en) AS category_name FROM expenses e LEFT JOIN suppliers s ON s.id = e.supplier_id LEFT JOIN expense_categories c ON c.id = e.category_id LEFT JOIN business_expense_categories bc ON bc.business_id = e.business_id AND bc.category_key = c.key ${where} ORDER BY e.document_date DESC, e.id DESC LIMIT ? OFFSET ?`, ...params);
}

/** The next expense awaiting review, for the review screen's auto-advance. */
export async function nextForReview(db: D1Database, businessId: number, excludeId?: number): Promise<ExpenseRow | null> {
  return first<ExpenseRow>(
    db,
    `SELECT * FROM expenses WHERE business_id = ? AND status = 'new' AND id != ? ORDER BY document_date, id LIMIT 1`,
    businessId,
    excludeId ?? 0,
  );
}

export async function setStatus(db: D1Database, id: number, update: StatusUpdate, actor: AuditActor, fx?: RateSource): Promise<ExpenseRow> {
  const existing = await getExpense(db, id, actorBiz(actor));
  const reason = update.status === 'returned' ? update.reason! : (update.reason ?? null);
  await transaction(db, [
    stmt(
      db,
      `UPDATE expenses SET status = ?, status_reason = ?, reviewed_at = ?, reviewed_by = ?, updated_at = ? WHERE id = ?`,
      update.status,
      reason,
      nowIso(),
      actor.userId,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'expense.status', 'expense', id, { status: update.status, reason }),
  ]);
  await refreshGiftYear(db, fx, existing, actorBiz(actor));
  return getExpense(db, id, actorBiz(actor));
}

/** Full edit, owner only (runs/R09-accountant.md restricts the accountant to status, category and notes). */
export async function updateExpense(db: D1Database, deps: Pick<Deps, 'fx'>, id: number, update: ExpenseUpdate, actor: AuditActor): Promise<ExpenseRow> {
  const existing = await getExpense(db, id, actorBiz(actor));
  if (update.supplierId) {
    const own = await first<{ id: number }>(db, 'SELECT id FROM suppliers WHERE id = ? AND business_id = ?', update.supplierId, actorBiz(actor));
    if (!own) throw new NotFoundError('Supplier', update.supplierId);
  }
  const currency = assertCurrency(update.currency ?? existing.currency);
  const amountMinor = update.amount !== undefined ? parseMajor(update.amount, currency) : existing.amount_minor;
  const vatAmountMinor =
    update.vatAmount !== undefined ? (update.vatAmount === null ? 0 : parseMajor(update.vatAmount, currency)) : existing.vat_amount_minor;
  const documentDate = update.documentDate ?? existing.document_date ?? todayIsrael();

  const amountChanged = amountMinor !== existing.amount_minor || currency !== existing.currency || documentDate !== existing.document_date;
  const ils = update.fxRateOverride
    ? convertWithRate(amountMinor, update.fxRateOverride)
    : amountChanged
      ? await convertToIls(deps.fx, currency, documentDate, amountMinor)
      : { amountIlsMinor: existing.amount_ils_minor, fxRate: existing.fx_rate, fxRateDate: existing.fx_rate_date, fxSource: existing.fx_source };

  if (update.categoryId !== undefined && update.categoryId !== null && update.categoryId !== existing.category_id) {
    await assertCategoryUsable(db, actorBiz(actor), update.categoryId);
  }
  await transaction(db, [
    stmt(
      db,
      `UPDATE expenses SET
         supplier_id = ?, category_id = ?, document_number = ?, document_date = ?, document_type = ?,
         currency = ?, amount_minor = ?, vat_amount_minor = ?, amount_ils_minor = ?, fx_rate = ?, fx_rate_date = ?, fx_source = ?,
         notes = ?, updated_at = ?
       WHERE id = ?`,
      update.supplierId !== undefined ? update.supplierId : existing.supplier_id,
      update.categoryId !== undefined ? update.categoryId : existing.category_id,
      update.documentNumber !== undefined ? update.documentNumber : existing.document_number,
      documentDate,
      update.documentType !== undefined ? update.documentType : existing.document_type,
      currency,
      amountMinor,
      vatAmountMinor,
      ils.amountIlsMinor,
      ils.fxRate,
      ils.fxRateDate,
      ils.fxSource,
      update.notes !== undefined ? update.notes : existing.notes,
      nowIso(),
      id,
    ),
    ...tripStatements(db, id, update),
    auditStatement(db, actor, 'expense.update', 'expense', id, update),
  ]);
  const categoryChanged = update.categoryId !== undefined && update.categoryId !== existing.category_id;
  const tripChanged = Boolean(update.giftRecipient || update.giftAbroad || update.tripNights || update.tripDays);
  const legacy = existing.rates_source === null || existing.rates_source === 'legacy';
  await refreshRecognition(db, deps.fx, actorBiz(actor), id, { ...ratesChangeOf(update), categoryChanged: categoryChanged || (legacy && tripChanged) });
  await refreshGiftYear(db, deps.fx, existing, actorBiz(actor));
  return getExpense(db, id, actorBiz(actor));
}

/** R70: a gift that moved, changed or went frees room for the same recipient's other gifts. */
async function refreshGiftYear(db: D1Database, fx: RateSource | undefined, expense: ExpenseRow, businessId: number): Promise<void> {
  if (!fx || !expense.gift_recipient || !expense.document_date) return;
  await refreshGifts(await RecognitionContext.load(db, fx, businessId), expense.gift_recipient, expense.document_date.slice(0, 4));
}

export async function updateExpenseCategoryAndNotes(
  db: D1Database,
  id: number,
  update: { categoryId?: number | null; notes?: string | null },
  actor: AuditActor,
  deps: Pick<Deps, 'fx'>,
): Promise<ExpenseRow> {
  const existing = await getExpense(db, id, actorBiz(actor));
  if (update.categoryId !== undefined && update.categoryId !== null && update.categoryId !== existing.category_id) {
    await assertCategoryUsable(db, actorBiz(actor), update.categoryId);
  }
  await transaction(db, [
    stmt(
      db,
      'UPDATE expenses SET category_id = ?, notes = ?, updated_at = ? WHERE id = ?',
      update.categoryId !== undefined ? update.categoryId : existing.category_id,
      update.notes !== undefined ? update.notes : existing.notes,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'expense.update', 'expense', id, update),
  ]);
  if (update.categoryId !== undefined && update.categoryId !== existing.category_id) {
    await refreshRecognition(db, deps.fx, actorBiz(actor), id, { categoryChanged: true });
    await refreshGiftYear(db, deps.fx, existing, actorBiz(actor));
  }
  return getExpense(db, id, actorBiz(actor));
}

/** R70: what an edit would do to the recognized amounts. Writes nothing. */
export async function previewRecognition(db: D1Database, deps: Pick<Deps, 'fx'>, id: number, update: ExpenseUpdate, businessId: number): Promise<RecognitionPreview> {
  const existing = await getExpense(db, id, businessId);
  const currency = assertCurrency(update.currency ?? existing.currency);
  const amountMinor = update.amount !== undefined ? parseMajor(update.amount, currency) : existing.amount_minor;
  const vatAmountMinor = update.vatAmount !== undefined ? (update.vatAmount === null ? 0 : parseMajor(update.vatAmount, currency)) : existing.vat_amount_minor;
  const documentDate = update.documentDate ?? existing.document_date ?? todayIsrael();
  const same = amountMinor === existing.amount_minor && currency === existing.currency && documentDate === existing.document_date;
  const ils = same ? { amountIlsMinor: existing.amount_ils_minor, fxRate: existing.fx_rate } : await convertToIls(deps.fx, currency, documentDate, amountMinor);
  const row = {
    ...existing,
    supplier_id: update.supplierId !== undefined ? update.supplierId : existing.supplier_id,
    category_id: update.categoryId !== undefined ? update.categoryId : existing.category_id,
    document_date: documentDate,
    currency,
    amount_minor: amountMinor,
    vat_amount_minor: vatAmountMinor,
    amount_ils_minor: ils.amountIlsMinor,
    fx_rate: ils.fxRate,
    gift_recipient: update.giftRecipient !== undefined ? update.giftRecipient : existing.gift_recipient,
    gift_abroad: update.giftAbroad !== undefined ? Number(update.giftAbroad) : existing.gift_abroad,
    trip_nights: update.tripNights !== undefined ? update.tripNights : existing.trip_nights,
    trip_days: update.tripDays !== undefined ? update.tripDays : existing.trip_days,
  };
  const ctx = await RecognitionContext.load(db, deps.fx, businessId);
  const legacy = existing.rates_source === null || existing.rates_source === 'legacy';
  const tripChanged = Boolean(update.giftRecipient || update.giftAbroad || update.tripNights || update.tripDays);
  const categoryChanged = row.category_id !== existing.category_id || (legacy && tripChanged);
  const { source, recognition, rule } = await computeExpense(ctx, row, { ...ratesChangeOf(update), categoryChanged });
  const asset = await first<{ depreciation_bp: number; in_service_date: string }>(db, 'SELECT depreciation_bp, in_service_date FROM fixed_assets WHERE expense_id = ?', id);
  return {
    source,
    entityType: ctx.entityOn(documentDate),
    incomeTaxBp: recognition?.incomeTaxBp ?? null,
    vatBp: recognition?.vatBp ?? null,
    recognizedItMinor: recognition?.recognizedItMinor ?? null,
    vatDeductibleMinor: recognition?.vatDeductibleMinor ?? null,
    vatNondeductibleMinor: recognition?.vatNondeductibleMinor ?? null,
    warnings: recognition?.warnings ?? [],
    incomeTaxRule: rule?.incomeTaxRule ?? 'fixed',
    noteEn: source === 'legacy' ? null : (rule?.noteEn ?? null),
    noteHe: source === 'legacy' ? null : (rule?.noteHe ?? null),
    fixedAsset:
      rule?.fixedAsset && source !== 'legacy'
        ? { depreciationBp: categoryChanged ? (rule.depreciationBp ?? 0) : (asset?.depreciation_bp ?? rule.depreciationBp ?? 0), inServiceDate: asset?.in_service_date ?? documentDate }
        : null,
  };
}

export interface RecognitionPreview {
  source: RatesSource;
  entityType: string;
  incomeTaxBp: number | null;
  vatBp: number | null;
  recognizedItMinor: number | null;
  vatDeductibleMinor: number | null;
  vatNondeductibleMinor: number | null;
  warnings: Warning[];
  incomeTaxRule: string;
  noteEn: string | null;
  noteHe: string | null;
  fixedAsset: { depreciationBp: number; inServiceDate: string } | null;
}

export function formatAmount(minor: number, currency: string): string {
  return formatMinor(minor, assertCurrency(currency));
}

/** R57: Delete a supplier no expense points at. One with expenses stays, since they name it. */
export async function deleteSupplier(db: D1Database, id: number, actor: AuditActor): Promise<void> {
  const existing = await first<SupplierRow>(db, 'SELECT * FROM suppliers WHERE id = ? AND business_id = ?', id, actorBiz(actor));
  if (!existing) throw new NotFoundError('Supplier', id);
  await deleteOrRefuse(db, {
    actor,
    action: 'supplier.delete',
    entity: 'supplier',
    id,
    content: existing,
    refs: [ref('expense/expenses', 'SELECT COUNT(*) AS n FROM expenses WHERE supplier_id = ?', id)],
    deletes: [stmt(db, 'DELETE FROM suppliers WHERE id = ? AND business_id = ?', id, actorBiz(actor))],
  });
}

/**
 * R57: the Ledger admin deletes a catalog category no expense, business and supplier uses, in any
 * business. One in use is switched off instead.
 */
export async function deleteCategory(db: D1Database, id: number, actor: AuditActor): Promise<void> {
  const existing = await first<CategoryRow>(db, 'SELECT * FROM expense_categories WHERE id = ?', id);
  if (!existing) throw new NotFoundError('Category', id);
  await deleteOrRefuse(db, {
    actor,
    action: 'category.delete',
    entity: 'expense_category',
    id,
    content: existing,
    refs: [
      ref('expense/expenses', 'SELECT COUNT(*) AS n FROM expenses WHERE category_id = ?', id),
      ref('business setting/business settings', 'SELECT COUNT(*) AS n FROM business_expense_categories WHERE category_key = ?', existing.key),
      ref('supplier default/supplier defaults', 'SELECT COUNT(*) AS n FROM suppliers WHERE default_category_id = ?', id),
    ],
    deletes: [stmt(db, 'DELETE FROM expense_categories WHERE id = ?', id)],
  });
}
