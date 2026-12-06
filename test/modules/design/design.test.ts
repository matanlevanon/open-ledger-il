import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { first } from '../../../src/core/db';
import { defaultSpec, designSpec, groupForDocument } from '../../../src/modules/design';
import { designForGroup } from '../../../src/modules/design/service';
import { api } from './helpers';

/** R50 task 1: the design model, the group table, export and import. */

describe('design schema', () => {
  it('accepts the default and refuses unknown keys, bad colours and raw CSS', () => {
    expect(designSpec.parse(defaultSpec())).toEqual(defaultSpec());
    expect(designSpec.safeParse({ ...defaultSpec(), css: 'body{}' }).success).toBe(false);
    expect(designSpec.safeParse({ ...defaultSpec(), colors: { ...defaultSpec().colors, accent: 'red' } }).success).toBe(false);
    expect(designSpec.safeParse({ ...defaultSpec(), colors: { ...defaultSpec().colors, accent: '#fff;}body{' } }).success).toBe(false);
    expect(designSpec.safeParse({ ...defaultSpec(), fonts: { ...defaultSpec().fonts, body: { family: "x'}", weight: 'regular' } } }).success).toBe(false);
    expect(designSpec.safeParse({ ...defaultSpec(), footer: { en: 'line\nbreak', he: '' } }).success).toBe(false);
  });

  it('maps every document type to its group', () => {
    expect(groupForDocument('QT', 'quote')).toBe('quotes');
    for (const t of ['PR', 'PF', '300', '332']) expect(groupForDocument(t, 'demand')).toBe('requests');
    for (const [t, k] of [['400', 'receipt'], ['405', 'credit'], ['305', 'invoice'], ['320', 'invoice_receipt'], ['330', 'credit_invoice']])
      expect(groupForDocument(t!, k!)).toBe('tax');
  });
});

describe('/api/design', () => {
  it('creates, renames, duplicates and archives a design', async () => {
    const created = await api('POST', '/', { name: 'Elegant' });
    expect(created.status).toBe(201);
    const id = created.body.id;
    expect(created.body.designs.find((d: any) => d.id === id).spec).toEqual(defaultSpec());

    const spec = { ...defaultSpec(), table: 'striped', colors: { ...defaultSpec().colors, accent: '#8a6d3b' } };
    const updated = await api('PATCH', `/${id}`, { name: 'Elegant gold', spec });
    expect(updated.status).toBe(200);
    expect(updated.body.designs.find((d: any) => d.id === id)).toMatchObject({ name: 'Elegant gold', spec });

    const copy = await api('POST', `/${id}/duplicate`);
    expect(copy.body.designs.find((d: any) => d.id === copy.body.id)).toMatchObject({ name: 'Elegant gold (copy)', spec });

    const archived = await api('POST', `/${copy.body.id}/archive`);
    expect(archived.body.designs.find((d: any) => d.id === copy.body.id).archivedAt).not.toBeNull();
    expect((await api('PATCH', `/${copy.body.id}`, { name: 'x' })).status).toBe(400);
  });

  it('refuses raw CSS and unknown keys through the API', async () => {
    const res = await api('POST', '/', { name: 'Bad', spec: { ...defaultSpec(), extra: 'x' } });
    expect(res.status).toBe(400);
  });

  it('picks the design of a group, else the default, else none', async () => {
    const a = (await api('POST', '/', { name: 'Default look' })).body.id;
    const b = (await api('POST', '/', { name: 'Proposal look', spec: { ...defaultSpec(), totals: 'filled' } })).body.id;
    expect((await api('PUT', '/assignments', { defaultId: null, groups: { quotes: null, requests: null, tax: null, contracts: null } })).status).toBe(200);
    expect(await designForGroup(env.DB, 1, 'tax')).toBeNull();

    const res = await api('PUT', '/assignments', { defaultId: a, groups: { contracts: b } });
    expect(res.body).toMatchObject({ defaultId: a, groups: { contracts: b, tax: null } });
    expect((await designForGroup(env.DB, 1, 'tax'))?.id).toBe(a);
    const contracts = await designForGroup(env.DB, 1, 'contracts');
    expect(contracts?.id).toBe(b);
    expect(contracts?.hash).toMatch(/^[0-9a-f]{64}$/);

    // Archiving the group's design falls back to the default.
    await api('POST', `/${b}/archive`);
    expect((await designForGroup(env.DB, 1, 'contracts'))?.id).toBe(a);
    // Archiving the default falls back to today's look.
    await api('POST', `/${a}/archive`);
    expect(await designForGroup(env.DB, 1, 'contracts')).toBeNull();
  });

  it('exports a design as one file and imports it back, refusing a changed file', async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    const digest = await crypto.subtle.digest('SHA-256', png);
    const sha = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    await env.FILES.put(`design/images/${sha}.png`, png);
    const spec = { ...defaultSpec(), background: { kind: 'images', fill: '#ffffff', panel: '#ffffff', first: { sha256: sha, type: 'image/png' }, rest: null } };
    const id = (await api('POST', '/', { name: 'Exported', spec })).body.id;

    const exported = await api('GET', `/${id}/export`);
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-disposition')).toContain('.oldesign');
    expect(exported.body).toMatchObject({ format: 'open-ledger-design', version: 1, name: 'Exported', design: spec });
    expect(exported.body.images).toHaveLength(1);

    const imported = await api('POST', '/import', exported.body);
    expect(imported.status).toBe(201);
    expect(imported.body.designs.find((d: any) => d.id === imported.body.id)).toMatchObject({ name: 'Exported', spec });

    const changed = await api('POST', '/import', { ...exported.body, name: 'Changed' });
    expect(changed.status).toBe(400);
    const unknown = await api('POST', '/import', { ...exported.body, script: 'x' });
    expect(unknown.status).toBe(400);
  });

  it('scopes every row by business', async () => {
    const id = (await api('POST', '/', { name: 'Business one only' })).body.id;
    const row = await first<{ business_id: number }>(env.DB, 'SELECT business_id FROM document_designs WHERE id = ?', id);
    expect(row?.business_id).toBe(1);
  });
});
