import { describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { clientLedgersReport } from '../../../src/modules/reports';
import { OWNER_ACTOR, db, makeDraft } from '../../helpers';

async function makeClient(nameEn: string): Promise<number> {
  const { lastRowId } = await run(db(), 'INSERT INTO clients (name_en) VALUES (?)', nameEn);
  return lastRowId;
}

async function finalizeWithClient(
  seriesId: string,
  totalMinor: number,
  clientId: number,
  extra: { currency?: string; totalIlsMinor?: number } = {},
): Promise<number> {
  const id = await makeDraft({ seriesId, totalMinor, currency: extra.currency ?? 'ILS' });
  await run(db(), 'UPDATE documents SET client_id = ? WHERE id = ?', clientId, id);
  if (extra.totalIlsMinor !== undefined) {
    await run(db(), 'UPDATE documents SET total_ils_minor = ? WHERE id = ?', extra.totalIlsMinor, id);
  }
  await finalizeDocument(db(), id, { actor: OWNER_ACTOR });
  return id;
}

/** A final document with payments that carry their ILS amount, as the live send flow stores them. */
async function finalizePaid(
  seriesId: string,
  totalMinor: number,
  clientId: number,
  payments: { amountMinor: number; amountIlsMinor: number; method?: string }[],
  extra: { currency?: string; totalIlsMinor?: number } = {},
): Promise<number> {
  const id = await makeDraft({ seriesId, totalMinor, currency: extra.currency ?? 'ILS' });
  await run(db(), 'UPDATE documents SET client_id = ?, total_ils_minor = ? WHERE id = ?', clientId, extra.totalIlsMinor ?? totalMinor, id);
  for (const p of payments) {
    await run(
      db(),
      'INSERT INTO payments (document_id, method, paid_on, amount_minor, currency, amount_ils_minor) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      p.method ?? 'card',
      '2026-10-01',
      p.amountMinor,
      extra.currency ?? 'ILS',
      p.amountIlsMinor,
    );
  }
  await finalizeDocument(db(), id, { actor: OWNER_ACTOR });
  return id;
}

/** R16 task 11: per-client ledger (תוספת ה׳) for the monthly accountant pack and reports. */
describe('clientLedgersReport', () => {
  it('lists every document and payment for every client active in the period, date ordered, with a running balance', async () => {
    const acme = await makeClient('Acme Ltd');
    const beta = await makeClient('Beta Co');
    await finalizeWithClient('400', 100000, acme);
    await finalizeWithClient('400', 50000, beta);

    const report = await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1);
    expect(report.clients.map((c) => c.clientName)).toEqual(['Acme Ltd', 'Beta Co']);
    const acmeRow = report.clients.find((c) => c.clientName === 'Acme Ltd')!;
    expect(acmeRow.ledger.entries).toHaveLength(1);
    expect(acmeRow.ledger.entries[0]).toMatchObject({ debit_minor: 100000, currency: 'ILS', balance_minor: 100000 });
  });

  it('tracks a running balance in ILS alongside the document currency', async () => {
    const client = await makeClient('Ils Co');
    await finalizeWithClient('400', 100000, client); // ILS: both balances move together

    const report = await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1);
    const row = report.clients.find((c) => c.clientName === 'Ils Co')!;
    expect(row.ledger.entries[0]).toMatchObject({ balance_minor: 100000, balance_ils_minor: 100000 });
    expect(row.closingIlsMinor).toBe(100000);
  });

  it('leaves an open foreign-currency demand out of the ILS running balance, per no revaluation of open balances', async () => {
    const client = await makeClient('Foreign Co');
    await finalizeWithClient('PR', 50000, client, { currency: 'USD' }); // no total_ils_minor: not yet shown in ILS

    const report = await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1);
    const row = report.clients.find((c) => c.clientName === 'Foreign Co')!;
    expect(row.ledger.entries[0]).toMatchObject({ currency: 'USD', debit_minor: 50000, balance_minor: 50000 });
    expect(row.ledger.entries[0]!.debit_ils_minor).toBeNull();
    expect(row.closingIlsMinor).toBe(0);
  });

  it('counts a foreign-currency document with a fixed ILS amount in the ILS running balance', async () => {
    const client = await makeClient('Fixed Rate Co');
    await finalizeWithClient('400', 50000, client, { currency: 'USD', totalIlsMinor: 185000 });

    const report = await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1);
    const row = report.clients.find((c) => c.clientName === 'Fixed Rate Co')!;
    expect(row.ledger.entries[0]).toMatchObject({ currency: 'USD', debit_minor: 50000, debit_ils_minor: 185000, balance_ils_minor: 185000 });
  });

  it('excludes a client with no bookkeeping activity in the period', async () => {
    await makeClient('Quiet Co');
    const report = await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1);
    expect(report.clients.some((c) => c.clientName === 'Quiet Co')).toBe(false);
  });

  it('excludes quotes: not bookkeeping, same rule as clientLedger itself', async () => {
    const client = await makeClient('Quote Only Co');
    await finalizeWithClient('QT', 40000, client);
    const report = await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1);
    expect(report.clients.some((c) => c.clientName === 'Quote Only Co')).toBe(false);
  });
  it('credit note moves the ILS balance like the ILS-less balance', async () => {
    const client = await makeClient('Credit Ils Co');
    await finalizeWithClient('400', 9900, client);
    await finalizeWithClient('405', -9900, client);
    const row = (await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1)).clients.find((c) => c.clientName === 'Credit Ils Co')!;
    const credit = row.ledger.entries.find((e) => e.type === '405')!;
    expect(credit).toMatchObject({ debit_minor: -9900, debit_ils_minor: -9900 });
    for (const e of row.ledger.entries) expect(e.balance_ils_minor).toBe(e.balance_minor);
    expect(row.closingIlsMinor).toBe(0);
  });

  it('receipt then credit then refund ends at zero in both columns', async () => {
    const client = await makeClient('Refund Co');
    await finalizePaid('400', 9900, client, [{ amountMinor: 9900, amountIlsMinor: 9900 }]);
    await finalizePaid('405', -9900, client, [{ amountMinor: -9900, amountIlsMinor: -9900 }]);
    const row = (await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1)).clients.find((c) => c.clientName === 'Refund Co')!;
    const last = row.ledger.entries.at(-1)!;
    expect(last.balance_minor).toBe(0);
    expect(last.balance_ils_minor).toBe(0);
    expect(row.closingIlsMinor).toBe(0);
  });

  it('foreign currency credit note uses its own ILS amount', async () => {
    const client = await makeClient('Foreign Credit Co');
    await finalizeWithClient('400', 50000, client, { currency: 'USD', totalIlsMinor: 185000 });
    await finalizeWithClient('405', -50000, client, { currency: 'USD', totalIlsMinor: -180000 });
    const row = (await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1)).clients.find((c) => c.clientName === 'Foreign Credit Co')!;
    const credit = row.ledger.entries.find((e) => e.type === '405')!;
    expect(credit).toMatchObject({ currency: 'USD', debit_minor: -50000, debit_ils_minor: -180000, balance_ils_minor: 5000 });
    expect(row.closingIlsMinor).toBe(5000);
  });
  it('client filter returns one ledger', async () => {
    const one = await makeClient('Filter One Co');
    const other = await makeClient('Filter Other Co');
    await finalizeWithClient('400', 10000, one);
    await finalizeWithClient('400', 20000, other);
    const report = await clientLedgersReport(db(), '2026-10-01', '2026-10-31', 1, one);
    expect(report.clientId).toBe(one);
    expect(report.clients.map((c) => c.clientName)).toEqual(['Filter One Co']);
    expect(report.clients[0]!.ledger.entries).toHaveLength(1);
  });

  it('client with no activity shows the opening balance', async () => {
    const client = await makeClient('Quiet Opening Co');
    await finalizeWithClient('400', 30000, client);
    const report = await clientLedgersReport(db(), '2026-11-01', '2026-11-30', 1, client);
    const row = report.clients[0]!;
    expect(row.noActivity).toBe(true);
    expect(row.ledger.entries).toEqual([]);
    expect(row.ledger.opening).toEqual({ ILS: 30000 });
    expect(row.openingIlsMinor).toBe(30000);
    expect(row.closingIlsMinor).toBe(30000);
  });

  it('client of another business is 404', async () => {
    const client = await makeClient('Other Business Co');
    await expect(clientLedgersReport(db(), '2026-10-01', '2026-10-31', 2, client)).rejects.toMatchObject({ status: 404 });
  });
});
