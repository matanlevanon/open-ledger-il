import { type AuditActor, auditStatement } from '../../core/audit';
import type { AuthUser } from '../../core/auth';
import { readBusinessSetting, settingKey } from '../../core/business';
import { all, first, nowIso, run, stmt, todayIsrael, transaction } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { displayNumber } from '../documents/types';
import { type EntryInput, type EntryPatch, ROUNDING, type Rounding, type TimerInput } from './schemas';

/** Who logs. Every read and write of a person's own time is scoped by both ids. */
export interface Who {
  userId: number;
  businessId: number;
}
export const whoOf = (user: AuthUser): Who => ({ userId: user.id, businessId: user.businessId });

export const ROUNDING_KEY = 'time.rounding';

export async function rounding(db: D1Database, businessId: number): Promise<Rounding> {
  const v = await readBusinessSetting(db, businessId, ROUNDING_KEY, false);
  return ROUNDING.includes(v as Rounding) ? (v as Rounding) : 'none';
}

export async function setRounding(db: D1Database, actor: AuditActor, businessId: number, value: Rounding): Promise<void> {
  await transaction(db, [
    stmt(
      db,
      `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
      settingKey(businessId, ROUNDING_KEY),
      value,
    ),
    auditStatement(db, actor, 'time.rounding', 'settings', ROUNDING_KEY, { value }),
  ]);
}

/** Up to the next step, per entry. The log keeps the exact time. */
export function roundMinutes(minutes: number, rule: Rounding): number {
  if (rule === 'none') return minutes;
  const step = Number(rule);
  return Math.ceil(minutes / step) * step;
}

/** Minutes as a quantity of hours in thousandths: 90 is 1500. */
export const hoursMilli = (minutes: number): number => Math.round((minutes * 1000) / 60);

/** The price of some minutes at an hourly rate. The same math as a document line, so the two agree. */
export function hoursAmount(minutes: number, rateMinor: number): number {
  return Math.round((hoursMilli(minutes) * rateMinor) / 1000);
}

// ---------------------------------------------------------------------------
// What a person can pick
// ---------------------------------------------------------------------------

export interface TimeClient {
  id: number;
  nameEn: string | null;
  nameHe: string | null;
}
export interface TimeService {
  id: number;
  nameEn: string;
  nameHe: string | null;
  rateMinor: number;
  currency: string;
  brandId: number | null;
}
export interface TimeRate {
  clientId: number;
  itemId: number;
  rateMinor: number;
}

export const timeClients = (db: D1Database, businessId: number): Promise<TimeClient[]> =>
  all<TimeClient>(
    db,
    `SELECT c.id, c.name_en AS nameEn, c.name_he AS nameHe FROM clients c
      WHERE c.business_id = ? AND c.active = 1 ORDER BY COALESCE(NULLIF(c.name_en, ''), c.name_he) COLLATE NOCASE`,
    businessId,
  );

export const hourlyServices = (db: D1Database, businessId: number): Promise<TimeService[]> =>
  all<TimeService>(
    db,
    `SELECT i.id, i.name_en AS nameEn, i.name_he AS nameHe, i.unit_price_minor AS rateMinor, i.currency, i.brand_id AS brandId FROM items i
      WHERE i.business_id = ? AND i.active = 1 AND i.unit = 'hour' ORDER BY i.sort_order, i.id`,
    businessId,
  );

export const clientRates = (db: D1Database, businessId: number): Promise<TimeRate[]> =>
  all<TimeRate>(db, 'SELECT r.client_id AS clientId, r.item_id AS itemId, r.rate_minor AS rateMinor FROM client_service_rates r WHERE r.business_id = ?', businessId);

/** The pairs this person logged last, newest first, for the pickers. */
export const recentPairs = (db: D1Database, who: Who): Promise<{ clientId: number; itemId: number }[]> =>
  all(
    db,
    `SELECT e.client_id AS clientId, e.item_id AS itemId FROM time_entries e
       JOIN clients c ON c.id = e.client_id AND c.active = 1
       JOIN items i ON i.id = e.item_id AND i.active = 1 AND i.unit = 'hour'
      WHERE e.business_id = ? AND e.user_id = ?
      GROUP BY e.client_id, e.item_id ORDER BY MAX(e.id) DESC LIMIT 8`,
    who.businessId,
    who.userId,
  );

export async function setClientRate(db: D1Database, actor: AuditActor, businessId: number, input: { clientId: number; itemId: number; rateMinor: number | null }): Promise<void> {
  await assertPair(db, businessId, input.clientId, input.itemId);
  await transaction(db, [
    input.rateMinor === null
      ? stmt(db, 'DELETE FROM client_service_rates WHERE client_id = ? AND item_id = ? AND business_id = ?', input.clientId, input.itemId, businessId)
      : stmt(
          db,
          `INSERT INTO client_service_rates (business_id, client_id, item_id, rate_minor) VALUES (?, ?, ?, ?)
           ON CONFLICT (client_id, item_id) DO UPDATE SET rate_minor = excluded.rate_minor, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
          businessId,
          input.clientId,
          input.itemId,
          input.rateMinor,
        ),
    auditStatement(db, actor, input.rateMinor === null ? 'time.rate_delete' : 'time.rate_set', 'client', input.clientId, { itemId: input.itemId, rateMinor: input.rateMinor }),
  ]);
}

/** The client and the service both belong to this business, and the service is priced by the hour. */
async function assertPair(db: D1Database, businessId: number, clientId: number, itemId: number): Promise<void> {
  if (!(await first(db, 'SELECT c.id FROM clients c WHERE c.id = ? AND c.business_id = ?', clientId, businessId))) throw new NotFoundError('Client', clientId);
  const item = await first<{ unit: string }>(db, 'SELECT unit FROM items WHERE id = ? AND business_id = ?', itemId, businessId);
  if (!item) throw new NotFoundError('Service', itemId);
  if (item.unit !== 'hour') throw new ValidationError('Pick a service that is priced by the hour.');
}

// ---------------------------------------------------------------------------
// The timer
// ---------------------------------------------------------------------------

interface TimerRow {
  user_id: number;
  business_id: number;
  client_id: number;
  item_id: number;
  note: string | null;
  billable: number;
  started_at: string;
}

export interface TimerView {
  clientId: number;
  itemId: number;
  clientNameEn: string | null;
  clientNameHe: string | null;
  serviceNameEn: string;
  serviceNameHe: string | null;
  note: string | null;
  billable: boolean;
  startedAt: string;
}

/** The person's running timer in this business. One that runs in another business is not shown here. */
export async function runningTimer(db: D1Database, who: Who): Promise<TimerView | null> {
  const row = await first<Omit<TimerView, 'billable'> & { billable: number }>(
    db,
    `SELECT t.client_id AS clientId, t.item_id AS itemId, c.name_en AS clientNameEn, c.name_he AS clientNameHe, i.name_en AS serviceNameEn, i.name_he AS serviceNameHe,
            t.note, t.billable, t.started_at AS startedAt
       FROM time_timers t JOIN clients c ON c.id = t.client_id JOIN items i ON i.id = t.item_id
      WHERE t.user_id = ? AND t.business_id = ?`,
    who.userId,
    who.businessId,
  );
  return row ? { ...row, billable: row.billable === 1 } : null;
}

export function timerMinutes(startedAt: string, now: Date): number {
  const minutes = Math.round((now.getTime() - Date.parse(startedAt)) / 60_000);
  return Math.min(1440, Math.max(1, minutes));
}

/** Saves the running timer as an entry. Both statements name its start, so a second Stop saves nothing. */
function saveTimerStatements(db: D1Database, t: TimerRow, now: Date): D1PreparedStatement[] {
  return [
    stmt(
      db,
      `INSERT INTO time_entries (business_id, user_id, client_id, item_id, work_date, minutes, note, billable, started_at, ended_at)
       SELECT t.business_id, t.user_id, t.client_id, t.item_id, ?, ?, t.note, t.billable, t.started_at, ? FROM time_timers t WHERE t.user_id = ? AND t.started_at = ?`,
      todayIsrael(new Date(t.started_at)),
      timerMinutes(t.started_at, now),
      now.toISOString(),
      t.user_id,
      t.started_at,
    ),
    stmt(db, 'DELETE FROM time_timers WHERE user_id = ? AND started_at = ?', t.user_id, t.started_at),
  ];
}

const timerRow = (db: D1Database, userId: number) => first<TimerRow>(db, 'SELECT * FROM time_timers WHERE user_id = ?', userId);

/** Starts a timer. A running one stops and is saved first, in the business it ran in. */
export async function startTimer(db: D1Database, who: Who, input: TimerInput, now = new Date()): Promise<void> {
  await assertPair(db, who.businessId, input.clientId, input.itemId);
  const old = await timerRow(db, who.userId);
  await transaction(db, [
    ...(old ? saveTimerStatements(db, old, now) : []),
    stmt(
      db,
      'INSERT INTO time_timers (user_id, business_id, client_id, item_id, note, billable, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      who.userId,
      who.businessId,
      input.clientId,
      input.itemId,
      input.note || null,
      input.billable,
      now.toISOString(),
    ),
  ]);
}

export async function noteTimer(db: D1Database, who: Who, note: string | null | undefined): Promise<void> {
  const r = await run(db, 'UPDATE time_timers SET note = ? WHERE user_id = ? AND business_id = ?', note || null, who.userId, who.businessId);
  if (r.changes === 0) throw new ConflictError('timer_not_running', 'No timer is running.');
}

export async function stopTimer(db: D1Database, who: Who, now = new Date()): Promise<{ entryId: number }> {
  const old = await timerRow(db, who.userId);
  if (!old || old.business_id !== who.businessId) throw new ConflictError('timer_not_running', 'No timer is running.');
  const [saved] = await transaction(db, saveTimerStatements(db, old, now));
  if (saved?.meta.changes !== 1) throw new ConflictError('timer_not_running', 'No timer is running.');
  return { entryId: saved.meta.last_row_id };
}

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

export interface EntryRow {
  id: number;
  user_id: number;
  client_id: number;
  item_id: number;
  work_date: string;
  minutes: number;
  note: string | null;
  billable: number;
  started_at: string | null;
  ended_at: string | null;
  billed_document_id: number | null;
  billed_minutes: number | null;
  billed_rate_minor: number | null;
  client_name_en: string | null;
  client_name_he: string | null;
  service_name_en: string;
  service_name_he: string | null;
  currency: string;
  rate_minor: number;
  brand_id: number | null;
  user_name: string;
  document_type: string | null;
  document_number: number | null;
}

/** The rate is the one it was billed at, else the client's own, else the service's price. */
export const ENTRY_SQL = `
  SELECT e.id, e.user_id, e.client_id, e.item_id, e.work_date, e.minutes, e.note, e.billable, e.started_at, e.ended_at,
         e.billed_document_id, e.billed_minutes, e.billed_rate_minor,
         c.name_en AS client_name_en, c.name_he AS client_name_he, i.name_en AS service_name_en, i.name_he AS service_name_he, i.currency,
         COALESCE(e.billed_rate_minor, r.rate_minor, i.unit_price_minor) AS rate_minor,
         COALESCE(i.brand_id, (SELECT b.id FROM brands b WHERE b.business_id = e.business_id AND b.is_default = 1)) AS brand_id,
         COALESCE(NULLIF(u.name, ''), u.email) AS user_name, d.type AS document_type, d.number AS document_number
    FROM time_entries e
    JOIN clients c ON c.id = e.client_id
    JOIN items i ON i.id = e.item_id
    JOIN users u ON u.id = e.user_id
    LEFT JOIN client_service_rates r ON r.client_id = e.client_id AND r.item_id = e.item_id
    LEFT JOIN documents d ON d.id = e.billed_document_id`;

export interface EntryView {
  id: number;
  clientId: number;
  itemId: number;
  date: string;
  minutes: number;
  /** What billing counts: rounded when rounding is on, and what was billed once it is on a document. */
  billMinutes: number;
  note: string | null;
  billable: boolean;
  startedAt: string | null;
  endedAt: string | null;
  clientNameEn: string | null;
  clientNameHe: string | null;
  serviceNameEn: string;
  serviceNameHe: string | null;
  currency: string;
  rateMinor: number;
  amountMinor: number;
  document: { id: number; label: string | null } | null;
  /** Set only for an owner. */
  person?: string;
}

export function entryView(e: EntryRow, rule: Rounding, showPerson = false): EntryView {
  const billMinutes = e.billed_document_id !== null ? (e.billed_minutes ?? e.minutes) : roundMinutes(e.minutes, rule);
  return {
    id: e.id,
    clientId: e.client_id,
    itemId: e.item_id,
    date: e.work_date,
    minutes: e.minutes,
    billMinutes,
    note: e.note,
    billable: e.billable === 1,
    startedAt: e.started_at,
    endedAt: e.ended_at,
    clientNameEn: e.client_name_en,
    clientNameHe: e.client_name_he,
    serviceNameEn: e.service_name_en,
    serviceNameHe: e.service_name_he,
    currency: e.currency,
    rateMinor: e.rate_minor,
    amountMinor: e.billable === 1 ? hoursAmount(billMinutes, e.rate_minor) : 0,
    document: e.billed_document_id !== null ? { id: e.billed_document_id, label: displayNumber(e.document_type ?? '', e.document_number) } : null,
    ...(showPerson ? { person: e.user_name } : {}),
  };
}

export async function dayEntries(db: D1Database, who: Who, date: string): Promise<EntryView[]> {
  const rule = await rounding(db, who.businessId);
  const rows = await all<EntryRow>(db, `${ENTRY_SQL} WHERE e.business_id = ? AND e.user_id = ? AND e.work_date = ? ORDER BY e.started_at IS NULL, e.started_at, e.id`, who.businessId, who.userId, date);
  return rows.map((r) => entryView(r, rule));
}

/** Saves one day's lines by hand, all or nothing. */
export async function addEntries(db: D1Database, actor: AuditActor, who: Who, date: string, entries: EntryInput[], today = todayIsrael()): Promise<void> {
  if (date > today) throw new ValidationError('Pick today or an earlier day.');
  const checked = new Set<string>();
  for (const e of entries) {
    const key = `${e.clientId}:${e.itemId}`;
    if (!checked.has(key)) await assertPair(db, who.businessId, e.clientId, e.itemId);
    checked.add(key);
  }
  await transaction(db, [
    ...entries.map((e) =>
      stmt(
        db,
        'INSERT INTO time_entries (business_id, user_id, client_id, item_id, work_date, minutes, note, billable) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        who.businessId,
        who.userId,
        e.clientId,
        e.itemId,
        date,
        e.minutes,
        e.note || null,
        e.billable,
      ),
    ),
    auditStatement(db, actor, 'time.add', 'time_entry', null, { date, lines: entries.length, minutes: entries.reduce((s, e) => s + e.minutes, 0) }),
  ]);
}

/** The person's own entry, or 404. A billed one is locked. */
async function ownOpenEntry(db: D1Database, who: Who, id: number): Promise<EntryRow> {
  const row = await first<EntryRow>(db, `${ENTRY_SQL} WHERE e.id = ? AND e.business_id = ? AND e.user_id = ?`, id, who.businessId, who.userId);
  if (!row) throw new NotFoundError('Time entry', id);
  if (row.billed_document_id !== null) throw locked();
  return row;
}

const locked = () => new ConflictError('time_billed', 'These hours are on a document. Delete the draft, or cancel or credit the document, and they open again.');

export async function updateEntry(db: D1Database, actor: AuditActor, who: Who, id: number, patch: EntryPatch, today = todayIsrael()): Promise<void> {
  const row = await ownOpenEntry(db, who, id);
  if (patch.date && patch.date > today) throw new ValidationError('Pick today or an earlier day.');
  const clientId = patch.clientId ?? row.client_id;
  const itemId = patch.itemId ?? row.item_id;
  if (clientId !== row.client_id || itemId !== row.item_id) await assertPair(db, who.businessId, clientId, itemId);
  const minutes = patch.minutes ?? row.minutes;
  const [res] = await transaction(db, [
    stmt(
      db,
      `UPDATE time_entries SET client_id = ?, item_id = ?, work_date = ?, minutes = ?, note = ?, billable = ?, started_at = ?, ended_at = ?, updated_at = ?
        WHERE id = ? AND billed_document_id IS NULL`,
      clientId,
      itemId,
      patch.date ?? row.work_date,
      minutes,
      patch.note !== undefined ? patch.note || null : row.note,
      patch.billable ?? row.billable === 1,
      // A corrected time no longer matches the clock, so the entry reads as typed by hand.
      minutes === row.minutes ? row.started_at : null,
      minutes === row.minutes ? row.ended_at : null,
      nowIso(),
      id,
    ),
    auditStatement(db, actor, 'time.update', 'time_entry', id, { from: { minutes: row.minutes, date: row.work_date, clientId: row.client_id, itemId: row.item_id }, to: patch }),
  ]);
  if (res?.meta.changes !== 1) throw locked();
}

export async function deleteEntry(db: D1Database, actor: AuditActor, who: Who, id: number): Promise<void> {
  const row = await ownOpenEntry(db, who, id);
  const [res] = await transaction(db, [
    stmt(db, 'DELETE FROM time_entries WHERE id = ? AND billed_document_id IS NULL', id),
    auditStatement(db, actor, 'time.delete', 'time_entry', id, { date: row.work_date, minutes: row.minutes, clientId: row.client_id, itemId: row.item_id }),
  ]);
  if (res?.meta.changes !== 1) throw locked();
}
