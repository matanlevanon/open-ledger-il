import { z } from 'zod';
import { type AuditActor, auditStatement } from '../../core/audit';
import { first, stmt, transaction } from '../../core/db';
import { VAT_REPORTING, type VatReporting, getVatReporting, vatFrom } from '../legal-mode/business-type';
import { advanceDue, alertDays } from './alerts';
import { type Deadline, deadlineOf, vatDeadline } from './deadlines';
import { type Period, lastEnded, periodOn } from './periods';
import { defaultPeriod, filingFor } from './service';

/** R74: Settings > Business, the VAT reporting card and the Income tax advances card. */
export const SettingsInput = z
  .object({
    alerts: z.boolean(),
    alertDays: z.array(z.number().int().min(1).max(30)).min(1).max(5),
    detailedTrack: z.boolean(),
    advance: z.object({
      on: z.boolean(),
      reporting: z.enum(VAT_REPORTING),
      /** Percent, two decimals at most. */
      rate: z.number().min(0).max(100).nullable(),
    }),
  })
  .partial()
  .refine((v) => !v.advance?.on || v.advance.rate !== null, 'Enter the rate the assessing officer set.');
export type SettingsInput = z.infer<typeof SettingsInput>;

export interface VatReportSettings {
  chargesVat: boolean;
  reporting: VatReporting;
  alerts: boolean;
  alertDays: number[];
  detailedTrack: boolean;
  /** The next report to file. Null for a business that charges no VAT. */
  next: { period: Period; deadline: Deadline } | null;
  advance: { on: boolean; reporting: VatReporting; rate: number | null; next: { period: Period; deadline: Deadline; baseMinor: number; amount: number | null } };
}

interface Row {
  vat_alerts: number;
  vat_alert_days: string;
  vat_detailed_track: number;
  advance_payments: number;
  advance_reporting: VatReporting;
  advance_rate_bp: number | null;
}

export async function vatReportSettings(db: D1Database, businessId: number, today: string): Promise<VatReportSettings> {
  const row = (await first<Row>(
    db,
    'SELECT vat_alerts, vat_alert_days, vat_detailed_track, advance_payments, advance_reporting, advance_rate_bp FROM businesses WHERE id = ?',
    businessId,
  ))!;
  const [{ charges }, reporting] = await Promise.all([vatFrom(db, businessId), getVatReporting(db, businessId)]);
  let next: VatReportSettings['next'] = null;
  if (charges) {
    const ended = await defaultPeriod(db, businessId, today);
    const period = (await filingFor(db, businessId, ended.key)) ? periodOn(today, reporting) : ended;
    next = { period, deadline: await vatDeadline(db, businessId, period.key) };
  }
  // The advance of the last period, until its date passes. Then the one that runs now.
  let period = lastEnded(today, row.advance_reporting);
  let deadline = await deadlineOf(db, period.key, 'income_tax_advance');
  if (deadline.date < today) {
    period = periodOn(today, row.advance_reporting);
    deadline = await deadlineOf(db, period.key, 'income_tax_advance');
  }
  const { baseMinor, amount } = await advanceDue(db, businessId, period, row.advance_rate_bp ?? 0);
  return {
    chargesVat: charges,
    reporting,
    alerts: row.vat_alerts === 1,
    alertDays: alertDays(row.vat_alert_days),
    detailedTrack: row.vat_detailed_track === 1,
    next,
    advance: {
      on: row.advance_payments === 1,
      reporting: row.advance_reporting,
      rate: row.advance_rate_bp === null ? null : row.advance_rate_bp / 100,
      next: { period, deadline, baseMinor, amount: row.advance_rate_bp === null ? null : amount },
    },
  };
}

export async function saveSettings(db: D1Database, actor: AuditActor, businessId: number, input: SettingsInput): Promise<void> {
  const sets: [string, string | number | null][] = [];
  if (input.alerts !== undefined) sets.push(['vat_alerts', input.alerts ? 1 : 0]);
  if (input.alertDays) sets.push(['vat_alert_days', [...new Set(input.alertDays)].sort((a, b) => b - a).join(',')]);
  if (input.detailedTrack !== undefined) sets.push(['vat_detailed_track', input.detailedTrack ? 1 : 0]);
  if (input.advance) {
    sets.push(['advance_payments', input.advance.on ? 1 : 0], ['advance_reporting', input.advance.reporting]);
    sets.push(['advance_rate_bp', input.advance.rate === null ? null : Math.round(input.advance.rate * 100)]);
  }
  if (sets.length === 0) return;
  await transaction(db, [
    stmt(db, `UPDATE businesses SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`, ...sets.map(([, v]) => v), businessId),
    auditStatement(db, actor, 'vat_report.settings', 'business', businessId, input),
  ]);
}
