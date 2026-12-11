import { type AuditActor, auditStatement } from '../../core/audit';
import { r2Prefix } from '../../core/business';
import { all, first, stmt, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { Env } from '../../env';
import { businessVatNumber } from '../exports/pcn874/build';
import { pendingAllocationCount } from '../exports/validation';
import { type VatReporting, getVatReporting, vatFrom } from '../legal-mode/business-type';
import { type Deadline, vatDeadline } from './deadlines';
import { type FieldChange, type FieldValues, type VatFigures, fieldChanges, fieldValues } from './figures';
import { type Period, lastEnded, periodBefore, periodFromKey, periodOn } from './periods';
import { type InputLine, type SaleLine, chargedRange, periodData } from './source';
import { type FigureLine, type Warning, WARN, figureLines } from './text';

export interface Filing {
  id: number;
  period: string;
  from: string;
  to: string;
  filedOn: string;
  reference: string | null;
  paymentMinor: number | null;
  filedBy: string | null;
  fileName: string | null;
  figures: FieldValues;
}

export interface VatReport {
  period: Period & { reporting: VatReporting; ended: boolean };
  corporateNumber: string | null;
  figures: VatFigures;
  lines: FigureLine[];
  deadline: Deadline;
  warnings: Warning[];
  sales: SaleLine[];
  inputs: InputLine[];
  filing: Filing | null;
  /** What changed since the report was filed. Empty when nothing did, or it is not filed. */
  changes: FieldChange[];
}

interface FilingRow {
  id: number;
  period: string;
  from_date: string;
  to_date: string;
  figures: string;
  reference: string | null;
  filed_on: string;
  filed_by_name: string | null;
  payment_minor: number | null;
  file_key: string | null;
  file_name: string | null;
  file_type: string | null;
}

const FILING_SQL = `SELECT f.id, f.period, f.from_date, f.to_date, f.figures, f.reference, f.filed_on, f.payment_minor, f.file_key, f.file_name, f.file_type,
         COALESCE(NULLIF(u.name, ''), u.email) AS filed_by_name
    FROM vat_report_filings f LEFT JOIN users u ON u.id = f.filed_by`;

const filingOf = (r: FilingRow): Filing => ({
  id: r.id,
  period: r.period,
  from: r.from_date,
  to: r.to_date,
  filedOn: r.filed_on,
  reference: r.reference,
  paymentMinor: r.payment_minor,
  filedBy: r.filed_by_name,
  fileName: r.file_name,
  figures: JSON.parse(r.figures) as FieldValues,
});

export async function filingFor(db: D1Database, businessId: number, period: string): Promise<Filing | null> {
  const row = await first<FilingRow>(db, `${FILING_SQL} WHERE f.business_id = ? AND f.period = ?`, businessId, period);
  return row ? filingOf(row) : null;
}

export async function listFilings(db: D1Database, businessId: number, limit = 100): Promise<Filing[]> {
  return (await all<FilingRow>(db, `${FILING_SQL} WHERE f.business_id = ? ORDER BY f.period DESC LIMIT ?`, businessId, limit)).map(filingOf);
}

/** The difference per field between a filed report and the same dates today. */
export async function changesSince(db: D1Database, businessId: number, filing: Filing): Promise<FieldChange[]> {
  const range = await chargedRange(db, businessId, { from: filing.from, to: filing.to });
  if (!range) return [];
  return fieldChanges(filing.figures, fieldValues((await periodData(db, businessId, range)).figures));
}

const notRegistered = (message: string) => new ConflictError('not_vat_registered', message);

/** The period to show first: the last one that ended, or the current one when VAT only starts now. */
export async function defaultPeriod(db: D1Database, businessId: number, today: string): Promise<Period> {
  const reporting = await getVatReporting(db, businessId);
  const last = lastEnded(today, reporting);
  return (await chargedRange(db, businessId, last)) ? last : periodOn(today, reporting);
}

/** The current period and those before it, newest first: a year or a little more. */
export async function listPeriods(db: D1Database, businessId: number, today: string): Promise<(Period & { ended: boolean; filed: boolean })[]> {
  const reporting = await getVatReporting(db, businessId);
  const { from } = await vatFrom(db, businessId);
  const filed = new Set((await listFilings(db, businessId)).map((f) => f.period));
  const out: (Period & { ended: boolean; filed: boolean })[] = [];
  let p = periodOn(today, reporting);
  for (let i = 0; i < (reporting === 'monthly' ? 13 : 7) && (!from || p.to >= from); i++) {
    out.push({ ...p, ended: p.to < today, filed: filed.has(p.key) });
    p = periodBefore(p, reporting);
  }
  return out;
}

async function resolvePeriod(db: D1Database, businessId: number, key: string | null, today: string): Promise<Period> {
  if (key === null) return defaultPeriod(db, businessId, today);
  const period = periodFromKey(key, await getVatReporting(db, businessId));
  if (!period) throw new ValidationError('"period" must be YYYYMM.');
  return period;
}

/** One business, one period. Refuses a business that charges no VAT, and a period before it did. */
export async function vatReport(env: Env, businessId: number, key: string | null, today: string): Promise<VatReport> {
  const db = env.DB;
  const vat = await vatFrom(db, businessId);
  if (!vat.charges) throw notRegistered('An עוסק פטור files no VAT report. It is for a business that charges VAT.');
  const reporting = await getVatReporting(db, businessId);
  const period = await resolvePeriod(db, businessId, key, today);
  const range = await chargedRange(db, businessId, period);
  if (!range) throw notRegistered(`The business charges VAT from ${vat.from}. The first report is for that period.`);

  const [data, corporateNumber, deadline, filing, waiting, fresh, biz] = await Promise.all([
    periodData(db, businessId, range),
    businessVatNumber(env, businessId),
    vatDeadline(db, businessId, period.key),
    filingFor(db, businessId, period.key),
    pendingAllocationCount(db, range.from, range.to, businessId),
    first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM expenses WHERE business_id = ? AND status = 'new' AND document_date BETWEEN ? AND ?", businessId, range.from, range.to),
    first<{ vat_detailed_track: number }>(db, 'SELECT vat_detailed_track FROM businesses WHERE id = ?', businessId),
  ]);
  const { figures, sales, inputs } = data;
  const ended = period.to < today;
  const noRate = sales.filter((s) => s.noRate).length + inputs.filter((i) => i.noRate).length;
  const warnings: Warning[] = [];
  if (!ended) warnings.push(WARN.periodOpen(period.to));
  if (range.from !== period.from) warnings.push(WARN.fromSwitch(range.from));
  if (!corporateNumber) warnings.push(WARN.noVatNumber());
  if (waiting > 0) warnings.push(WARN.waitingAllocation(waiting));
  if (fresh && fresh.n > 0) warnings.push(WARN.newExpenses(fresh.n));
  if (noRate > 0) warnings.push(WARN.noRate(noRate));
  for (const i of figures.incomeItems) if (i.incomeVat !== i.expectedVat) warnings.push(WARN.rounding(i.vatRate, i.incomeVat, i.expectedVat));
  if (figures.exemptBelowZero > 0) warnings.push(WARN.exemptBelowZero(figures.exemptBelowZero));
  if (biz?.vat_detailed_track === 1) warnings.push(WARN.detailedTrack());
  if (figures.reportType === 2) warnings.push(WARN.refund());

  return {
    period: { ...period, reporting, ended },
    corporateNumber,
    figures,
    lines: figureLines(figures),
    deadline,
    warnings,
    sales,
    inputs,
    filing,
    changes: filing ? await changesSince(db, businessId, filing) : [],
  };
}

// ---------------------------------------------------------------------------
// Mark as filed
// ---------------------------------------------------------------------------

export const FILE_TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' };
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface FilingInput {
  period: string;
  filedOn: string;
  reference: string | null;
  paymentMinor: number | null;
  file: { name: string; type: string; bytes: ArrayBuffer } | null;
}

/** Keeps the figures as filed. They come from the books, never from the browser. */
export async function markFiled(env: Env, actor: AuditActor, businessId: number, input: FilingInput, today: string): Promise<void> {
  const report = await vatReport(env, businessId, input.period, today);
  if (!report.period.ended) throw new ConflictError('period_open', 'This period has not ended yet.');
  if (report.filing) throw new ConflictError('already_filed', 'This period is already marked as filed. Undo it first.');
  if (input.filedOn > today) throw new ValidationError('The filing date is in the future.');
  if (input.filedOn <= report.period.to) throw new ValidationError('The filing date must be after the period ends.');
  let key: string | null = null;
  if (input.file) {
    const ext = FILE_TYPES[input.file.type];
    if (!ext) throw new ValidationError('Upload a PDF, JPG or PNG file.');
    if (input.file.bytes.byteLength > MAX_FILE_BYTES) throw new ValidationError('The file is larger than 10 MB.');
    key = `${r2Prefix(businessId)}vat-reports/${report.period.key}/${crypto.randomUUID()}.${ext}`;
    await env.FILES.put(key, input.file.bytes, { httpMetadata: { contentType: input.file.type } });
  }
  const figures = fieldValues(report.figures);
  try {
    await transaction(env.DB, [
      stmt(
        env.DB,
        `INSERT INTO vat_report_filings (business_id, period, from_date, to_date, figures, reference, filed_on, filed_by, payment_minor, file_key, file_name, file_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT id FROM users WHERE id = ?), ?, ?, ?, ?)`,
        businessId,
        report.period.key,
        report.period.from,
        report.period.to,
        JSON.stringify(figures),
        input.reference,
        input.filedOn,
        actor.userId,
        input.paymentMinor,
        key,
        input.file?.name.slice(0, 200) ?? null,
        input.file?.type ?? null,
      ),
      auditStatement(env.DB, actor, 'vat_report.filed', 'vat_report', report.period.key, { figures, reference: input.reference, filedOn: input.filedOn, paymentMinor: input.paymentMinor }),
    ]);
  } catch (err) {
    if (key) await env.FILES.delete(key);
    throw err;
  }
}

async function filingRow(db: D1Database, businessId: number, id: number): Promise<FilingRow> {
  const row = await first<FilingRow>(db, `${FILING_SQL} WHERE f.business_id = ? AND f.id = ?`, businessId, id);
  if (!row) throw new NotFoundError('Filing', id);
  return row;
}

/** Undo: the mark goes, with its file. The report itself comes from the books and stays. */
export async function unmarkFiled(env: Env, actor: AuditActor, businessId: number, id: number): Promise<void> {
  const row = await filingRow(env.DB, businessId, id);
  await transaction(env.DB, [
    stmt(env.DB, 'DELETE FROM vat_report_filings WHERE id = ? AND business_id = ?', id, businessId),
    auditStatement(env.DB, actor, 'vat_report.filing_undone', 'vat_report', row.period, { deleted: filingOf(row) }),
  ]);
  if (row.file_key) await env.FILES.delete(row.file_key);
}

export async function filingFile(env: Env, businessId: number, id: number): Promise<{ name: string; type: string; body: ReadableStream }> {
  const row = await filingRow(env.DB, businessId, id);
  const object = row.file_key ? await env.FILES.get(row.file_key) : null;
  if (!object) throw new NotFoundError('File');
  return { name: row.file_name ?? 'file', type: row.file_type ?? 'application/octet-stream', body: object.body };
}

// ---------------------------------------------------------------------------
// The dashboard and the settings card
// ---------------------------------------------------------------------------

export interface VatReportStatus {
  period: Period;
  deadline: Deadline;
  filed: boolean;
  signedTotal: number;
  /** Filed periods whose figures changed since. */
  changed: { period: string; from: string; to: string; changes: FieldChange[] }[];
}

/** The last period that ended: filed or not, when it is due, and how much. Null without VAT. */
export async function vatReportStatus(db: D1Database, businessId: number, today: string): Promise<VatReportStatus | null> {
  if (!(await vatFrom(db, businessId)).charges) return null;
  const period = await defaultPeriod(db, businessId, today);
  const range = await chargedRange(db, businessId, period);
  if (!range) return null;
  const [deadline, filing, data, filings] = await Promise.all([
    vatDeadline(db, businessId, period.key),
    filingFor(db, businessId, period.key),
    periodData(db, businessId, range),
    listFilings(db, businessId, 6),
  ]);
  const changed: VatReportStatus['changed'] = [];
  for (const f of filings) {
    const changes = await changesSince(db, businessId, f);
    if (changes.length > 0) changed.push({ period: f.period, from: f.from, to: f.to, changes });
  }
  return { period, deadline, filed: filing !== null, signedTotal: data.figures.signedTotal, changed };
}
