import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/index';
import { createClientsModule } from '../../../src/modules/clients';
import { createDocumentsModule } from '../../../src/modules/documents';
import { createPaymentMethodsModule } from '../../../src/modules/payment-methods';
import { createRecurringModule, nextRunDate, servicePeriodLabel } from '../../../src/modules/recurring';
import { ceiling, clock, fx } from '../../documents/helpers';

const sent: number[] = [];
const options = { fx: () => fx, ceiling, today: () => clock.today };
const app = createApp({
  modules: [
    createClientsModule({ today: () => clock.today }),
    createDocumentsModule(options),
    createPaymentMethodsModule(),
    createRecurringModule({ documentsOptions: options, send: () => async (id) => void sent.push(id) }),
  ],
});

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const res = await app.request(
    `/api${path}`,
    { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, DEV_AUTH_EMAIL: 'owner@example.com' },
  );
  const json = await res.json();
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}

async function template(): Promise<number> {
  const client = (await call('POST', '/clients', { nameEn: `Recurring ${crypto.randomUUID().slice(0, 6)}` })).client.id;
  const draft = await call('POST', '/documents', { type: 'PR', clientId: client, lines: [{ description: 'Retainer', unitPriceMinor: 100000, quantityMilli: 1000 }] });
  const final = await call('POST', `/documents/${draft.document.id}/finalize`, {});
  return final.document.id;
}

describe('nextRunDate', () => {
  it('keeps the day of the month and falls on the last day of a shorter month', () => {
    expect(nextRunDate('2026-01-31', 'monthly', 31)).toBe('2026-02-28');
    expect(nextRunDate('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
    expect(nextRunDate('2026-11-15', 'quarterly', 15)).toBe('2027-02-15');
    expect(nextRunDate('2026-12-29', 'weekly', 29)).toBe('2027-01-05');
    expect(nextRunDate('2028-02-29', 'yearly', 29)).toBe('2029-02-28');
  });
});

describe('servicePeriodLabel', () => {
  it('names the previous, current or next month, across a year end', () => {
    expect(servicePeriodLabel('2026-12-01', 'previous_month')).toEqual({ en: 'November 2026', he: 'נובמבר 2026' });
    expect(servicePeriodLabel('2027-01-01', 'previous_month')).toEqual({ en: 'December 2026', he: 'דצמבר 2026' });
    expect(servicePeriodLabel('2026-12-15', 'current_month')).toEqual({ en: 'December 2026', he: 'דצמבר 2026' });
    expect(servicePeriodLabel('2026-12-31', 'next_month')).toEqual({ en: 'January 2027', he: 'ינואר 2027' });
  });
});

describe('recurring documents', () => {
  it('issues and sends automatically, once per run date', async () => {
    const templateId = await template();
    await call('POST', '/recurring', { templateDocumentId: templateId, frequency: 'monthly', startDate: clock.today, mode: 'auto', sendEmail: true });
    const first = await call('POST', '/recurring/run-due');
    const run = first.runs.find((r: any) => r.document_id && r.run_date === clock.today && sent.includes(r.document_id));
    expect(run).toMatchObject({ status: 'sent', document_status: 'final' });
    const schedule = first.schedules.find((s: any) => s.template_document_id === templateId);
    expect(schedule.next_run_date > clock.today).toBe(true);

    const again = await call('POST', '/recurring/run-due');
    expect(again.runs.filter((r: any) => r.schedule_id === schedule.id)).toHaveLength(1);
  });

  it('holds a draft for approval, then issues it on approve', async () => {
    const templateId = await template();
    await call('POST', '/recurring', { templateDocumentId: templateId, frequency: 'monthly', startDate: clock.today, mode: 'approve', sendEmail: false });
    const state = await call('POST', '/recurring/run-due');
    const schedule = state.schedules.find((s: any) => s.template_document_id === templateId);
    const pending = state.runs.find((r: any) => r.schedule_id === schedule.id);
    expect(pending).toMatchObject({ status: 'pending_approval', document_status: 'draft' });

    const after = await call('POST', `/recurring/runs/${pending.id}/approve`);
    expect(after.runs.find((r: any) => r.id === pending.id)).toMatchObject({ status: 'issued', document_status: 'final' });
  });

  it('skips a run and deletes its draft', async () => {
    const templateId = await template();
    await call('POST', '/recurring', { templateDocumentId: templateId, frequency: 'weekly', startDate: clock.today, mode: 'approve', sendEmail: true });
    const state = await call('POST', '/recurring/run-due');
    const schedule = state.schedules.find((s: any) => s.template_document_id === templateId);
    const pending = state.runs.find((r: any) => r.schedule_id === schedule.id);
    const draftId = pending.document_id;
    const after = await call('POST', `/recurring/runs/${pending.id}/skip`);
    expect(after.runs.find((r: any) => r.id === pending.id)).toMatchObject({ status: 'skipped', document_id: null });
    const res = await app.request(`/api/documents/${draftId}`, {}, { ...env, DEV_AUTH_EMAIL: 'owner@example.com' });
    expect(res.status).toBe(404);
  });
});

describe('recurring edits and service period', () => {
  it('ends each line of a copy with the previous month', async () => {
    const templateId = await template();
    await call('POST', '/recurring', { templateDocumentId: templateId, frequency: 'monthly', startDate: clock.today, mode: 'approve', sendEmail: false, servicePeriod: 'previous_month' });
    const state = await call('POST', '/recurring/run-due');
    const schedule = state.schedules.find((s: any) => s.template_document_id === templateId);
    expect(schedule.service_period).toBe('previous_month');
    const pending = state.runs.find((r: any) => r.schedule_id === schedule.id);
    const copy = await call('GET', `/documents/${pending.document_id}`);
    const label = servicePeriodLabel(clock.today, 'previous_month').en;
    expect(copy.lines[0].description_en).toBe(`Retainer for ${label}`);
    const original = await call('GET', `/documents/${templateId}`);
    expect(original.lines[0].description_en).toBe('Retainer');
  });

  it('edits a schedule in place: template, name, period and terms', async () => {
    const first = await template();
    const second = await template();
    const created = await call('POST', '/recurring', { templateDocumentId: first, frequency: 'monthly', startDate: clock.today, mode: 'approve', sendEmail: true });
    const schedule = created.schedules.find((s: any) => s.template_document_id === first);
    const after = await call('PATCH', `/recurring/${schedule.id}`, { templateDocumentId: second, name: 'Edited', servicePeriod: 'current_month', dueDays: 10, frequency: 'quarterly' });
    const edited = after.schedules.find((s: any) => s.id === schedule.id);
    expect(edited).toMatchObject({ template_document_id: second, name: 'Edited', service_period: 'current_month', due_days: 10, frequency: 'quarterly', active: 1 });
    const cleared = await call('PATCH', `/recurring/${schedule.id}`, { servicePeriod: null });
    expect(cleared.schedules.find((s: any) => s.id === schedule.id).service_period).toBeNull();
  });
});
