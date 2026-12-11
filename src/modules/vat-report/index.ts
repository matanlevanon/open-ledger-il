import { type Context, Hono } from 'hono';
import { actorFrom } from '../../core/audit';
import { isLedgerAdmin, requireFeature, requireLedgerAdmin, requireRole } from '../../core/auth';
import { businessIdOf, forEachBusiness } from '../../core/business';
import { assertDate, first, todayIsrael } from '../../core/db';
import { ValidationError } from '../../core/errors';
import type { ModuleDef } from '../../core/module';
import type { AppEnv, Env } from '../../env';
import { isDemo } from '../demo/config';
import { demoMailerFor } from '../demo/outbox';
import { withDemoWatermark } from '../demo/watermark';
import { slackNotifier } from '../ita/notify';
import { BrowserRenderingPdfEngine, type PdfEngine } from '../pdf/engine';
import { ResendMailer } from '../sending/mailer';
import { evaluateVatAlerts } from './alerts';
import { DeadlineInput, addDeadline, deleteDeadline, listDeadlines, saveDeadline } from './deadlines';
import { vatReportApiInput, vatReportCsv, vatReportHtml, vatReportXlsx } from './exports';
import { filingFile, listFilings, listPeriods, markFiled, unmarkFiled, vatReport } from './service';
import { SettingsInput, saveSettings, vatReportSettings } from './settings';
import type { Lang } from './text';

/** The 07:00 sweep the ceiling alerts use. No new cron trigger. */
export const VAT_ALERT_CRON = '0 7 * * *';

export interface VatReportOptions {
  /** Business date. Default: today in Israel. */
  today?: () => string;
  engineFor?: (env: Env) => PdfEngine;
}

function defaultEngine(env: Env): PdfEngine {
  if (!env.BROWSER) throw new ValidationError('Browser Rendering is not configured (the BROWSER binding is missing).');
  return withDemoWatermark(new BrowserRenderingPdfEngine(env.BROWSER), env);
}

async function jsonBody(c: Context<AppEnv>): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

function idParam(c: Context<AppEnv>): number {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Not a valid id.');
  return id;
}

const langOf = (c: Context<AppEnv>): Lang => (c.req.query('lang') === 'he' ? 'he' : 'en');

function download(body: string | Uint8Array | ArrayBuffer, name: string, type: string): Response {
  return new Response(body, { headers: { 'content-type': type, 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'private, no-store' } });
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** R74: /api/vat-report. Owner, and an accountant with reports on. Only the owner marks a period as filed. */
export function createVatReportModule(options: VatReportOptions = {}): ModuleDef {
  const today = options.today ?? (() => todayIsrael());
  const engineFor = options.engineFor ?? defaultEngine;
  const r = new Hono<AppEnv>();
  r.use('*', requireFeature('reports'));

  const report = (c: Context<AppEnv>) => vatReport(c.env, businessIdOf(c), c.req.query('period') || null, today());

  r.get('/', async (c) => c.json({ report: await report(c), periods: await listPeriods(c.env.DB, businessIdOf(c), today()) }));
  r.get('/report.json', async (c) => {
    const result = await report(c);
    return download(`${JSON.stringify(vatReportApiInput(result), null, 2)}\n`, `vat-report-${result.period.key}.json`, 'application/json');
  });
  r.get('/report.csv', async (c) => {
    const result = await report(c);
    return download(vatReportCsv(result, langOf(c)), `vat-report-${result.period.key}.csv`, 'text/csv; charset=utf-8');
  });
  r.get('/report.xlsx', async (c) => {
    const result = await report(c);
    return download(vatReportXlsx(result, langOf(c)), `vat-report-${result.period.key}.xlsx`, XLSX_TYPE);
  });
  r.get('/report.pdf', async (c) => {
    const result = await report(c);
    const lang = langOf(c);
    const biz = await first<{ name_en: string | null; name_he: string | null }>(c.env.DB, 'SELECT name_en, name_he FROM businesses WHERE id = ?', businessIdOf(c));
    const name = (lang === 'he' ? biz?.name_he || biz?.name_en : biz?.name_en || biz?.name_he) ?? '';
    return download(await engineFor(c.env).renderPdf(vatReportHtml(result, name, lang)), `vat-report-${result.period.key}.pdf`, 'application/pdf');
  });

  r.get('/filings', async (c) => c.json({ filings: await listFilings(c.env.DB, businessIdOf(c)) }));
  r.post('/filings', requireRole('owner'), async (c) => {
    const form = await c.req.parseBody();
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const period = text(form.period);
    if (!period) throw new ValidationError('"period" must be YYYYMM.');
    const payment = text(form.paymentMinor);
    const paymentMinor = payment === null ? null : Number(payment);
    if (paymentMinor !== null && (!Number.isSafeInteger(paymentMinor) || paymentMinor < 0)) throw new ValidationError('The amount paid is not valid.');
    const reference = text(form.reference);
    if (reference && reference.length > 60) throw new ValidationError('The reference is too long.');
    const file = form.file instanceof File && form.file.size > 0 ? form.file : null;
    await markFiled(
      c.env,
      actorFrom(c),
      businessIdOf(c),
      {
        period,
        filedOn: assertDate(text(form.filedOn) ?? '', 'filedOn'),
        reference,
        paymentMinor,
        file: file ? { name: file.name, type: file.type, bytes: await file.arrayBuffer() } : null,
      },
      today(),
    );
    return c.json({ report: await vatReport(c.env, businessIdOf(c), period, today()) }, 201);
  });
  r.delete('/filings/:id', requireRole('owner'), async (c) => {
    await unmarkFiled(c.env, actorFrom(c), businessIdOf(c), idParam(c));
    return c.json({ deleted: true });
  });
  r.get('/filings/:id/file', async (c) => {
    const f = await filingFile(c.env, businessIdOf(c), idParam(c));
    return new Response(f.body, {
      headers: { 'content-type': f.type, 'cache-control': 'private, no-store', 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}` },
    });
  });

  r.get('/settings', async (c) => c.json(await vatReportSettings(c.env.DB, businessIdOf(c), today())));
  r.put('/settings', requireRole('owner'), async (c) => {
    const input = SettingsInput.parse(await jsonBody(c));
    await saveSettings(c.env.DB, actorFrom(c), businessIdOf(c), input);
    return c.json(await vatReportSettings(c.env.DB, businessIdOf(c), today()));
  });

  // The deadline calendar is one table for every business, so only a Ledger admin edits it.
  const deadlines = async (c: Context<AppEnv>, year?: number) => {
    const y = year ?? Number(c.req.query('year') || today().slice(0, 4));
    if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new ValidationError('"year" is not valid.');
    return c.json({ ...(await listDeadlines(c.env.DB, y)), canEdit: isLedgerAdmin(c.get('user')) });
  };
  r.get('/deadlines', (c) => deadlines(c));
  r.post('/deadlines', requireLedgerAdmin(), async (c) => {
    const input = DeadlineInput.parse(await jsonBody(c));
    await addDeadline(c.env.DB, actorFrom(c), input);
    return deadlines(c, Number(input.period.slice(0, 4)));
  });
  r.patch('/deadlines/:id', requireLedgerAdmin(), async (c) => {
    const input = DeadlineInput.parse(await jsonBody(c));
    await saveDeadline(c.env.DB, actorFrom(c), idParam(c), input);
    return deadlines(c, Number(input.period.slice(0, 4)));
  });
  r.delete('/deadlines/:id', requireLedgerAdmin(), async (c) => {
    await deleteDeadline(c.env.DB, actorFrom(c), idParam(c));
    return c.json({ deleted: true });
  });

  return {
    name: 'vat-report',
    basePath: '/vat-report',
    routes: r,
    crons: [VAT_ALERT_CRON],
    async scheduled(controller, env) {
      // The demo sends nothing to anyone.
      if (controller.cron !== VAT_ALERT_CRON || isDemo(env)) return;
      const deps = {
        notifier: slackNotifier(env.SLACK_WEBHOOK_URL, (input, init) => fetch(input, init)),
        mailer: demoMailerFor(env) ?? (env.MAIL_API_KEY && env.MAIL_FROM ? new ResendMailer(env.MAIL_API_KEY, env.MAIL_FROM) : null),
        baseUrl: env.PUBLIC_APP_URL ?? '',
      };
      // forEachBusiness skips a moved-out business.
      await forEachBusiness(env.DB, 'vat_report.alerts', async (businessId) => {
        await evaluateVatAlerts(env.DB, businessId, todayIsrael(), deps);
      });
    },
  };
}

export const vatReportModule = createVatReportModule();
