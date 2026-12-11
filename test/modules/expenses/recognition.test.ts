import { describe, expect, it } from 'vitest';
import {
  type CategoryRule,
  DEFAULT_PROFILE,
  DEFAULT_RULE,
  type RecognitionInput,
  depreciationBetween,
  depreciationThrough,
  incomeTaxShareBp,
  legacyRecognition,
  lodgingRecognized,
  mobileAdjustment,
  mobileNondeductible,
  recognize,
} from '../../../src/modules/expenses/recognition';

/** R70: one test per rule of docs/expense-recognition.md. Amounts are agorot. */
const rule = (r: Partial<CategoryRule>): CategoryRule => ({ ...DEFAULT_RULE, ...r });
const input = (i: Partial<RecognitionInput>): RecognitionInput => ({
  grossMinor: 118_00,
  vatMinor: 18_00,
  entityType: 'osek_murshe',
  rule: DEFAULT_RULE,
  profile: DEFAULT_PROFILE,
  vehicleShareBp: 0,
  caps: {},
  ...i,
});
const codes = (r: ReturnType<typeof recognize>) => r.warnings.map((w) => w.code);

describe('R70: VAT', () => {
  it('a full category deducts all the VAT and recognizes the net', () => {
    expect(recognize(input({}))).toMatchObject({ vatDeductibleMinor: 18_00, vatNondeductibleMinor: 0, recognizedItMinor: 100_00, incomeTaxBp: 10000, vatBp: 10000 });
  });

  it('osek patur adds VAT to the expense', () => {
    expect(recognize(input({ entityType: 'osek_patur' }))).toMatchObject({ vatBp: 0, vatDeductibleMinor: 0, recognizedItMinor: 118_00 });
    expect(recognize(input({ entityType: 'osek_patur', manualVatBp: 10000 })).vatDeductibleMinor).toBe(0);
  });

  it('vat reg 18 two thirds when main use is business', () => {
    const r = recognize(input({ rule: rule({ vatRule: 'profile_phone' }), profile: { ...DEFAULT_PROFILE, phoneMainUseBusiness: true } }));
    expect(r).toMatchObject({ vatBp: 6667, vatDeductibleMinor: 12_00, vatNondeductibleMinor: 6_00, recognizedItMinor: 106_00 });
  });

  it('vat reg 18 one quarter when main use is not business', () => {
    expect(recognize(input({ rule: rule({ vatRule: 'profile_phone' }) }))).toMatchObject({ vatBp: 2500, vatDeductibleMinor: 4_50 });
    expect(recognize(input({ rule: rule({ vatRule: 'two_thirds' }) })).vatBp).toBe(6667);
    expect(recognize(input({ rule: rule({ vatRule: 'quarter' }) })).vatBp).toBe(2500);
  });

  it('a home office share sets both rates', () => {
    const home = rule({ incomeTaxRule: 'profile_home', incomeTaxBp: null, vatRule: 'profile_home' });
    expect(recognize(input({ rule: home, profile: { ...DEFAULT_PROFILE, homeOfficeBp: 2000 } }))).toMatchObject({ incomeTaxBp: 2000, vatBp: 2000, vatDeductibleMinor: 3_60, recognizedItMinor: 22_88 });
    expect(codes(recognize(input({ rule: home })))).toContain('home_share_not_set');
  });

  it('a foreign supplier charges no Israeli VAT', () => {
    const r = recognize(input({ foreignSupplier: true }));
    expect(r.vatDeductibleMinor).toBe(0);
    expect(codes(r)).toContain('foreign_supplier_vat');
  });

  it('refreshments, the Kol Zchut example: 400 plus 72 VAT', () => {
    const refreshments = rule({ incomeTaxBp: 8000, vatRule: 'none' });
    const amounts = { grossMinor: 472_00, vatMinor: 72_00, rule: refreshments };
    expect(recognize(input({ ...amounts, entityType: 'osek_patur' })).recognizedItMinor).toBe(377_60);
    expect(recognize(input(amounts))).toMatchObject({ recognizedItMinor: 377_60, vatDeductibleMinor: 0 });
  });

  it('a credit (a negative amount) rounds the same way', () => {
    expect(recognize(input({ grossMinor: -118_00, vatMinor: -18_00 }))).toMatchObject({ vatDeductibleMinor: -18_00, recognizedItMinor: -100_00 });
  });
});

describe('R71: two thirds is exact', () => {
  const deducted = (vatMinor: number, r: Partial<CategoryRule>, profile = DEFAULT_PROFILE) => recognize(input({ grossMinor: vatMinor * 7, vatMinor, rule: rule(r), profile })).vatDeductibleMinor;

  it('vat reg 18 two thirds of 180 is 120.00', () => {
    expect(deducted(180_00, { vatRule: 'two_thirds' })).toBe(120_00);
    expect(deducted(100_00, { vatRule: 'two_thirds' })).toBe(66_67);
    expect(deducted(3, { vatRule: 'two_thirds' })).toBe(2);
    expect(deducted(-180_00, { vatRule: 'two_thirds' })).toBe(-120_00);
  });

  it('the car and the phone resolve to the same exact share', () => {
    expect(deducted(180_00, { vatRule: 'profile_phone' }, { ...DEFAULT_PROFILE, phoneMainUseBusiness: true })).toBe(120_00);
    expect(deducted(180_00, { vatRule: 'profile_car' }, { ...DEFAULT_PROFILE, vehicleKind: 'private_car', carMainUseBusiness: true })).toBe(120_00);
  });

  it('a stored 66.67% reads as two thirds', () => {
    expect(recognize(input({ grossMinor: 1180_00, vatMinor: 180_00, manualVatBp: 6667 })).vatDeductibleMinor).toBe(120_00);
  });
});

describe('R70: vehicles', () => {
  const car = rule({ incomeTaxRule: 'profile_vehicle', incomeTaxBp: null, vatRule: 'profile_car' });
  const profile = { ...DEFAULT_PROFILE, vehicleKind: 'private_car' as const, carMainUseBusiness: true };

  it('vehicle reg 2 private car 45 percent', () => {
    expect(incomeTaxShareBp(car, profile, 4500)).toBe(4500);
    // 118 less 12.00 VAT is 106.00, of which 45%.
    expect(recognize(input({ rule: car, profile, vehicleShareBp: 4500 }))).toMatchObject({ vatDeductibleMinor: 12_00, recognizedItMinor: 47_70 });
  });

  it('private car purchase has no input VAT', () => {
    const purchase = { ...car, fixedAsset: true, depreciationBp: 1500 };
    expect(recognize(input({ rule: purchase, profile, vehicleShareBp: 4500 }))).toMatchObject({ vatBp: 0, vatDeductibleMinor: 0, recognizedItMinor: 0, baseMinor: 118_00 });
    expect(recognize(input({ rule: purchase, profile: { ...profile, vehicleKind: 'motorcycle' }, vehicleShareBp: 2500 })).vatBp).toBe(6667);
  });

  for (const vehicleKind of ['taxi_or_bus', 'driving_school', 'driving_school_second_auto', 'patrol_desert'] as const) {
    it(`vat reg 14(b) ${vehicleKind}: the VAT on the purchase and the running costs is deducted in full`, () => {
      for (const carMainUseBusiness of [true, false]) {
        const only = { ...DEFAULT_PROFILE, vehicleKind, carMainUseBusiness };
        for (const r of [car, { ...car, fixedAsset: true, depreciationBp: 1500 }]) {
          expect(recognize(input({ rule: r, profile: only, vehicleShareBp: 8000 }))).toMatchObject({ vatBp: 10_000, vatDeductibleMinor: 18_00, baseMinor: 100_00 });
        }
      }
    });
  }

  it('vat reg 18 private car and motorcycle running costs: two thirds or a quarter by main use', () => {
    for (const vehicleKind of ['private_car', 'motorcycle'] as const) {
      expect(recognize(input({ rule: car, profile: { ...DEFAULT_PROFILE, vehicleKind, carMainUseBusiness: true } })).vatDeductibleMinor).toBe(12_00);
      expect(recognize(input({ rule: car, profile: { ...DEFAULT_PROFILE, vehicleKind } })).vatDeductibleMinor).toBe(4_50);
    }
  });

  it('vat reg 14(a) private car purchase: none, whatever the main use', () => {
    const purchase = { ...car, fixedAsset: true, depreciationBp: 1500 };
    for (const carMainUseBusiness of [true, false]) {
      expect(recognize(input({ rule: purchase, profile: { ...profile, carMainUseBusiness } })).vatDeductibleMinor).toBe(0);
    }
  });

  it('vat reg 18 motorcycle purchase: two thirds or a quarter by main use', () => {
    const purchase = { ...car, fixedAsset: true, depreciationBp: 1500 };
    expect(recognize(input({ rule: purchase, profile: { ...DEFAULT_PROFILE, vehicleKind: 'motorcycle', carMainUseBusiness: true } })).vatDeductibleMinor).toBe(12_00);
    expect(recognize(input({ rule: purchase, profile: { ...DEFAULT_PROFILE, vehicleKind: 'motorcycle' } })).vatDeductibleMinor).toBe(4_50);
  });

  it('no vehicle in the profile recognizes nothing and says so', () => {
    const r = recognize(input({ rule: car }));
    expect(r).toMatchObject({ recognizedItMinor: 0, vatDeductibleMinor: 0 });
    expect(codes(r)).toContain('vehicle_not_set');
  });
});

describe('R70: yearly caps', () => {
  const gift = rule({ incomeTaxRule: 'gift', vatRule: 'none' });
  const giftCaps = { gift_per_recipient_il: { ilsMinor: 240_00, verified: false } };

  it('gift cap per recipient per year', () => {
    const base = { grossMinor: 200_00, vatMinor: 0, rule: gift, caps: giftCaps, giftRecipient: 'Example Client' };
    expect(recognize(input(base)).recognizedItMinor).toBe(200_00);
    const second = recognize(input({ ...base, priorGiftMinor: 200_00 }));
    expect(second.recognizedItMinor).toBe(40_00);
    expect(second.warnings).toContainEqual({ code: 'gift_cap_reached', values: { recipient: 'Example Client', roomMinor: 40_00 } });
    expect(codes(second)).toContain('cap_unverified');
  });

  it('gift abroad cap per recipient per year', () => {
    const caps = { ...giftCaps, gift_per_recipient_abroad: { ilsMinor: 52_50, verified: true } };
    const base = { grossMinor: 40_00, vatMinor: 0, rule: gift, caps, giftRecipient: 'Example Client', giftAbroad: true };
    expect(recognize(input(base)).recognizedItMinor).toBe(40_00);
    expect(recognize(input({ ...base, priorGiftMinor: 40_00 })).recognizedItMinor).toBe(12_50);
    expect(recognize(input({ ...base, priorGiftMinor: 40_00, giftAbroad: false })).recognizedItMinor).toBe(40_00);
  });

  it('a gift with no recipient is not recognized', () => {
    const r = recognize(input({ grossMinor: 200_00, vatMinor: 0, rule: gift, caps: giftCaps }));
    expect(r.recognizedItMinor).toBe(0);
    expect(codes(r)).toContain('gift_recipient_missing');
  });

  it('mobile phone: half per expense, and the year-end adjustment when the cap binds', () => {
    expect(mobileNondeductible(2000_00, 1380_00)).toBe(1000_00);
    expect(mobileNondeductible(4000_00, 1380_00)).toBe(1380_00);
    // 4,000 a year: each expense counted half (2,000). 4,000 less 1,380 is 2,620, so 620 comes back.
    expect(mobileAdjustment(4000_00, 2000_00, 1380_00)).toBe(620_00);
    expect(mobileAdjustment(2000_00, 1000_00, 1380_00)).toBe(0);
  });

  it('mobile phone warns when the year crosses the point where the cap binds', () => {
    const mobile = rule({ incomeTaxRule: 'mobile_phone', incomeTaxBp: 5000 });
    const caps = { mobile_nondeductible_max: { ilsMinor: 1380_00, verified: true } };
    const base = { grossMinor: 100_00, vatMinor: 0, rule: mobile, caps };
    expect(recognize(input({ ...base, priorMobileMinor: 2660_00 }))).toMatchObject({ recognizedItMinor: 50_00, warnings: [] });
    expect(codes(recognize(input({ ...base, priorMobileMinor: 2661_00 })))).toContain('mobile_cap_binds');
  });
});

describe('R70: travel abroad', () => {
  const caps = { first7: 365_00, floor: 160_00, ceiling: 274_00, over90: 160_00 };

  it('lodging nights 1 to 7 up to the first cap', () => {
    expect(lodgingRecognized(2100_00, 7, caps)).toBe(2100_00);
    expect(lodgingRecognized(4000_00, 7, caps)).toBe(2555_00);
    expect(lodgingRecognized(100_00, 0, caps)).toBe(0);
  });

  it('lodging nights 8 to 90 at 75 percent within floor and ceiling', () => {
    // 10 nights at 300: 7 × 300, then 3 × 225.
    expect(lodgingRecognized(3000_00, 10, caps)).toBe(2775_00);
    // At 200: 75% is 150, under the floor, so 160.
    expect(lodgingRecognized(2000_00, 10, caps)).toBe(1880_00);
    // At 150: the floor is above the cost, so the cost.
    expect(lodgingRecognized(1500_00, 10, caps)).toBe(1500_00);
    // At 400: 365 for 7 nights, then the 274 ceiling for 3.
    expect(lodgingRecognized(4000_00, 10, caps)).toBe(3377_00);
  });

  it('lodging over 90 nights at the long-stay cap for every night', () => {
    expect(lodgingRecognized(30000_00, 100, caps)).toBe(16000_00);
    expect(lodgingRecognized(10000_00, 100, caps)).toBe(10000_00);
  });

  it('per diem and car rental: the cap times the days, and nothing without days', () => {
    const perDiem = rule({ incomeTaxRule: 'travel_per_diem', vatRule: 'none' });
    const c = { abroad_per_diem_with_lodging: { ilsMinor: 370_00, verified: true } };
    const base = { grossMinor: 2000_00, vatMinor: 0, rule: perDiem, caps: c };
    expect(recognize(input({ ...base, tripDays: 5 }))).toMatchObject({ recognizedItMinor: 1850_00, warnings: [{ code: 'travel_cap_reached' }] });
    expect(recognize(input({ ...base, tripDays: 10 }))).toMatchObject({ recognizedItMinor: 2000_00, warnings: [] });
    expect(recognize(input(base))).toMatchObject({ recognizedItMinor: 0, warnings: [{ code: 'days_missing' }] });
  });

  it('a cap with no exchange rate recognizes nothing and says so', () => {
    const car = rule({ incomeTaxRule: 'travel_car_rental', vatRule: 'none' });
    const r = recognize(input({ rule: car, tripDays: 3, caps: { abroad_car_rental_day: { ilsMinor: null, verified: true } } }));
    expect(r.recognizedItMinor).toBe(0);
    expect(codes(r)).toContain('cap_missing');
  });
});

describe('R70: fixed assets', () => {
  const computer = { costMinor: 6000_00, depreciationBp: 3300, incomeTaxBp: 10000, inServiceDate: '2026-07-15' };

  it('a fixed asset is not in the month, its VAT is', () => {
    expect(recognize(input({ rule: rule({ fixedAsset: true, depreciationBp: 3300 }) }))).toMatchObject({ vatDeductibleMinor: 18_00, recognizedItMinor: 0, hintKey: 'fixed_asset' });
  });

  it('computer depreciation 33 percent pro-rated first year', () => {
    // July to December, 6 of 12 months of 1,980.
    expect(depreciationBetween(computer, '2026-01-01', '2026-12-31')).toBe(990_00);
    expect(depreciationBetween(computer, '2027-01-01', '2027-12-31')).toBe(1980_00);
  });

  it('the last year takes the remainder and the total never exceeds the cost', () => {
    const years = [2026, 2027, 2028, 2029, 2030].map((y) => depreciationBetween(computer, `${y}-01-01`, `${y}-12-31`));
    expect(years).toEqual([990_00, 1980_00, 1980_00, 1050_00, 0]);
    expect(depreciationThrough(computer, '2060-01-01')).toBe(6000_00);
  });

  it('a car depreciates at its income-tax share', () => {
    const car = { costMinor: 100_000_00, depreciationBp: 1500, incomeTaxBp: 4500, inServiceDate: '2026-01-01' };
    expect(depreciationBetween(car, '2026-01-01', '2026-12-31')).toBe(6750_00);
    expect(depreciationThrough(car, '2060-01-01')).toBe(45_000_00);
  });

  it('months sum to the year', () => {
    const odd = { ...computer, costMinor: 1234_57 };
    const months = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}-01`);
    expect(months.reduce((s, m) => s + depreciationBetween(odd, m, m), 0)).toBe(depreciationBetween(odd, '2027-01-01', '2027-12-31'));
  });
});

describe('R70: manual and legacy', () => {
  it('a typed rate wins over the category', () => {
    expect(recognize(input({ manualIncomeTaxBp: 5000, manualVatBp: 0 }))).toMatchObject({ incomeTaxBp: 5000, vatBp: 0, recognizedItMinor: 59_00 });
  });

  it('legacy expenses keep 100 percent', () => {
    expect(legacyRecognition(118_00, 18_00, true)).toEqual({ incomeTaxBp: 10000, vatBp: 10000, vatDeductibleMinor: 18_00, vatNondeductibleMinor: 0, recognizedItMinor: 118_00 });
    expect(legacyRecognition(118_00, 18_00, false)).toMatchObject({ vatBp: 0, vatDeductibleMinor: 0, vatNondeductibleMinor: 18_00, recognizedItMinor: 118_00 });
  });
});
