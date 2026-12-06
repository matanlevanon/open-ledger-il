import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { first } from '../../../src/core/db';
import { finalizeDocument } from '../../../src/core/numbering';
import { activeAddons, hasAddon, varAddonSource } from '../../../src/modules/addons';
import { defaultSpec } from '../../../src/modules/design/schema';
import { FakePdfEngine } from '../../../src/modules/pdf/engine';
import { renderAndStore } from '../../../src/modules/pdf/store';
import { insertDocument } from '../../fixtures/pdf/db';
import { OWNER_ACTOR, db, makeSeries } from '../../helpers';
import { api } from '../design/helpers';

/** R50 task 5: the add-on gate. The ADDONS variable is the one source in this run. */

const OFF = { ADDONS: '' };

describe('R50 add-on source', () => {
  it('reads ADDONS as a comma separated list and ignores unknown names', async () => {
    expect(await varAddonSource.addons({ ADDONS: ' Design , other' })).toEqual(['design']);
    expect(await varAddonSource.addons({ ADDONS: '' })).toEqual([]);
    expect(await varAddonSource.addons({})).toEqual([]);
  });

  it('the demo turns every add-on on', async () => {
    expect(await hasAddon({ ADDONS: '', DEMO_MODE: '1' }, 'design')).toBe(true);
    expect(await activeAddons({ DEMO_MODE: '1' })).toEqual(['design']);
  });

  it('the test pool turns design on through ADDONS', async () => {
    expect(await hasAddon(env, 'design')).toBe(true);
  });
});

describe('R50 design routes without the add-on', () => {
  it('on: the routes answer and the page state says on', async () => {
    const res = await api('GET', '/');
    expect(res.status).toBe(200);
    expect(res.body.addon).toEqual({ on: true });
  });

  it('off: only the page state answers, every other route is 402 addon_required', async () => {
    const state = await api('GET', '/', undefined, OFF);
    expect(state.status).toBe(200);
    expect(state.body.addon).toEqual({ on: false });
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
