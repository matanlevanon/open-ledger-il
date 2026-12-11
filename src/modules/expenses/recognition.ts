import { divRound, percentOf } from '../../core/money';
import type { EntityType } from '../legal-mode/business-type';

/**
 * R70: how much of an expense counts for income tax and how much of its VAT is deducted
 * (docs/expense-recognition.md). Pure functions, no D1: recognition-service.ts loads the rules.
 * Money is integer minor units, shares are basis points. Each figure rounds once, at the end.
 */
export const VAT_RULES = ['full', 'two_thirds', 'quarter', 'none', 'profile_car', 'profile_phone', 'profile_home', 'custom'] as const;
export type VatRule = (typeof VAT_RULES)[number];

export const INCOME_TAX_RULES = [
  'fixed',
  'profile_vehicle',
  'profile_home',
  'mobile_phone',
  'gift',
  'travel_lodging',
  'travel_per_diem',
  'travel_car_rental',
] as const;
export type IncomeTaxRule = (typeof INCOME_TAX_RULES)[number];

export const VEHICLE_KINDS = ['none', 'private_car', 'motorcycle', 'taxi_or_bus', 'patrol_desert', 'driving_school', 'driving_school_second_auto'] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];

/**
 * VAT regulation 14(ב): a vehicle that serves only passenger transport, driving lessons or tours
 * deducts all its VAT, on the purchase and on the running costs.
 */
const EXCLUSIVE_USE: readonly VehicleKind[] = ['taxi_or_bus', 'driving_school', 'driving_school_second_auto', 'patrol_desert'];

const FULL_BP = 10_000;
/** Two thirds for display and storage. The VAT itself is computed as exactly 2/3, see `vatShareOf`. */
const TWO_THIRDS_BP = 6_667;
const QUARTER_BP = 2_500;

export interface CategoryRule {
  incomeTaxRule: IncomeTaxRule;
  /** The share for `fixed`, `mobile_phone`, and the uncapped share of a capped rule. */
  incomeTaxBp: number | null;
  vatRule: VatRule;
  /** The share for `custom`. */
  vatBp: number | null;
  fixedAsset: boolean;
  depreciationBp: number | null;
}

/** An expense with no category, or a category with no rates: everything counts. */
export const DEFAULT_RULE: CategoryRule = { incomeTaxRule: 'fixed', incomeTaxBp: FULL_BP, vatRule: 'full', vatBp: null, fixedAsset: false, depreciationBp: null };

export interface TaxProfile {
  vehicleKind: VehicleKind;
  carMainUseBusiness: boolean;
  phoneMainUseBusiness: boolean;
  homeOfficeBp: number;
  homeIsMainPlace: boolean;
}

export const DEFAULT_PROFILE: TaxProfile = { vehicleKind: 'none', carMainUseBusiness: false, phoneMainUseBusiness: false, homeOfficeBp: 0, homeIsMainPlace: false };

export interface Cap {
  /** In ILS minor units. Null when no exchange rate is known for the date. */
  ilsMinor: number | null;
  verified: boolean;
}

/** The year's caps, already in ILS at the document date. */
export type Caps = Partial<Record<string, Cap>>;

export const WARNINGS = [
  'cap_unverified',
  'cap_missing',
  'gift_recipient_missing',
  'gift_cap_reached',
  'mobile_cap_binds',
  'nights_missing',
  'days_missing',
  'travel_cap_reached',
  'vehicle_not_set',
  'home_share_not_set',
  'foreign_supplier_vat',
  'no_category',
] as const;
export type WarningCode = (typeof WARNINGS)[number];

export interface Warning {
  code: WarningCode;
  /** Values for the message, for example the recipient and the room left. */
  values?: Record<string, string | number>;
}

export interface RecognitionInput {
  /** The whole amount with VAT, in ILS minor units. */
  grossMinor: number;
  /** The VAT in it, in ILS minor units. */
  vatMinor: number;
  entityType: EntityType;
  rule: CategoryRule;
  profile: TaxProfile;
  /** Vehicle Expenses Regulations 1995, reg 2. From the vehicle_shares table. */
  vehicleShareBp: number;
  caps: Caps;
  giftRecipient?: string | null;
  /** R73: given abroad. It has its own cap. */
  giftAbroad?: boolean;
  tripNights?: number | null;
  tripDays?: number | null;
  /** Gifts to this recipient earlier in the year, recognized so far. */
  priorGiftMinor?: number;
  /** The year's other mobile costs, in full. */
  priorMobileMinor?: number;
  /** A supplier outside Israel charges no Israeli VAT. */
  foreignSupplier?: boolean;
  /** The person typed these. Null or absent uses the rule. The law's caps still apply. */
  manualIncomeTaxBp?: number | null;
  manualVatBp?: number | null;
}

export interface Recognition {
  incomeTaxBp: number;
  vatBp: number;
  /** Net plus the VAT that is not deducted: what the income-tax share applies to. */
  baseMinor: number;
  vatDeductibleMinor: number;
  vatNondeductibleMinor: number;
  /** 0 for a fixed asset: its depreciation counts instead, year by year. */
  recognizedItMinor: number;
  warnings: Warning[];
  /** The i18n key suffix of the rule's hint, `expenses.recognition.hint.<hintKey>`. */
  hintKey: string;
}

export function vatShareBp(rule: CategoryRule, profile: TaxProfile): number {
  switch (rule.vatRule) {
    case 'full':
      return FULL_BP;
    case 'two_thirds':
      return TWO_THIRDS_BP;
    case 'quarter':
      return QUARTER_BP;
    case 'none':
      return 0;
    case 'custom':
      return rule.vatBp ?? 0;
    case 'profile_home':
      return profile.homeOfficeBp;
    case 'profile_phone':
      return profile.phoneMainUseBusiness ? TWO_THIRDS_BP : QUARTER_BP;
    case 'profile_car':
      if (profile.vehicleKind === 'none') return 0;
      if (EXCLUSIVE_USE.includes(profile.vehicleKind)) return FULL_BP;
      // VAT regulation 14(א): buying a private car gives no input VAT, whatever its use.
      if (rule.fixedAsset && profile.vehicleKind === 'private_car') return 0;
      return profile.carMainUseBusiness ? TWO_THIRDS_BP : QUARTER_BP;
  }
}

/** The deductible part of the VAT. Two thirds (VAT regulation 18) is exact, not 66.67%. */
export function vatShareOf(vatMinor: number, vatBp: number): number {
  return vatBp === TWO_THIRDS_BP ? Number(divRound(BigInt(vatMinor) * 2n, 3n)) : percentOf(vatMinor, vatBp);
}

export function incomeTaxShareBp(rule: CategoryRule, profile: TaxProfile, vehicleShareBp: number): number {
  if (rule.incomeTaxRule === 'profile_vehicle') return vehicleShareBp;
  if (rule.incomeTaxRule === 'profile_home') return profile.homeOfficeBp;
  return rule.incomeTaxBp ?? FULL_BP;
}

/** The expense as the reports counted it before R70. Same result as the backfill in migration 6300. */
export function legacyRecognition(grossMinor: number, vatMinor: number, reclaimable: boolean): Omit<Recognition, 'warnings' | 'hintKey' | 'baseMinor'> {
  return {
    incomeTaxBp: FULL_BP,
    vatBp: reclaimable ? FULL_BP : 0,
    vatDeductibleMinor: reclaimable ? vatMinor : 0,
    vatNondeductibleMinor: reclaimable ? 0 : vatMinor,
    recognizedItMinor: grossMinor,
  };
}

/**
 * Lodging abroad (Deduction of Certain Expenses Regulations 1972). Up to 90 nights: the first 7 up to the first7 cap
 * a night, the rest at 75% of the cost a night, at least the floor (or the cost, when lower) and
 * at most the ceiling. Over 90 nights: every night up to the over90 cap.
 */
export function lodgingRecognized(costMinor: number, nights: number, caps: { first7: number; floor: number; ceiling: number; over90: number }): number {
  if (nights <= 0) return 0;
  if (nights > 90) return Math.min(costMinor, caps.over90 * nights);
  const n = BigInt(nights);
  const cost = BigInt(costMinor);
  // Everything is scaled by 4 × nights, so a night's cost and its 75% stay whole until the end.
  const scale = 4n * n;
  const min = (a: bigint, b: bigint) => (a < b ? a : b);
  const max = (a: bigint, b: bigint) => (a > b ? a : b);
  const firstNights = BigInt(Math.min(nights, 7));
  const laterNights = n - firstNights;
  const night = 4n * cost;
  const first = firstNights * min(night, BigInt(caps.first7) * scale);
  const bounded = min(max(3n * cost, BigInt(caps.floor) * scale), BigInt(caps.ceiling) * scale);
  const later = laterNights * min(night, bounded);
  return Number(divRound(first + later, scale));
}

/** The part of the year's mobile cost that does not count: half of it, or the cap when that is lower. */
export function mobileNondeductible(yearCostMinor: number, capMinor: number | null): number {
  const half = percentOf(yearCostMinor, 5000);
  return capMinor === null ? half : Math.min(capMinor, half);
}

/** What the year-end report adds back: each expense counted half, and the cap left more to count. */
export function mobileAdjustment(yearCostMinor: number, recognizedMinor: number, capMinor: number | null): number {
  return Math.max(0, yearCostMinor - mobileNondeductible(yearCostMinor, capMinor) - recognizedMinor);
}

export function recognize(input: RecognitionInput): Recognition {
  const { rule, profile, caps } = input;
  const warnings: Warning[] = [];
  const isPatur = input.entityType === 'osek_patur';

  const incomeTaxBp = input.manualIncomeTaxBp ?? incomeTaxShareBp(rule, profile, input.vehicleShareBp);
  let vatBp = input.manualVatBp ?? vatShareBp(rule, profile);
  if (isPatur) vatBp = 0;
  else if (input.foreignSupplier && vatBp > 0 && (input.manualVatBp === null || input.manualVatBp === undefined)) {
    vatBp = 0;
    if (input.vatMinor !== 0) warnings.push({ code: 'foreign_supplier_vat' });
  }

  const vatDeductibleMinor = vatShareOf(input.vatMinor, vatBp);
  const vatNondeductibleMinor = input.vatMinor - vatDeductibleMinor;
  // An osek patur deducts no VAT, so the base is the gross amount.
  const baseMinor = input.grossMinor - vatDeductibleMinor;
  let recognizedItMinor = percentOf(baseMinor, incomeTaxBp);

  const cap = (key: string): number | null => {
    const found = caps[key];
    if (!found || found.ilsMinor === null) {
      if (!warnings.some((w) => w.code === 'cap_missing')) warnings.push({ code: 'cap_missing' });
      return null;
    }
    if (!found.verified && !warnings.some((w) => w.code === 'cap_unverified')) warnings.push({ code: 'cap_unverified' });
    return found.ilsMinor;
  };

  let hintKey: string = rule.incomeTaxRule;
  if (rule.incomeTaxRule === 'profile_vehicle' && profile.vehicleKind === 'none') warnings.push({ code: 'vehicle_not_set' });
  if (rule.incomeTaxRule === 'profile_home' && profile.homeOfficeBp === 0) warnings.push({ code: 'home_share_not_set' });

  if (rule.incomeTaxRule === 'mobile_phone') {
    const limit = cap('mobile_nondeductible_max');
    const year = (input.priorMobileMinor ?? 0) + baseMinor;
    if (limit !== null && percentOf(year, 5000) > limit) warnings.push({ code: 'mobile_cap_binds' });
  }

  if (rule.incomeTaxRule === 'gift') {
    const recipient = input.giftRecipient?.trim();
    const limit = cap(input.giftAbroad ? 'gift_per_recipient_abroad' : 'gift_per_recipient_il');
    if (!recipient) {
      recognizedItMinor = 0;
      warnings.push({ code: 'gift_recipient_missing' });
    } else {
      const room = Math.max(0, (limit ?? 0) - (input.priorGiftMinor ?? 0));
      if (recognizedItMinor > room) {
        recognizedItMinor = room;
        warnings.push({ code: 'gift_cap_reached', values: { recipient, roomMinor: room } });
      }
    }
  }

  if (rule.incomeTaxRule === 'travel_lodging') {
    const nights = input.tripNights ?? 0;
    const limits = { first7: cap('abroad_lodging_first7'), floor: cap('abroad_lodging_from8_floor'), ceiling: cap('abroad_lodging_from8_ceiling'), over90: cap('abroad_lodging_over90') };
    if (nights <= 0) {
      recognizedItMinor = 0;
      warnings.push({ code: 'nights_missing' });
    } else if (limits.first7 === null || limits.floor === null || limits.ceiling === null || limits.over90 === null) {
      recognizedItMinor = 0;
    } else {
      const allowed = lodgingRecognized(baseMinor, nights, { first7: limits.first7, floor: limits.floor, ceiling: limits.ceiling, over90: limits.over90 });
      if (recognizedItMinor > allowed) {
        recognizedItMinor = allowed;
        warnings.push({ code: 'travel_cap_reached' });
      }
    }
  }

  // Per diem uses the cap for a trip whose lodging was claimed, the lower of the two.
  const perDay = rule.incomeTaxRule === 'travel_per_diem' ? 'abroad_per_diem_with_lodging' : rule.incomeTaxRule === 'travel_car_rental' ? 'abroad_car_rental_day' : null;
  if (perDay) {
    const days = input.tripDays ?? 0;
    const limit = cap(perDay);
    if (days <= 0) {
      recognizedItMinor = 0;
      warnings.push({ code: 'days_missing' });
    } else if (recognizedItMinor > (limit ?? 0) * days) {
      recognizedItMinor = (limit ?? 0) * days;
      if (limit !== null) warnings.push({ code: 'travel_cap_reached' });
    }
  }

  // The income-tax side of a fixed asset is its depreciation, year by year, from fixed_assets.
  if (rule.fixedAsset) {
    recognizedItMinor = 0;
    hintKey = 'fixed_asset';
  }

  return { incomeTaxBp, vatBp, baseMinor, vatDeductibleMinor, vatNondeductibleMinor, recognizedItMinor, warnings, hintKey };
}

// ---------------------------------------------------------------------------
// Depreciation
// ---------------------------------------------------------------------------

export interface DepreciableAsset {
  costMinor: number;
  depreciationBp: number;
  incomeTaxBp: number;
  /** YYYY-MM-DD. The month of this date counts as a month in service. */
  inServiceDate: string;
}

const monthIndex = (date: string): number => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

/** The share of the cost that may count in all: the cost itself, at the asset's income-tax share. */
export function depreciableTotal(asset: DepreciableAsset): number {
  return percentOf(asset.costMinor, asset.incomeTaxBp);
}

/**
 * Recognized depreciation from the start of service to the end of the month of `date`. It counts
 * whole months and stops at the cost, so the last year takes the remainder.
 */
export function depreciationThrough(asset: DepreciableAsset, date: string): number {
  const months = monthIndex(date) - monthIndex(asset.inServiceDate) + 1;
  if (months <= 0) return 0;
  const amount = divRound(BigInt(asset.costMinor) * BigInt(asset.depreciationBp) * BigInt(asset.incomeTaxBp) * BigInt(months), 10_000n * 10_000n * 12n);
  return Math.min(Number(amount), depreciableTotal(asset));
}

/** Recognized depreciation of the months from `from`'s month to `to`'s month. */
export function depreciationBetween(asset: DepreciableAsset, from: string, to: string): number {
  const before = monthIndex(from) - 1;
  const dayBefore = `${String(Math.floor(before / 12)).padStart(4, '0')}-${String((before % 12) + 1).padStart(2, '0')}-01`;
  return Math.max(0, depreciationThrough(asset, to) - depreciationThrough(asset, dayBefore));
}
