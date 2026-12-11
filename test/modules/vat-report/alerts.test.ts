import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { all, run } from '../../../src/core/db';
import { FakeMailer } from '../../../src/modules/sending';
import { VAT_ALERT_CRON, vatReportModule } from '../../../src/modules/vat-report';
import { advanceDue, alertKind, evaluateVatAlerts } from '../../../src/modules/vat-report/alerts';
import { db } from '../../helpers';
import { invoice, vatBusiness, vatExpense } from './helpers';

let sent: string[] = [];
let mailer = new FakeMailer();
const evaluate = (day: string, businessId = 1) =>
  evaluateVatAlerts(db(), businessId, day, { notifier: { send: async (t) => !!sent.push(t) }, mailer, baseUrl: 'https://ledger.example/' }).then((f) => f.map((x) => `${x.period}:${x.kind}`));
const file = (period: string, businessId = 1) =>
  run(db(), "INSERT INTO vat_report_filings (business_id, period, from_date, to_date, figures, filed_on) VALUES (?, ?, '2026-09-01', '2026-10-31', '{}', '2026-11-05')", businessId, period);

beforeAll(async () => {
  await vatBusiness(1);
  await vatBusiness(2, 'monthly');
  await run(db(), "INSERT INTO businesses (id, name_en, entity_type) VALUES (3, 'Patur', 'osek_patur')");
  await run(db(), "INSERT INTO legal_modes (business_id, mode, effective_from) VALUES (3, 'patur', '2020-01-01')");
  const { lastRowId } = await run(db(), "INSERT INTO users (email, name, role, locale) VALUES ('vat-owner@example.com', 'Owner', 'owner', 'he')");
  await run(db(), "INSERT OR IGNORE INTO user_businesses (user_id, business_id, role) VALUES (?, 2, 'owner')", lastRowId);
  await invoice(1, '2026-10-05', 600_000, 108_000);
  await vatExpense(1, '2026-10-12', 18_000);
});

beforeEach(async () => {
  sent = [];
  mailer = new FakeMailer();
  await run(db(), 'DELETE FROM vat_report_alerts');
  await run(db(), 'DELETE FROM vat_report_filings');
  await run(db(), "UPDATE businesses SET vat_alerts = 1, vat_alert_days = '7,3', status = 'active', advance_payments = 0");
});

describe('R74: the VAT report alerts', () => {
  it('alert fires once seven days before', async () => {
    // September and October 2026 are due on 16 November.
    expect(await evaluate('2026-11-08')).toEqual([]);
    expect(await evaluate('2026-11-09')).toEqual(['202610:7d']);
    expect(await evaluate('2026-11-09')).toEqual([]);
    expect(await evaluate('2026-11-10')).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('09-10/2026');
    expect(sent[0]).toContain('2026-11-16');
    expect(sent[0]).toContain('Total to pay: ₪900');
    expect(sent[0]).toContain('https://ledger.example/reports?report=vat-report&period=202610');
    expect(await evaluate('2026-11-13')).toEqual(['202610:3d']);
    expect(await evaluate('2026-11-16')).toEqual(['202610:due']);
    expect(await evaluate('2026-11-17')).toEqual([]);
  });

  it('a day the cron missed fires the next day', async () => {
    expect(await evaluate('2026-11-11')).toEqual(['202610:7d']);
    expect(alertKind(-2, [7, 3])).toBe('due');
    expect(alertKind(8, [7, 3])).toBeNull();
  });

  it('no alert after the period is marked filed', async () => {
    await file('202610');
    expect(await evaluate('2026-11-09')).toEqual([]);
    expect(await evaluate('2026-11-30')).toEqual([]);
  });

  it('overdue alert repeats weekly', async () => {
    expect(await evaluate('2026-11-16')).toEqual(['202610:due']);
    expect(await evaluate('2026-11-22')).toEqual([]);
    expect(await evaluate('2026-11-23')).toEqual(['202610:overdue_1']);
    expect(await evaluate('2026-11-24')).toEqual([]);
    expect(await evaluate('2026-11-30')).toEqual(['202610:overdue_2']);
    // A later period does not stop it. The mark does.
    expect(await evaluate('2027-01-11')).toEqual(['202610:overdue_8', '202612:7d']);
    await file('202610');
    expect(await evaluate('2027-01-25')).toEqual(['202612:overdue_1']);
  });

  it('second business gets its own alerts', async () => {
    expect(await evaluate('2026-11-09', 1)).toEqual(['202610:7d']);
    expect(await evaluate('2026-11-09', 2)).toEqual(['202610:7d']);
    expect(await all(db(), 'SELECT business_id, period, kind FROM vat_report_alerts ORDER BY business_id')).toEqual([
      { business_id: 1, period: '202610', kind: '7d' },
      { business_id: 2, period: '202610', kind: '7d' },
    ]);
  });

  it('patur business gets none, and so does a business with alerts off', async () => {
    expect(await evaluate('2026-11-09', 3)).toEqual([]);
    await run(db(), 'UPDATE businesses SET vat_alerts = 0 WHERE id = 1');
    expect(await evaluate('2026-11-09')).toEqual([]);
  });

  it('the owner gets an email in their language', async () => {
    await evaluate('2026-11-09', 2);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ to: 'vat-owner@example.com' });
    expect(mailer.sent[0]!.subject).toBe('דוח תקופתי למע"מ 10/2026, בעוד 7 ימים');
    expect(mailer.sent[0]!.html).toContain('dir="rtl"');
  });

  it('an estimated date says so', async () => {
    expect(await evaluate('2027-03-08')).toEqual(['202702:7d']);
    expect(sent[0]).toContain('Estimated');
  });
});

describe('R74: the income tax advance alerts', () => {
  beforeEach(() => run(db(), "UPDATE businesses SET advance_payments = 1, advance_reporting = 'bimonthly', advance_rate_bp = 650 WHERE id = 3"));

  it('advance alert for a patur business', async () => {
    expect(await evaluate('2026-11-09', 3)).toEqual(['202610:advance_7d']);
    expect(await evaluate('2026-11-09', 3)).toEqual([]);
    expect(await evaluate('2026-11-16', 3)).toEqual(['202610:advance_due']);
    expect(await evaluate('2026-11-30', 3)).toEqual([]);
    expect(sent[0]).toContain('Income tax advance');
  });

  it('advance amount is base times rate', async () => {
    const { lastRowId } = await run(db(), "INSERT INTO documents (type, series_id, date, currency, subtotal_minor, total_minor) VALUES ('400', '400', '2026-10-05', 'ILS', 1000000, 1000000)");
    await run(db(), "INSERT INTO payments (document_id, method, paid_on, currency, amount_minor, amount_ils_minor) VALUES (?, 'cash', '2026-10-05', 'ILS', 1000000, 1000000)", lastRowId);
    const { finalizeDocument } = await import('../../../src/core/numbering');
    const { OWNER_ACTOR } = await import('../../helpers');
    await finalizeDocument(db(), lastRowId, { actor: OWNER_ACTOR });
    expect(await advanceDue(db(), 1, { key: '202610', from: '2026-09-01', to: '2026-10-31' }, 650)).toEqual({ baseMinor: 1_000_000, amount: 650 });
  });

  it('off by default', async () => {
    await run(db(), 'UPDATE businesses SET advance_payments = 0');
    expect(await evaluate('2026-11-09', 3)).toEqual([]);
  });
});

describe('R74: the daily sweep', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const sweep = (extra: object = {}) => vatReportModule.scheduled!({ cron: VAT_ALERT_CRON } as ScheduledController, { ...env, SLACK_WEBHOOK_URL: undefined, EMAIL: undefined, MAIL_API_KEY: undefined, ...extra } as any, {} as any);

  it('skips a moved-out business and the demo, and reads the date in Israel', async () => {
    // 22:30 in London on 8 November is already 9 November in Israel.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-08T22:30:00Z') });
    await sweep({ DEMO_MODE: '1' });
    expect(await all(db(), 'SELECT id FROM vat_report_alerts')).toEqual([]);
    await run(db(), "UPDATE businesses SET status = 'moved_out' WHERE id = 2");
    await sweep();
    expect(await all(db(), 'SELECT business_id, kind FROM vat_report_alerts')).toEqual([{ business_id: 1, kind: '7d' }]);
  });
});
