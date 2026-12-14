import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { ownersShared } from '../../../src/core/auth';
import { createApp } from '../../../src/index';
import { modules } from '../../../src/modules';

/** R80 task 6: the owner of one business stays inside it. */

const app = createApp({ modules });
const OWNER = 'owner@example.com';
const BOB = 'noauto-bob-r80@example.com';
const CPA = 'noauto-cpa-r80@example.com';
const B = 802;

async function as(email: string, method: string, path: string, body?: unknown, businessId?: number) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (businessId !== undefined) headers['X-Business-Id'] = String(businessId);
  return app.request(
    `/api${path}`,
    { method, headers, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, DEV_AUTH_EMAIL: email },
  );
}

const today = () => new Date().toISOString().slice(0, 10);

describe('R80: a single-owner Ledger behaves as before', () => {
  it('the owner is a Ledger admin and mints the Ledger-wide token', async () => {
    const me = (await (await as(OWNER, 'GET', '/me')).json()) as { user: { ledgerAdmin: boolean } };
    expect(me.user.ledgerAdmin).toBe(true);
    expect(await ownersShared(env.DB, today())).toBe(true);
    expect((await as(OWNER, 'POST', '/settings/mcp/token', {})).status).toBe(201);
    const row = await env.DB.prepare('SELECT business_id FROM mcp_tokens WHERE revoked_at IS NULL ORDER BY id DESC LIMIT 1').first<{ business_id: number | null }>();
    expect(row?.business_id).toBeNull();
  });
});

describe('R80: business B has another owner', () => {
  let cpaId: number;

  beforeAll(async () => {
    await env.DB.prepare("INSERT INTO businesses (id, name_en, name_he, entity_type) VALUES (?, 'Bob Ltd', 'בוב', 'company')").bind(B).run();
    const bobId = (await env.DB.prepare("INSERT INTO users (email, role) VALUES (?, 'owner') RETURNING id").bind(BOB).first<{ id: number }>())!.id;
    await env.DB.prepare("INSERT INTO user_businesses (user_id, business_id, role) VALUES (?, ?, 'owner')").bind(bobId, B).run();
    // Bob also helps on business 1 as an assistant.
    await env.DB.prepare("INSERT INTO user_businesses (user_id, business_id, role) VALUES (?, 1, 'assistant')").bind(bobId).run();
    cpaId = (await env.DB.prepare("INSERT INTO users (email, role, access_ends_on) VALUES (?, 'accountant', '2099-12-31') RETURNING id").bind(CPA).first<{ id: number }>())!.id;
    for (const businessId of [1, B]) {
      await env.DB.prepare("INSERT INTO user_businesses (user_id, business_id, role, ends_at) VALUES (?, ?, 'accountant', '2099-12-31')").bind(cpaId, businessId).run();
      await env.DB.prepare("INSERT INTO user_features (user_id, business_id, feature, enabled) VALUES (?, ?, 'reports', 1)").bind(cpaId, businessId).run();
    }
  });

  it('owners differ, so only a Ledger admin acts on the whole Ledger', async () => {
    expect(await ownersShared(env.DB, today())).toBe(false);
    const bob = (await (await as(BOB, 'GET', '/me', undefined, B)).json()) as { user: { ledgerAdmin: boolean } };
    expect(bob.user.ledgerAdmin).toBe(false);
    const owner = (await (await as(OWNER, 'GET', '/me', undefined, 1)).json()) as { user: { ledgerAdmin: boolean } };
    expect(owner.user.ledgerAdmin).toBe(true);
  });

  it("Bob's switch change reaches business B only", async () => {
    const res = await as(BOB, 'PATCH', `/access/users/${cpaId}`, { features: { reports: false } }, B);
    expect(res.status).toBe(200);
    const rows = await env.DB.prepare('SELECT business_id, enabled FROM user_features WHERE user_id = ? AND feature = ? ORDER BY business_id').bind(cpaId, 'reports').all<{ business_id: number; enabled: number }>();
    expect(rows.results).toEqual([
      { business_id: 1, enabled: 1 },
      { business_id: B, enabled: 0 },
    ]);
    // The accountant still has Reports on business 1.
    const me = (await (await as(CPA, 'GET', '/me', undefined, 1)).json()) as { user: { features: string[] } };
    expect(me.user.features).toContain('reports');
  });

  it("Bob's end date locks the accountant out of B only", async () => {
    const res = await as(BOB, 'PATCH', `/access/users/${cpaId}`, { accessEndsOn: '2030-01-01' }, B);
    expect(res.status).toBe(200);
    const user = await env.DB.prepare('SELECT access_ends_on, active FROM users WHERE id = ?').bind(cpaId).first<{ access_ends_on: string; active: number }>();
    expect(user).toEqual({ access_ends_on: '2099-12-31', active: 1 });
    const grants = await env.DB.prepare('SELECT business_id, ends_at FROM user_businesses WHERE user_id = ? ORDER BY business_id').bind(cpaId).all<{ business_id: number; ends_at: string }>();
    expect(grants.results).toEqual([
      { business_id: 1, ends_at: '2099-12-31' },
      { business_id: B, ends_at: '2030-01-01' },
    ]);
  });

  it('Bob mints a token for business B, never the Ledger-wide one', async () => {
    const before = await env.DB.prepare('SELECT id FROM mcp_tokens WHERE revoked_at IS NULL AND business_id IS NULL').first<{ id: number }>();
    const res = await as(BOB, 'POST', '/settings/mcp/token', { scope: 'ledger' }, B);
    expect(res.status).toBe(201);
    const latest = await env.DB.prepare('SELECT business_id FROM mcp_tokens ORDER BY id DESC LIMIT 1').first<{ business_id: number | null }>();
    expect(latest?.business_id).toBe(B);
    const after = await env.DB.prepare('SELECT id FROM mcp_tokens WHERE revoked_at IS NULL AND business_id IS NULL').first<{ id: number }>();
    expect(after?.id).toBe(before?.id);
    // The Ledger-wide switch stays with the Ledger admin.
    expect((await as(BOB, 'POST', '/settings/mcp/enabled', { enabled: false }, B)).status).toBe(403);
  });

  it('Bob cannot mark business 1 moved out', async () => {
    const res = await as(BOB, 'POST', '/businesses/1/moved-out', { confirmName: 'x' }, B);
    expect(res.status).toBe(403);
    const asAssistant = await as(BOB, 'POST', '/businesses/1/moved-out', { confirmName: 'x' }, 1);
    expect(asAssistant.status).toBe(403);
    // Even as a Ledger admin, Bob is not an owner of business 1.
    await env.DB.prepare('UPDATE users SET is_ledger_admin = 1 WHERE email = ?').bind(BOB).run();
    const asAdmin = await as(BOB, 'POST', '/businesses/1/moved-out', { confirmName: 'x' }, B);
    expect(asAdmin.status).toBe(403);
    expect(((await asAdmin.json()) as { error: { message: string } }).error.message).toBe('Only an owner of that business can do this.');
    await env.DB.prepare('UPDATE users SET is_ledger_admin = 0 WHERE email = ?').bind(BOB).run();
  });

  it('the Ledger admin still writes the account fields', async () => {
    const res = await as(OWNER, 'PATCH', `/access/users/${cpaId}`, { accessEndsOn: '2098-12-31' }, 1);
    expect(res.status).toBe(200);
    const user = await env.DB.prepare('SELECT access_ends_on FROM users WHERE id = ?').bind(cpaId).first<{ access_ends_on: string }>();
    expect(user?.access_ends_on).toBe('2098-12-31');
  });
});
