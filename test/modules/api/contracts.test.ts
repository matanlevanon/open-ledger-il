import { beforeAll, describe, expect, it } from 'vitest';
import { first, run } from '../../../src/core/db';
import { findTool } from '../../../src/modules/mcp/tools';
import { businessesApp, okIn, OWNER } from '../businesses/helpers';
import { env, makeKey, v1 } from './helpers';

/** R60: contracts and work orders on /v1 and MCP, read only, polled by status change. */

let readKey = '';
let writeKey = '';
let clientId = 0;
let draftId = 0;
let sentId = 0;
let signedId = 0;
let otherId = 0;

const FIELDS = JSON.stringify([{ key: 'scope', kind: 'choice', binding: 'services', party: 'owner', labelEn: 'Services', labelHe: '', required: false }]);
const VALUES = JSON.stringify({
  scope: {
    services: [
      { serviceId: 1, nameEn: 'Paid media', nameHe: '', modelEn: '', modelHe: '', descriptionEn: '', descriptionHe: '', items: [], fee: { amountMinor: 1200000, currency: 'ILS' } },
      { serviceId: 2, nameEn: 'Reporting', nameHe: '', modelEn: '', modelHe: '', descriptionEn: '', descriptionHe: '', items: [], fee: { amountMinor: 300000, currency: 'ILS' } },
      { serviceId: 3, nameEn: 'Audit', nameHe: '', modelEn: '', modelHe: '', descriptionEn: '', descriptionHe: '', items: [], fee: { amountMinor: 50000, currency: 'USD' } },
    ],
  },
});

async function template(businessId: number): Promise<number> {
  await run(env.DB, "INSERT INTO contract_templates (business_id, name, kind) VALUES (?, 'Api Work Order', 'work_order')", businessId);
  const t = (await first<{ id: number }>(env.DB, 'SELECT max(id) AS id FROM contract_templates'))!.id;
  await run(env.DB, "INSERT INTO contract_template_versions (template_id, business_id, version, name, kind, body_en, fields_json) VALUES (?, ?, 1, 'Api Work Order', 'work_order', '# Work Order', ?)", t, businessId, FIELDS);
  return t;
}

async function draft(businessId: number, client: number, t: number, title: string): Promise<number> {
  await run(
    env.DB,
    "INSERT INTO contracts (business_id, client_id, template_id, template_version, kind, title, field_values_json, signer_name, signer_email) VALUES (?, ?, ?, 1, 'work_order', ?, ?, 'Dana Cohen', 'dana@acme.example')",
    businessId,
    client,
    t,
    title,
    VALUES,
  );
  return (await first<{ id: number }>(env.DB, 'SELECT max(id) AS id FROM contracts'))!.id;
}

async function send(id: number, at: string) {
  await run(env.DB, "UPDATE contracts SET status = 'sent', sent_at = ?, sent_pdf_r2_key = 'k', sent_pdf_sha256 = 'h' WHERE id = ?", at, id);
}

beforeAll(async () => {
  readKey = (await makeKey('read')).key;
  writeKey = (await makeKey('write')).key;
  const bapp = businessesApp();
  await okIn(bapp, OWNER, null, 'GET', '/businesses');
  const b2 = (await okIn(bapp, OWNER, 1, 'POST', '/businesses', { entityType: 'company', nameEn: 'Contracts Other Ltd', nameHe: 'אחר', taxId: '515555555', addressEn: 'Eilat' })).businessId;
  const otherClient = (await okIn(bapp, OWNER, b2, 'POST', '/clients', { nameEn: 'Hidden Contract Client', country: 'IL' })).client.id;
  clientId = (await v1('/clients', { key: writeKey, method: 'POST', body: { nameEn: 'Contract Client', email: 'contracts@example.com' } })).body.id;

  const t1 = await template(1);
  draftId = await draft(1, clientId, t1, 'Draft work order');
  sentId = await draft(1, clientId, t1, 'Sent work order');
  await send(sentId, '2026-12-07T10:00:00.000Z');
  signedId = await draft(1, clientId, t1, 'Signed work order');
  await send(signedId, '2026-12-06T09:00:00.000Z');
  await run(env.DB, "UPDATE contracts SET status = 'signed', signed_at = '2026-12-08T08:00:00.000Z', signed_pdf_r2_key = 's', signed_pdf_sha256 = 'sh' WHERE id = ?", signedId);

  const t2 = await template(b2);
  otherId = await draft(b2, otherClient, t2, 'Other business work order');
  await send(otherId, '2026-12-07T11:00:00.000Z');
});

describe('R60: GET /v1/contracts', () => {
  it('lists contracts whose status changed since a time, oldest change first, with the fee per currency', async () => {
    const r = await v1(`/contracts?updatedSince=${encodeURIComponent('2026-12-07T00:00:00Z')}`, { key: readKey });
    expect(r.status).toBe(200);
    const ids = r.body.data.map((c: any) => c.id);
    expect(ids.indexOf(sentId)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(sentId)).toBeLessThan(ids.indexOf(signedId));
    const signed = r.body.data.find((c: any) => c.id === signedId);
    expect(signed).toMatchObject({
      kind: 'work_order',
      title: 'Signed work order',
      status: 'signed',
      clientId,
      signerName: 'Dana Cohen',
      signerEmail: 'dana@acme.example',
      sentAt: '2026-12-06T09:00:00.000Z',
      signedAt: '2026-12-08T08:00:00.000Z',
      statusChangedAt: '2026-12-08T08:00:00.000Z',
      includedTemplateId: null,
    });
    expect(signed.fees).toEqual([
      { currency: 'ILS', amountMinor: 1500000 },
      { currency: 'USD', amountMinor: 50000 },
    ]);
    expect(signed).not.toHaveProperty('fieldValues');
    expect(JSON.stringify(signed)).not.toContain('Paid media');
  });

  it('a later time returns nothing, and a bad time is a 422', async () => {
    const later = await v1(`/contracts?updatedSince=${encodeURIComponent('2027-01-01T00:00:00Z')}`, { key: readKey });
    expect(later.body).toEqual({ data: [], hasMore: false });
    expect((await v1('/contracts?updatedSince=yesterday', { key: readKey })).status).toBe(422);
  });

  it('a contract of another business never shows', async () => {
    const all = await v1('/contracts?limit=200', { key: readKey });
    expect(all.body.data.map((c: any) => c.id)).not.toContain(otherId);
    expect((await v1(`/contracts/${otherId}`, { key: readKey })).status).toBe(404);
  });

  it('a draft shows status draft', async () => {
    const r = await v1(`/contracts/${draftId}`, { key: readKey });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: draftId, status: 'draft', sentAt: null, signedAt: null });
  });

  it('a write action on contracts is refused, even with a write key', async () => {
    for (const [method, path] of [
      ['POST', '/contracts'],
      ['PATCH', `/contracts/${sentId}`],
      ['DELETE', `/contracts/${sentId}`],
      ['POST', `/contracts/${sentId}/send`],
    ] as const) {
      const r = await v1(path, { key: writeKey, method, body: {} });
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('read_only');
    }
    expect((await first<{ status: string }>(env.DB, 'SELECT status FROM contracts WHERE id = ?', sentId))!.status).toBe('sent');
  });

  it('pages with limit and hasMore', async () => {
    const r = await v1(`/contracts?limit=1&updatedSince=${encodeURIComponent('2026-01-01T00:00:00Z')}`, { key: readKey });
    expect(r.body.data).toHaveLength(1);
    expect(r.body.hasMore).toBe(true);
  });
});

describe('R60: MCP list_contracts', () => {
  it('returns the same rows as /v1, for its own business only', async () => {
    const mcpEnv = { db: env.DB, actor: { userId: null, email: 'test', role: 'owner' as const, ip: null, userAgent: null }, businessId: 1 };
    const out = (await findTool('list_contracts')!.handler(mcpEnv, { updatedSince: '2026-12-07T00:00:00Z' })) as { data: { id: number }[] };
    const ids = out.data.map((c) => c.id);
    expect(ids).toContain(signedId);
    expect(ids).not.toContain(otherId);
  });
});
