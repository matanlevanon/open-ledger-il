import { beforeEach, describe, expect, it } from 'vitest';
import { FAKE_LOGO_HOST } from '../../../src/modules/financy/fake';
import { clearLogoList } from '../../../src/modules/financy/logos';
import { FakeFinancy, connect, env, fenv, financyApp, resetFinancy } from './helpers';

/** Bank and card logos from Financy's provider list, served by the Ledger's own server. */

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const provider = (id: string, image: string) => ({ providerFriendlyId: id, image });

async function setup() {
  const fake = new FakeFinancy();
  const { app } = financyApp(fake);
  await connect(app);
  const get = async (id: string) => {
    const res = await app.request(`/api/financy/logos/${id}`, {}, fenv);
    return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) };
  };
  return { fake, get };
}

describe('provider logos', () => {
  beforeEach(async () => {
    clearLogoList();
    await resetFinancy();
    for (const id of ['hapoalim', 'isracard']) await env.FILES.delete(`financy-logos/${id}`);
  });

  it('serves the logo, and reads it from Financy once', async () => {
    const { fake, get } = await setup();
    fake.providers = [provider('hapoalim', `${FAKE_LOGO_HOST}/h.png`)];
    fake.images = { '/h.png': PNG };
    const first = await get('hapoalim');
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/png');
    expect(first.headers.get('content-security-policy')).toContain('sandbox');
    expect(first.bytes).toEqual(PNG);
    expect((await get('hapoalim')).status).toBe(200);
    expect(fake.calls.filter((c) => c === '/h.png')).toHaveLength(1);
  });

  it('takes an SVG, and refuses a page, a plain http address and a file that is too big', async () => {
    const { fake, get } = await setup();
    fake.providers = [provider('hapoalim', `${FAKE_LOGO_HOST}/a`), provider('isracard', `${FAKE_LOGO_HOST}/b`)];
    fake.images = { '/a': '<svg xmlns="http://www.w3.org/2000/svg"/>', '/b': '<html><svg></svg></html>' };
    expect((await get('hapoalim')).headers.get('content-type')).toBe('image/svg+xml');
    expect((await get('isracard')).status).toBe(404);
    const big = new Uint8Array(300 * 1024);
    big.set(PNG);
    fake.images['/b'] = big;
    expect((await get('isracard')).status).toBe(404);
    clearLogoList();
    fake.providers = [provider('isracard', 'http://logos.example.test/b')];
    expect((await get('isracard')).status).toBe(404);
  });

  it('answers 404 for a provider with no account here, a missing image and a Financy error', async () => {
    const { fake, get } = await setup();
    fake.providers = [provider('leumi', `${FAKE_LOGO_HOST}/l.png`), provider('hapoalim', `${FAKE_LOGO_HOST}/none.png`)];
    fake.images = { '/l.png': PNG };
    expect((await get('leumi')).status).toBe(404);
    expect((await get('hapoalim')).status).toBe(404);
    clearLogoList();
    fake.mode = 'busy';
    expect((await get('isracard')).status).toBe(404);
  });
});
