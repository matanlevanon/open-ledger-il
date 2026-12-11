import { describe, expect, it } from 'vitest';
import { showsCeiling } from '../../../src/modules/legal-mode/business-type';
import { periodOn } from '../../../src/modules/vat-report/periods';

describe('periodOn (R24 dashboard VAT card)', () => {
  it('bi-monthly periods start in odd months and carry the even month', () => {
    expect(periodOn('2026-10-12', 'bimonthly')).toEqual({ key: '202610', from: '2026-09-01', to: '2026-10-31' });
    expect(periodOn('2026-09-01', 'bimonthly')).toEqual({ key: '202610', from: '2026-09-01', to: '2026-10-31' });
    expect(periodOn('2028-02-10', 'bimonthly')).toEqual({ key: '202802', from: '2028-01-01', to: '2028-02-29' });
  });

  it('November to December is one period', () => {
    expect(periodOn('2026-12-31', 'bimonthly')).toEqual({ key: '202612', from: '2026-11-01', to: '2026-12-31' });
    expect(periodOn('2026-12-05', 'monthly')).toEqual({ key: '202612', from: '2026-12-01', to: '2026-12-31' });
  });

  it('monthly periods are one calendar month', () => {
    expect(periodOn('2026-04-30', 'monthly')).toEqual({ key: '202604', from: '2026-04-01', to: '2026-04-30' });
  });
});

describe('showsCeiling (R24 dashboard ceiling card)', () => {
  it('פטור always, a company never', () => {
    expect(showsCeiling('osek_patur', null, '2026-10-12')).toBe(true);
    expect(showsCeiling('company', { effective_from: '2026-10-12', note: 'already registered' }, '2026-10-12')).toBe(false);
  });

  it('מורשה only in the calendar year it switched from פטור', () => {
    const switched = { effective_from: '2026-06-01', note: null };
    expect(showsCeiling('osek_murshe', switched, '2026-12-31')).toBe(true);
    expect(showsCeiling('osek_murshe', switched, '2027-01-01')).toBe(false);
    expect(showsCeiling('osek_murshe', { effective_from: '2026-06-01', note: 'already registered' }, '2026-07-01')).toBe(false);
  });
});
