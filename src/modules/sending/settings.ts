import { printedIdentity } from '../businesses/service';
import { readBusinessSetting, settingKey } from '../../core/business';
import { brandProfile, setBrandValue } from '../businesses/brand-profile';
import { run } from '../../core/db';
import { ValidationError } from '../../core/errors';

/** R24: sending settings belong to one business. Business 1 keeps its bare keys. */
async function setting(db: D1Database, businessId: number, key: string): Promise<string | null> {
  return readBusinessSetting(db, businessId, key, false);
}

async function setSetting(db: D1Database, businessId: number, key: string, value: string): Promise<void> {
  await run(
    db,
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    settingKey(businessId, key),
    value,
  );
}

function parseDayList(raw: string | null, fallback: number[]): number[] {
  if (raw === null || raw.trim() === '') return fallback.length === 0 ? [] : fallback;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => {
      const n = Number(s);
      if (!Number.isInteger(n) || n < 0) throw new ValidationError(`Reminder days must be whole numbers: "${s}"`);
      return n;
    });
}

export interface ReminderSettings {
  enabled: boolean;
  /** Days before due_date to remind, e.g. [3]. */
  beforeDays: number[];
  /** Days after due_date to remind, e.g. [3, 10]. */
  afterDays: number[];
}

const DEFAULT_BEFORE_DAYS = [3];
const DEFAULT_AFTER_DAYS = [3, 10];

export async function reminderSettings(db: D1Database, businessId: number): Promise<ReminderSettings> {
  const [enabled, before, after] = await Promise.all([
    setting(db, businessId, 'sending.reminders_enabled'),
    setting(db, businessId, 'sending.reminder_before_days'),
    setting(db, businessId, 'sending.reminder_after_days'),
  ]);
  return {
    enabled: enabled !== 'false',
    beforeDays: parseDayList(before, DEFAULT_BEFORE_DAYS),
    afterDays: parseDayList(after, DEFAULT_AFTER_DAYS),
  };
}

export async function setReminderSettings(db: D1Database, businessId: number, input: Partial<ReminderSettings>): Promise<void> {
  if (input.enabled !== undefined) await setSetting(db, businessId, 'sending.reminders_enabled', input.enabled ? 'true' : 'false');
  if (input.beforeDays !== undefined) await setSetting(db, businessId, 'sending.reminder_before_days', input.beforeDays.join(','));
  if (input.afterDays !== undefined) await setSetting(db, businessId, 'sending.reminder_after_days', input.afterDays.join(','));
}

/** The name printed in emails and on the public consent page: the brand, else the business (R24). */
export async function businessDisplayName(db: D1Database, businessId: number, brandId: number | null = null): Promise<string> {
  const identity = await printedIdentity(db, businessId, brandId);
  return identity.nameEn.trim() || identity.nameHe.trim() || 'The sender';
}

/**
 * Addresses blind-copied (BCC) on every document email of a brand, comma separated. Empty when
 * none. R56: the list belongs to the brand. A null brand is the default brand.
 */
export async function ccSetting(db: D1Database, businessId: number, brandId: number | null = null): Promise<string> {
  return (await brandProfile(db, businessId, brandId)).bcc.join(', ');
}

export async function setCcSetting(db: D1Database, businessId: number, value: string | null, brandId: number | null = null): Promise<void> {
  await setBrandValue(db, businessId, brandId, 'bccEmails', value);
}

export interface PaymentLinkSettings {
  stripe: string | null;
  paypal: string | null;
}

/**
 * Optional static payment links (docs/../runs/R06-sending.md: "optional Stripe or PayPal link from
 * settings"). R56: the links belong to the brand. A null brand is the default brand.
 */
export async function paymentLinkSettings(db: D1Database, businessId: number, brandId: number | null = null): Promise<PaymentLinkSettings> {
  return (await brandProfile(db, businessId, brandId)).paymentLinks;
}

export async function setPaymentLinkSettings(db: D1Database, businessId: number, input: Partial<PaymentLinkSettings>, brandId: number | null = null): Promise<void> {
  if (input.stripe !== undefined) await setBrandValue(db, businessId, brandId, 'paymentLinkStripe', input.stripe);
  if (input.paypal !== undefined) await setBrandValue(db, businessId, brandId, 'paymentLinkPaypal', input.paypal);
}

/** R28: automatic contract signing reminders. On by default, after 3 and 7 days, and 2 days before the link ends. */
export interface ContractReminderSettings {
  enabled: boolean;
  /** Days after sending without a signature, e.g. [3, 7]. */
  afterDays: number[];
  /** One reminder 2 days before the signing link ends. */
  beforeEnd: boolean;
}

const DEFAULT_CONTRACT_AFTER_DAYS = [3, 7];

export async function contractReminderSettings(db: D1Database, businessId: number): Promise<ContractReminderSettings> {
  const [enabled, after, beforeEnd] = await Promise.all([
    setting(db, businessId, 'contracts.reminders_enabled'),
    setting(db, businessId, 'contracts.reminder_after_days'),
    setting(db, businessId, 'contracts.reminder_before_end'),
  ]);
  return { enabled: enabled !== 'false', afterDays: parseDayList(after, DEFAULT_CONTRACT_AFTER_DAYS), beforeEnd: beforeEnd !== 'false' };
}

export async function setContractReminderSettings(db: D1Database, businessId: number, input: Partial<ContractReminderSettings>): Promise<void> {
  if (input.enabled !== undefined) await setSetting(db, businessId, 'contracts.reminders_enabled', input.enabled ? 'true' : 'false');
  if (input.afterDays !== undefined) await setSetting(db, businessId, 'contracts.reminder_after_days', input.afterDays.join(','));
  if (input.beforeEnd !== undefined) await setSetting(db, businessId, 'contracts.reminder_before_end', input.beforeEnd ? 'true' : 'false');
}
