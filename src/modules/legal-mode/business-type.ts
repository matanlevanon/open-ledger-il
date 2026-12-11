import { first } from '../../core/db';
import { BUSINESS_DETAIL_FIELDS, missingDetailFields } from '../onboarding/requirements';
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

/** Setup is incomplete while a required business field is empty. R75: the fields come from the onboarding registry. */
export async function setupIncomplete(db: D1Database, businessId: number): Promise<boolean> {
  const row = await first<Record<string, string | null>>(db, `SELECT ${BUSINESS_DETAIL_FIELDS.join(', ')} FROM businesses WHERE id = ?`, businessId);
  return missingDetailFields(row).length > 0;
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
