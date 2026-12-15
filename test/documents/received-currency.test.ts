import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../../src/env';
import { buildUnifiedFile } from '../../src/modules/exports/unified-file/build';
import { buildDashboard } from '../../src/modules/dashboard';
import { receivedRate, settledAmount } from '../../src/modules/documents/received';
import { renderDocument } from '../../src/modules/pdf/render';
import { loadRenderDocument } from '../../src/modules/pdf/store';
import { runReport } from '../../src/modules/reports/catalog';
import { all } from '../../src/core/db';
import { db } from '../helpers';
import { api, clock, issue, line, makeClient, ok, pay } from './helpers';

/** R81, R82: a payment received in another currency than its document. */

beforeEach(() => {
  clock.today = '2026-10-06';
});

const eurRequest = async (extra: Record<string, unknown> = {}, totalMinor = 50000) =>
  issue('PR', { clientId: await makeClient({ currency: 'EUR' }), lines: [line(totalMinor)], overrideRate: '3.5568', ...extra });
const record = (id: number, payment: Record<string, unknown>, extra: Record<string, unknown> = {}) => api('POST', `/documents/${id}/record-payment`, { payments: [payment], ...extra });

/** What arrived in shekels. No settled amount: the server works it out. */
const ils = (paidAmountMinor: number, extra: Record<string, unknown> = {}, paidOn = '2026-10-05') => ({ method: 'bank_transfer', paidOn, paidCurrency: 'ILS', paidAmountMinor, ...extra });

describe('R82 the rate decides what a payment settles', () => {
  it('₪1,746.60 on a €500 document at 3.5568 settles €491.06 and leaves €8.94 open', async () => {
    const pr = await eurRequest({ dueDate: '2026-10-20' });
    const id = pr.document.id;
    const r = await record(id, ils(174660, { rate: '3.5568', amountMinor: 49106 }));
    expect(r.status).toBe(201);
    expect(r.body.document).toMatchObject({ status: 'final', currency: 'EUR', total_minor: 49106, total_ils_minor: 174660, fx_rate: '3.556800', fx_source: 'agreed' });
    expect(r.body.payments[0]).toMatchObject({ amount_minor: 49106, amount_ils_minor: 174660, fx_rate: '3.556800', fx_rate_date: '2026-10-05' });

    const source = await ok('GET', `/documents/${id}`);
    expect(source.document).toMatchObject({ state: 'partial', remaining_minor: 894, paid_minor: 49106 });
    // Both timelines.
    expect(source.events.find((e: any) => e.kind === 'payment').details).toMatchObject({ amountMinor: 49106, openMinor: 894, currency: 'EUR' });
    expect(source.events.some((e: any) => e.kind === 'paid')).toBe(false);
    expect(r.body.events.find((e: any) => e.kind === 'finalized').details).toMatchObject({ openMinor: 894, currency: 'EUR' });
    // The client's balance, the Open documents report and the dashboard.
    expect((await ok('GET', `/clients/${pr.document.client_id}`)).balances).toEqual({ EUR: 894 });
    const report = await runReport(db(), 'open-documents', { from: '2026-01-01', to: '2026-12-31', today: '2026-12-01', businessId: 1, filters: { clientId: String(pr.document.client_id) } } as never);
    expect(report.rows).toHaveLength(1);
    expect(JSON.stringify(report.rows[0])).toContain('"minor":894');
    const before = (await buildDashboard(db(), '2026-12-01', 1)).overdueRequests.find((x) => x.currency === 'EUR')!.totalMinor;
    // The rest closes it, and the dashboard drops by exactly the €8.94 it showed.
    expect((await record(id, ils(3180))).status).toBe(201);
    const after = (await buildDashboard(db(), '2026-12-01', 1)).overdueRequests.find((x) => x.currency === 'EUR')?.totalMinor ?? 0;
    expect(before - after).toBe(894);
  });

  it('a second payment closes the remaining €8.94', async () => {
    const pr = await eurRequest();
    expect((await record(pr.document.id, ils(174660))).status).toBe(201);
    const second = await record(pr.document.id, ils(3180));
    expect(second.body.document).toMatchObject({ total_minor: 894, total_ils_minor: 3180, fx_rate: '3.556800' });
    const source = await ok('GET', `/documents/${pr.document.id}`);
    expect(source.document).toMatchObject({ state: 'paid', remaining_minor: 0 });
    expect(source.events.some((e: any) => e.kind === 'paid')).toBe(true);
  });

  it('half the shekels settle half the euros, never the whole bill', async () => {
    const pr = await eurRequest();
    const r = await record(pr.document.id, ils(88920));
    expect(r.body.document).toMatchObject({ total_minor: 25000, total_ils_minor: 88920 });
    expect((await ok('GET', `/documents/${pr.document.id}`)).document).toMatchObject({ state: 'partial', remaining_minor: 25000 });
  });

  it('the server ignores a settled amount sent by the client and refuses a mismatch', async () => {
    const pr = await eurRequest();
    for (const amountMinor of [50000, 49108, 49104, 1]) {
      const res = await record(pr.document.id, ils(174660, { rate: '3.5568', amountMinor }));
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'amount_mismatch', message: 'The amounts do not match. Reload and try again.' });
    }
    expect(await all(db(), 'SELECT document_id FROM document_meta WHERE source_id = ?', pr.document.id)).toEqual([]);
    // One cent off is taken, and the server's own figure is stored.
    const r = await record(pr.document.id, ils(174660, { rate: '3.5568', amountMinor: 49107 }));
    expect(r.body.document.total_minor).toBe(49106);
  });

  it('within one cent of the open balance counts as full payment', async () => {
    for (const [paid, settled] of [[177836, 50000], [177844, 50000], [177833, 49998]] as const) {
      const pr = await eurRequest();
      const r = await record(pr.document.id, ils(paid));
      expect(r.body.document).toMatchObject({ total_minor: settled, total_ils_minor: paid });
      expect((await ok('GET', `/documents/${pr.document.id}`)).document.remaining_minor).toBe(50000 - settled);
    }
    expect(settledAmount(174660, '3.5568', false, null)).toBe(49106);
    expect(() => settledAmount(1, '10000', false, 1)).toThrow(/settles nothing/);
  });

  it('settles above the open balance is refused on the server', async () => {
    const pr = await eurRequest();
    const res = await record(pr.document.id, ils(180000));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'payment_exceeds_balance', message: 'This pays more than the open €500.00. Check the amount or the rate.' });
    // Two payments in one request count together.
    const two = await api('POST', `/documents/${pr.document.id}/record-payment`, { payments: [ils(174660), ils(174660)] });
    expect(two.status).toBe(409);
    expect(await all(db(), 'SELECT document_id FROM document_meta WHERE source_id = ?', pr.document.id)).toEqual([]);
    const both = await api('POST', `/documents/${pr.document.id}/record-payment`, { payments: [ils(174660), ils(3180)] });
    expect(both.body.document).toMatchObject({ total_minor: 50000, total_ils_minor: 177840 });
  });

  it('a document that stores no rate takes the Bank of Israel rate of its date', async () => {
    const pr = await issue('PR', { clientId: await makeClient({ currency: 'EUR' }), lines: [line(50000)] });
    expect(pr.document.fx_rate).toBeNull();
    const r = await record(pr.document.id, ils(100000));
    const rate = r.body.document.fx_rate as string;
    expect(r.body.document).toMatchObject({ total_ils_minor: 100000, total_minor: settledAmount(100000, rate, false, null) });
  });

  it('the receipt PDF prints what stays open, and a later copy prints the same', async () => {
    const pr = await eurRequest();
    const first = await record(pr.document.id, ils(174660));
    const html = async (id: number, variant: 'client' | 'filed') => renderDocument(await loadRenderDocument(db(), id, variant, { ownerTaxId: null }), variant);
    for (const variant of ['client', 'filed'] as const) {
      const page = await html(first.body.document.id, variant);
      expect(page).toContain('Still open after this payment');
      expect(page).toContain('€8.94');
    }
    const second = await record(pr.document.id, ils(3180));
    expect(await html(first.body.document.id, 'client')).toContain('€8.94');
    expect(await html(second.body.document.id, 'client')).not.toContain('Still open');
  });
});

describe('R81 payment currency', () => {
  it('a typed rate of 3.4932 closes €500 with ₪1,746.60', async () => {
    const pr = await eurRequest();
    const r = await record(pr.document.id, ils(174660, { rate: '3.4932' }));
    expect(r.status).toBe(201);
    expect(r.body.document).toMatchObject({ status: 'final', currency: 'EUR', total_minor: 50000, total_ils_minor: 174660, fx_rate: '3.493200', fx_source: 'agreed' });
    expect(r.body.payments[0]).toMatchObject({ amount_minor: 50000, amount_ils_minor: 174660, fx_rate: '3.493200', fx_rate_date: '2026-10-05' });
    const source = await ok('GET', `/documents/${pr.document.id}`);
    expect(source.document).toMatchObject({ state: 'paid', remaining_minor: 0 });
  });

  it('the shekels stay exactly as received when the rate is rounded, through a draft edit and finalize', async () => {
    const pr = await eurRequest({}, 3500000);
    const res = await record(pr.document.id, ils(10000001, { rate: '3.3333' }), { finalize: false });
    const id = res.body.document.id;
    expect(res.body.document).toMatchObject({ status: 'draft', total_ils_minor: 10000001, fx_rate: '3.333300' });
    // The editor sends the same payment back with the same rate.
    await ok('PATCH', `/documents/${id}`, { notes: 'Paid in shekels', payments: [pay(3000030, '2026-10-05')], overrideRate: '3.3333' });
    const final = await ok('POST', `/documents/${id}/finalize`, {});
    expect(final.document).toMatchObject({ status: 'final', total_ils_minor: 10000001 });
  });

  it('a new rate on the draft converts again', async () => {
    const pr = await eurRequest();
    const res = await record(pr.document.id, ils(174660, { rate: '3.4932' }), { finalize: false });
    const edited = await ok('PATCH', `/documents/${res.body.document.id}`, { overrideRate: '4' });
    expect(edited.document).toMatchObject({ total_ils_minor: 200000, fx_rate: '4.000000' });
  });

  it('document-currency payment unchanged', async () => {
    const pr = await eurRequest();
    const r = await record(pr.document.id, pay(50000, '2026-10-05'));
    expect(r.body.payments[0]).toMatchObject({ fx_rate: '3.556800', fx_source: 'carried', amount_ils_minor: 177840 });
  });

  it('the server checks the amounts, the rate and the currency', async () => {
    const pr = await eurRequest();
    const bad = async (payment: Record<string, unknown>, body: Record<string, unknown> = {}) => (await record(pr.document.id, payment, body)).status;
    const base = { method: 'bank_transfer', paidOn: '2026-10-05' };
    expect(await bad(base)).toBe(400);
    expect(await bad({ ...base, paidCurrency: 'ILS' })).toBe(400);
    expect(await bad({ ...base, paidAmountMinor: 100 })).toBe(400);
    expect(await bad({ ...base, amountMinor: 100, rate: '3.5' })).toBe(400); // a rate with no amount received
    expect(await bad({ ...base, paidCurrency: 'EUR', paidAmountMinor: 100, rate: '3.5' })).toBe(400);
    expect(await bad(ils(0))).toBe(400);
    expect(await bad(ils(-5))).toBe(400);
    expect(await bad(ils(174660, { amountMinor: 0 }))).toBe(400);
    expect(await bad(ils(174660, { paidCurrency: 'CAD', rate: '1' }))).toBe(400);
    expect(await bad(ils(174660, { paidCurrency: 'GBP', rate: '1' }))).toBe(400); // no GBP payment method
    for (const rate of ['0', '-1', 'abc', '0.00009', '10000.01', '1e3']) expect(await bad(ils(174660, { rate }))).toBe(400);
    expect(await bad(ils(1, { rate: '10000' }))).toBe(400); // settles nothing
    expect(await bad(ils(174660), { overrideRate: '3.6' })).toBe(400);
    expect(receivedRate(1, 10000)).toBe('0.000100');
    expect(receivedRate(1000000, 100)).toBe('10000.000000');
  });

  it('a currency one of the payment methods takes is allowed, at the BOI rate of the payment day', async () => {
    await ok('POST', '/payment-methods', { displayName: 'US account', type: 'other', currency: 'USD' });
    const pr = await eurRequest();
    const r = await record(pr.document.id, ils(55000, { paidCurrency: 'USD', rate: '1.1' }));
    expect(r.status).toBe(201);
    // $550.00 at 3.725 is ₪2,048.75, over €500.00.
    expect(r.body.payments[0]).toMatchObject({ amount_ils_minor: 204875, fx_rate: '4.097500' });
    expect(r.body.events.find((e: any) => e.kind === 'created').details.received).toEqual([{ amountMinor: 55000, currency: 'USD' }]);

    expect((await record(pr.document.id, ils(55000, { paidCurrency: 'USD' }))).status).toBe(400); // no rate to start from
    const shekels = await issue('PR', { clientId: await makeClient(), lines: [line(180000)] });
    const paid = await record(shekels.document.id, ils(50000, { paidCurrency: 'USD', rate: '3.6' }));
    expect(paid.body.payments[0]).toMatchObject({ amount_minor: 180000, amount_ils_minor: 180000, fx_rate: null });
  });

  it('Unified File output for the receipt carries the ILS amount received', async () => {
    const pr = await eurRequest();
    const r = await record(pr.document.id, ils(174661, { rate: '3.4932' }, '2026-10-06'));
    const file = await buildUnifiedFile(env as unknown as Env, '2026-10-06', '2026-10-06', { now: new Date('2026-10-06T10:00:00Z') });
    const rows = file.bkmvdata.split('\r\n');
    const number = String(r.body.document.number);
    const mine = (code: string) => rows.filter((l) => l.startsWith(code) && l.slice(22, 25) === '400' && l.slice(25, 45).trim().replace(/^0+/, '').endsWith(number));
    expect(mine('C100').some((l) => l.slice(347, 362) === '+00000000174661')).toBe(true);
    expect(mine('D120').some((l) => l.slice(103, 118) === '+00000000174661')).toBe(true);
  });
});
