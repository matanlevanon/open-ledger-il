import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { finalizeDocument } from '../../../src/core/numbering';
import { createApp } from '../../../src/index';
import { opsModule } from '../../../src/modules/ops';
import { sendingModule } from '../../../src/modules/sending';
import { signShareCode } from '../../../src/modules/sending/share-page';
import { insertPaymentRequest, insertSendingClient } from '../../fixtures/sending/db';
import { OWNER_ACTOR, db } from '../../helpers';

const app = createApp({ modules: [opsModule, sendingModule] });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

function imageForm(bytes: Uint8Array, type: string, name = 'logo'): FormData {
  const form = new FormData();
  form.append('file', new File([bytes], name, { type }));
  return form;
}

const call = (method: string, path: string, body?: BodyInit) =>
  app.request(path, { method, body }, { ...env, DEV_AUTH_EMAIL: 'owner@example.com' });

function expectFileHeaders(res: Response) {
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
}

describe('R80 task 1: uploaded files cannot run script', () => {
  it('an SVG logo upload is refused', async () => {
    const res = await call('POST', '/api/ops/business/logo', imageForm(SVG, 'image/svg+xml', 'logo.svg'));
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain('Use a PNG, JPEG or WebP file.');
  });

  it('a file claiming PNG with an SVG body is refused', async () => {
    const res = await call('POST', '/api/ops/business/signature', imageForm(SVG, 'image/png', 'sig.png'));
    expect(res.status).toBe(400);
  });

  it('a real PNG is stored as image/png whatever the browser claimed', async () => {
    const res = await call('POST', '/api/ops/business/logo', imageForm(PNG, 'image/gif'));
    expect(res.status).toBe(200);
    const served = await call('GET', '/api/ops/business/logo');
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(served.headers.get('content-disposition')).toMatch(/^inline; filename\*=UTF-8''/);
    expectFileHeaders(served);
    await served.arrayBuffer();
  });

  it('a logo stored as SVG before R80 is served with nosniff and the sandbox CSP', async () => {
    const key = `business/logo-legacy-${Date.now()}.svg`;
    await env.FILES.put(key, SVG, { httpMetadata: { contentType: 'image/svg+xml' } });
    await env.DB.prepare('UPDATE businesses SET logo_r2_key = ? WHERE id = 1').bind(key).run();
    const res = await call('GET', '/api/ops/business/logo');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
    expectFileHeaders(res);
    await res.arrayBuffer();
  });

  it('the public logo route returns nosniff and the sandbox CSP', async () => {
    const key = `business/logo-public-${Date.now()}.svg`;
    await env.FILES.put(key, SVG, { httpMetadata: { contentType: 'image/svg+xml' } });
    await env.DB.prepare('UPDATE businesses SET logo_r2_key = ? WHERE id = 1').bind(key).run();
    const clientId = await insertSendingClient();
    const docId = await insertPaymentRequest(clientId);
    await finalizeDocument(db(), docId, { actor: OWNER_ACTOR });
    const { code } = await signShareCode(env, docId);
    const res = await app.request(`/api/sending/public/d/${code}/logo`, {}, env);
    expect(res.status).toBe(200);
    expectFileHeaders(res);
    await res.arrayBuffer();
  });

  it('an expense upload outside the allowlist is refused', async () => {
    const { buildApp } = await import('../expenses/helpers');
    const expenses = buildApp();
    const form = new FormData();
    form.append('file', new File(['<html><script></script></html>'], 'receipt.html', { type: 'application/pdf' }));
    const res = await expenses.request('/api/expenses/upload', { method: 'POST', body: form }, env);
    expect(res.status).toBe(400);
  });
});
