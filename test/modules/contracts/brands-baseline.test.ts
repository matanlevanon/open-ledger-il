import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { createBusinessesModule } from '../../../src/modules/businesses';
import { createClientsModule } from '../../../src/modules/clients';
import { createContractsModule, createContractsPublicModule, FakeContractPdfEngine, type ContractsOptions, type FieldDef } from '../../../src/modules/contracts';
import { createDocumentsModule, type DocumentsModuleOptions } from '../../../src/modules/documents';
import { FakeFxHistory, FxRates } from '../../../src/modules/fx';
import { FakeMailer } from '../../../src/modules/sending';
import { RATES } from '../../fixtures/documents/rates';
import { testPng } from '../../fixtures/contracts/png';

/**
 * R53 task 1: a contract with no brand prints exactly as it did before brands reached contracts.
 * The hashes below were taken from this same test run on the code before R53 (commit f86c2ee):
 * the preview HTML and the HTML the sent PDF is made from, for a contract that reads business
 * fields and prints the business logo.
 */

const BASELINE = {
  preview: 'cf1957a7361c4acf69ef5fbb96d4c341dedf21d6a829a73cb0e4c422d3c6b231',
  sent: '0efd341f50caf3332d67ea8759ce3c0b7a5d0725b9dae9d8a012fc9b7ea17d73',
};

const OWNER = 'owner@example.com';
const TODAY = '2026-11-20';
const engine = new FakeContractPdfEngine();
const fx = new FxRates(env.DB, new FakeFxHistory(RATES));
const documentsOptions: DocumentsModuleOptions = { fx: () => fx, ceiling: { async check() {} }, today: () => TODAY };
const options: ContractsOptions = { documentsOptions, engineFor: () => engine, mailerFor: () => new FakeMailer(), now: () => new Date('2026-11-20T08:00:00Z') };
const app = createApp({
  modules: [
    createClientsModule({ today: () => TODAY }),
    createDocumentsModule(documentsOptions),
    createBusinessesModule(documentsOptions),
    createContractsModule(options),
    createContractsPublicModule(options),
  ],
});

async function ok(method: string, path: string, body?: unknown) {
  const res = await app.request(
    `/api${path}`,
    { method, headers: { 'X-Business-Id': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, DEV_AUTH_EMAIL: OWNER, PUBLIC_APP_URL: 'https://ledger.test' },
  );
  const text = await res.text();
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const field = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: f.key, labelHe: f.key, required: false, options: [], multiple: false, allowOther: false, ...f });
const FIELDS: FieldDef[] = [
  field({ key: 'biz_name', kind: 'business', source: 'name' }),
  field({ key: 'biz_email', kind: 'business', source: 'email' }),
  field({ key: 'biz_address', kind: 'business', source: 'address' }),
  field({ key: 'client_name', kind: 'client', source: 'name' }),
  field({ key: 'fee', kind: 'owner_input', inputType: 'money', required: true }),
  field({ key: 'client_signature', kind: 'signature', party: 'client' }),
];
const TEMPLATE = {
  name: 'Baseline agreement',
  kind: 'contract',
  bodyEn: 'Between {{biz_name}} ({{biz_email}}, {{biz_address}}) and {{client_name}}.\n\nFee {{fee}}.\n\n{{client_signature}}',
  bodyHe: '',
  fields: FIELDS,
};

async function sha(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let input: Record<string, unknown> = {};

beforeAll(async () => {
  await run(env.DB, "UPDATE businesses SET name_en = 'Baseline Business', name_he = 'עסק בסיס', tax_id = '123456782', address_en = 'Haifa', email = 'base@baseline.example', logo_r2_key = 'logo/r53-base.png' WHERE id = 1");
  await env.FILES.put('logo/r53-base.png', testPng(40, 20, 90), { httpMetadata: { contentType: 'image/png' } });
  await ok('GET', '/businesses');
  const client = await ok('POST', '/clients', { nameEn: 'Baseline Client Ltd', country: 'IL', email: 'client@baseline.example' });
  const template = await ok('POST', '/contracts/templates', TEMPLATE);
  input = {
    clientId: client.client.id,
    templateId: template.template.id,
    language: 'en',
    title: 'Baseline agreement',
    values: { fee: { amountMinor: 100000, currency: 'ILS' } },
    signer: { name: 'Rina Levi', email: 'rina@baseline.example' },
  };
});

describe('R53 a contract with no brand prints as before', () => {
  it('the preview and the sent PDF HTML match the baseline taken before R53', async () => {
    const preview = String(await ok('POST', '/contracts/preview', input));
    const { contract } = await ok('POST', '/contracts', input);
    await ok('POST', `/contracts/${contract.id}/send`, { channel: 'link' });
    const sent = engine.renders[engine.renders.length - 1]!;
    const hashes = { preview: await sha(preview), sent: await sha(sent) };
    expect(preview).toContain('Baseline Business');
    expect(preview).toContain('base@baseline.example');
    expect(preview).toContain('data:image/png;base64,');
    expect(hashes).toEqual(BASELINE);
  });
});
