import { all, first, run } from '../../core/db';
import type { Mailer } from '../sending/mailer';
import type { ReminderInput } from './schemas';
import type { Who } from './service';

export interface ReminderView {
  enabled: boolean;
  at: string;
  days: number[];
}

interface ReminderRow {
  user_id: number;
  business_id: number;
  enabled: number;
  at_time: string;
  days: string;
  last_sent_on: string | null;
}

/** Off, 18:00, Sunday to Thursday, until the person changes it. */
export async function readReminder(db: D1Database, who: Who): Promise<ReminderView> {
  const row = await first<ReminderRow>(db, 'SELECT * FROM time_reminders WHERE user_id = ? AND business_id = ?', who.userId, who.businessId);
  return row ? { enabled: row.enabled === 1, at: row.at_time, days: [...row.days].map(Number) } : { enabled: false, at: '18:00', days: [0, 1, 2, 3, 4] };
}

/** The day, weekday and time in Israel. */
export function israelNow(now: Date): { date: string; weekday: number; time: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, weekday: new Date(`${date}T00:00:00Z`).getUTCDay(), time: `${p.hour}:${p.minute}` };
}

export async function saveReminder(db: D1Database, who: Who, input: ReminderInput, now = new Date()): Promise<void> {
  const { date, time } = israelNow(now);
  // Turned on after today's time has passed: the first email is tomorrow's.
  const lastSent = input.at <= time ? date : null;
  await run(
    db,
    `INSERT INTO time_reminders (user_id, business_id, enabled, at_time, days, last_sent_on) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, business_id) DO UPDATE SET enabled = excluded.enabled, at_time = excluded.at_time, days = excluded.days, last_sent_on = COALESCE(excluded.last_sent_on, last_sent_on)`,
    who.userId,
    who.businessId,
    input.enabled,
    input.at,
    [...new Set(input.days)].sort().join(''),
    lastSent,
  );
}

const escapeHtml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function emailText(locale: string | null, link: string): { subject: string; html: string; text: string } {
  const he = locale === 'he';
  const subject = he ? 'רישום השעות של היום' : 'Log your hours for today';
  const line = he ? 'עוד לא נרשמו שעות להיום.' : 'No hours are logged for today yet.';
  const action = he ? 'רישום שעות' : 'Log hours';
  const off = he ? 'אפשר לכבות את התזכורת בעמוד סוף היום.' : 'Turn this reminder off on the End of day page.';
  return {
    subject,
    text: `${line}\n\n${action}: ${link}\n\n${off}\n`,
    html: `<!doctype html><html><body dir="${he ? 'rtl' : 'ltr'}" style="font-family:sans-serif;line-height:1.5"><p>${line}</p><p><a href="${escapeHtml(link)}">${action}</a></p><p style="color:#5F6F85;font-size:13px">${off}</p></body></html>`,
  };
}

/**
 * Sends the reminders due now in one business. Each is claimed for the day in one statement before
 * it goes out, so two overlapping runs send one email. A day with hours, or a running timer, needs none.
 */
export async function sendDueReminders(db: D1Database, businessId: number, mailer: Mailer, baseUrl: string, now = new Date()): Promise<number> {
  const { date, weekday, time } = israelNow(now);
  const due = await all<{ user_id: number; email: string; locale: string | null }>(
    db,
    `SELECT r.user_id, u.email, u.locale FROM time_reminders r
       JOIN users u ON u.id = r.user_id AND u.active = 1 AND (u.access_ends_on IS NULL OR u.access_ends_on >= ?1)
       JOIN user_businesses ub ON ub.user_id = r.user_id AND ub.business_id = r.business_id AND ub.role IN ('owner', 'assistant') AND (ub.ends_at IS NULL OR ub.ends_at >= ?1)
      WHERE r.business_id = ?2 AND r.enabled = 1 AND r.at_time <= ?3 AND instr(r.days, ?4) > 0 AND (r.last_sent_on IS NULL OR r.last_sent_on < ?1)
        AND NOT EXISTS (SELECT 1 FROM time_entries e WHERE e.user_id = r.user_id AND e.business_id = r.business_id AND e.work_date = ?1)
        AND NOT EXISTS (SELECT 1 FROM time_timers t WHERE t.user_id = r.user_id)`,
    date,
    businessId,
    time,
    String(weekday),
  );
  let sent = 0;
  for (const r of due) {
    const claim = await run(db, 'UPDATE time_reminders SET last_sent_on = ? WHERE user_id = ? AND business_id = ? AND (last_sent_on IS NULL OR last_sent_on < ?)', date, r.user_id, businessId, date);
    if (claim.changes !== 1) continue;
    try {
      await mailer.send({ to: r.email, ...emailText(r.locale, `${baseUrl.replace(/\/+$/, '')}/time?tab=day`) });
      sent += 1;
    } catch (err) {
      console.error('time_reminder_failed', businessId, r.user_id, err instanceof Error ? err.name : 'unknown');
    }
  }
  return sent;
}
