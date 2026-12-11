import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { ceilingMeter, ceilingModule, createCeilingGuard, evaluateCeilingAlerts } from '../../../src/modules/ceiling';
import { db } from '../../helpers';

/** R73 tasks 1 and 2: alerts belong to one business, and the meter, the alerts and the block read one turnover. */
const DAY = '2026-10-06';
const sent: string[] = [];
const notifier = { send: async (text: string) => sent.push(text) > 0 };
const OWNER = 'owner@example.com';
let imported = 0;

async function importReceipt(biz: number, total: number) {
  imported += 1;
  await run(
    db(),
    `INSERT INTO external_documents (business_id, source, original_number, doc_type, issue_date, client_name_text, currency, amount_before_vat_minor, total_minor, total_ils_minor, paid_status, r2_key, sha256)
     VALUES (?, 'other', ?, 'Receipt', '2026-02-01', 'Client', 'ILS', ?, ?, ?, 'paid', 'k', 'h')`,
    biz,
    `pb-${imported}`,
    total,
    total,
    total,
  );
}

beforeAll(async () => {
  await run(db(), "INSERT INTO users (email, role) VALUES (?, 'owner') ON CONFLICT DO NOTHING", OWNER);
  await run(db(), "INSERT INTO businesses (id, name_en, entity_type) VALUES (2, 'Second', 'osek_patur')");
  await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (2, 'patur', '2020-01-01')");
  await run(db(), "INSERT INTO user_businesses (user_id, business_id, role) SELECT id, 2, 'owner' FROM users WHERE email = ?", OWNER);
});

// The seeded 2026 ceiling is 12,283,300 agorot.
const AT_70 = 8_598_310;

describe('R73: ceiling alerts per business', () => {
  it('second business gets its own 70 percent alert', async () => {
    await importReceipt(1, AT_70);
    await importReceipt(2, AT_70);
    expect((await evaluateCeilingAlerts(db(), DAY, notifier, 1)).map((a) => a.thresholdPct)).toEqual([70]);
    expect((await evaluateCeilingAlerts(db(), DAY, notifier, 2)).map((a) => a.thresholdPct)).toEqual([70]);
    expect(await evaluateCeilingAlerts(db(), DAY, notifier, 2)).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(await all(db(), "SELECT business_id FROM audit_log WHERE action = 'ceiling.alert' ORDER BY business_id")).toEqual([{ business_id: 1 }, { business_id: 2 }]);
  });

  it('ceiling alerts list only the open business', async () => {
    await run(db(), "UPDATE ceiling_alerts SET turnover_minor = 777 WHERE business_id = 2");
    const app = createApp({ modules: [ceilingModule] });
    const get = async (biz: number) =>
      (await (await app.request('/api/ceiling/alerts?year=2026', { headers: { 'X-Business-Id': String(biz) } }, { ...env, DEV_AUTH_EMAIL: OWNER })).json()) as { alerts: { turnover_minor: number }[] };
    expect((await get(1)).alerts.map((a) => a.turnover_minor)).toEqual([AT_70]);
    expect((await get(2)).alerts.map((a) => a.turnover_minor)).toEqual([777]);
  });

  it('migration 6600 keeps existing alerts', async () => {
    await run(db(), 'DROP TABLE ceiling_alerts');
    await run(
      db(),
      `CREATE TABLE ceiling_alerts (id INTEGER PRIMARY KEY, year INTEGER NOT NULL, threshold_pct INTEGER NOT NULL, turnover_minor INTEGER NOT NULL,
       limit_minor INTEGER NOT NULL, fired_at TEXT NOT NULL, business_id INTEGER NOT NULL DEFAULT 1, UNIQUE (year, threshold_pct))`,
    );
    await run(db(), "INSERT INTO ceiling_alerts VALUES (7, 2025, 70, 11, 22, '2025-05-01T00:00:00Z', 1), (9, 2025, 85, 33, 44, '2025-06-01T00:00:00Z', 2)");
    for (const q of env.TEST_MIGRATIONS.find((m) => m.name.startsWith('6600'))!.queries) await run(db(), q);
    expect(await all(db(), 'SELECT id, business_id, year, threshold_pct, turnover_minor, limit_minor, fired_at FROM ceiling_alerts ORDER BY id')).toEqual([
      { id: 7, business_id: 1, year: 2025, threshold_pct: 70, turnover_minor: 11, limit_minor: 22, fired_at: '2025-05-01T00:00:00Z' },
      { id: 9, business_id: 2, year: 2025, threshold_pct: 85, turnover_minor: 33, limit_minor: 44, fired_at: '2025-06-01T00:00:00Z' },
    ]);
    await run(db(), 'INSERT INTO ceiling_alerts (business_id, year, threshold_pct, turnover_minor, limit_minor) VALUES (2, 2025, 70, 1, 1)');
  });
});

describe('R73: one turnover for the meter, the alerts and the block', () => {
  const block = (amount: number) => createCeilingGuard(db(), notifier).check(amount, DAY, 1).then(
    () => null,
    (e: { details: { turnoverMinor: number } }) => e.details.turnoverMinor,
  );

  it('crossing block counts imported income', async () => {
    expect(await block(12_283_300 - AT_70)).toBeNull();
    expect(await block(12_283_301 - AT_70)).toBe(AT_70);
  });

  it('meter and block agree on turnover', async () => {
    const meter = await ceilingMeter(db(), DAY, 1);
    expect(await block(99_999_999)).toBe(meter!.turnoverMinor);
  });
});
