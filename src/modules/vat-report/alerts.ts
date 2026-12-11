import { auditStatement, systemActorFor } from '../../core/audit';
import { all, first, run, transaction } from '../../core/db';
import { formatMinor } from '../../core/money';
import type { Notifier } from '../ita/notify';
import { advanceBaseReport } from '../reports/advance-base';
import type { Mailer } from '../sending/mailer';
import { type VatReporting, getVatReporting, vatFrom } from '../legal-mode/business-type';
import { deadlineOf, vatDeadline } from './deadlines';
import { type Period, daysBetween, lastEnded, periodFromKey } from './periods';
import { chargedRange, vatDueIn } from './source';
import { type AlertFacts, type Lang, advanceAlertText, periodName, vatAlertText } from './text';

/**
 * R74: reminders before the VAT report and the income tax advance are due. Each kind fires once per
 * business and period (the unique key of vat_report_alerts). Dates are dates in Israel.
 */
export interface AlertDeps {
  notifier: Notifier;
  /** Null: sending is not set up. */
  mailer: Mailer | null;
  baseUrl: string;
}

/** The alert for a number of days left, or null. A day the cron missed fires the next day. */
export function alertKind(left: number, days: number[]): string | null {
  if (left <= -7) return `overdue_${Math.floor(-left / 7)}`;
  if (left <= 0) return 'due';
  const day = days.filter((d) => d >= left).sort((a, b) => a - b)[0];
  return day === undefined ? null : `${day}d`;
}

export const alertDays = (value: string): number[] =>
  value
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);

interface BusinessRow {
  name_en: string | null;
  name_he: string | null;
  vat_alerts: number;
  vat_alert_days: string;
  advance_payments: number;
  advance_reporting: VatReporting;
  advance_rate_bp: number | null;
}

/** Records the alert and sends it. False when it was already sent. */
async function fire(db: D1Database, deps: AlertDeps, businessId: number, period: string, kind: string, textIn: (lang: Lang) => { subject: string; text: string }): Promise<boolean> {
  const { changes } = await run(db, 'INSERT OR IGNORE INTO vat_report_alerts (business_id, period, kind) VALUES (?, ?, ?)', businessId, period, kind);
  if (changes === 0) return false;
  const en = textIn('en');
  await deps.notifier.send(`:calendar: ${en.subject}\n${en.text}`);
  let emailed = 0;
  if (deps.mailer) {
    const owners = await all<{ email: string; locale: string | null }>(
      db,
      `SELECT u.email, u.locale FROM users u JOIN user_businesses ub ON ub.user_id = u.id
        WHERE ub.business_id = ? AND ub.role = 'owner' AND u.active = 1 ORDER BY u.id`,
      businessId,
    );
    for (const o of owners) {
      const lang: Lang = o.locale === 'he' ? 'he' : 'en';
      const { subject, text } = textIn(lang);
      const body = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').split('\n').join('<br>');
      try {
        await deps.mailer.send({ to: o.email, subject, text, html: `<div dir="${lang === 'he' ? 'rtl' : 'ltr'}">${body}</div>` });
        emailed += 1;
      } catch (err) {
        console.error('vat_alert_email_failed', businessId, err instanceof Error ? err.name : 'unknown');
      }
    }
  }
  await transaction(db, [auditStatement(db, systemActorFor(businessId), 'vat_report.alert', 'vat_report', period, { kind, emailed })]);
  return true;
}

/** Income tax advance: the cash received in the period times the rate the assessing officer set, in whole shekels. */
export async function advanceDue(db: D1Database, businessId: number, period: Period, rateBp: number): Promise<{ baseMinor: number; amount: number }> {
  const { totalIlsMinor } = await advanceBaseReport(db, period.from, period.to, businessId);
  return { baseMinor: totalIlsMinor, amount: Math.max(0, Math.round((totalIlsMinor * rateBp) / 1_000_000)) };
}

export async function evaluateVatAlerts(db: D1Database, businessId: number, today: string, deps: AlertDeps): Promise<{ period: string; kind: string }[]> {
  const biz = await first<BusinessRow>(
    db,
    'SELECT name_en, name_he, vat_alerts, vat_alert_days, advance_payments, advance_reporting, advance_rate_bp FROM businesses WHERE id = ?',
    businessId,
  );
  if (!biz) return [];
  const days = alertDays(biz.vat_alert_days);
  const business = (lang: Lang) => (lang === 'he' ? biz.name_he || biz.name_en : biz.name_en || biz.name_he) ?? `Business ${businessId}`;
  const link = (period: string) => `${deps.baseUrl.replace(/\/+$/, '')}/reports?report=vat-report&period=${period}`;
  const fired: { period: string; kind: string }[] = [];
  const send = async (period: string, kind: string, text: (lang: Lang) => { subject: string; text: string }) => {
    if (await fire(db, deps, businessId, period, kind, text)) fired.push({ period, kind });
  };

  if (biz.vat_alerts === 1 && (await vatFrom(db, businessId)).charges) {
    const reporting = await getVatReporting(db, businessId);
    const last = lastEnded(today, reporting);
    // An older period keeps its reminders until it is marked as filed.
    const open = await all<{ period: string }>(
      db,
      `SELECT DISTINCT period FROM vat_report_alerts WHERE business_id = ?1 AND kind NOT LIKE 'advance%' AND period != ?2
          AND period NOT IN (SELECT period FROM vat_report_filings WHERE business_id = ?1) ORDER BY period`,
      businessId,
      last.key,
    );
    const periods = [...open.map((o) => periodFromKey(o.period, reporting)), last].filter((p): p is Period => p !== null);
    for (const period of new Map(periods.map((p) => [p.key, p])).values()) {
      if (!(await chargedRange(db, businessId, period))) continue;
      if (await first(db, 'SELECT id FROM vat_report_filings WHERE business_id = ? AND period = ?', businessId, period.key)) continue;
      const deadline = await vatDeadline(db, businessId, period.key);
      const left = daysBetween(today, deadline.date);
      const kind = alertKind(left, days);
      if (!kind) continue;
      const { amountMinor } = await vatDueIn(db, period, businessId);
      const facts = (lang: Lang): AlertFacts => ({ business: business(lang), period: periodName(period), deadline, signedTotal: amountMinor / 100, daysLeft: left, link: link(period.key) });
      await send(period.key, kind, (lang) => vatAlertText(facts(lang), lang));
    }
  }

  // Any business type, עוסק פטור included. There is no way to mark an advance as paid, so no weekly reminder.
  if (biz.advance_payments === 1 && biz.advance_rate_bp !== null) {
    const rateBp = biz.advance_rate_bp;
    const period = lastEnded(today, biz.advance_reporting);
    const deadline = await deadlineOf(db, period.key, 'income_tax_advance');
    const left = daysBetween(today, deadline.date);
    const kind = left <= -7 ? null : alertKind(left, days);
    if (kind) {
      const { baseMinor, amount } = await advanceDue(db, businessId, period, rateBp);
      const facts = (lang: Lang): AlertFacts => ({ business: business(lang), period: periodName(period), deadline, signedTotal: amount, daysLeft: left, link: link(period.key).replace('report=vat-report', 'report=profit-loss') });
      await send(period.key, `advance_${kind}`, (lang) => advanceAlertText(facts(lang), formatMinor(baseMinor, 'ILS'), String(rateBp / 100), lang));
    }
  }
  return fired;
}
