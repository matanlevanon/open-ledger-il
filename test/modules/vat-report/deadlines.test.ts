import { describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { deadlineOf, legalDeadline, vatDeadline } from '../../../src/modules/vat-report/deadlines';
import { lastEnded, periodAfter, periodBefore, periodFromKey, periodOn } from '../../../src/modules/vat-report/periods';
import { db } from '../../helpers';

/** R74 section 2b: the deadline calendar. */
describe('R74: the deadline calendar', () => {
  it('deadline from the published table', async () => {
    expect(await deadlineOf(db(), '202611', 'vat_periodic')).toEqual({ date: '2026-12-15', estimated: false, sourceUrl: 'https://www.gov.il/he/pages/pa151025-2' });
    expect((await deadlineOf(db(), '202611', 'withholding')).date).toBe('2026-12-16');
    expect((await deadlineOf(db(), '202612', 'vat_detailed')).date).toBe('2027-01-26');
    expect((await deadlineOf(db(), '202608', 'income_tax_advance')).date).toBe('2026-09-24');
  });

  it('estimated deadline moves weekend to monday', async () => {
    // 15 Jan 2028 is a Saturday, 15 Oct 2027 a Friday, 15 Aug 2027 a Sunday, 15 Feb 2028 a Tuesday.
    expect(legalDeadline('202712', 15)).toBe('2028-01-17');
    expect(legalDeadline('202709', 15)).toBe('2027-10-18');
    expect(legalDeadline('202707', 15)).toBe('2027-08-16');
    expect(legalDeadline('202801', 15)).toBe('2028-02-15');
    expect(await deadlineOf(db(), '202712', 'vat_periodic')).toEqual({ date: '2028-01-17', estimated: true, sourceUrl: null });
  });

  it('bimonthly uses the even month row', async () => {
    expect(periodOn('2026-03-10', 'bimonthly')).toEqual({ key: '202604', from: '2026-03-01', to: '2026-04-30' });
    expect((await vatDeadline(db(), 1, periodOn('2026-03-10', 'bimonthly').key)).date).toBe('2026-05-18');
  });

  it('detailed track uses the 23rd column', async () => {
    await run(db(), 'UPDATE businesses SET vat_detailed_track = 1 WHERE id = 1');
    expect((await vatDeadline(db(), 1, '202611')).date).toBe('2026-12-23');
    expect((await vatDeadline(db(), 1, '202801')).date).toBe('2028-02-23');
    await run(db(), 'UPDATE businesses SET vat_detailed_track = 0 WHERE id = 1');
  });

  it('periods walk across the year', () => {
    const p = periodOn('2027-01-05', 'bimonthly');
    expect(p.key).toBe('202702');
    expect(periodBefore(p, 'bimonthly')).toEqual({ key: '202612', from: '2026-11-01', to: '2026-12-31' });
    expect(periodAfter(periodBefore(p, 'bimonthly'), 'bimonthly').key).toBe('202702');
    expect(lastEnded('2027-01-31', 'monthly').key).toBe('202612');
    expect(periodFromKey('202603', 'bimonthly')?.key).toBe('202604');
    expect(periodFromKey('202613', 'monthly')).toBeNull();
  });
});
