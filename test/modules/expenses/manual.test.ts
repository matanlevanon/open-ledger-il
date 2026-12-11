import { beforeEach, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import { checkNumberFor, depositDate } from '../../../src/modules/expenses/manual';
import { buildApp, bytesFrom, call, env, json } from './helpers';

/** R75 task 3b: expenses typed by hand, monthly series for rent checks, and the home category. Fictional data. */

const app = buildApp();
const homeId = async () => (await first<{ id: number }>(env.DB, "SELECT id FROM expense_categories WHERE key = 'home_office'"))!.id;

const RENT = { supplierName: 'Sample Landlord', date: '2027-01-10', amount: '4500', currency: 'ILS', description: 'Home rent' };

async function series(extra: Record<string, unknown> = {}) {
  const res = await call(app, '/manual', json({ ...RENT, categoryId: await homeId(), checkNumber: '000101', repeat: { day: 10, months: 12, startMonth: '2027-01' }, ...extra }));
  expect(res.status).toBe(201);
  return (await res.json()) as { expenses: any[]; seriesId: number };
}

describe('R75: expenses without a file and monthly series', () => {
  beforeEach(async () => {
    await run(env.DB, 'UPDATE expenses SET duplicate_of_id = NULL, file_id = NULL, recurring_series_id = NULL');
    await run(env.DB, 'UPDATE expense_files SET expense_id = NULL');
    await run(env.DB, 'DELETE FROM expenses');
    await run(env.DB, 'DELETE FROM expense_files');
    await run(env.DB, 'DELETE FROM recurring_expense_series');
    await run(env.DB, 'DELETE FROM suppliers');
  });

  it('expense without a file is saved and recognized', async () => {
    const res = await call(app, '/manual', json({ ...RENT, categoryId: await homeId() }));
    expect(res.status).toBe(201);
    const { expenses } = (await res.json()) as { expenses: any[] };
    expect(expenses).toHaveLength(1);
    const e = expenses[0];
    expect(e).toMatchObject({ file_id: null, document_date: '2027-01-10', amount_minor: 450000, currency: 'ILS', status: 'new', notes: 'Home rent', category_id: await homeId() });
    // Recognition ran: the home category's rule and a recognized amount are set.
    expect(e.rates_source).not.toBeNull();
    expect(e.recognized_it_minor).not.toBeNull();
    // The file can come later.
    const form = new FormData();
    form.append('file', new File([bytesFrom('lease')], 'lease.pdf', { type: 'application/pdf' }));
    const attached = await call(app, `/${e.id}/file`, { method: 'POST', body: form });
    expect(attached.status).toBe(200);
    expect(((await attached.json()) as any).expense.file_id).not.toBeNull();
  });

  it('repeats monthly creates one expense per month on the deposit day', async () => {
    const { expenses, seriesId } = await series({ repeat: { day: 31, months: 12, startMonth: '2027-01' } });
    expect(expenses.map((e) => e.document_date)).toEqual([
      '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30',
      '2027-07-31', '2027-08-31', '2027-09-30', '2027-10-31', '2027-11-30', '2027-12-31',
    ]);
    expect(new Set(expenses.map((e) => e.recurring_series_id))).toEqual(new Set([seriesId]));
    expect(expenses.every((e) => e.series_edited === 0 && e.status === 'new')).toBe(true);
    expect(depositDate('2027-11', 3, 10)).toBe('2028-02-10');
  });

  it('one attachment serves every month', async () => {
    const form = new FormData();
    form.append('data', JSON.stringify({ ...RENT, repeat: { day: 10, months: 3, startMonth: '2027-01' } }));
    form.append('file', new File([bytesFrom('contract')], 'contract.pdf', { type: 'application/pdf' }));
    const res = await call(app, '/manual', { method: 'POST', body: form });
    const { expenses } = (await res.json()) as { expenses: any[] };
    expect(new Set(expenses.map((e) => e.file_id)).size).toBe(1);
    expect(expenses[0].file_id).not.toBeNull();
    expect((await all(env.DB, 'SELECT id FROM expense_files')).length).toBe(1);
  });

  it('check numbers count up', async () => {
    const { expenses } = await series();
    expect(expenses.map((e) => e.document_number).slice(0, 3)).toEqual(['000101', '000102', '000103']);
    expect(expenses[11].document_number).toBe('000112');
    expect(checkNumberFor('A-7', 1)).toBeNull();
    expect(checkNumberFor(null, 2)).toBeNull();
  });

  it('month edited on its own keeps the change', async () => {
    const { expenses } = await series();
    const march = expenses[2];
    const res = await call(app, `/${march.id}`, json({ amount: '4700', documentNumber: '000555' }, { method: 'PATCH' }));
    expect(res.status).toBe(200);
    const row = await first<{ amount_minor: number; document_number: string; series_edited: number }>(env.DB, 'SELECT amount_minor, document_number, series_edited FROM expenses WHERE id = ?', march.id);
    expect(row).toEqual({ amount_minor: 470000, document_number: '000555', series_edited: 1 });
    // The other months did not change.
    const april = await first<{ amount_minor: number; series_edited: number }>(env.DB, 'SELECT amount_minor, series_edited FROM expenses WHERE id = ?', expenses[3].id);
    expect(april).toEqual({ amount_minor: 450000, series_edited: 0 });
    // One month alone can also be deleted.
    expect((await call(app, `/${expenses[4].id}`, { method: 'DELETE' })).status).toBe(200);
  });

  it('deleting the series keeps edited months', async () => {
    const { expenses, seriesId } = await series();
    await call(app, `/${expenses[0].id}`, json({ amount: '4600' }, { method: 'PATCH' }));
    const before = (await (await call(app, `/series/${seriesId}`)).json()) as any;
    expect(before.series.months.filter((m: any) => m.edited).map((m: any) => m.id)).toEqual([expenses[0].id]);
    const res = await call(app, `/series/${seriesId}`, { method: 'DELETE' });
    expect((await res.json()) as any).toMatchObject({ kept: [expenses[0].id] });
    const left = await all<{ id: number; recurring_series_id: number | null }>(env.DB, 'SELECT id, recurring_series_id FROM expenses');
    expect(left).toEqual([{ id: expenses[0].id, recurring_series_id: null }]);
    expect(await first(env.DB, 'SELECT 1 FROM recurring_expense_series')).toBeNull();
  });

  it('home category name includes rent', async () => {
    const row = await first<{ name_en: string; name_he: string }>(env.DB, "SELECT name_en, name_he FROM expense_categories WHERE key = 'home_office'");
    expect(row).toEqual({ name_en: 'Home: rent, electricity, municipal tax, building fee, internet', name_he: 'בית: שכר דירה, חשמל, ארנונה, ועד, אינטרנט' });
  });

  it('refuses a series longer than 24 months', async () => {
    const res = await call(app, '/manual', json({ ...RENT, repeat: { day: 10, months: 25, startMonth: '2027-01' } }));
    expect(res.status).toBe(400);
  });
});
