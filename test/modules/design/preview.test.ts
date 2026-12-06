import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/index';
import { createDesignModule } from '../../../src/modules/design';
import { defaultSpec } from '../../../src/modules/design/schema';
import { FakePdfEngine } from '../../../src/modules/pdf/engine';
import { api } from './helpers';

/** R50 task 4: the live preview, the sample PDF and the background image upload. */

const spec = { ...defaultSpec(), colors: { ...defaultSpec().colors, accent: '#aa3311' }, footer: { en: 'Preview footer', he: 'שורת תחתית' } };

describe('R50 design preview', () => {
  it('renders each group in HTML with the unsaved design, in both languages', async () => {
    for (const group of ['quotes', 'requests', 'tax', 'contracts'] as const) {
      for (const lang of ['en', 'he'] as const) {
        const res = await api('POST', '/preview', { spec, group, lang });
        expect(res.status, `${group} ${lang}`).toBe(200);
        expect(res.headers.get('content-type')).toContain('text/html');
        expect(res.body).toContain('#aa3311');
        expect(res.body).toContain(lang === 'he' ? 'שורת תחתית' : 'Preview footer');
      }
    }
  });

  it('refuses a bad spec, with no raw CSS anywhere', async () => {
    const bad = await api('POST', '/preview', { spec: { ...spec, colors: { ...spec.colors, accent: 'red; background: url(x)' } }, group: 'tax', lang: 'en' });
    expect(bad.status).toBe(400);
    expect((await api('POST', '/preview', { spec, group: 'tax', lang: 'en', css: 'body{}' })).status).toBe(400);
  });

  it('renders one sample PDF on request', async () => {
    const engine = new FakePdfEngine();
    const app = createApp({ modules: [createDesignModule({ engineFor: () => engine })] });
    const res = await app.request('/api/design/preview/pdf', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec, group: 'quotes', lang: 'en' }) }, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    // The fake engine returns the HTML it was given as the PDF bytes.
    expect(await res.text()).toContain('#aa3311');
  });

  it('takes a PNG or JPG background image, 5 MB at most, and refuses anything else', async () => {
    const upload = async (bytes: Uint8Array) => {
      const form = new FormData();
      form.set('file', new File([bytes], 'bg.png'));
      const res = await createApp().request('/api/design/images', { method: 'POST', body: form }, env);
      return { status: res.status, body: (await res.json()) as any };
    };
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);
    const ok = await upload(png);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ type: 'image/png', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(await env.FILES.head(`design/images/${ok.body.sha256}.png`)).not.toBeNull();
    expect((await upload(png)).status).toBe(201);
    expect((await upload(new Uint8Array([1, 2, 3]))).status).toBe(400);
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect((await upload(big)).status).toBe(400);
  });
});
