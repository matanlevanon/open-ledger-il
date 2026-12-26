import { type Context, Hono } from 'hono';
import { actorFrom } from '../../core/audit';
import { requireFeature, requireRole } from '../../core/auth';
import { businessIdOf, forEachBusiness } from '../../core/business';
import { assertDate, first, todayIsrael } from '../../core/db';
import { ConfigError, NotFoundError, ValidationError } from '../../core/errors';
import type { ModuleDef } from '../../core/module';
import type { AppEnv, Env } from '../../env';
import { isDemo } from '../demo/config';
import { withDemoWatermark } from '../demo/watermark';
import { type DocumentsModuleOptions, buildDocumentsServices } from '../documents';
import { getDoc } from '../documents/repo';
import { type Ctx, assertCanSeeType } from '../documents/service';
import { BrowserRenderingPdfEngine, type PdfEngine } from '../pdf/engine';
import { type Mailer, ResendMailer } from '../sending/mailer';
import { billHours, entriesByIds, unbilledGroups } from './billing';
import { readReminder, saveReminder, sendDueReminders } from './reminder';
import { billInput, dayInput, entryPatch, rateInput, reminderInput, settingsInput, timerInput, timerPatch } from './schemas';
import {
  addEntries,
  clientRates,
  dayEntries,
  deleteEntry,
  entryView,
  hourlyServices,
  noteTimer,
  recentPairs,
  rounding,
  runningTimer,
  setClientRate,
  setRounding,
  startTimer,
  stopTimer,
  timeClients,
  updateEntry,
  whoOf,
} from './service';
import { documentTimesheet, timesheetFilename, timesheetFor } from './timesheet';

/** The cron that already runs every 15 minutes. The Workers Free plan allows five, and all are taken. */
export const TIME_CRON = '*/15 * * * *';

export interface TimeModuleOptions {
  documentsOptions?: DocumentsModuleOptions;
  today?: () => string;
  /** Tests pass fakes. */
  engine?: (env: Env) => PdfEngine;
  mailer?: (env: Env) => Mailer | null;
}

async function body(c: Context<AppEnv>): Promise<unknown> {
  const text = await c.req.text();
  try {
    return text ? (JSON.parse(text) as unknown) : {};
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

function idParam(c: Context<AppEnv>, what: string): number {
  const v = Number(c.req.param('id'));
  if (!Number.isSafeInteger(v) || v <= 0) throw new NotFoundError(what, c.req.param('id') ?? '');
  return v;
}

function liveEngine(env: Env): PdfEngine {
  if (!env.BROWSER) throw new ConfigError('Browser Rendering is not configured (the BROWSER binding is missing).');
  return withDemoWatermark(new BrowserRenderingPdfEngine(env.BROWSER), env);
}

/** R84: /api/time. A person logs their own hours. Billing and the timesheet need the documents features. */
export function createTimeModule(options: TimeModuleOptions = {}): ModuleDef {
  const r = new Hono<AppEnv>();
  const today = options.today ?? (() => todayIsrael());
  const ctx = (c: Context<AppEnv>): Ctx => ({ db: c.env.DB, actor: actorFrom(c), user: c.get('user'), services: buildDocumentsServices(options.documentsOptions ?? {}, c.env) });
  const who = (c: Context<AppEnv>) => whoOf(c.get('user'));

  /** Everything the pickers need: clients, hourly services, client rates, the last pairs and the running timer. */
  r.get('/options', requireFeature('time'), async (c) => {
    const w = who(c);
    const [clients, services, rates, recent, timer, rule] = await Promise.all([
      timeClients(c.env.DB, w.businessId),
      hourlyServices(c.env.DB, w.businessId),
      clientRates(c.env.DB, w.businessId),
      recentPairs(c.env.DB, w),
      runningTimer(c.env.DB, w),
      rounding(c.env.DB, w.businessId),
    ]);
    return c.json({ clients, services, rates, recent, timer, rounding: rule, today: today() });
  });

  const timer = async (c: Context<AppEnv>) => ({ timer: await runningTimer(c.env.DB, who(c)) });
  r.get('/timer', requireFeature('time'), async (c) => c.json(await timer(c)));
  r.post('/timer', requireFeature('time'), async (c) => {
    await startTimer(c.env.DB, who(c), timerInput.parse(await body(c)));
    return c.json(await timer(c), 201);
  });
  r.patch('/timer', requireFeature('time'), async (c) => {
    await noteTimer(c.env.DB, who(c), timerPatch.parse(await body(c)).note);
    return c.json(await timer(c));
  });
  r.post('/timer/stop', requireFeature('time'), async (c) => c.json(await stopTimer(c.env.DB, who(c))));

  r.get('/day', requireFeature('time'), async (c) => {
    const date = c.req.query('date') ?? today();
    try {
      assertDate(date);
    } catch {
      throw new ValidationError('Use a real date in YYYY-MM-DD form.');
    }
    return c.json({ date, entries: await dayEntries(c.env.DB, who(c), date) });
  });
  r.post('/entries', requireFeature('time'), async (c) => {
    const input = dayInput.parse(await body(c));
    await addEntries(c.env.DB, actorFrom(c), who(c), input.date, input.entries, today());
    return c.json({ date: input.date, entries: await dayEntries(c.env.DB, who(c), input.date) }, 201);
  });
  r.patch('/entries/:id', requireFeature('time'), async (c) => {
    await updateEntry(c.env.DB, actorFrom(c), who(c), idParam(c, 'Time entry'), entryPatch.parse(await body(c)), today());
    return c.json({ ok: true });
  });
  r.delete('/entries/:id', requireFeature('time'), async (c) => {
    await deleteEntry(c.env.DB, actorFrom(c), who(c), idParam(c, 'Time entry'));
    return c.json({ ok: true });
  });

  // Billing covers everyone's hours for the client. Only an owner sees whose they are.
  const isOwner = (c: Context<AppEnv>) => c.get('user').role === 'owner';
  r.get('/unbilled', requireFeature('issue_documents'), async (c) => c.json({ groups: await unbilledGroups(c.env.DB, businessIdOf(c), isOwner(c)) }));
  r.post('/bill', requireFeature('issue_documents'), async (c) => c.json({ documentId: await billHours(ctx(c), billInput.parse(await body(c))) }, 201));

  /** ?ids=1,2,3: the timesheet as it would look, before a draft exists. */
  r.get('/timesheet', requireFeature('issue_documents'), async (c) => {
    const ids = [...new Set((c.req.query('ids') ?? '').split(',').map(Number))];
    if (ids.length > 2000 || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new ValidationError('Tick at least one entry.');
    const businessId = businessIdOf(c);
    const rows = await entriesByIds(c.env.DB, businessId, ids);
    if (rows.length !== ids.length) throw new NotFoundError('Time entry', ids.join(','));
    if (new Set(rows.map((x) => x.client_id)).size !== 1) throw new ValidationError('A timesheet holds the hours of one client.');
    const rule = await rounding(c.env.DB, businessId);
    const client = await first<{ client_copy_lang: string }>(c.env.DB, 'SELECT c.client_copy_lang FROM clients c WHERE c.id = ?', rows[0]!.client_id);
    return c.html(
      await timesheetFor(
        c.env.DB,
        c.env,
        businessId,
        rows.map((x) => entryView(x, rule)),
        { brandId: rows[0]!.brand_id, documentLabel: null, bilingual: client?.client_copy_lang === 'bilingual' },
      ),
    );
  });

  /** The timesheet of a document, as a PDF. */
  r.get('/documents/:id/timesheet.pdf', requireFeature('income_documents'), async (c) => {
    const businessId = businessIdOf(c);
    const doc = await getDoc(c.env.DB, idParam(c, 'Document'), businessId);
    assertCanSeeType(c.get('user'), doc.type);
    const html = await documentTimesheet(c.env.DB, c.env, businessId, doc);
    if (!html) throw new NotFoundError('Timesheet', doc.id);
    const pdf = await (options.engine ?? liveEngine)(c.env).renderPdf(html);
    return new Response(pdf, { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${timesheetFilename(doc)}"`, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' } });
  });
  r.get('/documents/:id', requireFeature('income_documents'), async (c) => {
    const doc = await getDoc(c.env.DB, idParam(c, 'Document'), businessIdOf(c));
    assertCanSeeType(c.get('user'), doc.type);
    const row = await first<{ minutes: number | null; n: number; attach: number | null }>(
      c.env.DB,
      `SELECT SUM(COALESCE(e.billed_minutes, e.minutes)) AS minutes, COUNT(*) AS n, (SELECT attach FROM document_timesheets WHERE document_id = ?1) AS attach
         FROM time_entries e WHERE e.billed_document_id = ?1`,
      doc.id,
    );
    return c.json({ entries: row?.n ?? 0, minutes: row?.minutes ?? 0, attach: row?.attach === 1 });
  });

  r.get('/reminder', requireFeature('time'), async (c) => c.json(await readReminder(c.env.DB, who(c))));
  r.put('/reminder', requireFeature('time'), async (c) => {
    await saveReminder(c.env.DB, who(c), reminderInput.parse(await body(c)));
    return c.json(await readReminder(c.env.DB, who(c)));
  });

  r.put('/settings', requireRole('owner'), async (c) => {
    const { rounding: rule } = settingsInput.parse(await body(c));
    await setRounding(c.env.DB, actorFrom(c), businessIdOf(c), rule);
    return c.json({ rounding: rule });
  });
  r.put('/rates', requireRole('owner'), async (c) => {
    await setClientRate(c.env.DB, actorFrom(c), businessIdOf(c), rateInput.parse(await body(c)));
    return c.json({ rates: await clientRates(c.env.DB, businessIdOf(c)) });
  });

  return {
    name: 'time',
    basePath: '/time',
    routes: r,
    crons: [TIME_CRON],
    async scheduled(controller, env) {
      if (controller.cron !== TIME_CRON || isDemo(env)) return;
      const mailer = (options.mailer ?? ((e: Env) => (e.MAIL_API_KEY && e.MAIL_FROM ? new ResendMailer(e.MAIL_API_KEY, e.MAIL_FROM) : null)))(env);
      if (!mailer || !env.PUBLIC_APP_URL) return;
      await forEachBusiness(env.DB, 'time.reminders', async (businessId) => {
        await sendDueReminders(env.DB, businessId, mailer, env.PUBLIC_APP_URL!);
      });
    },
  };
}
