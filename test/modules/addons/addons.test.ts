import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { first, run } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { createApp } from '../../../src/index';
import { activeAddons, addonStatus, defaultAddonSources, hasAddon, useAddonSourcesForTests } from '../../../src/modules/addons';
import { GRANT_SETTING, brokerAddons, refreshGrant, trustAddonKeyForTests } from '../../../src/modules/addons/broker';
import { ADDON_GRANT_PUBLIC_KEY, checkGrant } from '../../../src/modules/addons/grant';
import { defaultSpec } from '../../../src/modules/design/schema';
import { FakePdfEngine } from '../../../src/modules/pdf/engine';
import { renderAndStore } from '../../../src/modules/pdf/store';
import { testAddonSource } from '../../addons-on';
import { insertDocument } from '../../fixtures/pdf/db';
import { OWNER_ACTOR, db, makeSeries } from '../../helpers';
import { api } from '../design/helpers';

/**
 * R51: Document design is a switch on the licence key. The Ledger trusts only a grant signed by the
 * shop's key, unexpired, naming this business and account. A variable, a setting or another broker
 * address never turns it on.
 */

const ACCOUNT = 'c'.repeat(32);
const BROKER = { ITA_BROKER_URL: 'https://broker.example.test', ITA_BROKER_CLIENT: 'ledger-test', ITA_BROKER_KEY: 'client-key' };
const NOW = new Date('2026-12-07T10:00:00.000Z');
const DAY = 86_400_000;

const enc = new TextEncoder();
const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const b64url = (bytes: ArrayBuffer | Uint8Array) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let shopKey: CryptoKeyPair;
let otherKey: CryptoKeyPair;
let publicKey: string;
let taxId: string;

async function pair() {
  return (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
}

async function sign(payload: Record<string, unknown>, key = shopKey.privateKey) {
  const text = b64url(enc.encode(JSON.stringify(payload)));
  return { alg: 'Ed25519' as const, payload: text, signature: b64url(await crypto.subtle.sign({ name: 'Ed25519' }, key, enc.encode(text))) };
}

const payload = (over: Record<string, unknown> = {}) => ({
  licenceId: 7,
  accountId: ACCOUNT,
  taxId,
  addons: ['design'],
  issuedAt: NOW.toISOString(),
  expiresAt: new Date(NOW.getTime() + 35 * DAY).toISOString(),
  ...over,
});

async function storeGrant(grant: unknown) {
  const at = NOW.toISOString();
  await run(env.DB, 'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', GRANT_SETTING, JSON.stringify({ grant, fetchedAt: at, checkedAt: at, error: null }), at);
}

const ledger = (over: Record<string, unknown> = {}) => ({ ...env, CF_ACCOUNT_ID: ACCOUNT, ...over });
const onNow = (over: Record<string, unknown> = {}, now = NOW) => brokerAddons(ledger(over), now);

/** A broker that answers /addons with the given body, or fails. */
function broker(body: unknown, status = 200) {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) });
    if (status === 0) throw new TypeError('fetch failed');
    return Response.json(body, { status });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

beforeAll(async () => {
  shopKey = await pair();
  otherKey = await pair();
  publicKey = b64((await crypto.subtle.exportKey('raw', shopKey.publicKey)) as ArrayBuffer);
  taxId = (await first<{ tax_id: string }>(env.DB, 'SELECT tax_id FROM businesses WHERE id = 1'))!.tax_id;
  expect(taxId).toMatch(/^\d{9}$/);
});

describe('R51 the signed grant, with the real sources', () => {
  beforeAll(() => {
    useAddonSourcesForTests(null);
    trustAddonKeyForTests(publicKey);
  });
  afterAll(() => {
    trustAddonKeyForTests(null);
    useAddonSourcesForTests([testAddonSource]);
  });
  beforeEach(async () => {
    await run(env.DB, 'DELETE FROM settings WHERE key = ?', GRANT_SETTING);
  });

  it('no grant: off', async () => {
    expect(await hasAddon(ledger(), 'design')).toBe(false);
  });

  it('a valid grant: on', async () => {
    await storeGrant(await sign(payload()));
    expect(await onNow()).toEqual(['design']);
  });

  it('a bad signature: off', async () => {
    const good = await sign(payload());
    const forged = await sign(payload(), otherKey.privateKey);
    await storeGrant({ ...good, signature: forged.signature });
    expect(await onNow()).toEqual([]);
    // A payload changed after signing fails too.
    await storeGrant({ ...good, payload: (await sign(payload({ addons: ['design', 'more'] }))).payload.slice(0, -2) + 'AA' });
    expect(await onNow()).toEqual([]);
  });

  it('expired: off, and a grant runs out on its date', async () => {
    await storeGrant(await sign(payload({ expiresAt: new Date(NOW.getTime() - 1).toISOString() })));
    expect(await onNow()).toEqual([]);
    await storeGrant(await sign(payload()));
    expect(await onNow({}, new Date(NOW.getTime() + 34 * DAY))).toEqual(['design']);
    expect(await onNow({}, new Date(NOW.getTime() + 35 * DAY))).toEqual([]);
  });

  it('another tax id: off', async () => {
    await storeGrant(await sign(payload({ taxId: '000000018' })));
    expect(await onNow()).toEqual([]);
  });

  it('another account: off. Without CF_ACCOUNT_ID the broker checks the account', async () => {
    await storeGrant(await sign(payload({ accountId: 'd'.repeat(32) })));
    expect(await onNow()).toEqual([]);
    expect(await onNow({ CF_ACCOUNT_ID: '' })).toEqual(['design']);
  });

  it('the built-in key is the only key, and an empty one trusts nothing', async () => {
    expect(ADDON_GRANT_PUBLIC_KEY).toBe('');
    const grant = await sign(payload());
    expect(await checkGrant(grant, '', { taxId, accountId: ACCOUNT, now: NOW })).toEqual({ ok: false, reason: 'no_key' });
    expect((await checkGrant(grant, publicKey, { taxId, accountId: ACCOUNT, now: NOW })).ok).toBe(true);
  });

  it('a set ADDONS variable has no effect', async () => {
    expect(await activeAddons(ledger({ ADDONS: 'design' }))).toEqual([]);
    expect(await hasAddon(ledger({ ADDONS: 'design', ADDON: 'design', DESIGN: '1' }), 'design')).toBe(false);
  });

  it('a setting written in the app has no effect without a valid signature', async () => {
    await run(env.DB, "INSERT INTO settings (key, value) VALUES ('addons', 'design') ON CONFLICT (key) DO UPDATE SET value = excluded.value");
    await storeGrant({ alg: 'Ed25519', payload: b64url(enc.encode(JSON.stringify(payload()))), signature: '' });
    expect(await hasAddon(ledger(), 'design')).toBe(false);
    await run(env.DB, "DELETE FROM settings WHERE key = 'addons'");
  });

  it('the demo: on', async () => {
    expect(await activeAddons({ ...ledger(), DEMO_MODE: '1' })).toEqual(['design']);
  });

  it('the sources a Ledger uses are the broker alone', () => {
    expect(defaultAddonSources).toHaveLength(1);
  });
});

describe('R51 asking the broker', () => {
  beforeAll(() => {
    useAddonSourcesForTests(null);
    trustAddonKeyForTests(publicKey);
  });
  afterAll(() => {
    trustAddonKeyForTests(null);
    useAddonSourcesForTests([testAddonSource]);
  });
  beforeEach(async () => {
    await run(env.DB, 'DELETE FROM settings WHERE key = ?', GRANT_SETTING);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the broker client name and key, and stores the grant', async () => {
    const b = broker({ addons: ['design'], grant: await sign(payload()) });
    expect(await refreshGrant(ledger(BROKER), { fetch: b.fetch, now: NOW })).toEqual({ status: 'ok', addons: ['design'] });
    expect(b.calls[0]!.url).toBe('https://broker.example.test/addons');
    expect(b.calls[0]!.headers.get('X-Ita-Client')).toBe('ledger-test');
    expect(b.calls[0]!.headers.get('X-Ita-Client-Key')).toBe('client-key');
    expect(await onNow()).toEqual(['design']);
  });

  it('broker down with a valid unexpired grant: on, and the error is kept', async () => {
    await refreshGrant(ledger(BROKER), { fetch: broker({ addons: ['design'], grant: await sign(payload()) }).fetch, now: NOW });
    const down = await refreshGrant(ledger(BROKER), { fetch: broker(null, 0).fetch, now: new Date(NOW.getTime() + DAY) });
    expect(down.status).toBe('failed');
    expect(await onNow({}, new Date(NOW.getTime() + DAY))).toEqual(['design']);
    const s = await addonStatus(ledger(), 'design', new Date(NOW.getTime() + DAY));
    expect(s).toMatchObject({ on: true, reason: 'on', error: 'fetch failed' });
  });

  it('broker down until after the expiry: off, with the reason expired', async () => {
    await refreshGrant(ledger(BROKER), { fetch: broker({ addons: ['design'], grant: await sign(payload()) }).fetch, now: NOW });
    const later = new Date(NOW.getTime() + 36 * DAY);
    await refreshGrant(ledger(BROKER), { fetch: broker({}, 503).fetch, now: later });
    expect(await onNow({}, later)).toEqual([]);
    expect(await addonStatus(ledger(), 'design', later)).toMatchObject({ on: false, reason: 'expired' });
  });

  it('the toggle goes off: the next answer turns it off', async () => {
    await refreshGrant(ledger(BROKER), { fetch: broker({ addons: ['design'], grant: await sign(payload()) }).fetch, now: NOW });
    await refreshGrant(ledger(BROKER), { fetch: broker({ addons: [], grant: await sign(payload({ addons: [] })) }).fetch, now: NOW });
    expect(await onNow()).toEqual([]);
    expect(await addonStatus(ledger(), 'design', NOW)).toMatchObject({ on: false, reason: 'not_in_licence' });
  });

  it('no licence at the broker: an unsigned empty answer means the basic set', async () => {
    await refreshGrant(ledger(BROKER), { fetch: broker({ addons: [], grant: null }).fetch, now: NOW });
    expect(await onNow()).toEqual([]);
    expect(await addonStatus(ledger(), 'design', NOW)).toMatchObject({ on: false, reason: 'none' });
  });

  it('a changed ITA_BROKER_URL pointing at another server gets nothing', async () => {
    // That server has no shop key, so whatever it signs does not check.
    const fake = await sign(payload(), otherKey.privateKey);
    const b = broker({ addons: ['design'], grant: fake });
    await refreshGrant(ledger({ ...BROKER, ITA_BROKER_URL: 'https://my-own-broker.example.test' }), { fetch: b.fetch, now: NOW });
    expect(b.calls[0]!.url).toBe('https://my-own-broker.example.test/addons');
    expect(await onNow()).toEqual([]);
    expect(await addonStatus(ledger(), 'design', NOW)).toMatchObject({ on: false, reason: 'invalid' });
    // And an unsigned "addons" list alone does nothing.
    await refreshGrant(ledger(BROKER), { fetch: broker({ addons: ['design'], grant: null }).fetch, now: NOW });
    expect(await onNow()).toEqual([]);
  });

  it('no broker set: nothing is asked', async () => {
    expect(await refreshGrant(ledger(), { fetch: broker({}).fetch, now: NOW })).toEqual({ status: 'no_broker' });
  });

  it('Check again: POST /api/addons/refresh asks at once, owner only', async () => {
    const b = broker({ addons: ['design'], grant: await sign(payload()) });
    vi.stubGlobal('fetch', b.fetch);
    const app = createApp();
    const res = await app.request('/api/addons/refresh', { method: 'POST' }, ledger(BROKER));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', addons: ['design'] });
    expect(b.calls).toHaveLength(1);

    const email = `cpa-${crypto.randomUUID().slice(0, 8)}@example.com`;
    await run(env.DB, `INSERT INTO users (email, role) VALUES (?, 'accountant')`, email);
    const denied = await app.request('/api/addons/refresh', { method: 'POST' }, ledger({ ...BROKER, DEV_AUTH_EMAIL: email }));
    expect(denied.status).toBe(403);
    expect(b.calls).toHaveLength(1);
  });

  it('the design page asks the broker when it opens, at most every 10 minutes', async () => {
    const b = broker({ addons: ['design'], grant: await sign(payload({ expiresAt: new Date(Date.now() + 35 * DAY).toISOString() })) });
    vi.stubGlobal('fetch', b.fetch);
    const first = await api('GET', '/', undefined, ledger(BROKER));
    expect(first.status).toBe(200);
    expect(first.body.addon).toMatchObject({ on: true, reason: 'on' });
    await api('GET', '/', undefined, ledger(BROKER));
    expect(b.calls).toHaveLength(1);
  });
});

describe('R51 design routes without the add-on', () => {
  const OFF = { TEST_ADDONS_OFF: '1' };

  it('on: the routes answer and the page state says on', async () => {
    const res = await api('GET', '/');
    expect(res.status).toBe(200);
    expect(res.body.addon).toMatchObject({ on: true, reason: 'on' });
  });

  it('off: only the page state answers, every other route is 402 addon_required', async () => {
    const state = await api('GET', '/', undefined, OFF);
    expect(state.status).toBe(200);
    expect(state.body.addon).toMatchObject({ on: false });
    const calls: [string, string, unknown?][] = [
      ['POST', '/', { name: 'Blocked' }],
      ['PATCH', '/1', { name: 'x' }],
      ['POST', '/1/duplicate'],
      ['POST', '/1/archive'],
      ['PUT', '/assignments', { groups: {} }],
      ['GET', '/1/export'],
      ['POST', '/import', {}],
      ['GET', '/fonts'],
      ['POST', '/fonts/library/heebo'],
      ['DELETE', '/fonts/custom-x'],
      ['POST', '/preview', { spec: defaultSpec(), group: 'tax', lang: 'en' }],
      ['POST', '/preview/pdf', { spec: defaultSpec(), group: 'tax', lang: 'en' }],
    ];
    for (const [method, path, body] of calls) {
      const res = await api(method, path, body, OFF);
      expect(res.status, `${method} ${path}`).toBe(402);
      expect(res.body.error.code).toBe('addon_required');
      expect(res.body.error.message).toBe('Document design is part of an upgraded licence. Ask MTN to add it to your key.');
    }
  });

  it('removed: designs are kept, new PDFs use the standard look', async () => {
    const id = (await api('POST', '/', { name: 'Kept when off', spec: { ...defaultSpec(), totals: 'filled' } })).body.id;
    await api('PUT', '/assignments', { groups: { tax: id, requests: id, quotes: id } });

    const seriesId = await makeSeries();
    const draftId = await insertDocument(seriesId);
    await finalizeDocument(db(), draftId, { actor: OWNER_ACTOR });
    const stored = await renderAndStore(db(), env.FILES, new FakePdfEngine(), draftId, 'client', { ownerTaxId: null, files: env.FILES, env: { ...env, ...OFF } });
    expect(stored.html).not.toContain('R50 document design');
    const row = await first<{ pdf_hashes: string }>(env.DB, 'SELECT pdf_hashes FROM documents WHERE id = ?', draftId);
    expect(JSON.parse(row!.pdf_hashes).at(-1).designId).toBeUndefined();

    const state = await api('GET', '/', undefined, OFF);
    expect(state.body.designs.some((d: { id: number }) => d.id === id)).toBe(true);
    expect(state.body.groups.tax).toBe(id);
    await api('PUT', '/assignments', { groups: { tax: null, requests: null, quotes: null } });
  });
});
