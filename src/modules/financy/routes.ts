import { Hono } from 'hono';
import { z } from 'zod';
import { actorFrom } from '../../core/audit';
import { requireFeatureOrAssistant, requireRole } from '../../core/auth';
import { businessIdOf } from '../../core/business';
import { ForbiddenError, ValidationError } from '../../core/errors';
import { fileResponse } from '../../core/file-response';
import type { AppEnv } from '../../env';
import { isDemo } from '../demo/config';
import {
  MATCH_STATUSES,
  addAsExpense,
  assertConnected,
  countTransaction,
  ignoreTransaction,
  listBankAccounts,
  listBankTransactions,
  matchCandidates,
  matchToExpense,
  suggestDocument,
  unmatchTransaction,
} from './activity';
import { financyDashboard, recentTransactions } from './dashboard';
import { FLOWS } from './flows';
import { providerLogo } from './logos';
import { boiRateSource } from '../fx';
import { todayIsrael } from '../../core/db';
import { availableAccounts, pickAccounts } from './accounts';
import { type FinancyDeps, connectionView, deleteBankData, disconnect, loadConnection, saveConnection } from './connection';
import { DEFAULT_SYNC_DAYS, syncFinancy } from './sync';

/**
 * R40: /api/financy. The connection (owner only, never in the demo) and Bank activity (owner and
 * assistant act, the accountant reads). No answer ever carries the client secret.
 */

const ConnectBody = z.object({
  clientId: z.string().trim().min(1, 'Paste the Client ID.').max(200),
  clientSecret: z.string().trim().min(4, 'Paste the Client Secret.').max(500),
  userId: z.string().trim().min(1, 'Paste the User ID.').max(200),
});

const PickBody = z.object({
  accountIds: z.array(z.string().min(1).max(200)).max(100),
  confirm: z.boolean().optional(),
  nicknames: z.record(z.string().max(200), z.string().max(40, 'A nickname has 40 characters at most.')).optional(),
});

const MatchBody = z
  .object({ expenseId: z.number().int().positive().optional(), documentId: z.number().int().positive().optional() })
  .refine((b) => Boolean(b.expenseId) !== Boolean(b.documentId), 'Send expenseId or documentId.');

const ActivityQuery = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').optional(),
  account: z.string().max(200).optional(),
  direction: z.enum(['in', 'out']).optional(),
  status: z.enum(MATCH_STATUSES).optional(),
  flow: z.enum(FLOWS).optional(),
  q: z.string().max(100, 'Search with 100 characters at most.').optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

const RecentQuery = z.object({
  account: z.string().max(200).optional(),
  kind: z.enum(['BANK', 'CARD']).optional(),
});

function idParam(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Expected a positive integer id.');
  return id;
}

export function createFinancyRoutes(resolveDeps: (env: AppEnv['Bindings']) => FinancyDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();
  const owner = requireRole('owner');
  const notInDemo = async (c: { env: AppEnv['Bindings'] }, next: () => Promise<void>) => {
    if (isDemo(c.env)) throw new ForbiddenError();
    await next();
  };
  const view = async (db: D1Database, businessId: number) => connectionView(await loadConnection(db, businessId));

  r.get('/', owner, notInDemo, async (c) => c.json({ connection: await view(c.env.DB, businessIdOf(c)) }));

  // Connect, or replace the details. Financy is asked first. A refusal saves nothing. Nothing is
  // pulled until the owner picks the business accounts (task 3b), so the answer lists them.
  r.put('/', owner, notInDemo, async (c) => {
    const body = ConnectBody.parse(await c.req.json().catch(() => ({})));
    const deps = resolveDeps(c.env);
    await saveConnection(c.env, deps, body, actorFrom(c));
    c.header('Cache-Control', 'no-store');
    return c.json({ connection: await view(c.env.DB, businessIdOf(c)), accounts: await availableAccounts(c.env, deps, businessIdOf(c)) });
  });

  // Task 3b: the CHECKING and CARD accounts Financy holds, read live, with the picked ones marked.
  r.get('/available-accounts', owner, notInDemo, async (c) => c.json({ accounts: await availableAccounts(c.env, resolveDeps(c.env), businessIdOf(c)) }));

  // Task 3b: save the picks, then sync them. Unticking an account with stored rows needs `confirm`.
  r.put('/picked-accounts', owner, notInDemo, async (c) => {
    const body = PickBody.parse(await c.req.json().catch(() => ({})));
    const result = await pickAccounts(c.env, resolveDeps(c.env), body.accountIds, body.confirm === true, actorFrom(c), body.nicknames);
    return c.json({ connection: await view(c.env.DB, businessIdOf(c)), ...result });
  });

  r.post('/sync', owner, notInDemo, async (c) => {
    const actor = actorFrom(c);
    const counts = await syncFinancy(c.env, resolveDeps(c.env), businessIdOf(c), { days: DEFAULT_SYNC_DAYS, actor });
    return c.json({ connection: await view(c.env.DB, businessIdOf(c)), sync: counts });
  });

  r.delete('/', owner, notInDemo, async (c) => {
    await disconnect(c.env.DB, actorFrom(c));
    return c.json({ connection: await view(c.env.DB, businessIdOf(c)) });
  });

  r.delete('/data', owner, notInDemo, async (c) => c.json({ deleted: await deleteBankData(c.env.DB, actorFrom(c)) }));

  // Bank activity.
  r.get('/accounts', requireFeatureOrAssistant('bank_matches'), async (c) => {
    await assertConnected(c.env.DB, businessIdOf(c));
    return c.json({ accounts: await listBankAccounts(c.env.DB, businessIdOf(c)) });
  });

  r.get('/transactions', requireFeatureOrAssistant('bank_matches'), async (c) => {
    const q = ActivityQuery.parse(c.req.query());
    const businessId = businessIdOf(c);
    await assertConnected(c.env.DB, businessId);
    const role = c.get('user').role;
    return c.json({
      transactions: await listBankTransactions(c.env.DB, businessId, { month: q.month, accountId: q.account, direction: q.direction, status: q.status, flow: q.flow, q: q.q, limit: q.limit, offset: q.offset }),
      accounts: await listBankAccounts(c.env.DB, businessId),
      canEdit: role === 'owner' || role === 'assistant',
    });
  });

  r.post('/transactions/:id/add-expense', requireRole('owner', 'assistant'), async (c) =>
    c.json(await addAsExpense(c.env, idParam(c.req.param('id')), actorFrom(c)), 201),
  );

  // R42: "Count this". A row marked as a transfer or a card bill counts again, and stays counted.
  r.post('/transactions/:id/count', requireRole('owner', 'assistant'), async (c) =>
    c.json({ transaction: await countTransaction(c.env.DB, idParam(c.req.param('id')), actorFrom(c)) }),
  );

  // R42 task 5: match by hand. Money out to an expense, money in to an open document (a suggestion only).
  r.get('/transactions/:id/candidates', requireRole('owner', 'assistant'), async (c) =>
    c.json({ candidates: await matchCandidates(c.env.DB, idParam(c.req.param('id')), businessIdOf(c), c.req.query('q')) }),
  );

  r.put('/transactions/:id/match', requireRole('owner', 'assistant'), async (c) => {
    const body = MatchBody.parse(await c.req.json().catch(() => ({})));
    const id = idParam(c.req.param('id'));
    const transaction = body.expenseId
      ? await matchToExpense(c.env.DB, id, body.expenseId, actorFrom(c))
      : await suggestDocument(c.env.DB, id, body.documentId!, actorFrom(c));
    return c.json({ transaction });
  });

  r.delete('/transactions/:id/match', requireRole('owner', 'assistant'), async (c) =>
    c.json({ transaction: await unmatchTransaction(c.env.DB, idParam(c.req.param('id')), actorFrom(c)) }),
  );

  // R42 task 2: the Financy Dashboard tab, in one call. Null when nothing is connected or picked.
  r.get('/dashboard', requireRole('owner', 'assistant'), async (c) => {
    const months = c.req.query('months') === '6' ? 6 : 3;
    const deps = resolveDeps(c.env);
    return c.json({ dashboard: await financyDashboard(c.env.DB, deps.fx ?? boiRateSource(c.env.DB), businessIdOf(c), todayIsrael(), months, c.req.query('moves') === '1') });
  });

  // The bank's or card company's logo, as Financy lists it. A miss is a 404, and the letters stay.
  r.get('/logos/:provider', requireRole('owner', 'assistant'), async (c) => {
    const logo = isDemo(c.env) ? null : await providerLogo(c.env, resolveDeps(c.env), businessIdOf(c), c.req.param('provider'));
    if (!logo) return c.body(null, 404, { 'Cache-Control': 'private, max-age=3600' });
    return fileResponse(logo.bytes, { contentType: logo.type, cacheControl: 'private, max-age=604800' });
  });

  // The dashboard's recent rows for one account, or for bank accounts or cards only.
  r.get('/dashboard/recent', requireRole('owner', 'assistant'), async (c) => {
    const q = RecentQuery.parse(c.req.query());
    const businessId = businessIdOf(c);
    await assertConnected(c.env.DB, businessId);
    return c.json({ transactions: await recentTransactions(c.env.DB, businessId, todayIsrael().slice(0, 7), { accountId: q.account, kind: q.kind }) });
  });

  r.post('/transactions/:id/ignore', requireRole('owner', 'assistant'), async (c) =>
    c.json({ transaction: await ignoreTransaction(c.env.DB, idParam(c.req.param('id')), actorFrom(c)) }),
  );

  return r;
}
