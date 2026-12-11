import { all, first } from '../../core/db';
import { convert } from '../../core/money';
import type { Env } from '../../env';

/**
 * R24: the business type. Every read of `entity_type` goes through this file. Phase B moved it from
 * business_profile to `businesses`: each business has its own type, legal modes and VAT setting.
 */
export const ENTITY_TYPES = ['osek_patur', 'osek_murshe', 'company'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const VAT_REPORTING = ['monthly', 'bimonthly'] as const;
export type VatReporting = (typeof VAT_REPORTING)[number];

/** legal_modes.note on the `registered` switch: the business was מורשה before the Ledger. */
export const REGISTERED_NOTE = 'already registered';

export function isEntityType(value: unknown): value is EntityType {
  return typeof value === 'string' && (ENTITY_TYPES as readonly string[]).includes(value);
}

export async function getEntityType(db: D1Database, businessId: number): Promise<EntityType> {
  const row = await first<{ entity_type: string }>(db, 'SELECT entity_type FROM businesses WHERE id = ?', businessId);
  return isEntityType(row?.entity_type) ? row.entity_type : 'osek_patur';
}

export async function getVatReporting(db: D1Database, businessId: number): Promise<VatReporting> {
  const row = await first<{ vat_reporting: string }>(db, 'SELECT vat_reporting FROM businesses WHERE id = ?', businessId);
  return row?.vat_reporting === 'monthly' ? 'monthly' : 'bimonthly';
}

/** A fresh Ledger has no final document yet. `registered` and start-company need one. */
export async function isFreshLedger(db: D1Database, businessId: number): Promise<boolean> {
  return !(await first<{ seq: number }>(db, 'SELECT seq FROM finalizations WHERE business_id = ? LIMIT 1', businessId));
}

/** The מורשה row, when the Ledger has switched. */
export async function mursheRow(db: D1Database, businessId: number): Promise<{ effective_from: string; note: string | null } | null> {
  return first(db, "SELECT effective_from, note FROM legal_modes WHERE mode = 'murshe' AND business_id = ? ORDER BY effective_from LIMIT 1", businessId);
}

/**
 * R73: whether the business charges VAT, and from which date when it switched from פטור in the
 * Ledger. No date: it was registered before the Ledger, or is a company.
 */
export async function vatFrom(db: D1Database, businessId: number): Promise<{ charges: boolean; from: string | null }> {
  if ((await getEntityType(db, businessId)) === 'osek_patur') return { charges: false, from: null };
  const row = await mursheRow(db, businessId);
  return { charges: true, from: row && row.note !== REGISTERED_NOTE ? row.effective_from : null };
}

/** Setup is incomplete while a required business field is empty. Same fields as the first-run setup screen. */
export async function setupIncomplete(db: D1Database, businessId: number): Promise<boolean> {
  const row = await first<Record<string, string | null>>(db, 'SELECT name_en, name_he, tax_id, address_en FROM businesses WHERE id = ?', businessId);
  return ['name_en', 'name_he', 'tax_id', 'address_en'].some((f) => !row?.[f]?.trim());
}

/**
 * The installer's preselection for the first-run Business type step. Read only while setup is
 * incomplete and the Ledger is still פטור. After that it is ignored. Never written to the database.
 */
export async function setupBusinessType(env: Env, businessId: number): Promise<EntityType | null> {
  // The installer sets up business 1 only. A business added later picks its type in the app.
  if (businessId !== 1) return null;
  const wanted = env.SETUP_BUSINESS_TYPE?.trim();
  if (!isEntityType(wanted)) return null;
  if (!(await setupIncomplete(env.DB, businessId))) return null;
  if ((await getEntityType(env.DB, businessId)) !== 'osek_patur') return null;
  return wanted;
}

/**
 * R24 B3, one place for the rule: a person has one עוסק file (פטור or מורשה) and any number of
 * companies. So a Ledger with an osek business already offers only a company. Not yet confirmed
 * by the accountant (docs/open-questions.md A16): change it here and nowhere else.
 */
export async function allowedNewBusinessTypes(db: D1Database): Promise<EntityType[]> {
  const osek = await first<{ id: number }>(db, "SELECT id FROM businesses WHERE entity_type IN ('osek_patur', 'osek_murshe') LIMIT 1");
  return osek ? ['company'] : ['osek_patur', 'osek_murshe', 'company'];
}

/**
 * The ceiling card shows for עוסק פטור, and for an עוסק מורשה in the calendar year it switched
 * from פטור. A company, or a business registered as מורשה before the Ledger, never sees it.
 */
export function showsCeiling(entityType: EntityType, murshe: { effective_from: string; note: string | null } | null, today: string): boolean {
  if (entityType === 'osek_patur') return true;
  if (entityType === 'company' || !murshe || murshe.note === REGISTERED_NOTE) return false;
  return murshe.effective_from.slice(0, 4) === today.slice(0, 4);
}

/** R72: the date from which the עוסק פטור ceiling no longer applies, if it falls in this year or earlier. */
export function ceilingEndsOn(murshe: { effective_from: string } | null, year: number): string | null {
  return murshe && murshe.effective_from <= `${year}-12-31` ? murshe.effective_from : null;
}

export interface BusinessTypeStatus {
  entityType: EntityType;
  fresh: boolean;
  switchedOn: string | null;
  vatReporting: VatReporting;
  showCeiling: boolean;
  setupBusinessType: EntityType | null;
}

export async function businessTypeStatus(env: Env, today: string, businessId: number): Promise<BusinessTypeStatus> {
  const [entityType, fresh, murshe, vatReporting, setup] = await Promise.all([
    getEntityType(env.DB, businessId),
    isFreshLedger(env.DB, businessId),
    mursheRow(env.DB, businessId),
    getVatReporting(env.DB, businessId),
    setupBusinessType(env, businessId),
  ]);
  return {
    entityType,
    fresh,
    switchedOn: murshe?.effective_from ?? null,
    vatReporting,
    showCeiling: showsCeiling(entityType, murshe, today),
    setupBusinessType: setup,
  };
}

// ---------------------------------------------------------------------------
// VAT due for the current reporting period (dashboard VAT card)
// ---------------------------------------------------------------------------

/** Tax documents that carry output VAT. A credit note (330) is stored negative, so it subtracts. */
const OUTPUT_VAT_TYPES = ['305', '320', '330'];

export interface VatPeriod {
  from: string;
  to: string;
  reportDue: string;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function lastDay(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The reporting period that holds `today`, and its report date. Bi-monthly periods start in odd months. */
export function vatPeriodOn(today: string, reporting: VatReporting, dueDay: number): VatPeriod {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const startMonth = reporting === 'monthly' ? month : month - ((month - 1) % 2);
  const endMonth = reporting === 'monthly' ? month : startMonth + 1;
  const dueYear = endMonth === 12 ? year + 1 : year;
  const dueMonth = endMonth === 12 ? 1 : endMonth + 1;
  return {
    from: `${year}-${pad(startMonth)}-01`,
    to: `${year}-${pad(endMonth)}-${pad(lastDay(year, endMonth))}`,
    reportDue: `${dueYear}-${pad(dueMonth)}-${pad(dueDay)}`,
  };
}

/** The report due day in force on a date. Dated config, CLAUDE.md rule 4. */
export async function vatReportDueDayOn(db: D1Database, date: string): Promise<number> {
  const row = await first<{ due_day: number }>(
    db,
    'SELECT due_day FROM vat_report_due_days WHERE effective_from <= ? ORDER BY effective_from DESC LIMIT 1',
    date,
  );
  if (!row) throw new Error(`No VAT report due day is set for ${date}.`);
  return row.due_day;
}

const toIls = (amountMinor: number, currency: string, rate: string | null): number =>
  currency === 'ILS' ? amountMinor : rate ? convert(amountMinor, rate) : 0;

/**
 * Output VAT of final tax documents in the period minus reclaimable input VAT of expenses dated
 * in it, in ILS minor units. A foreign amount converts at the rate stored on its row.
 */
export async function vatDueIn(
  db: D1Database,
  period: { from: string; to: string },
  businessId: number,
): Promise<{ outputMinor: number; inputMinor: number; amountMinor: number }> {
  const [docs, expenses] = await Promise.all([
    all<{ vat_amount_minor: number; currency: string; fx_rate: string | null }>(
      db,
      `SELECT vat_amount_minor, currency, fx_rate FROM documents
        WHERE business_id = ? AND status = 'final' AND type IN (${OUTPUT_VAT_TYPES.map(() => '?').join(',')}) AND date BETWEEN ? AND ?`,
      businessId,
      ...OUTPUT_VAT_TYPES,
      period.from,
      period.to,
    ),
    all<{ vat_amount_minor: number; currency: string; fx_rate: string | null; deductible: number | null }>(
      db,
      // R70: the deductible VAT on the expense, in ILS. A legacy expense keeps its yes/no flag.
      `SELECT vat_amount_minor, currency, fx_rate, CASE WHEN rates_source IN ('category', 'manual') THEN COALESCE(vat_deductible_minor, 0) END AS deductible FROM expenses
        WHERE business_id = ? AND (input_vat_reclaimable = 1 OR rates_source IN ('category', 'manual')) AND status NOT IN ('not_expense', 'duplicate', 'returned')
          AND document_date BETWEEN ? AND ?`,
      businessId,
      period.from,
      period.to,
    ),
  ]);
  const outputMinor = docs.reduce((s, d) => s + toIls(d.vat_amount_minor, d.currency, d.fx_rate), 0);
  const inputMinor = expenses.reduce((s, e) => s + (e.deductible ?? toIls(e.vat_amount_minor, e.currency, e.fx_rate)), 0);
  return { outputMinor, inputMinor, amountMinor: outputMinor - inputMinor };
}
