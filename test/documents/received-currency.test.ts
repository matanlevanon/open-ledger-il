import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../../src/env';
import { buildUnifiedFile } from '../../src/modules/exports/unified-file/build';
import { receivedRate } from '../../src/modules/documents/received';
import { all } from '../../src/core/db';
import { db } from '../helpers';
import { api, clock, issue, line, makeClient, ok, pay } from './helpers';

/** R81 task 1: a payment received in another currency than its document. */

beforeEach(() => {
  clock.today = '2026-10-06';
});

const eurRequest = async (totalMinor = 50000) => issue('PR', { clientId: await makeClient({ currency: 'EUR' }), lines: [line(totalMinor)], overrideRate: '3.5568' });
const record = (id: number, payment: Record<string, unknown>, extra: Record<string, unknown> = {}) => api('POST', `/documents/${id}/record-payment`, { payments: [payment], ...extra });

describe('R81 payment currency', () => {
  it('ILS payment on a EUR document records ₪1,746.60 against €500 at 3.4932', async () => {
    const pr = await eurRequest();
    const r = await record(pr.document.id, pay(50000, '2026-10-05', 'bank_transfer', { paidCurrency: 'ILS', paidAmountMinor: 174660 }));
    expect(r.status).toBe(201);
    expect(r.body.document).toMatchObject({ status: 'final', currency: 'EUR', total_minor: 50000, total_ils_minor: 174660, fx_rate: '3.493200', fx_source: 'agreed' });
    expect(r.body.payments[0]).toMatchObject({ amount_minor: 50000, amount_ils_minor: 174660, fx_rate: '3.493200', fx_rate_date: '2026-10-05' });
    const source = await ok('GET', `/documents/${pr.document.id}`);
    expect(source.document).toMatchObject({ state: 'paid', remaining_minor: 0 });
  });

  it('the shekels stay exactly as received when the rate is rounded, through a draft edit and finalize', async () => {
    const pr = await eurRequest(3000000);
    const res = await record(pr.document.id, pay(3000000, '2026-10-05', 'bank_transfer', { paidCurrency: 'ILS', paidAmountMinor: 10000001 }), { finalize: false });
    const id = res.body.document.id;
    expect(res.body.document).toMatchObject({ status: 'draft', total_ils_minor: 10000001, fx_rate: '3.333300' });
    // The editor sends the same payment back with the same rate.
    await ok('PATCH', `/documents/${id}`, { notes: 'Paid in shekels', payments: [pay(3000000, '2026-10-05')], overrideRate: '3.3333' });
    const final = await ok('POST', `/documents/${id}/finalize`, {});
    expect(final.document).toMatchObject({ status: 'final', total_ils_minor: 10000001 });
  });

  it('a new rate on the draft converts again', async () => {
    const pr = await eurRequest();
    const res = await record(pr.document.id, pay(50000, '2026-10-05', 'bank_transfer', { paidCurrency: 'ILS', paidAmountMinor: 174660 }), { finalize: false });
    const edited = await ok('PATCH', `/documents/${res.body.document.id}`, { overrideRate: '4' });
    expect(edited.document).toMatchObject({ total_ils_minor: 200000, fx_rate: '4.000000' });
  });

  it('a partial ILS payment leaves the rest open in EUR', async () => {
    const pr = await eurRequest();
    expect((await record(pr.document.id, pay(20000, '2026-10-05', 'bank_transfer', { paidCurrency: 'ILS', paidAmountMinor: 70000 }))).status).toBe(201);
    const source = await ok('GET', `/documents/${pr.document.id}`);
    expect(source.document).toMatchObject({ state: 'partial', remaining_minor: 30000 });
  });

  it('ILS payment above the open balance is refused', async () => {
    const pr = await eurRequest();
    const res = await record(pr.document.id, pay(50001, '2026-10-05', 'bank_transfer', { paidCurrency: 'ILS', paidAmountMinor: 174660 }));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'payment_exceeds_balance', message: 'This pays more than the open €500.00.' });
    // Nothing is left behind.
    expect(await all(db(), 'SELECT document_id FROM document_meta WHERE source_id = ?', pr.document.id)).toEqual([]);
  });

  it('document-currency payment unchanged', async () => {
    const pr = await eurRequest();
    const r = await record(pr.document.id, pay(50000, '2026-10-05'));
    expect(r.body.payments[0]).toMatchObject({ fx_rate: '3.556800', fx_source: 'carried', amount_ils_minor: 177840 });
  });

  it('the server checks the amounts, the rate and the currency', async () => {
    const pr = await eurRequest();
    const bad = async (extra: Record<string, unknown>, amount = 50000, body: Record<string, unknown> = {}) =>
      (await record(pr.document.id, pay(amount, '2026-10-05', 'bank_transfer', extra), body)).status;
    expect(await bad({ paidCurrency: 'ILS' })).toBe(400);
    expect(await bad({ paidAmountMinor: 100 })).toBe(400);
    expect(await bad({ paidCurrency: 'ILS', paidAmountMinor: 0 })).toBe(400);
    expect(await bad({ paidCurrency: 'ILS', paidAmountMinor: -5 })).toBe(400);
    expect(await bad({ paidCurrency: 'ILS', paidAmountMinor: 174660 }, 0)).toBe(400);
    expect(await bad({ paidCurrency: 'CAD', paidAmountMinor: 174660 })).toBe(400);
    expect(await bad({ paidCurrency: 'GBP', paidAmountMinor: 174660 })).toBe(400); // no GBP payment method
    expect(await bad({ paidCurrency: 'ILS', paidAmountMinor: 1 })).toBe(400); // rate below 0.0001
    expect(await bad({ paidCurrency: 'ILS', paidAmountMinor: 100_000_001 }, 1)).toBe(400); // rate above 10000
    expect(await bad({ paidCurrency: 'ILS', paidAmountMinor: 174660 }, 50000, { overrideRate: '3.6' })).toBe(400);
    expect(receivedRate(1, 10000)).toBe('0.000100');
    expect(receivedRate(1000000, 100)).toBe('10000.000000');
  });

  it('a currency one of the payment methods takes is allowed, at the BOI rate of the payment day', async () => {
    await ok('POST', '/payment-methods', { displayName: 'US account', type: 'other', currency: 'USD' });
    const pr = await eurRequest();
    const r = await record(pr.document.id, pay(50000, '2026-10-05', 'bank_transfer', { paidCurrency: 'USD', paidAmountMinor: 55000 }));
    expect(r.status).toBe(201);
    // $550.00 at 3.725 is ₪2,048.75, over €500.00.
    expect(r.body.payments[0]).toMatchObject({ amount_ils_minor: 204875, fx_rate: '4.097500' });
    expect(r.body.events.find((e: any) => e.kind === 'created').details.received).toEqual([{ amountMinor: 55000, currency: 'USD' }]);

    const ils = await issue('PR', { clientId: await makeClient(), lines: [line(180000)] });
    const paid = await record(ils.document.id, pay(180000, '2026-10-05', 'bank_transfer', { paidCurrency: 'USD', paidAmountMinor: 50000 }));
    expect(paid.body.payments[0]).toMatchObject({ amount_minor: 180000, amount_ils_minor: 180000, fx_rate: null });
  });

  it('Unified File output for the receipt carries the ILS amount received', async () => {
    const pr = await eurRequest();
    const r = await record(pr.document.id, pay(50000, '2026-10-06', 'bank_transfer', { paidCurrency: 'ILS', paidAmountMinor: 174661 }));
    const file = await buildUnifiedFile(env as unknown as Env, '2026-10-06', '2026-10-06', { now: new Date('2026-10-06T10:00:00Z') });
    const rows = file.bkmvdata.split('\r\n');
    const number = String(r.body.document.number);
    const mine = (code: string) => rows.filter((l) => l.startsWith(code) && l.slice(22, 25) === '400' && l.slice(25, 45).trim().replace(/^0+/, '').endsWith(number));
    expect(mine('C100').some((l) => l.slice(347, 362) === '+00000000174661')).toBe(true);
    expect(mine('D120').some((l) => l.slice(103, 118) === '+00000000174661')).toBe(true);
  });
});
