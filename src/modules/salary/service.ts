import { type AuditActor, actorBiz, auditAs, auditStatement } from '../../core/audit';
import { type SqlValue, all, first, nowIso, run, stmt, transaction } from '../../core/db';
import { deleteOrRefuse } from '../../core/deletion';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { parseMajor } from '../../core/money';
import type { Env } from '../../env';
import { sha256Hex, storeFile } from '../expenses/files';
import type { SalaryDocument, SalaryExtractor } from './extractor';
import {
  AMOUNTS,
  AMOUNT_KEYS,
  type AmountKey,
  type AnnualRow,
  type AnnualUpdate,
  DEDUCTION_KEYS,
  type EmployerRow,
  type ExtractedSalary,
  type SalaryFileRow,
  type SlipRow,
  type SlipUpdate,
  YTD_AMOUNTS,
  YTD_KEYS,
} from './types';

/**
 * R70 task 8b: employers, payslips and Form 106. Salary is not business income: it never enters
 * issued documents, the hash chain, VAT, the ceiling, the Unified File, a report or a pack. Only
 * the dashboard, the API and this screen read it.
 */

// ---------------------------------------------------------------------------
// Employers
// ---------------------------------------------------------------------------

export async function listEmployers(db: D1Database, businessId: number): Promise<EmployerRow[]> {
  return all<EmployerRow>(db, 'SELECT * FROM employers WHERE business_id = ? ORDER BY active DESC, name', businessId);
}

export async function getEmployer(db: D1Database, id: number, businessId: number): Promise<EmployerRow> {
  const row = await first<EmployerRow>(db, 'SELECT * FROM employers WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Employer', id);
  return row;
}

export async function createEmployer(
  db: D1Database,
  input: { name: string; taxFileNumber?: string | null; companyId?: string | null },
  actor: AuditActor,
): Promise<EmployerRow> {
  const { lastRowId } = await run(
    db,
    'INSERT INTO employers (business_id, name, tax_file_number, company_id) VALUES (?, ?, ?, ?)',
    actorBiz(actor),
    input.name,
    input.taxFileNumber || null,
    input.companyId || null,
  );
  await auditAs(db, actor, 'employer.create', 'employer', lastRowId, { name: input.name });
  return getEmployer(db, lastRowId, actorBiz(actor));
}

export async function updateEmployer(
  db: D1Database,
  id: number,
  input: { name?: string; taxFileNumber?: string | null; companyId?: string | null; active?: boolean },
  actor: AuditActor,
): Promise<EmployerRow> {
  const row = await getEmployer(db, id, actorBiz(actor));
  await transaction(db, [
    stmt(
      db,
      'UPDATE employers SET name = ?, tax_file_number = ?, company_id = ?, active = ?, updated_at = ? WHERE id = ?',
      input.name ?? row.name,
      input.taxFileNumber === undefined ? row.tax_file_number : input.taxFileNumber || null,
      input.companyId === undefined ? row.company_id : input.companyId || null,
      input.active ?? row.active === 1,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'employer.update', 'employer', id, { fields: Object.keys(input) }),
  ]);
  return getEmployer(db, id, actorBiz(actor));
}

/** Deletes an employer no payslip uses. Otherwise 409, and the screen offers Switch off. */
export async function deleteEmployer(db: D1Database, id: number, actor: AuditActor): Promise<void> {
  const row = await getEmployer(db, id, actorBiz(actor));
  await deleteOrRefuse(db, {
    actor,
    action: 'employer.delete',
    entity: 'employer',
    id,
    content: { name: row.name },
    refs: [
      { label: 'payslip/payslips', sql: 'SELECT COUNT(*) AS n FROM salary_slips WHERE employer_id = ?', params: [id] },
      { label: 'Form 106/Forms 106', sql: 'SELECT COUNT(*) AS n FROM salary_annual_106 WHERE employer_id = ?', params: [id] },
    ],
    deletes: [stmt(db, 'DELETE FROM employers WHERE id = ?', id)],
  });
}

/** The employer a document names: by tax file, by company number, by name, or a new one. */
async function resolveEmployer(db: D1Database, read: ExtractedSalary, actor: AuditActor): Promise<number | null> {
  const businessId = actorBiz(actor);
  for (const [column, value] of [
    ['tax_file_number', read.employerTaxFile],
    ['company_id', read.employerCompanyId],
    ['name', read.employerName],
  ] as const) {
    if (!value) continue;
    const found = await first<{ id: number }>(db, `SELECT id FROM employers WHERE ${column} = ? COLLATE NOCASE AND business_id = ? ORDER BY id LIMIT 1`, value, businessId);
    if (found) return found.id;
  }
  if (!read.employerName) return null;
  return (await createEmployer(db, { name: read.employerName, taxFileNumber: read.employerTaxFile, companyId: read.employerCompanyId }, actor)).id;
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export interface UploadInput {
  bytes: ArrayBuffer;
  filename: string;
  contentType: string;
}

async function recordFile(env: Env, input: UploadInput, actor: AuditActor): Promise<SalaryFileRow> {
  if (input.bytes.byteLength === 0) throw new ValidationError('The file is empty.');
  if (input.bytes.byteLength > MAX_FILE_BYTES) throw new ValidationError('The file is over 15 MB.');
  if (input.contentType !== 'application/pdf' && !/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(input.contentType)) {
    throw new ValidationError('Upload a PDF or an image.');
  }
  const businessId = actorBiz(actor);
  const sha256 = await sha256Hex(input.bytes);
  const ext = /\.[a-z0-9]+$/i.exec(input.filename)?.[0].toLowerCase() ?? '';
  const key = `business/${businessId}/salary/${sha256}${ext}`;
  await storeFile(env, key, input.bytes, input.contentType);
  const { lastRowId } = await run(
    env.DB,
    'INSERT INTO salary_files (business_id, r2_key, filename, content_type, size_bytes, sha256) VALUES (?, ?, ?, ?, ?, ?)',
    businessId,
    key,
    input.filename,
    input.contentType,
    input.bytes.byteLength,
    sha256,
  );
  await auditAs(env.DB, actor, 'salary_file.upload', 'salary_file', lastRowId, { size: input.bytes.byteLength });
  return getSalaryFile(env.DB, lastRowId, businessId);
}

export async function getSalaryFile(db: D1Database, id: number, businessId: number): Promise<SalaryFileRow> {
  const row = await first<SalaryFileRow>(db, 'SELECT * FROM salary_files WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('File', id);
  return row;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const MONEY_COLUMNS = { ...AMOUNTS, ...YTD_AMOUNTS };

/** A decimal the reader gave, in minor units. Null when there is none. */
function readMinor(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  try {
    return parseMajor(value, 'ILS');
  } catch {
    return null;
  }
}

async function readDocument(extractor: SalaryExtractor, file: SalaryFileRow, bytes: ArrayBuffer, kind: SalaryDocument): Promise<ExtractedSalary | null> {
  try {
    return await extractor.extract({ bytes, contentType: file.content_type, filename: file.filename, kind });
  } catch (err) {
    console.error('salary.read_failed', err instanceof Error ? err.name : 'unknown');
    return null;
  }
}

/** Stores a payslip and fills what the reader found. An unreadable file becomes an empty slip to type. */
export async function uploadSlip(env: Env, extractor: SalaryExtractor, input: UploadInput, actor: AuditActor): Promise<SlipRow> {
  const db = env.DB;
  const businessId = actorBiz(actor);
  const file = await recordFile(env, input, actor);
  const read = await readDocument(extractor, file, input.bytes, 'slip');
  const employerId = read ? await resolveEmployer(db, read, actor) : null;
  const month = read?.month ?? null;
  // The expense rule: the same file again, or the same employer and month again, is a duplicate.
  const twin = await first<{ id: number }>(
    db,
    `SELECT s.id FROM salary_slips s LEFT JOIN salary_files f ON f.id = s.file_id
      WHERE s.business_id = ? AND ((s.employer_id = ? AND s.period_month = ?) OR f.sha256 = ?) ORDER BY s.id LIMIT 1`,
    businessId,
    employerId,
    month,
    file.sha256,
  );
  const taken = twin && month !== null && employerId !== null && (await slipOf(db, employerId, month)) !== null;
  const columns: [string, SqlValue][] = [
    ['business_id', businessId],
    ['employer_id', employerId],
    ['period_month', taken ? null : month],
    ['file_id', file.id],
    ['duplicate_of_id', twin?.id ?? null],
    ['credit_points', read?.creditPoints ?? null],
    ['read_status', read ? 'read' : 'failed'],
    ['extracted_json', read ? JSON.stringify(read) : null],
    ...[...AMOUNT_KEYS, ...YTD_KEYS].map((k): [string, SqlValue] => [MONEY_COLUMNS[k], readMinor(read?.[k])]),
  ];
  const id = await insertRow(db, 'salary_slips', columns);
  await auditAs(db, actor, 'salary_slip.upload', 'salary_slip', id, { read: read !== null, duplicateOf: twin?.id ?? null });
  return getSlip(db, id, businessId);
}

async function insertRow(db: D1Database, table: string, columns: [string, SqlValue][]): Promise<number> {
  const { lastRowId } = await run(
    db,
    `INSERT INTO ${table} (${columns.map(([c]) => c).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ...columns.map(([, v]) => v),
  );
  return lastRowId;
}

async function slipOf(db: D1Database, employerId: number, month: string, exceptId = -1): Promise<number | null> {
  return (await first<{ id: number }>(db, 'SELECT id FROM salary_slips WHERE employer_id = ? AND period_month = ? AND id <> ?', employerId, month, exceptId))?.id ?? null;
}

// ---------------------------------------------------------------------------
// Slips
// ---------------------------------------------------------------------------

const SLIP_SQL = `SELECT s.*, e.name AS employer_name FROM salary_slips s LEFT JOIN employers e ON e.id = s.employer_id`;

export async function getSlip(db: D1Database, id: number, businessId: number): Promise<SlipRow> {
  const row = await first<SlipRow>(db, `${SLIP_SQL} WHERE s.id = ? AND s.business_id = ?`, id, businessId);
  if (!row) throw new NotFoundError('Payslip', id);
  return row;
}

export interface SlipFilter {
  year?: number;
  employerId?: number;
  status?: string;
  updatedSince?: string;
  afterId?: number;
  limit?: number;
}

/** Newest month first. Slips with no month yet come first: they wait for a person. */
export async function listSlips(db: D1Database, businessId: number, filter: SlipFilter = {}): Promise<SlipRow[]> {
  const where = ['s.business_id = ?'];
  const params: SqlValue[] = [businessId];
  const add = (sql: string, value: SqlValue | undefined) => {
    if (value === undefined) return;
    where.push(sql);
    params.push(value);
  };
  if (filter.year) add('(s.period_month IS NULL OR substr(s.period_month, 1, 4) = ?)', String(filter.year));
  add('s.employer_id = ?', filter.employerId);
  add('s.status = ?', filter.status);
  add('s.updated_at > ?', filter.updatedSince);
  add('s.id > ?', filter.afterId);
  const order = filter.afterId === undefined ? 's.period_month IS NOT NULL, s.period_month DESC, s.id DESC' : 's.id';
  return all<SlipRow>(db, `${SLIP_SQL} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`, ...params, filter.limit ?? 500);
}

/** gross − every deduction − net, in minor units. Null until gross and net are known. */
export function netDifference(row: Amounts): number | null {
  if (row.gross_minor === null || row.net_minor === null) return null;
  const deductions = DEDUCTION_KEYS.reduce((sum, k) => sum + (row[AMOUNTS[k]] ?? 0), 0);
  return row.gross_minor - deductions - row.net_minor;
}

/** The net check warns past 1 ILS. It never blocks. */
export function netWarning(row: Amounts): boolean {
  const diff = netDifference(row);
  return diff !== null && Math.abs(diff) > 100;
}

async function setsFor(db: D1Database, input: SlipUpdate | AnnualUpdate, actor: AuditActor): Promise<[string, SqlValue][]> {
  const sets: [string, SqlValue][] = [];
  if (input.employerId !== undefined) {
    if (input.employerId !== null) await getEmployer(db, input.employerId, actorBiz(actor));
    sets.push(['employer_id', input.employerId]);
  }
  for (const key of [...AMOUNT_KEYS, ...YTD_KEYS]) {
    const value = (input as Record<string, number | null | undefined>)[key];
    if (value !== undefined) sets.push([MONEY_COLUMNS[key], value]);
  }
  if (input.creditPoints !== undefined) sets.push(['credit_points', input.creditPoints]);
  if (input.notes !== undefined) sets.push(['notes', input.notes]);
  if (input.status !== undefined) {
    sets.push(['status', input.status], ['reviewed_at', input.status === 'new' ? null : nowIso()], ['reviewed_by', input.status === 'new' ? null : actor.email]);
  }
  return sets;
}

async function saveRow(db: D1Database, table: 'salary_slips' | 'salary_annual_106', id: number, sets: [string, SqlValue][], actor: AuditActor, action: string): Promise<void> {
  if (!sets.length) return;
  sets.push(['updated_at', nowIso()]);
  await transaction(db, [
    stmt(db, `UPDATE ${table} SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`, ...sets.map(([, v]) => v), id),
    // The audit names the fields, never the amounts: a payslip is personal data.
    auditStatement(db, actor, action, action.split('.')[0]!, id, { fields: sets.map(([c]) => c).filter((c) => c !== 'updated_at') }),
  ]);
}

export async function updateSlip(db: D1Database, id: number, input: SlipUpdate, actor: AuditActor): Promise<SlipRow> {
  const businessId = actorBiz(actor);
  const row = await getSlip(db, id, businessId);
  const sets = await setsFor(db, input, actor);
  if (input.periodMonth !== undefined) sets.push(['period_month', input.periodMonth]);
  const employerId = input.employerId === undefined ? row.employer_id : input.employerId;
  const month = input.periodMonth === undefined ? row.period_month : input.periodMonth;
  if (input.status === 'filed' && (employerId === null || month === null)) throw new ValidationError('Pick the employer and the month first.');
  if (employerId !== null && month !== null) {
    const other = await slipOf(db, employerId, month, id);
    if (other !== null) throw new ConflictError('salary_slip_duplicate', `Payslip ${other} covers this employer and month.`);
    // The employer and the month are its own now, so it is no duplicate.
    if (row.duplicate_of_id !== null && (input.employerId !== undefined || input.periodMonth !== undefined)) sets.push(['duplicate_of_id', null]);
  }
  await saveRow(db, 'salary_slips', id, sets, actor, 'salary_slip.update');
  return getSlip(db, id, businessId);
}

const NOT_DELETABLE = 'A filed payslip stays. Set it back to New first.';

export async function deleteSlip(db: D1Database, id: number, actor: AuditActor): Promise<void> {
  const row = await getSlip(db, id, actorBiz(actor));
  if (row.status === 'filed') throw new ConflictError('salary_slip_filed', NOT_DELETABLE);
  await removeRow(db, 'salary_slips', row, actor, 'salary_slip', { month: row.period_month, employerId: row.employer_id });
}

async function removeRow(db: D1Database, table: string, row: { id: number; file_id: number | null }, actor: AuditActor, entity: string, content: object): Promise<void> {
  await transaction(db, [
    ...(table === 'salary_slips' ? [stmt(db, 'UPDATE salary_slips SET duplicate_of_id = NULL WHERE duplicate_of_id = ?', row.id)] : []),
    stmt(db, `DELETE FROM ${table} WHERE id = ?`, row.id),
    ...(row.file_id === null
      ? []
      : [
          stmt(
            db,
            'DELETE FROM salary_files WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM salary_slips WHERE file_id = ?1) AND NOT EXISTS (SELECT 1 FROM salary_annual_106 WHERE file_id = ?1)',
            row.file_id,
          ),
        ]),
    auditStatement(db, actor, `${entity}.delete`, entity, row.id, { deleted: content }),
  ]);
}

// ---------------------------------------------------------------------------
// Form 106
// ---------------------------------------------------------------------------

const ANNUAL_SQL = `SELECT a.*, e.name AS employer_name FROM salary_annual_106 a LEFT JOIN employers e ON e.id = a.employer_id`;

export interface AnnualWithSlips extends AnnualRow {
  /** The payslips of that employer and year, summed, and the form minus the sum. */
  slips: { count: number; grossMinor: number; taxableMinor: number; incomeTaxMinor: number };
  difference: { grossMinor: number | null; taxableMinor: number | null; incomeTaxMinor: number | null };
}

async function withSlips(db: D1Database, row: AnnualRow): Promise<AnnualWithSlips> {
  const sum =
    row.employer_id === null || row.year === null
      ? null
      : await first<{ n: number; gross: number; taxable: number; tax: number }>(
          db,
          `SELECT COUNT(*) AS n, COALESCE(SUM(gross_minor), 0) AS gross, COALESCE(SUM(COALESCE(taxable_minor, gross_minor)), 0) AS taxable, COALESCE(SUM(income_tax_minor), 0) AS tax
             FROM salary_slips WHERE employer_id = ? AND substr(period_month, 1, 4) = ?`,
          row.employer_id,
          String(row.year),
        );
  const slips = { count: sum?.n ?? 0, grossMinor: sum?.gross ?? 0, taxableMinor: sum?.taxable ?? 0, incomeTaxMinor: sum?.tax ?? 0 };
  const diff = (form: number | null, total: number) => (form === null || slips.count === 0 ? null : form - total);
  return {
    ...row,
    slips,
    difference: { grossMinor: diff(row.gross_minor, slips.grossMinor), taxableMinor: diff(row.taxable_minor, slips.taxableMinor), incomeTaxMinor: diff(row.income_tax_minor, slips.incomeTaxMinor) },
  };
}

export async function getAnnual(db: D1Database, id: number, businessId: number): Promise<AnnualWithSlips> {
  const row = await first<AnnualRow>(db, `${ANNUAL_SQL} WHERE a.id = ? AND a.business_id = ?`, id, businessId);
  if (!row) throw new NotFoundError('Form 106', id);
  return withSlips(db, row);
}

export async function listAnnual(db: D1Database, businessId: number, year?: number): Promise<AnnualWithSlips[]> {
  const rows = await all<AnnualRow>(
    db,
    `${ANNUAL_SQL} WHERE a.business_id = ? ${year ? 'AND (a.year IS NULL OR a.year = ?)' : ''} ORDER BY a.year DESC, a.id DESC`,
    ...(year ? [businessId, year] : [businessId]),
  );
  return Promise.all(rows.map((r) => withSlips(db, r)));
}

async function annualOf(db: D1Database, employerId: number, year: number, exceptId = -1): Promise<number | null> {
  return (await first<{ id: number }>(db, 'SELECT id FROM salary_annual_106 WHERE employer_id = ? AND year = ? AND id <> ?', employerId, year, exceptId))?.id ?? null;
}

export async function uploadAnnual(env: Env, extractor: SalaryExtractor, input: UploadInput, actor: AuditActor): Promise<{ annual: AnnualWithSlips; duplicateOf: number | null }> {
  const db = env.DB;
  const businessId = actorBiz(actor);
  const file = await recordFile(env, input, actor);
  const read = await readDocument(extractor, file, input.bytes, 'form106');
  const employerId = read ? await resolveEmployer(db, read, actor) : null;
  const year = read?.year ?? null;
  const duplicateOf = employerId !== null && year !== null ? await annualOf(db, employerId, year) : null;
  const id = await insertRow(db, 'salary_annual_106', [
    ['business_id', businessId],
    ['employer_id', employerId],
    ['year', duplicateOf === null ? year : null],
    ['file_id', file.id],
    ['credit_points', read?.creditPoints ?? null],
    ['read_status', read ? 'read' : 'failed'],
    ['extracted_json', read ? JSON.stringify(read) : null],
    ...AMOUNT_KEYS.map((k): [string, SqlValue] => [AMOUNTS[k], readMinor(read?.[k])]),
  ]);
  await auditAs(db, actor, 'salary_106.upload', 'salary_106', id, { read: read !== null, duplicateOf });
  return { annual: await getAnnual(db, id, businessId), duplicateOf };
}

export async function updateAnnual(db: D1Database, id: number, input: AnnualUpdate, actor: AuditActor): Promise<AnnualWithSlips> {
  const businessId = actorBiz(actor);
  const row = await getAnnual(db, id, businessId);
  const sets = await setsFor(db, input, actor);
  if (input.year !== undefined) sets.push(['year', input.year]);
  const employerId = input.employerId === undefined ? row.employer_id : input.employerId;
  const year = input.year === undefined ? row.year : input.year;
  if (input.status === 'filed' && (employerId === null || year === null)) throw new ValidationError('Pick the employer and the year first.');
  if (employerId !== null && year !== null) {
    const other = await annualOf(db, employerId, year, id);
    if (other !== null) throw new ConflictError('salary_106_duplicate', `Form 106 number ${other} covers this employer and year.`);
  }
  await saveRow(db, 'salary_annual_106', id, sets, actor, 'salary_106.update');
  return getAnnual(db, id, businessId);
}

export async function deleteAnnual(db: D1Database, id: number, actor: AuditActor): Promise<void> {
  const row = await getAnnual(db, id, actorBiz(actor));
  if (row.status === 'filed') throw new ConflictError('salary_106_filed', 'A filed Form 106 stays. Set it back to New first.');
  await removeRow(db, 'salary_annual_106', row, actor, 'salary_106', { year: row.year, employerId: row.employer_id });
}

// ---------------------------------------------------------------------------
// The year, for the dashboard
// ---------------------------------------------------------------------------

export interface SalaryTotals {
  grossMinor: number;
  taxableMinor: number;
  incomeTaxMinor: number;
  /** National insurance and health tax together, as the dashboard shows them. */
  nationalInsuranceMinor: number;
  netMinor: number;
}

export interface SalaryYear extends SalaryTotals {
  year: number;
  employers: (SalaryTotals & { employerId: number; name: string; slips: number; from106: boolean })[];
  /** Months with payslips from two or more employers: tax coordination (תיאום מס) may apply. */
  overlapMonths: string[];
}

const zero = (): SalaryTotals => ({ grossMinor: 0, taxableMinor: 0, incomeTaxMinor: 0, nationalInsuranceMinor: 0, netMinor: 0 });

type Amounts = Pick<SlipRow, (typeof AMOUNTS)[AmountKey]>;

function add(to: SalaryTotals, row: Amounts): void {
  to.grossMinor += row.gross_minor ?? 0;
  // A slip that prints no taxable amount counts its gross.
  to.taxableMinor += row.taxable_minor ?? row.gross_minor ?? 0;
  to.incomeTaxMinor += row.income_tax_minor ?? 0;
  to.nationalInsuranceMinor += (row.national_insurance_minor ?? 0) + (row.health_tax_minor ?? 0);
  to.netMinor += row.net_minor ?? 0;
}

/** One tax year. A Form 106 replaces the payslips of its employer. Null when the year has no salary. */
export async function salaryYear(db: D1Database, businessId: number, year: number): Promise<SalaryYear | null> {
  const [slips, forms] = await Promise.all([
    all<SlipRow>(db, `${SLIP_SQL} WHERE s.business_id = ? AND s.employer_id IS NOT NULL AND substr(s.period_month, 1, 4) = ?`, businessId, String(year)),
    all<AnnualRow>(db, `${ANNUAL_SQL} WHERE a.business_id = ? AND a.employer_id IS NOT NULL AND a.year = ?`, businessId, year),
  ]);
  if (!slips.length && !forms.length) return null;
  const byEmployer = new Map<number, SalaryYear['employers'][number]>();
  const entry = (id: number, name: string | null | undefined) => {
    const found = byEmployer.get(id) ?? { employerId: id, name: name ?? '', slips: 0, from106: false, ...zero() };
    byEmployer.set(id, found);
    return found;
  };
  for (const f of forms) {
    const e = entry(f.employer_id!, f.employer_name);
    e.from106 = true;
    add(e, f);
  }
  const months = new Map<string, Set<number>>();
  for (const s of slips) {
    const e = entry(s.employer_id!, s.employer_name);
    e.slips += 1;
    if (!e.from106) add(e, s);
    months.set(s.period_month!, (months.get(s.period_month!) ?? new Set()).add(s.employer_id!));
  }
  const total = zero();
  for (const e of byEmployer.values()) for (const k of Object.keys(total) as (keyof SalaryTotals)[]) total[k] += e[k];
  return {
    year,
    ...total,
    employers: [...byEmployer.values()].sort((a, b) => b.grossMinor - a.grossMinor),
    overlapMonths: [...months.entries()].filter(([, ids]) => ids.size > 1).map(([m]) => m).sort(),
  };
}

/** A slip as the API and the MCP tool return it. */
export function slipView(s: SlipRow) {
  return {
    id: s.id,
    status: s.status,
    month: s.period_month,
    employerId: s.employer_id,
    employerName: s.employer_name ?? null,
    currency: 'ILS',
    ...(Object.fromEntries([...AMOUNT_KEYS, ...YTD_KEYS].map((k) => [k, s[MONEY_COLUMNS[k]]])) as Record<AmountKey | (typeof YTD_KEYS)[number], number | null>),
    creditPoints: s.credit_points,
    netWarning: netWarning(s),
    fileAttached: s.file_id !== null,
    updatedAt: s.updated_at,
  };
}

export function employerView(e: EmployerRow) {
  return { id: e.id, name: e.name, taxFileNumber: e.tax_file_number, companyId: e.company_id, active: e.active === 1 };
}
