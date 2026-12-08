import { demoMailerFor } from '../demo/outbox';
import { type Context, Hono } from 'hono';
import { forEachBusiness } from '../../core/business';
import { z } from 'zod';
import { type AuditActor, actorFrom } from '../../core/audit';
import { type AuthUser, FEATURES, requireFeature } from '../../core/auth';
import { first } from '../../core/db';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { ModuleDef } from '../../core/module';
import type { AppEnv, Env } from '../../env';
import { type DocumentsModuleOptions, buildDocumentsServices } from '../documents';
import type { Ctx } from '../documents/service';
import { ResendMailer, sendDocumentEmail } from '../sending';
import { slackNotifier } from '../ita/notify';
import { FREQUENCIES, SERVICE_PERIODS, type PendingNotifier, type SendFn, approveRun, createSchedule, deleteSchedule, listRuns, listSchedules, runDue, skipRun, updateSchedule } from './service';

/**
 * Posts to Slack (SLACK_WEBHOOK_URL) when a recurring copy waits for approval: what it is, for whom,
 * how much, and a link to the Approvals page. No webhook set: nothing is sent.
 */
function pendingSlack(env: Env, baseUrl: string): PendingNotifier {
  const slack = slackNotifier(env.SLACK_WEBHOOK_URL, (input, init) => fetch(input, init));
  return async ({ documentId, scheduleName }) => {
    const doc = await first<{ type_name: string; client_name: string | null; total_minor: number; currency: string; due_date: string | null }>(
      env.DB,
      `SELECT dt.name_en AS type_name, COALESCE(NULLIF(c.name_en, ''), c.name_he) AS client_name, d.total_minor, d.currency, d.due_date
       FROM documents d JOIN document_types dt ON dt.code = d.type LEFT JOIN clients c ON c.id = d.client_id WHERE d.id = ?`,
      documentId,
    );
    if (!doc) return;
    let amount = `${(doc.total_minor / 100).toFixed(2)} ${doc.currency}`;
    try {
      amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: doc.currency }).format(doc.total_minor / 100);
    } catch {
      // keep the plain form
    }
    const parts = [`${doc.type_name}${doc.client_name ? ` for ${doc.client_name}` : ''}`, amount, doc.due_date ? `due ${doc.due_date}` : null].filter(Boolean);
    const link = baseUrl ? `${baseUrl}/income/approvals` : '/income/approvals';
    await slack.send(`:hourglass: Recurring document waiting for your approval${scheduleName ? ` (${scheduleName})` : ''}: ${parts.join(', ')}. Approve or skip: ${link}`);
  };
}

/** Daily, with the payment reminders: a copy made in the morning is in the client's inbox with them. */
export const RECURRING_CRON = '0 7 * * *';

export interface RecurringModuleOptions {
  documentsOptions?: DocumentsModuleOptions;
  /** Emails a final document. Default: the sending module's email with the real mailer. Tests pass a fake. */
  send?: (env: Env, baseUrl: string) => SendFn;
}

function defaultSend(env: Env, baseUrl: string): SendFn {
  return async (documentId, actor, businessId) => {
    // R26: demo mode keeps the email in the outbox. Nothing reaches a client.
    const demo = demoMailerFor({ ...env, DEMO_BUSINESS_ID: String(businessId) });
    if (!demo && !env.MAIL_API_KEY) throw new Error('MAIL_API_KEY is not set. Outgoing email is unavailable.');
    await sendDocumentEmail({ db: env.DB, files: env.FILES, env, mailer: demo ?? new ResendMailer(env.MAIL_API_KEY!), baseUrl, businessId }, { documentId, actor });
  };
}

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const createInput = z.object({
  templateDocumentId: z.number().int().positive(),
  name: z.string().max(200).nullable().optional(),
  frequency: z.enum(FREQUENCIES),
  startDate: dateString,
  endDate: dateString.nullable().optional(),
  mode: z.enum(['approve', 'auto']).default('approve'),
  sendEmail: z.boolean().default(true),
  /** Payment terms: each copy is due this many days after it is issued. */
  dueDays: z.number().int().min(0).max(365).nullable().optional(),
  /** The month each copy names at the end of its lines, counted from the copy's date. */
  servicePeriod: z.enum(SERVICE_PERIODS).nullable().optional(),
});
const patchInput = z.object({
  name: z.string().max(200).nullable().optional(),
  frequency: z.enum(FREQUENCIES).optional(),
  nextRunDate: dateString.optional(),
  endDate: dateString.nullable().optional(),
  mode: z.enum(['approve', 'auto']).optional(),
  sendEmail: z.boolean().optional(),
  active: z.boolean().optional(),
  dueDays: z.number().int().min(0).max(365).nullable().optional(),
  templateDocumentId: z.number().int().positive().optional(),
  servicePeriod: z.enum(SERVICE_PERIODS).nullable().optional(),
});

async function body(c: Context<AppEnv>): Promise<unknown> {
  const text = await c.req.text();
  try {
    return text ? (JSON.parse(text) as unknown) : {};
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

function idParam(c: Context<AppEnv>): number {
  const v = Number(c.req.param('id'));
  if (!Number.isSafeInteger(v) || v <= 0) throw new NotFoundError('Recurring', c.req.param('id'));
  return v;
}

/** The documents Ctx for the cron in one business: acts as its first active owner, audited as the recurring job. */
async function cronCtx(env: Env, options: RecurringModuleOptions, businessId: number): Promise<Ctx | null> {
  const owner = await first<{ id: number; email: string; name: string | null }>(
    env.DB,
    `SELECT u.id, u.email, u.name FROM users u JOIN user_businesses ub ON ub.user_id = u.id AND ub.business_id = ? AND ub.role = 'owner'
      WHERE u.active = 1 ORDER BY u.id LIMIT 1`,
    businessId,
  );
  if (!owner) return null;
  const user: AuthUser = {
    id: owner.id,
    email: owner.email,
    name: owner.name,
    role: 'owner',
    features: [...FEATURES],
    theme: null,
    locale: null,
    businessId,
    businesses: [{ id: businessId, role: 'owner' }],
  };
  const actor: AuditActor = { userId: owner.id, email: owner.email, role: 'system:recurring', ip: null, userAgent: null, businessId };
  return { db: env.DB, actor, user, services: buildDocumentsServices(options.documentsOptions ?? {}, env) };
}

/** Recurring documents: /api/recurring, plus the daily run. Owner only (issue_documents). */
export function createRecurringModule(options: RecurringModuleOptions = {}): ModuleDef {
  const sendFor = options.send ?? defaultSend;
  const r = new Hono<AppEnv>();
  const ctx = (c: Context<AppEnv>): Ctx => ({
    db: c.env.DB,
    actor: actorFrom(c),
    user: c.get('user'),
    services: buildDocumentsServices(options.documentsOptions ?? {}, c.env),
  });
  const send = (c: Context<AppEnv>) => sendFor(c.env, c.env.PUBLIC_APP_URL || new URL(c.req.url).origin);
  const state = async (c: Context<AppEnv>) => ({
    schedules: await listSchedules(c.env.DB, c.get('user').businessId),
    runs: await listRuns(c.env.DB, c.get('user').businessId),
  });

  r.get('/', requireFeature('issue_documents'), async (c) => c.json(await state(c)));

  r.post('/', requireFeature('issue_documents'), async (c) => {
    await createSchedule(ctx(c), createInput.parse(await body(c)));
    return c.json(await state(c), 201);
  });

  r.patch('/:id', requireFeature('issue_documents'), async (c) => {
    await updateSchedule(ctx(c), idParam(c), patchInput.parse(await body(c)));
    return c.json(await state(c));
  });

  r.delete('/:id', requireFeature('issue_documents'), async (c) => {
    await deleteSchedule(ctx(c), idParam(c));
    return c.json(await state(c));
  });

  /** Runs every schedule that is due today, now, instead of waiting for the morning run. */
  r.post('/run-due', requireFeature('issue_documents'), async (c) => {
    const result = await runDue(ctx(c), send(c), pendingSlack(c.env, c.env.PUBLIC_APP_URL || new URL(c.req.url).origin));
    return c.json({ ...result, ...(await state(c)) });
  });

  r.post('/runs/:id/approve', requireFeature('issue_documents'), async (c) => {
    await approveRun(ctx(c), idParam(c), send(c));
    return c.json(await state(c));
  });

  r.post('/runs/:id/skip', requireFeature('issue_documents'), async (c) => {
    await skipRun(ctx(c), idParam(c));
    return c.json(await state(c));
  });

  return {
    name: 'recurring',
    basePath: '/recurring',
    routes: r,
    crons: [RECURRING_CRON],
    async scheduled(controller, env) {
      if (controller.cron !== RECURRING_CRON) return;
      // R24: each business runs its own schedules, as its own owner.
      await forEachBusiness(env.DB, 'recurring.run_due', async (businessId) => {
        const c = await cronCtx(env, options, businessId);
        if (!c) return;
        await runDue(c, sendFor(env, env.PUBLIC_APP_URL ?? ''), pendingSlack(env, env.PUBLIC_APP_URL ?? ''));
      });
    },
  };
}

export { nextRunDate, runDue, servicePeriodLabel, skipMissedRuns } from './service';
