import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { createClientsModule } from '../../../src/modules/clients';
import { createDocumentsModule } from '../../../src/modules/documents';
import { createPaymentMethodsModule } from '../../../src/modules/payment-methods';
import { capKindOf } from '../../../src/modules/demo/guard';
import { FakePdfEngine } from '../../../src/modules/pdf/engine';
import { reportsModule } from '../../../src/modules/reports';
import { FakeMailer } from '../../../src/modules/sending/mailer';
import { createServicesModule } from '../../../src/modules/services';
import { createTimeModule } from '../../../src/modules/time';
import { sendDueReminders } from '../../../src/modules/time/reminder';
import { roundMinutes, startTimer, stopTimer } from '../../../src/modules/time/service';
import { ceiling, clock, fx, pay } from '../../documents/helpers';

const options = { fx: () => fx, ceiling, today: () => clock.today };
const app = createApp({
  modules: [
    createClientsModule({ today: () => clock.today }),
    createDocumentsModule(options),
    createPaymentMethodsModule(),
    createServicesModule(),
    reportsModule,
    createTimeModule({ documentsOptions: options, today: () => clock.today, engine: () => new FakePdfEngine() }),
  ],
});

const OWNER = 'owner@example.com';
const HELPER = 'assistant-time@example.com';
const ACCOUNTANT = 'accountant-time@example.com';

async function call(method: string, path: string, body?: unknown, as = OWNER): Promise<{ status: number; body: any; text: string }> {
  const res = await app.request(`/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, { ...env, DEV_AUTH_EMAIL: as });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // HTML or PDF.
  }
  return { status: res.status, body: json, text };
}
async function ok(method: string, path: string, body?: unknown, as = OWNER): Promise<any> {
  const r = await call(method, path, body, as);
  if (r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${r.text}`);
  return r.body;
}

async function member(email: string, role: string, features: string[] = []): Promise<void> {
  await run(env.DB, 'INSERT OR IGNORE INTO users (email, role) VALUES (?, ?)', email, role === 'accountant' ? 'accountant' : 'owner');
  const id = (await first<{ id: number }>(env.DB, 'SELECT id FROM users WHERE email = ?', email))!.id;
  await run(env.DB, 'INSERT OR REPLACE INTO user_businesses (user_id, business_id, role) VALUES (?, 1, ?)', id, role);
  await run(env.DB, 'DELETE FROM user_features WHERE user_id = ?', id);
  for (const f of features) await run(env.DB, 'INSERT INTO user_features (user_id, business_id, feature, enabled) VALUES (?, 1, ?, 1)', id, f);
}

async function service(name: string, unitPriceMinor: number, unit = 'hour'): Promise<number> {
  const { lastRowId } = await run(env.DB, "INSERT INTO items (name_en, name_he, unit_price_minor, currency, unit, business_id) VALUES (?, 'שירות', ?, 'ILS', ?, 1)", name, unitPriceMinor, unit);
  return lastRowId;
}
const newClient = async (extra: Record<string, unknown> = {}): Promise<number> => (await ok('POST', '/clients', { nameEn: `Time ${crypto.randomUUID().slice(0, 6)}`, ...extra })).client.id;

/** Logs lines today and returns their ids. */
async function log(entries: Record<string, unknown>[], as = OWNER): Promise<number[]> {
  const before = await first<{ id: number }>(env.DB, 'SELECT COALESCE(MAX(id), 0) AS id FROM time_entries');
  await ok('POST', '/time/entries', { date: clock.today, entries }, as);
  return (await all<{ id: number }>(env.DB, 'SELECT id FROM time_entries WHERE id > ? ORDER BY id', before!.id)).map((r) => r.id);
}
const billedOn = async (id: number) => (await first<{ d: number | null }>(env.DB, 'SELECT billed_document_id AS d FROM time_entries WHERE id = ?', id))!.d;

let client: number;
let consulting: number;
let design: number;
beforeEach(async () => {
  await ok('GET', '/time/options');
  await member(HELPER, 'assistant');
  client = await newClient();
  consulting = await service('Consulting', 40000);
  design = await service('Design', 35000);
});

describe('the timer', () => {
  it('keeps one per person: starting another saves the first', async () => {
    const who = { userId: (await first<{ id: number }>(env.DB, 'SELECT id FROM users WHERE email = ?', OWNER))!.id, businessId: 1 };
    await startTimer(env.DB, who, { clientId: client, itemId: consulting, note: 'Call', billable: true }, new Date('2026-10-05T07:00:00Z'));
    await startTimer(env.DB, who, { clientId: client, itemId: design, billable: true }, new Date('2026-10-05T07:42:20Z'));
    expect(await all(env.DB, 'SELECT item_id FROM time_timers WHERE user_id = ?', who.userId)).toEqual([{ item_id: design }]);
    expect(await first(env.DB, 'SELECT minutes, note, work_date, started_at FROM time_entries WHERE client_id = ?', client)).toEqual({
      minutes: 42,
      note: 'Call',
      work_date: '2026-10-05',
      started_at: '2026-10-05T07:00:00.000Z',
    });
    await stopTimer(env.DB, who, new Date('2026-10-05T07:42:30Z'));
    // Seconds of work still count as a minute, and a second Stop saves nothing.
    expect(await first(env.DB, 'SELECT minutes FROM time_entries WHERE client_id = ? AND item_id = ?', client, design)).toEqual({ minutes: 1 });
    await expect(stopTimer(env.DB, who)).rejects.toMatchObject({ code: 'timer_not_running' });
  });

  it('files work after midnight in Israel under the Israeli day it started', async () => {
    const who = { userId: (await first<{ id: number }>(env.DB, 'SELECT id FROM users WHERE email = ?', OWNER))!.id, businessId: 1 };
    await startTimer(env.DB, who, { clientId: client, itemId: consulting, billable: true }, new Date('2026-10-04T21:30:00Z'));
    await stopTimer(env.DB, who, new Date('2026-10-04T22:30:00Z'));
    expect(await first(env.DB, 'SELECT work_date FROM time_entries WHERE client_id = ?', client)).toEqual({ work_date: '2026-10-05' });
  });

  it('starts and stops through the API, and belongs to the person', async () => {
    await ok('POST', '/time/timer', { clientId: client, itemId: consulting });
    expect((await ok('GET', '/time/timer', undefined, HELPER)).timer).toBeNull();
    await ok('PATCH', '/time/timer', { note: 'Plan' });
    expect((await ok('GET', '/time/options')).timer).toMatchObject({ clientId: client, note: 'Plan' });
    await ok('POST', '/time/timer/stop');
    expect((await call('POST', '/time/timer/stop')).status).toBe(409);
  });

  it('takes only a service priced by the hour', async () => {
    const project = await service('Website', 500000, 'project');
    expect((await call('POST', '/time/timer', { clientId: client, itemId: project })).status).toBe(400);
  });
});

describe('entries', () => {
  it('are saved, changed and deleted only by the person who logged them', async () => {
    const [id] = await log([{ clientId: client, itemId: consulting, minutes: 90, note: 'Plan' }]);
    expect((await call('PATCH', `/time/entries/${id}`, { minutes: 10 }, HELPER)).status).toBe(404);
    expect((await call('DELETE', `/time/entries/${id}`, undefined, HELPER)).status).toBe(404);
    expect((await ok('GET', `/time/day?date=${clock.today}`, undefined, HELPER)).entries.some((e: any) => e.id === id)).toBe(false);
    await ok('PATCH', `/time/entries/${id}`, { minutes: 105 });
    const mine = (await ok('GET', `/time/day?date=${clock.today}`)).entries.find((e: any) => e.id === id);
    expect(mine).toMatchObject({ minutes: 105, amountMinor: 70000, note: 'Plan' });
    await ok('DELETE', `/time/entries/${id}`);
    expect(await first(env.DB, 'SELECT id FROM time_entries WHERE id = ?', id)).toBeNull();
  });

  it('refuse a day ahead, no time, and more than a day', async () => {
    expect((await call('POST', '/time/entries', { date: '2099-01-01', entries: [{ clientId: client, itemId: consulting, minutes: 5 }] })).status).toBe(400);
    for (const minutes of [0, 1441, 1.5]) {
      expect((await call('POST', '/time/entries', { date: clock.today, entries: [{ clientId: client, itemId: consulting, minutes }] })).status).toBe(400);
    }
  });

  it('keep a client and a service from being deleted, and an open hour keeps the unit', async () => {
    await log([{ clientId: client, itemId: consulting, minutes: 60 }]);
    expect((await call('DELETE', `/clients/${client}`)).status).toBe(409);
    expect((await call('DELETE', `/services/${consulting}`)).status).toBe(409);
    expect((await call('PATCH', `/services/${consulting}`, { unit: 'project' })).status).toBe(400);
  });
});

describe('billing', () => {
  it('makes one line per service at the client rate, and locks the hours', async () => {
    await ok('PUT', '/time/rates', { clientId: client, itemId: design, rateMinor: 32000 });
    const ids = [
      ...(await log([
        { clientId: client, itemId: consulting, minutes: 135 },
        { clientId: client, itemId: design, minutes: 90 },
        { clientId: client, itemId: design, minutes: 20, billable: false },
      ])),
      ...(await log([{ clientId: client, itemId: consulting, minutes: 225 }], HELPER)),
    ];
    const group = (await ok('GET', '/time/unbilled')).groups.find((g: any) => g.clientId === client);
    expect(group).toMatchObject({ minutes: 450, amountMinor: 240000 + 48000 });
    expect(group.entries).toHaveLength(3);
    expect((await call('POST', '/time/bill', { entryIds: ids })).status).toBe(400); // The non-billable one.
    const { documentId } = await ok('POST', '/time/bill', { entryIds: group.entries.map((e: any) => e.id) });
    const doc = await ok('GET', `/documents/${documentId}`);
    expect(doc.document).toMatchObject({ type: 'PR', status: 'draft', client_id: client });
    const lines = await all(env.DB, 'SELECT description_en AS description, quantity_milli, unit_price_minor, item_id FROM document_lines WHERE document_id = ? ORDER BY item_id', documentId);
    expect(lines).toEqual([
      { description: 'Consulting', quantity_milli: 6000, unit_price_minor: 40000, item_id: consulting },
      { description: 'Design', quantity_milli: 1500, unit_price_minor: 32000, item_id: design },
    ]);
    for (const [m, body] of [['PATCH', { minutes: 5 }], ['DELETE', undefined]] as const) {
      expect((await call(m, `/time/entries/${ids[0]}`, body)).body.error.code).toBe('time_billed');
    }
    expect((await call('POST', '/time/bill', { entryIds: [ids[0]] })).body.error.code).toBe('time_changed');
    // A later rate change never touches what was billed.
    await ok('PUT', '/time/rates', { clientId: client, itemId: design, rateMinor: 99900 });
    expect((await ok('GET', `/time/day?date=${clock.today}`)).entries.find((e: any) => e.id === ids[1]).rateMinor).toBe(32000);
  });

  it('bills more entries than D1 takes values in one statement', async () => {
    for (let i = 0; i < 3; i++) await log(Array.from({ length: 50 }, () => ({ clientId: client, itemId: consulting, minutes: 6 })));
    const g = (await ok('GET', '/time/unbilled')).groups.find((x: any) => x.clientId === client);
    const { documentId } = await ok('POST', '/time/bill', { entryIds: g.entries.map((e: any) => e.id) });
    expect(await first(env.DB, 'SELECT quantity_milli AS q FROM document_lines WHERE document_id = ?', documentId)).toEqual({ q: 15000 });
  });

  it('rounds each entry up when the owner asked for it, and keeps the exact time', async () => {
    expect([roundMinutes(1, '15'), roundMinutes(15, '15'), roundMinutes(16, '15'), roundMinutes(31, '30'), roundMinutes(31, 'none')]).toEqual([15, 15, 30, 60, 31]);
    await ok('PUT', '/time/settings', { rounding: '15' });
    try {
      const [id] = await log([{ clientId: client, itemId: consulting, minutes: 20 }]);
      const { documentId } = await ok('POST', '/time/bill', { entryIds: [id] });
      expect(await first(env.DB, 'SELECT quantity_milli AS q FROM document_lines WHERE document_id = ?', documentId)).toEqual({ q: 500 });
      expect(await first(env.DB, 'SELECT minutes, billed_minutes FROM time_entries WHERE id = ?', id)).toEqual({ minutes: 20, billed_minutes: 30 });
    } finally {
      await ok('PUT', '/time/settings', { rounding: 'none' });
    }
  });

  it('refuses two clients on one document, and leaves no draft behind', async () => {
    const other = await newClient();
    const ids = await log([{ clientId: client, itemId: consulting, minutes: 60 }, { clientId: other, itemId: consulting, minutes: 60 }]);
    const drafts = await first<{ n: number }>(env.DB, 'SELECT COUNT(*) AS n FROM documents');
    expect((await call('POST', '/time/bill', { entryIds: ids })).status).toBe(400);
    expect(await first(env.DB, 'SELECT COUNT(*) AS n FROM documents')).toEqual(drafts);
  });
});

describe('hours open again', () => {
  const bill = async () => {
    const [id] = await log([{ clientId: client, itemId: consulting, minutes: 60 }]);
    const { documentId } = await ok('POST', '/time/bill', { entryIds: [id] });
    return { id: id!, documentId: documentId as number };
  };

  it('when the draft is deleted', async () => {
    const { id, documentId } = await bill();
    await ok('DELETE', `/documents/${documentId}`);
    expect(await billedOn(id)).toBeNull();
  });

  it('when the document is cancelled', async () => {
    const { id, documentId } = await bill();
    await ok('POST', `/documents/${documentId}/finalize`, {});
    expect(await billedOn(id)).toBe(documentId);
    await ok('POST', `/documents/${documentId}/cancel`, { reason: 'Wrong month' });
    expect(await billedOn(id)).toBeNull();
  });

  it('and move to the new payment request when the old one is revised', async () => {
    const { id, documentId } = await bill();
    await ok('POST', `/documents/${documentId}/finalize`, {});
    const revised = await ok('POST', `/documents/${documentId}/revise`, {});
    const next = revised.document.id;
    await ok('POST', `/documents/${next}/finalize`, {});
    expect(await billedOn(id)).toBe(next);
    expect(await first(env.DB, 'SELECT attach FROM document_timesheets WHERE document_id = ?', next)).toEqual({ attach: 1 });
  });

  it('when the receipt that paid them is credited in full, and not before', async () => {
    const { id, documentId } = await bill();
    await ok('POST', `/documents/${documentId}/finalize`, {});
    const paid = await ok('POST', `/documents/${documentId}/record-payment`, { payments: [pay(40000)] });
    const receipt = (await first<{ id: number }>(env.DB, "SELECT target_id AS id FROM document_links WHERE source_id = ? AND kind = 'payment'", documentId))!.id;
    expect(paid).toBeTruthy();
    await ok('POST', `/documents/${receipt}/credit`, { mode: 'partial', amountMinor: 10000 });
    expect(await billedOn(id)).toBe(documentId);
    await ok('POST', `/documents/${receipt}/credit`, { mode: 'full' });
    expect(await billedOn(id)).toBeNull();
  });
});

describe('the timesheet', () => {
  it('lists the work, says it is not a tax document, and escapes what was typed', async () => {
    const [id] = await log([{ clientId: client, itemId: consulting, minutes: 75, note: '<script>x</script>' }]);
    const preview = await call('GET', `/time/timesheet?ids=${id}`);
    expect(preview.text).toContain('This is not a tax document.');
    expect(preview.text).toContain('1:15');
    expect(preview.text).not.toContain('<script>');
    const { documentId } = await ok('POST', '/time/bill', { entryIds: [id], attachTimesheet: false });
    expect(await ok('GET', `/time/documents/${documentId}`)).toEqual({ entries: 1, minutes: 75, attach: false });
    const pdf = await call('GET', `/time/documents/${documentId}/timesheet.pdf`);
    expect(pdf.text).toContain('Timesheet');
  });
});

describe('who sees what', () => {
  it('a quote stays owner only here too, and a demo timesheet counts as a PDF', async () => {
    await member(ACCOUNTANT, 'accountant', ['income_documents']);
    const quote = await ok('POST', '/documents', { type: 'QT', clientId: client, lines: [{ description: 'Plan', unitPriceMinor: 100 }] });
    for (const path of ['', '/timesheet.pdf']) expect((await call('GET', `/time/documents/${quote.document.id}${path}`, undefined, ACCOUNTANT)).status).toBe(403);
    expect(capKindOf('GET', '/api/time/documents/12/timesheet.pdf')).toBe('pdfs');
  });

  it('an accountant logs and bills nothing, and reads hours only with Income documents on', async () => {
    await member(ACCOUNTANT, 'accountant', ['reports']);
    for (const path of ['/time/options', '/time/unbilled', '/time/reminder', `/time/day?date=${clock.today}`]) expect((await call('GET', path, undefined, ACCOUNTANT)).status, path).toBe(403);
    expect((await call('GET', '/reports/r/hours-by-client', undefined, ACCOUNTANT)).status).toBe(403);
    await member(ACCOUNTANT, 'accountant', ['reports', 'income_documents']);
    await log([{ clientId: client, itemId: consulting, minutes: 60 }]);
    const q = `?from=2026-01-01&to=2026-12-31&clientId=${client}`;
    const seen = await ok('GET', `/reports/r/hours-by-client${q}`, undefined, ACCOUNTANT);
    expect(seen.columns.map((c: any) => c.key)).not.toContain('person');
    expect(JSON.stringify(seen.rows)).not.toContain(OWNER);
    const owner = await ok('GET', `/reports/r/hours-by-client${q}`);
    expect(owner.rows).toHaveLength(1);
    expect(owner.rows[0].cells).toMatchObject({ person: OWNER, hours: 1000, open: 1000, billed: 0, openValue: { minor: 40000, currency: 'ILS' } });
  });

  it('an assistant bills without seeing whose hours they are, and sets no rates or rounding', async () => {
    await log([{ clientId: client, itemId: consulting, minutes: 60 }]);
    const g = (await ok('GET', '/time/unbilled', undefined, HELPER)).groups.find((x: any) => x.clientId === client);
    expect(g.entries[0].person).toBeUndefined();
    expect((await call('PUT', '/time/rates', { clientId: client, itemId: consulting, rateMinor: 1 }, HELPER)).status).toBe(403);
    expect((await call('PUT', '/time/settings', { rounding: '15' }, HELPER)).status).toBe(403);
  });
});

describe('the end of day reminder', () => {
  // Monday 5 October 2026, 18:05 in Israel.
  const at = (iso: string) => new Date(iso);
  const send = (mailer: FakeMailer, now: Date) => sendDueReminders(env.DB, 1, mailer, 'https://ledger.test', now);

  it('is off until the person turns it on, then goes out once, on their days only', async () => {
    await run(env.DB, 'DELETE FROM time_entries');
    const mailer = new FakeMailer();
    expect((await ok('GET', '/time/reminder')).enabled).toBe(false);
    expect(await send(mailer, at('2026-10-05T15:05:00Z'))).toBe(0);
    await ok('PUT', '/time/reminder', { enabled: true, at: '18:00', days: [1] });
    await run(env.DB, 'UPDATE time_reminders SET last_sent_on = NULL');
    expect(await send(mailer, at('2026-10-05T14:45:00Z'))).toBe(0); // 17:45
    expect(await send(mailer, at('2026-10-06T15:05:00Z'))).toBe(0); // Tuesday
    expect(await send(mailer, at('2026-10-05T15:05:00Z'))).toBe(1);
    expect(await send(mailer, at('2026-10-05T15:20:00Z'))).toBe(0);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ to: OWNER });
    expect(mailer.sent[0]!.text).toContain('https://ledger.test/time?tab=day');
  });

  it('skips a day that has hours, and a person who lost access', async () => {
    await run(env.DB, 'DELETE FROM time_entries');
    await ok('PUT', '/time/reminder', { enabled: true, at: '18:00', days: [1] }, HELPER);
    await run(env.DB, 'UPDATE time_reminders SET last_sent_on = NULL, enabled = (user_id = (SELECT id FROM users WHERE email = ?))', HELPER);
    const mailer = new FakeMailer();
    const helper = (await first<{ id: number }>(env.DB, 'SELECT id FROM users WHERE email = ?', HELPER))!.id;
    const { lastRowId } = await run(env.DB, "INSERT INTO time_entries (business_id, user_id, client_id, item_id, work_date, minutes) VALUES (1, ?, ?, ?, '2026-10-05', 30)", helper, client, consulting);
    expect(await send(mailer, at('2026-10-05T15:05:00Z'))).toBe(0);
    await run(env.DB, 'DELETE FROM time_entries WHERE id = ?', lastRowId);
    await run(env.DB, "UPDATE user_businesses SET ends_at = '2026-10-01' WHERE user_id = ?", helper);
    expect(await send(mailer, at('2026-10-05T15:05:00Z'))).toBe(0);
  });
});
