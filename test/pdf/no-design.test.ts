import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/index';
import { contractDesignCss, designFooterText, documentDesignCss, groupForDocument, loadRenderDesign, loadSnapshotDesign, type RenderDesign } from '../../src/modules/design-hooks';
import { startPro } from '../../src/pro';

/** R51: the public Ledger has no Document design. The hooks stay on their no-op defaults. */

const app = createApp();
const someDesign: RenderDesign = { id: 1, hash: 'h', spec: {}, fontCss: '', headingStack: '', bodyStack: '', firstImage: null, restImage: null };

describe('R51 the basic Ledger', () => {
  it('no design route answers', async () => {
    for (const [method, path] of <[string, string][]>[['GET', '/api/design'], ['POST', '/api/design'], ['GET', '/api/design/fonts'], ['POST', '/api/design/preview']]) {
      const res = await app.request(path, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined }, env);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });

  it('the pro stub adds no module', () => {
    expect(startPro()).toEqual([]);
  });

  it('the design hooks give the standard look', async () => {
    expect(await loadRenderDesign(env.DB, env.FILES, env, 1, 'tax', null)).toBeNull();
    expect(await loadSnapshotDesign(env.DB, env.FILES, 1, { id: 1, hash: 'h', spec: {} })).toBeNull();
    expect(documentDesignCss(someDesign)).toBe('');
    expect(contractDesignCss(someDesign)).toBe('');
    expect(designFooterText(someDesign, 'en')).toBe('');
    expect(designFooterText(null, 'he')).toBe('');
  });

  it('groupForDocument stays public', () => {
    expect(groupForDocument('QT', 'quote')).toBe('quotes');
    expect(groupForDocument('PR', 'demand')).toBe('requests');
    expect(groupForDocument('320', 'receipt')).toBe('tax');
  });
});
