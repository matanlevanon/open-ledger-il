import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_EXTRACTION } from '../../../src/modules/expenses/extractor';
import { FakeExtractor } from '../../../src/modules/expenses/fakes';
import type { ExpenseRow } from '../../../src/modules/expenses/types';
import { DEMO_SALARY } from '../../../src/modules/salary/extractor';
import { buildApp, bytesFrom, call, uploadForm } from './helpers';

/** R73 task 6: "today" is the date in Israel. 00:30 on 1 January there is still 31 December in UTC. */
beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-31T22:30:00Z'), toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

describe('dates in Israel time', () => {
  it('expense date at 00:30 Israel time on 1 January is the new year', async () => {
    const reading = { supplierName: 'Shop', supplierId: null, documentNumber: null, date: null, currency: 'ILS', amount: '10.00', vatAmount: null, documentType: null };
    const app = buildApp({ extractor: new FakeExtractor({ 'a.pdf': reading as never }) });
    const res = await call(app, '/upload', { method: 'POST', body: uploadForm(bytesFrom('a'), 'a.pdf', 'application/pdf') });
    expect(((await res.json()) as { expense: ExpenseRow }).expense.document_date).toBe('2027-01-01');
    expect(DEMO_EXTRACTION().date).toBe('2027-01-01');
  });

  it('payslip month at 00:30 Israel time on 1 January is the new year', () => {
    expect(DEMO_SALARY('slip').month).toBe('2027-01');
    expect(DEMO_SALARY('form106').year).toBe(2026);
  });
});
