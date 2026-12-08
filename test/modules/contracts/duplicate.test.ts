import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { all, first } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, createContractsPublicModule, FakeContractPdfEngine, type ContractsOptions, type FieldDef } from '../../../src/modules/contracts';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { RATES } from '../../fixtures/documents/rates';

/**
 * R57 task 2: Duplicate a contract template. The copy is "<name> (copy)" with the same kind, brand,
 * text and fields, at version 1. A contract sent from the original is untouched.
 */

const OWNER = 'owner@example.com';
const TODAY = '2026-12-08';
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
  ],
});
const appEnv = { ...env, DEV_AUTH_EMAIL: OWNER, PUBLIC_APP_URL: 'https://ledger.test' };

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(
    `/api${path}`,
    { method, headers: { 'X-Business-Id': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    appEnv,
  );
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}
async function ok(method: string, path: string, body?: unknown) {
  const res = await call(method, path, body);
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${res.text}`);
  return res.body;
}

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: f.key, labelHe: f.key, required: false, options: [], multiple: false, allowOther: false, ...f });
const FIELDS: FieldDef[] = [
  field({ key: 'client_name', kind: 'client', source: 'name' }),
  field({ key: 'fee', kind: 'owner_input', inputType: 'money', required: true, mapsTo: 'amount' }),
  field({ key: 'client_signature', kind: 'signature', party: 'client', required: true }),
];
const BODY_EN = 'Between us and {{client_name}}. Fee {{fee}}.\n\n{{client_signature}}';
const BODY_HE = 'בינינו ובין {{client_name}}. שכר {{fee}}.\n\n{{client_signature}}';

let brand = 0;
let clientId = 0;

beforeAll(async () => {
  brand = (await ok('POST', '/businesses/brands', { nameEn: 'Open Ledger IL' })).brandId;
  clientId = (await ok('POST', '/clients', { nameEn: 'Dup Client', email: 'dup@client.example' })).client.id;
});

describe('R57 Duplicate a template', () => {
  it('copies name with "(copy)", kind, brand, text and fields at version 1, and a sent contract stays as it was', async () => {
    const original = (await ok('POST', '/contracts/templates', { name: 'Retainer', kind: 'work_order', bodyEn: BODY_EN, bodyHe: BODY_HE, fields: FIELDS, brandId: brand })).template;
    const draft = await ok('POST', '/contracts', {
      clientId,
      templateId: original.id,
      language: 'en',
      values: { fee: { amountMinor: 100000, currency: 'ILS' } },
      signer: { name: 'Dana Levi', email: 'dana@client.example' },
    });
    await ok('POST', `/contracts/${draft.contract.id}/send`, { channel: 'link' });
    const sentBefore = await first(env.DB, 'SELECT * FROM contracts WHERE id = ?', draft.contract.id);
    const versionsBefore = await all(env.DB, 'SELECT * FROM contract_template_versions WHERE template_id = ? ORDER BY version', original.id);

    const res = await call('POST', `/contracts/templates/${original.id}/duplicate`);
    expect(res.status).toBe(201);
    const copy = res.body.template;
    expect(copy.id).not.toBe(original.id);
    expect(copy).toMatchObject({ name: 'Retainer (copy)', kind: 'work_order', brandId: brand, version: 1, bodyEn: BODY_EN, bodyHe: BODY_HE });
    expect(copy.fields).toEqual(original.fields);

    const row = await first<{ current_version: number; brand_id: number; active: number }>(env.DB, 'SELECT current_version, brand_id, active FROM contract_templates WHERE id = ?', copy.id);
    expect(row).toEqual({ current_version: 1, brand_id: brand, active: 1 });
    expect(await first(env.DB, 'SELECT * FROM contracts WHERE id = ?', draft.contract.id)).toEqual(sentBefore);
    expect(await all(env.DB, 'SELECT * FROM contract_template_versions WHERE template_id = ? ORDER BY version', original.id)).toEqual(versionsBefore);
    expect(await first(env.DB, "SELECT action FROM audit_log WHERE action = 'contract_template.duplicate' AND entity_id = ?", String(original.id))).toEqual({
      action: 'contract_template.duplicate',
    });
  });

  it('refuses a template of another business', async () => {
    expect((await call('POST', '/contracts/templates/999999/duplicate')).status).toBe(404);
  });
});
