import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, first, run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, createContractsPublicModule, FakeContractPdfEngine, type ContractsOptions, type FieldDef } from '../../../src/modules/contracts';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { createPaymentMethodsModule } from '../../../src/modules/payment-methods';
import { createServicesModule } from '../../../src/modules/services';
import { RATES } from '../../fixtures/documents/rates';
import { sqlError } from '../../helpers';

/**
 * R57 task 3: Every Add has a Delete. An unused item deletes with its children and an audit row
 * holding its content. An item a record points at answers 409 with the count and Switch off
 * instead, at the API and, where a trigger guards it, in SQL too. What the law keeps never deletes.
 */

const OWNER = 'owner@example.com';
const TODAY = new Date().toISOString().slice(0, 10);
const engine = new FakeContractPdfEngine();
const fx = new FxRates(env.DB, new FakeFxHistory(RATES));
const documentsOptions: DocumentsModuleOptions = { fx: () => fx, ceiling: { async check() {} }, today: () => TODAY };
const options: ContractsOptions = { documentsOptions, engineFor: () => engine, mailerFor: () => null, now: () => new Date() };
const app = createApp({
  modules: [
    createClientsModule({ today: () => TODAY }),
    createDocumentsModule(documentsOptions),
    createBusinessesModule(documentsOptions),
    createContractsModule(options),
    createContractsPublicModule(options),
    createPaymentMethodsModule(),
    createServicesModule(),
  ],
});
const full = createApp();
const appEnv = { ...env, DEV_AUTH_EMAIL: OWNER, PUBLIC_APP_URL: 'https://ledger.test' };

async function call(method: string, path: string, body?: unknown, on = app) {
  const res = await on.request(`/api${path}`, { method, headers: { 'X-Business-Id': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, appEnv);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}
async function ok(method: string, path: string, body?: unknown, on = app) {
  const res = await call(method, path, body, on);
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${res.text}`);
  return res.body;
}
const audited = async (action: string, id: number | string) =>
  first<{ details: string }>(env.DB, 'SELECT details FROM audit_log WHERE action = ? AND entity_id = ? ORDER BY id DESC LIMIT 1', action, String(id));

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: f.key, labelHe: f.key, required: false, options: [], multiple: false, allowOther: false, ...f });
const WO_FIELDS: FieldDef[] = [field({ key: 'scope', kind: 'choice', binding: 'services', multiple: true }), field({ key: 'client_signature', kind: 'signature', party: 'client', required: true })];
const signer = { name: 'Dana Levi', email: 'dana@client.example' };

let brand = 0;
let clientId = 0;

async function workOrderTemplate(name: string) {
  return (await ok('POST', '/contracts/templates', { name, kind: 'work_order', bodyEn: 'Scope.\n\n{{scope}}\n\n{{client_signature}}', bodyHe: '', fields: WO_FIELDS, brandId: brand })).template;
}
async function newService(nameEn: string) {
  const res = await ok('POST', '/contracts/services', { nameEn, nameHe: '', model: 'fixed_fee', descriptionEn: '', descriptionHe: '', items: [{ labelEn: 'Kickoff', labelHe: '' }, { labelEn: 'Handover', labelHe: '' }], brandIds: [brand] });
  return (res.services as { id: number; nameEn: string }[]).find((s) => s.nameEn === nameEn)!;
}

beforeAll(async () => {
  brand = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
  clientId = (await ok('POST', '/clients', { nameEn: 'Delete Probe Client', email: 'probe@client.example' })).client.id;
});

describe('R57 Every Add has a Delete: contracts', () => {
  it('an unused work order service deletes with its items, and the audit row keeps its content', async () => {
    const svc = await newService('Unused install');
    expect((await all(env.DB, 'SELECT id FROM contract_service_items WHERE service_id = ?', svc.id)).length).toBe(2);
    const res = await call('DELETE', `/contracts/services/${svc.id}`);
    expect(res.status).toBe(200);
    expect(await first(env.DB, 'SELECT id FROM contract_services WHERE id = ?', svc.id)).toBeNull();
    expect(await all(env.DB, 'SELECT id FROM contract_service_items WHERE service_id = ?', svc.id)).toEqual([]);
    expect(JSON.parse((await audited('contract_service.delete', svc.id))!.details).deleted.service.name_en).toBe('Unused install');
  });

  it('a service on a draft work order refuses, names the count and offers Switch off', async () => {
    const svc = await newService('Busy install');
    const tpl = await workOrderTemplate('Scope order');
    await ok('POST', '/contracts', { clientId, templateId: tpl.id, language: 'en', signer, values: { scope: { services: [{ serviceId: svc.id, itemIds: [] }] } } });
    const res = await call('DELETE', `/contracts/services/${svc.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('in_use');
    expect(res.body.error.message).toBe('Used on 1 work order. Switch off instead.');
    expect(res.body.error.details).toMatchObject({ switchOff: true, uses: [{ count: 1 }] });
    expect(await first(env.DB, 'SELECT id FROM contract_services WHERE id = ?', svc.id)).not.toBeNull();
  });

  it('an unused template deletes with its versions. One behind a sent contract refuses at the API and at the trigger, and the sent contract stays', async () => {
    const unused = await workOrderTemplate('Never used');
    expect((await call('DELETE', `/contracts/templates/${unused.id}`)).status).toBe(200);
    expect(await first(env.DB, 'SELECT id FROM contract_templates WHERE id = ?', unused.id)).toBeNull();
    expect(await all(env.DB, 'SELECT id FROM contract_template_versions WHERE template_id = ?', unused.id)).toEqual([]);

    const used = await workOrderTemplate('Sent once');
    const draft = await ok('POST', '/contracts', { clientId, templateId: used.id, language: 'en', signer, values: { scope: { services: [] } } });
    await ok('POST', `/contracts/${draft.contract.id}/send`, { channel: 'link' });
    const sentBefore = await first(env.DB, 'SELECT * FROM contracts WHERE id = ?', draft.contract.id);
    const eventsBefore = await all(env.DB, 'SELECT * FROM contract_events WHERE contract_id = ? ORDER BY id', draft.contract.id);

    const res = await call('DELETE', `/contracts/templates/${used.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Used on 1 contract. Switch off instead.');
    expect(await sqlError('DELETE FROM contract_templates WHERE id = ?', used.id)).toContain('in_use');
    expect(await sqlError('DELETE FROM contract_template_versions WHERE template_id = ?', used.id)).toContain('in_use');

    // A sent contract never deletes, at the API or in SQL, and nothing about it changes.
    expect((await call('DELETE', `/contracts/${draft.contract.id}`)).status).toBe(409);
    expect(await sqlError('DELETE FROM contracts WHERE id = ?', draft.contract.id)).toContain('append_only');
    expect(await sqlError('DELETE FROM contract_events WHERE contract_id = ?', draft.contract.id)).toContain('append_only');
    expect(await first(env.DB, 'SELECT * FROM contracts WHERE id = ?', draft.contract.id)).toEqual(sentBefore);
    expect(await all(env.DB, 'SELECT * FROM contract_events WHERE contract_id = ? ORDER BY id', draft.contract.id)).toEqual(eventsBefore);
  });

  it('a draft contract deletes with its events', async () => {
    const tpl = await workOrderTemplate('Draft only');
    const draft = await ok('POST', '/contracts', { clientId, templateId: tpl.id, language: 'en', signer, values: { scope: { services: [] } } });
    expect((await call('DELETE', `/contracts/${draft.contract.id}`)).status).toBe(200);
    expect(await first(env.DB, 'SELECT id FROM contracts WHERE id = ?', draft.contract.id)).toBeNull();
    expect(await all(env.DB, 'SELECT id FROM contract_events WHERE contract_id = ?', draft.contract.id)).toEqual([]);
    expect(await audited('contract.delete', draft.contract.id)).not.toBeNull();
  });
});

describe('R57 Every Add has a Delete: payment methods, services, clients, brands', () => {
  it('an unused payment method deletes and leaves the brand defaults. One on a finalized document refuses', async () => {
    const mk = async (displayName: string) => (await ok('POST', '/payment-methods', { displayName, type: 'bank_transfer', details: { iban: 'IL01' }, brandIds: [brand] })).paymentMethods.find((m: any) => m.display_name === displayName).id as number;
    const unused = await mk('Spare bank');
    await run(env.DB, 'UPDATE brands SET payment_method_ids = ? WHERE id = ?', JSON.stringify([unused]), brand);
    expect((await call('DELETE', `/payment-methods/${unused}`)).status).toBe(200);
    expect(await first(env.DB, 'SELECT id FROM payment_methods WHERE id = ?', unused)).toBeNull();
    expect(JSON.parse((await first<{ p: string }>(env.DB, 'SELECT payment_method_ids AS p FROM brands WHERE id = ?', brand))!.p)).toEqual([]);

    const used = await mk('Main bank');
    const draft = await ok('POST', '/documents', { type: 'PR', clientId, paymentMethodIds: [used], lines: [{ description: 'Setup', unitPriceMinor: 50000, quantityMilli: 1000 }] });
    await ok('POST', `/documents/${draft.document.id}/finalize`, {});
    const res = await call('DELETE', `/payment-methods/${used}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Used on 1 document. Switch off instead.');
  });

  it('a service on a document refuses. An unused one deletes', async () => {
    const mk = async (nameEn: string) => (await ok('POST', '/services', { nameEn, unitPriceMinor: 1000, brandIds: [brand] })).services.find((s: any) => s.name_en === nameEn || s.nameEn === nameEn).id as number;
    const unused = await mk('Spare service');
    expect((await call('DELETE', `/services/${unused}`)).status).toBe(200);
    expect(await first(env.DB, 'SELECT id FROM items WHERE id = ?', unused)).toBeNull();
    const used = await mk('Used service');
    await ok('POST', '/documents', { type: 'PR', clientId, lines: [{ description: 'Used', unitPriceMinor: 1000, quantityMilli: 1000, itemId: used }] });
    expect((await call('DELETE', `/services/${used}`)).status).toBe(409);
  });

  it('a client with documents refuses. One without deletes with its contacts', async () => {
    const res = await call('DELETE', `/clients/${clientId}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/^Used on \d+ documents? and \d+ contracts\. Switch off instead\.$/);
    const lone = (await ok('POST', '/clients', { nameEn: 'Lone Client', email: 'lone@client.example' })).client.id;
    await ok('POST', `/clients/${lone}/contacts`, { name: 'Ops', email: 'ops@client.example' });
    expect((await call('DELETE', `/clients/${lone}`)).status).toBe(200);
    expect(await first(env.DB, 'SELECT id FROM clients WHERE id = ?', lone)).toBeNull();
    expect(await all(env.DB, 'SELECT id FROM client_contacts WHERE client_id = ?', lone)).toEqual([]);
  });

  it('an unused brand deletes. The default brand and a brand in use never do', async () => {
    const spare = (await ok('POST', '/businesses/brands', { nameEn: 'Spare Brand' })).brandId;
    expect((await call('DELETE', `/businesses/brands/${spare}`)).status).toBe(200);
    expect(await first(env.DB, 'SELECT id FROM brands WHERE id = ?', spare)).toBeNull();
    expect((await call('DELETE', `/businesses/brands/${brand}`)).status).toBe(409);
    expect(await sqlError('DELETE FROM brands WHERE id = ?', brand)).toContain('brand_in_use');
    const busy = (await ok('POST', '/businesses/brands', { nameEn: 'Busy Brand' })).brandId;
    await ok('POST', '/clients', { nameEn: 'Busy Brand Client', brandId: busy });
    const res = await call('DELETE', `/businesses/brands/${busy}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Used on 1 client. Switch off instead.');
  });
});

describe('R57 Every Add has a Delete: expenses and recurring', () => {
  it('a supplier and an own category with no expenses delete. A built-in category is hidden instead', async () => {
    const supplier = (await ok('POST', '/expenses/suppliers', { name: 'Spare Supplier' }, full)).supplier.id;
    expect((await call('DELETE', `/expenses/suppliers/${supplier}`, undefined, full)).status).toBe(200);
    expect(await first(env.DB, 'SELECT id FROM suppliers WHERE id = ?', supplier)).toBeNull();

    const cats = (await ok('POST', '/expenses/business-categories', { nameEn: 'Spare costs' }, full)).categories as { key: string; name_en: string; own: number }[];
    const own = cats.find((c) => c.name_en === 'Spare costs')!;
    expect((await call('DELETE', `/expenses/business-categories/${encodeURIComponent(own.key)}`, undefined, full)).status).toBe(200);
    const builtin = cats.find((c) => c.own === 0)!;
    const res = await call('DELETE', `/expenses/business-categories/${encodeURIComponent(builtin.key)}`, undefined, full);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('category_builtin');
  });

  it('a recurring schedule with no copies deletes. One that made a document refuses', async () => {
    const tplDoc = (await ok('POST', '/documents', { type: 'PR', clientId, lines: [{ description: 'Monthly', unitPriceMinor: 1000, quantityMilli: 1000 }] })).document.id;
    const ins = async () => (await run(env.DB, "INSERT INTO recurring_schedules (template_document_id, frequency, anchor_day, next_run_date, business_id) VALUES (?, 'monthly', 1, '2099-01-01', 1)", tplDoc)).lastRowId;
    const idle = await ins();
    await run(env.DB, "INSERT INTO recurring_runs (schedule_id, run_date, status) VALUES (?, '2026-11-01', 'skipped')", idle);
    expect((await call('DELETE', `/recurring/${idle}`, undefined, full)).status).toBe(200);
    expect(await all(env.DB, 'SELECT id FROM recurring_runs WHERE schedule_id = ?', idle)).toEqual([]);
    const busy = await ins();
    await run(env.DB, "INSERT INTO recurring_runs (schedule_id, run_date, status, document_id) VALUES (?, '2026-11-01', 'issued', ?)", busy, tplDoc);
    expect((await call('DELETE', `/recurring/${busy}`, undefined, full)).status).toBe(409);
  });
});

describe('R57 what the law keeps', () => {
  it('a finalized document, an allocation record and an audit row have no Delete, and the API and the triggers refuse', async () => {
    const draft = await ok('POST', '/documents', { type: 'PR', clientId, lines: [{ description: 'Kept', unitPriceMinor: 1000, quantityMilli: 1000 }] });
    const final = (await ok('POST', `/documents/${draft.document.id}/finalize`, {})).document.id;
    const before = await first(env.DB, 'SELECT * FROM documents WHERE id = ?', final);
    expect((await call('DELETE', `/documents/${final}`)).status).toBeGreaterThanOrEqual(400);
    expect(await sqlError('DELETE FROM documents WHERE id = ?', final)).not.toBeNull();
    expect(await first(env.DB, 'SELECT * FROM documents WHERE id = ?', final)).toEqual(before);

    const auditRow = (await first<{ id: number }>(env.DB, 'SELECT id FROM audit_log ORDER BY id DESC LIMIT 1'))!.id;
    expect(await sqlError('DELETE FROM audit_log WHERE id = ?', auditRow)).not.toBeNull();
    for (const trigger of ['allocation_records_no_delete', 'ita_allocations_no_delete', 'audit_log_no_delete', 'documents_no_delete', 'finalizations_no_delete']) {
      expect(await first(env.DB, "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = ?", trigger), trigger).not.toBeNull();
    }
    expect((await call('DELETE', `/audit/${auditRow}`, undefined, full)).status).toBe(404);
    expect((await call('DELETE', `/ita/allocations/${final}`, undefined, full)).status).toBe(404);
  });
});
