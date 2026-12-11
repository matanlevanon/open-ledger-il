import { beforeEach, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import type { FinancyAccount, FinancyTransaction } from '../../../src/modules/financy/client';
import { storeBankData } from '../../../src/modules/financy/sync';
import migration from '../../../migrations/6751_card_pending_posted_cleanup.sql?raw';
import { env, resetFinancy } from './helpers';

/** R75 task 1: one card charge, one line. Fictional cards and merchants. */

const CARD: FinancyAccount = { id: 'card-r75', accountType: 'CARD', providerId: 'amex' } as FinancyAccount;

function charge(id: string, opts: { day?: string; value?: string | null; amount?: number; name?: string } = {}): FinancyTransaction {
  const day = opts.day ?? '2026-10-20';
  return {
    id,
    accountId: CARD.id,
    amount: { chargedAmount: { amount: opts.amount ?? -49, currency: 'ILS' } },
    description: { description: opts.name ?? 'Sample fuel app-yellow' },
    date: { transactionDate: `${day}T00:00:00Z`, valueDate: opts.value === undefined ? `${day}T00:00:00Z` : opts.value },
  } as FinancyTransaction;
}

const posted = (id: string, opts: { day?: string; amount?: number; name?: string } = {}) => charge(id, { ...opts, value: '2026-11-10T00:00:00Z' });

async function lines() {
  return all<{ id: number; financy_id: string; value_on: string | null; match_status: string; description: string }>(
    env.DB,
    'SELECT id, financy_id, value_on, match_status, description FROM bank_transactions WHERE business_id = 1 ORDER BY id',
  );
}

describe('R75: one card charge, one line', () => {
  beforeEach(async () => {
    await resetFinancy();
    await run(env.DB, 'DELETE FROM bank_transaction_aliases');
  });

  it('posted card charge replaces its pending line', async () => {
    await storeBankData(env.DB, 1, [CARD], [charge('pend-1')]);
    const [before] = await lines();
    const counts = await storeBankData(env.DB, 1, [CARD], [posted('post-1')]);
    const after = await lines();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: before!.id, financy_id: 'post-1', value_on: '2026-11-10' });
    expect(counts.new).toBe(0);
    // Financy still sends the old pending id: it never comes back as a line.
    await storeBankData(env.DB, 1, [CARD], [charge('pend-1'), posted('post-1')]);
    expect(await lines()).toHaveLength(1);
    expect(await first(env.DB, "SELECT row_id FROM bank_transaction_aliases WHERE financy_id = 'pend-1'")).toEqual({ row_id: before!.id });
  });

  it('pending and posted in the same first pull make one line', async () => {
    await storeBankData(env.DB, 1, [CARD], [charge('pend-1'), posted('post-1')]);
    expect((await lines()).map((l) => l.financy_id)).toEqual(['post-1']);
  });

  it('match survives the switch to posted', async () => {
    await storeBankData(env.DB, 1, [CARD], [charge('pend-1')]);
    await run(env.DB, "UPDATE bank_transactions SET match_status = 'ignored', flow = 'normal', flow_locked = 1 WHERE financy_id = 'pend-1'");
    await storeBankData(env.DB, 1, [CARD], [posted('post-1')]);
    const row = await first<{ match_status: string; flow_locked: number }>(env.DB, "SELECT match_status, flow_locked FROM bank_transactions WHERE financy_id = 'post-1'");
    expect(row).toEqual({ match_status: 'ignored', flow_locked: 1 });
  });

  it('two real same-day purchases stay two lines', async () => {
    await storeBankData(env.DB, 1, [CARD], [charge('pend-a'), charge('pend-b')]);
    await storeBankData(env.DB, 1, [CARD], [posted('post-a')]);
    expect((await lines()).map((l) => l.financy_id).sort()).toEqual(['pend-b', 'post-a']);
    await storeBankData(env.DB, 1, [CARD], [posted('post-a'), posted('post-b')]);
    expect((await lines()).map((l) => l.financy_id).sort()).toEqual(['post-a', 'post-b']);
  });

  it('letter case in the name does not split a charge', async () => {
    await storeBankData(env.DB, 1, [CARD], [charge('pend-1', { name: 'Sample fuel app-yellow' })]);
    await storeBankData(env.DB, 1, [CARD], [posted('post-1', { name: ' Sample fuel app-YELLOW ' })]);
    expect(await lines()).toHaveLength(1);
  });

  it('a different amount or day is another charge', async () => {
    await storeBankData(env.DB, 1, [CARD], [charge('pend-1')]);
    await storeBankData(env.DB, 1, [CARD], [posted('post-1', { amount: -50 }), posted('post-2', { day: '2026-10-21' })]);
    expect(await lines()).toHaveLength(3);
  });
});

/** Migration 6751 runs on data stored before R75. */
const CLEANUP = migration.slice(migration.indexOf('CREATE TABLE r75_card_pairs'));

async function insertLine(financyId: string, opts: { day?: string; value?: string | null; amount?: number; name?: string; status?: string } = {}) {
  await run(
    env.DB,
    `INSERT INTO bank_transactions (business_id, financy_id, account_financy_id, kind, booked_on, value_on, amount_minor, currency, description, match_status)
     VALUES (1, ?, 'card-r75', 'CARD', ?, ?, ?, 'ILS', ?, ?)`,
    financyId,
    opts.day ?? '2026-10-20',
    opts.value === undefined ? (opts.day ?? '2026-10-20') : opts.value,
    opts.amount ?? -4900,
    opts.name ?? 'Sample fuel app-yellow',
    opts.status ?? 'unmatched',
  );
}

async function cleanup() {
  for (const sql of CLEANUP.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(sql).run();
}

describe('R75 migration 6751', () => {
  beforeEach(async () => {
    await resetFinancy();
    await run(env.DB, 'DELETE FROM bank_transaction_aliases');
  });

  it('cleanup keeps the matched line', async () => {
    await insertLine('pend-1', { status: 'matched' });
    await insertLine('post-1', { value: '2026-11-10', name: 'Sample fuel app-YELLOW' });
    const pendingId = (await first<{ id: number }>(env.DB, "SELECT id FROM bank_transactions WHERE financy_id = 'pend-1'"))!.id;
    await cleanup();
    const rows = await lines();
    expect(rows).toEqual([{ id: pendingId, financy_id: 'post-1', value_on: '2026-11-10', match_status: 'matched', description: 'Sample fuel app-YELLOW' }]);
    expect(await first(env.DB, "SELECT row_id FROM bank_transaction_aliases WHERE financy_id = 'pend-1'")).toEqual({ row_id: pendingId });
  });

  it('with no match on either side it keeps the posted line and moves an ignore to it', async () => {
    await insertLine('pend-1', { status: 'ignored' });
    await insertLine('post-1', { value: '2026-11-10' });
    await cleanup();
    expect((await lines()).map((r) => [r.financy_id, r.match_status])).toEqual([['post-1', 'ignored']]);
  });

  it('group of four is left alone', async () => {
    for (const id of ['g1', 'g2', 'g3', 'g4']) await insertLine(id, { day: '2026-11-27', value: null, amount: -100000, name: 'Sample transfer' });
    await insertLine('lone-pending', { day: '2026-11-02' });
    await cleanup();
    expect(await lines()).toHaveLength(5);
    expect(await first(env.DB, 'SELECT 1 FROM bank_transaction_aliases')).toBeNull();
  });

  it('a pair plus a third equal line is left alone', async () => {
    await insertLine('pend-1');
    await insertLine('pend-2');
    await insertLine('post-1', { value: '2026-11-10' });
    await cleanup();
    expect(await lines()).toHaveLength(3);
  });
});
