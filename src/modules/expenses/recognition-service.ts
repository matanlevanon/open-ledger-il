import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { all, first, nowIso, stmt, todayIsrael, transaction } from '../../core/db';
import { NotFoundError, ValidationError } from '../../core/errors';
import { convert } from '../../core/money';
import { FxUnavailableError } from '../fx';
import { type EntityType, REGISTERED_NOTE, getEntityType, mursheRow } from '../legal-mode/business-type';
import type { RateSource } from './fx';
import {
  type Cap,
  type Caps,
  type CategoryRule,
  DEFAULT_PROFILE,
  DEFAULT_RULE,
  type IncomeTaxRule,
  type Recognition,
  type TaxProfile,
  VEHICLE_KINDS,
  type VatRule,
  type VehicleKind,
  legacyRecognition,
  recognize,
} from './recognition';
import type { ExpenseRow } from './types';

/**
 * R70: reads the rates, the tax profile and the annual caps, and writes the recognized amounts on
 * expenses and fixed assets. The arithmetic is in recognition.ts.
 */

export type RatesSource = 'legacy' | 'category' | 'manual';

// ---------------------------------------------------------------------------
// Tax profile
// ---------------------------------------------------------------------------

interface ProfileRow {
  vehicle_kind: VehicleKind;
  car_main_use_business: number;
  phone_main_use_business: number;
  home_office_bp: number;
  home_is_main_place: number;
}

export async function getTaxProfile(db: D1Database, businessId: number): Promise<TaxProfile> {
  const row = await first<ProfileRow>(db, 'SELECT * FROM business_tax_profile WHERE business_id = ?', businessId);
  if (!row) return { ...DEFAULT_PROFILE };
  return {
    vehicleKind: (VEHICLE_KINDS as readonly string[]).includes(row.vehicle_kind) ? row.vehicle_kind : 'none',
    carMainUseBusiness: row.car_main_use_business === 1,
    phoneMainUseBusiness: row.phone_main_use_business === 1,
    homeOfficeBp: row.home_office_bp,
    homeIsMainPlace: row.home_is_main_place === 1,
  };
}

/** Saves the facts. Expenses already recorded keep their rates until Apply to past expenses. */
export async function saveTaxProfile(db: D1Database, actor: AuditActor, profile: TaxProfile): Promise<TaxProfile> {
  const businessId = actorBiz(actor);
  await transaction(db, [
    stmt(
      db,
      `INSERT INTO business_tax_profile (business_id, vehicle_kind, car_main_use_business, phone_main_use_business, home_office_bp, home_is_main_place, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (business_id) DO UPDATE SET vehicle_kind = excluded.vehicle_kind, car_main_use_business = excluded.car_main_use_business,
         phone_main_use_business = excluded.phone_main_use_business, home_office_bp = excluded.home_office_bp,
         home_is_main_place = excluded.home_is_main_place, updated_at = excluded.updated_at`,
      businessId,
      profile.vehicleKind,
      profile.carMainUseBusiness ? 1 : 0,
      profile.phoneMainUseBusiness ? 1 : 0,
      profile.homeOfficeBp,
      profile.homeIsMainPlace ? 1 : 0,
      nowIso(),
    ),
    auditStatement(db, actor, 'tax_profile.update', 'business', businessId, profile),
  ]);
  return getTaxProfile(db, businessId);
}

// ---------------------------------------------------------------------------
// Annual caps
// ---------------------------------------------------------------------------

export interface TaxCapRow {
  id: number;
  year: number;
  key: string;
  amount_minor: number;
  currency: string;
  verified: number;
  source_url: string | null;
}

const CAP_COLUMNS = 'id, year, key, amount_minor, currency, verified, source_url';

/**
 * The caps of a year. A year that has begun and has no rows copies the closest earlier year,
 * unverified. A year before the first one reads the first year's amounts, unverified, and stores
 * nothing. So does a year that has not begun.
 */
export async function capsForYear(db: D1Database, year: number, currentYear = Number(todayIsrael().slice(0, 4))): Promise<TaxCapRow[]> {
  const of = (y: number) => all<TaxCapRow>(db, `SELECT ${CAP_COLUMNS} FROM tax_caps WHERE year = ? ORDER BY id`, y);
  const rows = await of(year);
  if (rows.length > 0) return rows;
  const unverified = (list: TaxCapRow[]) => list.map((r) => ({ ...r, year, verified: 0 }));
  const earlier = await first<{ year: number | null }>(db, 'SELECT MAX(year) AS year FROM tax_caps WHERE year < ?', year);
  if (!earlier?.year) {
    const later = await first<{ year: number | null }>(db, 'SELECT MIN(year) AS year FROM tax_caps');
    return later?.year ? unverified(await of(later.year)) : [];
  }
  if (year > currentYear) return unverified(await of(earlier.year));
  await stmt(
    db,
    `INSERT OR IGNORE INTO tax_caps (year, key, amount_minor, currency, verified, source_url)
     SELECT ?, key, amount_minor, currency, 0, source_url FROM tax_caps WHERE year = ? ORDER BY id`,
    year,
    earlier.year,
  ).run();
  return of(year);
}

export async function capYears(db: D1Database): Promise<number[]> {
  return (await all<{ year: number }>(db, 'SELECT DISTINCT year FROM tax_caps ORDER BY year DESC')).map((r) => r.year);
}

export async function saveCap(
  db: D1Database,
  actor: AuditActor,
  year: number,
  key: string,
  input: { amountMinor?: number; verified?: boolean; sourceUrl?: string | null },
): Promise<TaxCapRow[]> {
  await capsForYear(db, year);
  const row = await first<TaxCapRow>(db, `SELECT ${CAP_COLUMNS} FROM tax_caps WHERE year = ? AND key = ?`, year, key);
  if (!row) throw new NotFoundError('Cap', `${year} ${key}`);
  await transaction(db, [
    stmt(
      db,
      'UPDATE tax_caps SET amount_minor = ?, verified = ?, source_url = ?, updated_at = ? WHERE id = ?',
      input.amountMinor ?? row.amount_minor,
      input.verified === undefined ? row.verified : input.verified ? 1 : 0,
      input.sourceUrl === undefined ? row.source_url : input.sourceUrl,
      nowIso(),
      row.id,
    ),
    auditStatement(db, actor, 'tax_cap.update', 'tax_cap', `${year}:${key}`, input),
  ]);
  return capsForYear(db, year);
}

// ---------------------------------------------------------------------------
// The rules of one business
// ---------------------------------------------------------------------------

export interface LoadedRule extends CategoryRule {
  categoryId: number;
  key: string;
  nameEn: string;
  nameHe: string | null;
  noteEn: string | null;
  noteHe: string | null;
}

interface RuleRow {
  id: number;
  key: string;
  name_en: string;
  name_he: string | null;
  income_tax_rule: IncomeTaxRule | null;
  income_tax_bp: number | null;
  vat_rule: VatRule | null;
  vat_bp: number | null;
  fixed_asset: number;
  depreciation_bp: number | null;
  rule_note_en: string | null;
  rule_note_he: string | null;
}

/** The rule of every category, with the business's overrides. A category with no rates counts in full. */
export async function loadRules(db: D1Database, businessId: number): Promise<Map<number, LoadedRule>> {
  const rows = await all<RuleRow>(
    db,
    `SELECT c.id, c.key, COALESCE(NULLIF(bc.name_en, ''), c.name_en) AS name_en,
            COALESCE(NULLIF(bc.name_he, ''), CASE WHEN NULLIF(bc.name_en, '') IS NULL THEN c.name_he END) AS name_he,
            COALESCE(bc.income_tax_rule, c.income_tax_rule) AS income_tax_rule, COALESCE(bc.income_tax_bp, c.income_tax_bp) AS income_tax_bp,
            COALESCE(bc.vat_rule, c.vat_rule) AS vat_rule, COALESCE(bc.vat_bp, c.vat_bp) AS vat_bp,
            COALESCE(bc.fixed_asset, c.fixed_asset) AS fixed_asset, COALESCE(bc.depreciation_bp, c.depreciation_bp) AS depreciation_bp,
            c.rule_note_en, c.rule_note_he
       FROM expense_categories c
       LEFT JOIN business_expense_categories bc ON bc.business_id = ? AND bc.category_key = c.key`,
    businessId,
  );
  return new Map(
    rows.map((r) => [
      r.id,
      {
        categoryId: r.id,
        key: r.key,
        nameEn: r.name_en,
        nameHe: r.name_he,
        incomeTaxRule: r.income_tax_rule ?? 'fixed',
        incomeTaxBp: r.income_tax_bp,
        vatRule: r.vat_rule ?? 'full',
        vatBp: r.vat_bp,
        fixedAsset: r.fixed_asset === 1,
        depreciationBp: r.depreciation_bp,
        noteEn: r.rule_note_en,
        noteHe: r.rule_note_he,
      },
    ]),
  );
}

const CAP_PREFIX: Partial<Record<IncomeTaxRule, string>> = {
  gift: 'gift_per_recipient_',
  mobile_phone: 'mobile_nondeductible_max',
  travel_lodging: 'abroad_lodging_',
  travel_per_diem: 'abroad_per_diem_',
  travel_car_rental: 'abroad_car_',
};

/** Everything the calculation needs about one business, read once. */
export class RecognitionContext {
  private readonly capRows = new Map<number, Promise<TaxCapRow[]>>();
  private readonly usd = new Map<string, Promise<string | null>>();

  private constructor(
    readonly db: D1Database,
    readonly businessId: number,
    private readonly fx: RateSource,
    readonly rules: Map<number, LoadedRule>,
    readonly profile: TaxProfile,
    private readonly vehicleShares: Map<string, number>,
    readonly entityType: EntityType,
    private readonly mursheFrom: string | null,
    private readonly foreignSuppliers: Set<number>,
  ) {}

  static async load(db: D1Database, fx: RateSource, businessId: number): Promise<RecognitionContext> {
    const [rules, profile, shares, entityType, murshe, foreign] = await Promise.all([
      loadRules(db, businessId),
      getTaxProfile(db, businessId),
      all<{ vehicle_kind: string; income_tax_bp: number }>(db, 'SELECT vehicle_kind, income_tax_bp FROM vehicle_shares'),
      getEntityType(db, businessId),
      mursheRow(db, businessId),
      all<{ id: number }>(db, "SELECT id FROM suppliers WHERE business_id = ? AND country != 'IL'", businessId),
    ]);
    return new RecognitionContext(
      db,
      businessId,
      fx,
      rules,
      profile,
      new Map(shares.map((s) => [s.vehicle_kind, s.income_tax_bp])),
      entityType,
      murshe && murshe.note !== REGISTERED_NOTE ? murshe.effective_from : null,
      new Set(foreign.map((s) => s.id)),
    );
  }

  ruleOf(categoryId: number | null): LoadedRule | null {
    return categoryId === null ? null : (this.rules.get(categoryId) ?? null);
  }

  /** The business type on a date: an expense from before the switch to מורשה deducts no VAT. */
  entityOn(date: string): EntityType {
    return this.mursheFrom !== null && date < this.mursheFrom ? 'osek_patur' : this.entityType;
  }

  get vehicleShareBp(): number {
    return this.vehicleShares.get(this.profile.vehicleKind) ?? 0;
  }

  isForeign(supplierId: number | null): boolean {
    return supplierId !== null && this.foreignSuppliers.has(supplierId);
  }

  idsWithRule(rule: IncomeTaxRule): number[] {
    return [...this.rules.values()].filter((r) => r.incomeTaxRule === rule).map((r) => r.categoryId);
  }

  private usdRate(date: string): Promise<string | null> {
    let found = this.usd.get(date);
    if (!found) {
      found = this.fx.rateFor('USD', date).then(
        (r) => r.rate,
        (err) => {
          if (err instanceof FxUnavailableError) return null;
          throw err;
        },
      );
      this.usd.set(date, found);
    }
    return found;
  }

  /** The caps one rule reads, in ILS at the document date. */
  async capsFor(rule: IncomeTaxRule, date: string): Promise<Caps> {
    const prefix = CAP_PREFIX[rule];
    if (!prefix) return {};
    const year = Number(date.slice(0, 4));
    let rows = this.capRows.get(year);
    if (!rows) {
      rows = capsForYear(this.db, year);
      this.capRows.set(year, rows);
    }
    const out: Record<string, Cap> = {};
    for (const r of await rows) {
      if (!r.key.startsWith(prefix)) continue;
      const rate = r.currency === 'USD' ? await this.usdRate(date) : null;
      out[r.key] = { ilsMinor: r.currency === 'ILS' ? r.amount_minor : rate ? convert(r.amount_minor, rate) : null, verified: r.verified === 1 };
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// One expense
// ---------------------------------------------------------------------------

/** What an edit says about the rates. Undefined keeps, null goes back to the category. */
export interface RatesChange {
  categoryChanged?: boolean;
  incomeTaxBp?: number | null;
  vatBp?: number | null;
  depreciationBp?: number | null;
  inServiceDate?: string | null;
}

export interface Computed {
  source: RatesSource;
  /** Null while the expense has no ILS amount. */
  recognition: Recognition | null;
  rule: LoadedRule | null;
}

const RATE_COLUMNS =
  'id, supplier_id, category_id, status, document_date, currency, amount_minor, vat_amount_minor, input_vat_reclaimable, amount_ils_minor, fx_rate, rates_source, income_tax_bp, vat_bp, recognized_it_minor, vat_deductible_minor, gift_recipient, gift_abroad, trip_nights, trip_days';
export type RateFields = Pick<
  ExpenseRow,
  | 'id'
  | 'supplier_id'
  | 'category_id'
  | 'status'
  | 'document_date'
  | 'currency'
  | 'amount_minor'
  | 'vat_amount_minor'
  | 'input_vat_reclaimable'
  | 'amount_ils_minor'
  | 'fx_rate'
  | 'rates_source'
  | 'income_tax_bp'
  | 'vat_bp'
  | 'recognized_it_minor'
  | 'vat_deductible_minor'
  | 'gift_recipient'
  | 'gift_abroad'
  | 'trip_nights'
  | 'trip_days'
>;

const dateOf = (row: Pick<RateFields, 'document_date'>): string => row.document_date ?? todayIsrael();
const normalRecipient = (v: string | null | undefined): string => (v ?? '').trim().toLowerCase();
/** R73: one recipient has two caps, in Israel and abroad. */
const giftCapOf = (row: Pick<RateFields, 'gift_recipient' | 'gift_abroad'>): string => `${normalRecipient(row.gift_recipient)}:${row.gift_abroad}`;

type AmountFields = Pick<RateFields, 'currency' | 'amount_minor' | 'amount_ils_minor' | 'vat_amount_minor' | 'fx_rate'>;

export function ilsAmounts(row: AmountFields): { gross: number; vat: number } | null {
  const ils = row.currency === 'ILS';
  const gross = row.amount_ils_minor ?? (ils ? row.amount_minor : null);
  if (gross === null) return null;
  return { gross, vat: ils ? row.vat_amount_minor : row.fx_rate ? convert(row.vat_amount_minor, row.fx_rate) : 0 };
}

/** Totals elsewhere in the year that a cap depends on. */
export interface Priors {
  giftMinor: number;
  mobileMinor: number;
}

/** Computes one expense. Writes nothing. */
export async function computeExpense(ctx: RecognitionContext, row: RateFields, change: RatesChange = {}, priors?: Priors): Promise<Computed> {
  const rule = ctx.ruleOf(row.category_id);
  const typed = typeof change.incomeTaxBp === 'number' || typeof change.vatBp === 'number';
  const reset = !typed && (change.incomeTaxBp === null || change.vatBp === null);
  const was: RatesSource = row.rates_source ?? 'legacy';
  const source: RatesSource = typed ? 'manual' : reset || change.categoryChanged ? 'category' : was;

  const amounts = ilsAmounts(row);
  if (!amounts) return { source, recognition: null, rule };
  if (source === 'legacy') {
    const legacy = legacyRecognition(amounts.gross, amounts.vat, row.input_vat_reclaimable === 1);
    return { source, rule, recognition: { ...legacy, baseMinor: amounts.gross, warnings: [], hintKey: 'legacy' } };
  }

  // An edit that leaves the category alone keeps the rates the expense has, whatever Settings says now.
  const keep = !change.categoryChanged && !reset && was !== 'legacy';
  const date = dateOf(row);
  const found = priors ?? (await priorsOf(ctx, row, rule));
  const recognition = recognize({
    grossMinor: amounts.gross,
    vatMinor: amounts.vat,
    entityType: ctx.entityOn(date),
    rule: rule ?? DEFAULT_RULE,
    profile: ctx.profile,
    vehicleShareBp: ctx.vehicleShareBp,
    caps: rule ? await ctx.capsFor(rule.incomeTaxRule, date) : {},
    giftRecipient: row.gift_recipient,
    giftAbroad: row.gift_abroad === 1,
    tripNights: row.trip_nights,
    tripDays: row.trip_days,
    priorGiftMinor: found.giftMinor,
    priorMobileMinor: found.mobileMinor,
    foreignSupplier: ctx.isForeign(row.supplier_id),
    manualIncomeTaxBp: change.incomeTaxBp ?? (keep ? row.income_tax_bp : null),
    manualVatBp: change.vatBp ?? (keep ? row.vat_bp : null),
  });
  if (!rule) recognition.warnings.push({ code: 'no_category' });
  return { source, recognition, rule };
}

async function priorsOf(ctx: RecognitionContext, row: RateFields, rule: LoadedRule | null): Promise<Priors> {
  if (rule?.incomeTaxRule !== 'gift' && rule?.incomeTaxRule !== 'mobile_phone') return { giftMinor: 0, mobileMinor: 0 };
  const date = dateOf(row);
  const others = await all<RateFields>(
    ctx.db,
    `SELECT ${RATE_COLUMNS} FROM expenses
      WHERE business_id = ? AND status IN ('new', 'filed') AND rates_source IN ('category', 'manual') AND id != ?
        AND category_id IN (${ctx.idsWithRule(rule.incomeTaxRule).join(',')}) AND document_date BETWEEN ? AND ?`,
    ctx.businessId,
    row.id,
    `${date.slice(0, 4)}-01-01`,
    `${date.slice(0, 4)}-12-31`,
  );
  if (rule.incomeTaxRule === 'mobile_phone') {
    return { giftMinor: 0, mobileMinor: others.reduce((s, o) => s + (ilsAmounts(o)?.gross ?? 0) - (o.vat_deductible_minor ?? 0), 0) };
  }
  const who = giftCapOf(row);
  const earlier = others.filter((o) => giftCapOf(o) === who && (dateOf(o) < date || (dateOf(o) === date && o.id < row.id)));
  return { giftMinor: earlier.reduce((s, o) => s + (o.recognized_it_minor ?? 0), 0), mobileMinor: 0 };
}

/** The statements that store a computed result: the expense's columns, and its fixed asset. */
export function recognitionStatements(db: D1Database, businessId: number, row: RateFields, computed: Computed, change: RatesChange = {}): D1PreparedStatement[] {
  const r = computed.recognition;
  const out = [
    stmt(
      db,
      `UPDATE expenses SET rates_source = ?, income_tax_bp = ?, vat_bp = ?, recognized_it_minor = ?, vat_deductible_minor = ?, vat_nondeductible_minor = ?
        WHERE id = ? AND business_id = ?`,
      computed.source,
      r?.incomeTaxBp ?? change.incomeTaxBp ?? (change.categoryChanged ? null : row.income_tax_bp),
      r?.vatBp ?? change.vatBp ?? (change.categoryChanged ? null : row.vat_bp),
      r?.recognizedItMinor ?? null,
      r?.vatDeductibleMinor ?? null,
      r?.vatNondeductibleMinor ?? null,
      row.id,
      businessId,
    ),
  ];
  const rule = computed.rule;
  if (rule?.fixedAsset && computed.source !== 'legacy') {
    if (!r) return out;
    out.push(
      stmt(
        db,
        `INSERT INTO fixed_assets (business_id, expense_id, name, cost_ils_minor, depreciation_bp, income_tax_bp, in_service_date)
         SELECT e.business_id, e.id, COALESCE((SELECT s.name FROM suppliers s WHERE s.id = e.supplier_id), ?) || COALESCE(' ' || e.document_number, ''), ?, ?, ?, ?
           FROM expenses e WHERE e.id = ? AND e.business_id = ?
         ON CONFLICT (expense_id) WHERE expense_id IS NOT NULL DO UPDATE SET name = excluded.name, cost_ils_minor = excluded.cost_ils_minor,
           income_tax_bp = excluded.income_tax_bp, depreciation_bp = COALESCE(?, fixed_assets.depreciation_bp),
           in_service_date = COALESCE(?, fixed_assets.in_service_date), updated_at = ?`,
        rule.nameEn,
        r.baseMinor,
        change.depreciationBp ?? rule.depreciationBp ?? 0,
        r.incomeTaxBp,
        change.inServiceDate ?? dateOf(row),
        row.id,
        businessId,
        change.depreciationBp ?? (change.categoryChanged || change.depreciationBp === null ? (rule.depreciationBp ?? 0) : null),
        change.inServiceDate ?? (change.inServiceDate === null ? dateOf(row) : null),
        nowIso(),
      ),
      stmt(db, 'UPDATE expenses SET asset_id = (SELECT id FROM fixed_assets WHERE expense_id = ?) WHERE id = ?', row.id, row.id),
    );
  } else {
    out.push(
      stmt(db, 'UPDATE expenses SET asset_id = NULL WHERE id = ? AND asset_id IS NOT NULL', row.id),
      stmt(db, 'DELETE FROM fixed_assets WHERE expense_id = ? AND business_id = ?', row.id, businessId),
    );
  }
  return out;
}

export async function rateFieldsOf(db: D1Database, businessId: number, id: number): Promise<RateFields> {
  const row = await first<RateFields>(db, `SELECT ${RATE_COLUMNS} FROM expenses WHERE id = ? AND business_id = ?`, id, businessId);
  if (!row) throw new NotFoundError('Expense', id);
  return row;
}

/** Computes and stores the rates of one expense after it was added or edited. */
export async function refreshRecognition(db: D1Database, fx: RateSource, businessId: number, id: number, change: RatesChange = {}): Promise<Computed> {
  const ctx = await RecognitionContext.load(db, fx, businessId);
  const row = await rateFieldsOf(db, businessId, id);
  const computed = await computeExpense(ctx, row, change);
  await transaction(db, recognitionStatements(db, businessId, row, computed, change));
  if (computed.rule?.incomeTaxRule === 'gift') await refreshGifts(ctx, row.gift_recipient, dateOf(row).slice(0, 4));
  return computed;
}

/** A gift's room depends on the gifts before it, so one edit recomputes that recipient's year in date order. */
export async function refreshGifts(ctx: RecognitionContext, recipient: string | null, year: string): Promise<void> {
  const ids = ctx.idsWithRule('gift');
  const who = normalRecipient(recipient);
  if (ids.length === 0 || !who) return;
  const rows = await all<RateFields>(
    ctx.db,
    `SELECT ${RATE_COLUMNS} FROM expenses WHERE business_id = ? AND status IN ('new', 'filed') AND rates_source IN ('category', 'manual')
        AND category_id IN (${ids.join(',')}) AND document_date BETWEEN ? AND ? ORDER BY document_date, id`,
    ctx.businessId,
    `${year}-01-01`,
    `${year}-12-31`,
  );
  const spent = new Map<number, number>();
  for (const row of rows.filter((r) => normalRecipient(r.gift_recipient) === who)) {
    const computed = await computeExpense(ctx, row, {}, { giftMinor: spent.get(row.gift_abroad) ?? 0, mobileMinor: 0 });
    const now = computed.recognition?.recognizedItMinor ?? 0;
    spent.set(row.gift_abroad, (spent.get(row.gift_abroad) ?? 0) + now);
    if (now !== row.recognized_it_minor) await transaction(ctx.db, recognitionStatements(ctx.db, ctx.businessId, row, computed));
  }
}

/** Percent from the API (0 to 100, two decimals) to basis points. Null stays null, undefined stays undefined. */
export function percentToBp(value: number | null | undefined): number | null | undefined {
  if (value === null || value === undefined) return value;
  const bp = Math.round(value * 100);
  if (!Number.isSafeInteger(bp) || bp < 0 || bp > 10_000) throw new ValidationError('A percentage runs from 0 to 100.');
  return bp;
}

// ---------------------------------------------------------------------------
// Apply to past expenses (task 6)
// ---------------------------------------------------------------------------

export interface PastPreview {
  /** Expenses that change. Ones with typed rates are never among them. */
  count: number;
  byCategory: { categoryId: number | null; key: string | null; nameEn: string | null; nameHe: string | null; count: number }[];
  byYear: { year: string; recognizedBeforeMinor: number; recognizedAfterMinor: number; vatBeforeMinor: number; vatAfterMinor: number }[];
}

interface PastChange {
  row: RateFields;
  computed: Computed & { recognition: Recognition };
}

async function pastChanges(ctx: RecognitionContext): Promise<PastChange[]> {
  const rows = await all<RateFields>(
    ctx.db,
    `SELECT ${RATE_COLUMNS} FROM expenses WHERE business_id = ? AND status IN ('new', 'filed') ORDER BY document_date, id`,
    ctx.businessId,
  );
  const gifts = new Map<string, number>();
  const mobile = new Map<string, number>();
  const out: PastChange[] = [];
  for (const row of rows) {
    const rule = ctx.ruleOf(row.category_id);
    const year = dateOf(row).slice(0, 4);
    const giftKey = `${year}:${giftCapOf(row)}`;
    const manual = row.rates_source === 'manual';
    const computed = await computeExpense(ctx, row, manual ? {} : { categoryChanged: true }, { giftMinor: gifts.get(giftKey) ?? 0, mobileMinor: mobile.get(year) ?? 0 });
    const r = computed.recognition;
    if (!r) continue;
    if (rule?.incomeTaxRule === 'gift') gifts.set(giftKey, (gifts.get(giftKey) ?? 0) + r.recognizedItMinor);
    if (rule?.incomeTaxRule === 'mobile_phone') mobile.set(year, (mobile.get(year) ?? 0) + r.baseMinor);
    // Never touches an expense whose rates a person typed.
    if (manual) continue;
    const same =
      row.rates_source === 'category' &&
      row.income_tax_bp === r.incomeTaxBp &&
      row.vat_bp === r.vatBp &&
      row.recognized_it_minor === r.recognizedItMinor &&
      row.vat_deductible_minor === r.vatDeductibleMinor;
    if (!same) out.push({ row, computed: { ...computed, recognition: r } });
  }
  return out;
}

/** What the reports count for an expense now. A row with no rates reads as legacy. */
function countedNow(row: RateFields): { recognized: number; vat: number } {
  const amounts = ilsAmounts(row);
  if (row.rates_source && row.recognized_it_minor !== null) return { recognized: row.recognized_it_minor, vat: row.vat_deductible_minor ?? 0 };
  return { recognized: amounts?.gross ?? 0, vat: row.input_vat_reclaimable === 1 ? (amounts?.vat ?? 0) : 0 };
}

function summarizePast(changes: PastChange[]): PastPreview {
  const byCategory = new Map<number | null, PastPreview['byCategory'][number]>();
  const byYear = new Map<string, PastPreview['byYear'][number]>();
  for (const { row, computed } of changes) {
    const c = byCategory.get(row.category_id) ?? {
      categoryId: row.category_id,
      key: computed.rule?.key ?? null,
      nameEn: computed.rule?.nameEn ?? null,
      nameHe: computed.rule?.nameHe ?? null,
      count: 0,
    };
    c.count += 1;
    byCategory.set(row.category_id, c);
    const year = dateOf(row).slice(0, 4);
    const y = byYear.get(year) ?? { year, recognizedBeforeMinor: 0, recognizedAfterMinor: 0, vatBeforeMinor: 0, vatAfterMinor: 0 };
    const now = countedNow(row);
    y.recognizedBeforeMinor += now.recognized;
    y.vatBeforeMinor += now.vat;
    y.recognizedAfterMinor += computed.recognition.recognizedItMinor;
    y.vatAfterMinor += computed.recognition.vatDeductibleMinor;
    byYear.set(year, y);
  }
  return {
    count: changes.length,
    byCategory: [...byCategory.values()].sort((a, b) => b.count - a.count),
    byYear: [...byYear.values()].sort((a, b) => a.year.localeCompare(b.year)),
  };
}

export async function previewPast(db: D1Database, fx: RateSource, businessId: number): Promise<PastPreview> {
  return summarizePast(await pastChanges(await RecognitionContext.load(db, fx, businessId)));
}

/** Applies the current rates to past expenses and audits each one. Expenses with typed rates stay as they are. */
export async function applyPast(db: D1Database, fx: RateSource, actor: AuditActor): Promise<PastPreview> {
  const businessId = actorBiz(actor);
  const changes = await pastChanges(await RecognitionContext.load(db, fx, businessId));
  for (let i = 0; i < changes.length; i += 15) {
    await transaction(
      db,
      changes.slice(i, i + 15).flatMap(({ row, computed }) => {
        const before = countedNow(row);
        return [
          ...recognitionStatements(db, businessId, row, computed, { categoryChanged: true }),
          auditStatement(db, actor, 'expense.rates_applied', 'expense', row.id, {
            from: { source: row.rates_source ?? 'legacy', recognizedMinor: before.recognized, vatDeductibleMinor: before.vat },
            to: { source: 'category', recognizedMinor: computed.recognition.recognizedItMinor, vatDeductibleMinor: computed.recognition.vatDeductibleMinor },
          }),
        ];
      }),
    );
  }
  return summarizePast(changes);
}
