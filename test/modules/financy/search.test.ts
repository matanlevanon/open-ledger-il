import { beforeEach, describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { call, connect, env, FakeFinancy, financyApp, resetFinancy } from './helpers';

/** R75 task 2: the search box in Bank activity runs on the server, over every row of the business. */

describe('R75: Bank activity search', () => {
  let app: ReturnType<typeof financyApp>['app'];

  beforeEach(async () => {
    await resetFinancy();
    app = financyApp(new FakeFinancy()).app;
    await connect(app);
    // 120 extra rows, newest first. The searched one is the oldest, far past the first pages.
    for (let i = 0; i < 120; i++) {
      await run(
        env.DB,
        "INSERT INTO bank_transactions (business_id, financy_id, account_financy_id, kind, booked_on, amount_minor, currency, description, merchant, match_status) VALUES (1, ?, 'acc-checking', 'BANK', ?, -100, 'ILS', ?, ?, ?)",
        `r75-${i}`,
        i === 0 ? '2020-01-01' : '2030-01-01',
        i === 0 ? 'Monthly plan' : 'Filler row',
        i === 0 ? 'Sample Cloud Hosting' : null,
        i === 0 ? 'unmatched' : 'ignored',
      );
    }
    await run(env.DB, "INSERT INTO bank_transactions (business_id, financy_id, account_financy_id, kind, booked_on, amount_minor, currency, description, match_status) VALUES (1, 'r75-pct', 'acc-checking', 'BANK', '2030-01-02', -100, 'ILS', 'Discount 50% off', 'unmatched')");
    await run(env.DB, "INSERT INTO bank_transactions (business_id, financy_id, account_financy_id, kind, booked_on, amount_minor, currency, description, match_status) VALUES (1, 'r75-he', 'acc-checking', 'BANK', '2030-01-02', -100, 'ILS', 'דמו קפה בע\"מ', 'unmatched')");
  });

  const search = async (query: string) => (await call(app, `/transactions?${query}`)).body;

  it('search finds a merchant on page three', async () => {
    const page3 = await search('limit=50&offset=100');
    expect(page3.transactions.map((r: any) => r.merchant)).not.toContain('Sample Cloud Hosting');
    const found = await search(`q=${encodeURIComponent('cloud host')}&limit=50`);
    expect(found.transactions.map((r: any) => r.merchant)).toEqual(['Sample Cloud Hosting']);
  });

  it('search ignores letter case', async () => {
    expect((await search('q=SAMPLE%20CLOUD')).transactions).toHaveLength(1);
    expect((await search('q=monthly')).transactions).toHaveLength(1);
    expect((await search(`q=${encodeURIComponent('קפה')}`)).transactions).toHaveLength(1);
  });

  it('search keeps the status filter', async () => {
    expect((await search('q=filler')).transactions).toHaveLength(119);
    expect((await search('q=filler&status=unmatched')).transactions).toHaveLength(0);
    expect((await search('q=cloud&status=unmatched')).transactions).toHaveLength(1);
  });

  it('search escapes percent', async () => {
    expect((await search(`q=${encodeURIComponent('50%')}`)).transactions.map((r: any) => r.description)).toEqual(['Discount 50% off']);
    expect((await search(`q=${encodeURIComponent('%')}`)).transactions).toHaveLength(1);
    expect((await search(`q=${encodeURIComponent('_')}`)).transactions).toHaveLength(0);
  });

  it('refuses a search over 100 characters', async () => {
    expect((await call(app, `/transactions?q=${'a'.repeat(101)}`)).status).toBe(400);
  });
});
