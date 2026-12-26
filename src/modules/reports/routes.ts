import { type Context, Hono } from 'hono';
import { businessIdOf } from '../../core/business';
import { type Feature, hasFeature, requireFeature, requireRole } from '../../core/auth';
import { assertDate, first, todayIsrael } from '../../core/db';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { AppEnv } from '../../env';
import { signDownloadUrl } from '../access/downloads';
import { advanceBaseReport } from './advance-base';
import { REPORT_IDS, type ReportResult, moneyReceivedIls, reportCsv, reportXlsx, runReport } from './catalog';
import { type ClientLedgersReport, clientLedgersReport } from './client-ledgers';
import { buildDocumentsZip } from './documents-zip';
import { advanceBaseCsv, clientLedgersCsv, clientLedgersSheet, expenseCsv, expenseXlsx, incomeCsv, incomeXlsx, profitLossCsv, profitLossSheet } from './exporters';
import { expenseReport } from './expenses';
import { type IncomeReport, incomeReport } from './income';
import { incomeSalary, paymentMethodSalary, payslipOptions, payslipSection } from './salary-income';
import { buildXlsx } from './xlsx';
import { buildAccountantPack } from './pack';
import { profitLossReport } from './profit-loss';

function dateRange(c: Context<AppEnv>): { from: string; to: string } {
  const today = todayIsrael();
  const from = c.req.query('from') ?? `${today.slice(0, 4)}-01-01`;
  const to = c.req.query('to') ?? today;
  assertDate(from, 'from');
  assertDate(to, 'to');
  if (from > to) throw new ValidationError('"from" must not be after "to".');
  return { from, to };
}

function download(c: Context<AppEnv>, body: string | Uint8Array, filename: string, contentType: string) {
  // A client name can be Hebrew: an ASCII name for old clients, the full name in filename* (RFC 6266).
  const ascii = filename.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-');
  const disposition = ascii === filename ? `attachment; filename="${filename}"` : `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
  return new Response(body, { headers: { 'content-type': contentType, 'content-disposition': disposition } });
}

/** R76: `?clientId=` narrows Client reports to one client of this business. */
function clientIdParam(c: Context<AppEnv>): number | null {
  const raw = c.req.query('clientId');
  if (raw === undefined || raw === '') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError('clientId must be a positive whole number.');
  return id;
}

/** The export name, with the client's name when the report is for one client. */
function ledgerFileName(report: ClientLedgersReport, ext: string): string {
  const one = report.clientId !== null ? report.clients[0]?.clientName : undefined;
  const name = one ? one.trim().replace(/[\\/:*?"<>|\s]+/g, '-') : '';
  return `client-ledgers-${name ? `${name}-` : ''}${report.from}-to-${report.to}.${ext}`;
}

interface AccountantPackRow {
  id: number;
  period: string;
  pdf_key: string;
  xlsx_key: string;
  zip_key: string;
  expense_file_count: number;
  income_total_ils_minor: number;
  expense_total_ils_minor: number;
  generated_at: string;
  emailed_at: string | null;
  email_error: string | null;
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Filters a catalog report may read. Anything else in the query string is ignored. */
const REPORT_FILTERS = ['clientId', 'clientName', 'type', 'status', 'bucket', 'supplierId', 'categoryId', 'fixed', 'service', 'method', 'late', 'group'];

function reportParams(c: Context<AppEnv>, today: string) {
  const { from, to } = dateRange(c);
  const filters: Record<string, string> = {};
  for (const key of REPORT_FILTERS) {
    const v = c.req.query(key);
    if (v !== undefined && v !== '') filters[key] = v;
  }
  // R80: quotes are owner only. A report that lists documents leaves them out for the rest.
  return { from, to, today, filters, businessId: businessIdOf(c), hideQuotes: !hasFeature(c.get('user'), 'quotes'), showPeople: c.get('user').role === 'owner' };
}

/** R76: Reports > Income report, with the payslips when the user asked for them. */
async function incomeWithPayslips(c: Context<AppEnv>): Promise<IncomeReport> {
  const { from, to } = dateRange(c);
  const businessId = businessIdOf(c);
  const report = { ...(await incomeReport(c.env.DB, from, to, businessId)), receivedIlsMinor: await moneyReceivedIls(c.env.DB, businessId, from, to) };
  const opts = payslipOptions((k) => c.req.query(k), (k) => c.req.queries(k));
  if (!opts.includePayslips) return report;
  return { ...report, salary: incomeSalary(await payslipSection(c.env.DB, from, to, businessId, opts.employerIds), report) };
}

/** R76: Income by payment method gets one salary row per employer when the user asked for them. */
async function catalogWithPayslips(c: Context<AppEnv>, id: string, today: string): Promise<ReportResult> {
  const params = reportParams(c, today);
  const result = await runReport(c.env.DB, id, params);
  const opts = payslipOptions((k) => c.req.query(k), (k) => c.req.queries(k));
  if (id !== 'income-by-payment-method' || !opts.includePayslips) return result;
  const section = await payslipSection(c.env.DB, params.from, params.to, params.businessId, opts.employerIds);
  return { ...result, salary: paymentMethodSalary(section, result.totals.ils ?? 0) };
}

/** R80: reports that show bank or card rows need the accountant's Bank matches switch too. R84: hours need Income documents. */
const REPORT_EXTRA_FEATURE: Record<string, Feature> = { 'bank-vs-books': 'bank_matches', 'hours-by-client': 'income_documents' };

function reportId(c: Context<AppEnv>): string {
  const id = c.req.param('id') ?? '';
  if (!REPORT_IDS.includes(id)) throw new NotFoundError('Report', id);
  const extra = REPORT_EXTRA_FEATURE[id];
  if (extra && !hasFeature(c.get('user'), extra)) throw new ForbiddenError();
  return id;
}

const PACK_FILES = { pdf: 'pdf_key', xlsx: 'xlsx_key', zip: 'zip_key' } as const;
type PackFile = keyof typeof PACK_FILES;

/** Routes under /api/reports. Reads need `reports` (both roles, per docs/accountant-access.md). */
export function reportsRoutes(options: { today?: () => string } = {}): Hono<AppEnv> {
  const today = options.today ?? (() => todayIsrael());
  const r = new Hono<AppEnv>();
  r.use('*', requireFeature('reports'));

  r.get('/income', async (c) => c.json(await incomeWithPayslips(c)));
  r.get('/income.csv', async (c) => {
    const report = await incomeWithPayslips(c);
    return download(c, incomeCsv(report), `income-${report.from}-to-${report.to}.csv`, 'text/csv');
  });
  r.get('/income.xlsx', async (c) => {
    const report = await incomeWithPayslips(c);
    return download(c, incomeXlsx(report), `income-${report.from}-to-${report.to}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  r.get('/expenses', async (c) => {
    const { from, to } = dateRange(c);
    return c.json(await expenseReport(c.env.DB, from, to, businessIdOf(c)));
  });
  r.get('/expenses.csv', async (c) => {
    const { from, to } = dateRange(c);
    return download(c, expenseCsv(await expenseReport(c.env.DB, from, to, businessIdOf(c))), `expenses-${from}-to-${to}.csv`, 'text/csv');
  });
  r.get('/expenses.xlsx', async (c) => {
    const { from, to } = dateRange(c);
    return download(
      c,
      expenseXlsx(await expenseReport(c.env.DB, from, to, businessIdOf(c))),
      `expenses-${from}-to-${to}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });

  r.get('/profit-loss', async (c) => {
    const { from, to } = dateRange(c);
    return c.json(await profitLossReport(c.env.DB, from, to, businessIdOf(c)));
  });
  r.get('/profit-loss.csv', async (c) => {
    const { from, to } = dateRange(c);
    return download(c, profitLossCsv(await profitLossReport(c.env.DB, from, to, businessIdOf(c))), `profit-loss-${from}-to-${to}.csv`, 'text/csv');
  });

  r.get('/profit-loss.xlsx', async (c) => {
    const { from, to } = dateRange(c);
    return download(c, buildXlsx([profitLossSheet(await profitLossReport(c.env.DB, from, to, businessIdOf(c)))]), `profit-loss-${from}-to-${to}.xlsx`, XLSX_TYPE);
  });

  // R21 report catalog: one shape for every report, JSON plus CSV and XLSX exports.
  r.get('/r/:id', async (c) => c.json(await catalogWithPayslips(c, reportId(c), today())));
  r.get('/r/:id/csv', async (c) => {
    const id = reportId(c);
    const result = await catalogWithPayslips(c, id, today());
    return download(c, reportCsv(result), `${id}-${result.from}-to-${result.to}.csv`, 'text/csv');
  });
  r.get('/r/:id/xlsx', async (c) => {
    const id = reportId(c);
    const result = await catalogWithPayslips(c, id, today());
    return download(c, reportXlsx(result), `${id}-${result.from}-to-${result.to}.xlsx`, XLSX_TYPE);
  });

  // Download documents for a period: filed PDFs are income documents, so this also needs that feature.
  r.get('/documents.zip', requireFeature('income_documents'), async (c) => {
    const { from, to } = dateRange(c);
    // R80: quotes are owner only.
    const zip = await buildDocumentsZip(c.env, from, to, businessIdOf(c), { hideQuotes: !hasFeature(c.get('user'), 'quotes') });
    return download(c, zip.bytes, `documents-${from}-to-${to}.zip`, 'application/zip');
  });

  r.get('/advance-base', async (c) => {
    const { from, to } = dateRange(c);
    return c.json(await advanceBaseReport(c.env.DB, from, to, businessIdOf(c)));
  });
  r.get('/advance-base.csv', async (c) => {
    const { from, to } = dateRange(c);
    return download(c, advanceBaseCsv(await advanceBaseReport(c.env.DB, from, to, businessIdOf(c))), `advance-base-${from}-to-${to}.csv`, 'text/csv');
  });

  // Client ledgers (תוספת ה׳, R16 task 11): every document and payment per client, running
  // balance in ILS and in the document currency. Same `reports` feature gate as every other
  // report in this module (module-wide r.use('*', ...) above); every accountant request is
  // already audited by authenticate() (CLAUDE.md rule 6), the same as the rest of this module.
  r.get('/client-ledgers', async (c) => {
    const { from, to } = dateRange(c);
    return c.json(await clientLedgersReport(c.env.DB, from, to, businessIdOf(c), clientIdParam(c)));
  });
  r.get('/client-ledgers.csv', async (c) => {
    const { from, to } = dateRange(c);
    const report = await clientLedgersReport(c.env.DB, from, to, businessIdOf(c), clientIdParam(c));
    return download(c, clientLedgersCsv(report), ledgerFileName(report, 'csv'), 'text/csv');
  });
  r.get('/client-ledgers.xlsx', async (c) => {
    const { from, to } = dateRange(c);
    const report = await clientLedgersReport(c.env.DB, from, to, businessIdOf(c), clientIdParam(c));
    return download(c, buildXlsx([clientLedgersSheet(report)]), ledgerFileName(report, 'xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  r.get('/packs', requireFeature('monthly_pack'), async (c) => {
    const rows = await c.env.DB.prepare('SELECT * FROM accountant_packs WHERE business_id = ? ORDER BY period DESC').bind(businessIdOf(c)).all<AccountantPackRow>();
    return c.json({ packs: rows.results });
  });

  // Generating a pack on demand is an owner action: an accountant only ever downloads one
  // (docs/accountant-access.md, "Monthly pack" is a "can: download" row, not "can: generate").
  r.post('/packs/run', requireRole('owner'), async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { period?: string };
    const period = body.period ?? todayIsrael().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) throw new ValidationError('period must be YYYY-MM.');
    const result = await buildAccountantPack(c.env, period, businessIdOf(c));
    return c.json({ pack: result }, 201);
  });

  r.get('/packs/:id/download/:file', requireFeature('monthly_pack'), async (c) => {
    const id = Number(c.req.param('id'));
    const file = c.req.param('file') as PackFile;
    if (!(file in PACK_FILES)) throw new ValidationError('file must be pdf, xlsx or zip.');
    const pack = await first<AccountantPackRow>(c.env.DB, 'SELECT * FROM accountant_packs WHERE id = ? AND business_id = ?', id, businessIdOf(c));
    if (!pack) throw new NotFoundError('Accountant pack', id);
    const key = pack[PACK_FILES[file]];
    const { path } = await signDownloadUrl(c.env, key, 'monthly_pack', undefined, { businessId: businessIdOf(c) });
    return c.json({ path });
  });

  return r;
}
