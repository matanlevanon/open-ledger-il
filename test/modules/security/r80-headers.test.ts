import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { appCsp, appCspForHtml, inlineScripts } from '../../../src/core/security-headers';
import { createApp } from '../../../src/index';
import { modules } from '../../../src/modules';

const app = createApp({ modules });
const OWNER = { ...env, DEV_AUTH_EMAIL: 'owner@example.com' };
const INLINE = "(function(){document.documentElement.dataset.theme='light'})();";
const PAGE = `<!doctype html><html><head><script>${INLINE}</script></head><body><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>`;
const ASSETS = { fetch: async () => new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } }) };

function expectBase(res: Response) {
  expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
}

describe('R80 task 2: security headers on every response', () => {
  it('the app HTML carries the app CSP with a hash for its inline script', async () => {
    const res = await app.request('/settings', {}, { ...OWNER, ASSETS });
    expectBase(res);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toBe(await appCspForHtml(PAGE));
    expect(csp).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
    expect(await res.text()).toBe(PAGE);
  });

  it('finds inline scripts only, never a script with a src', () => {
    expect(inlineScripts(PAGE)).toEqual([INLINE]);
    expect(appCsp()).toContain("script-src 'self';");
  });

  it('an /api response carries the base headers', async () => {
    const res = await app.request('/api/health', {}, OWNER);
    expectBase(res);
  });

  it('a /v1 response carries the base headers', async () => {
    const res = await app.request('/v1/openapi.json', {}, env);
    expectBase(res);
  });

  it('a public link carries the base headers, even when the link is bad', async () => {
    const res = await app.request('/api/sending/public/d/not-a-code', {}, env);
    expectBase(res);
  });

  it('a stored file keeps the stricter file policy', async () => {
    const key = `business/logo-r80h-${Date.now()}.png`;
    await env.FILES.put(key, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), { httpMetadata: { contentType: 'image/png' } });
    await env.DB.prepare('UPDATE businesses SET logo_r2_key = ? WHERE id = 1').bind(key).run();
    const res = await app.request('/api/ops/business/logo', {}, OWNER);
    expect(res.status).toBe(200);
    expectBase(res);
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    await res.arrayBuffer();
  });
});
