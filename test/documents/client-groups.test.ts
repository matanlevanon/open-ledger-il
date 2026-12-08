import { env } from 'cloudflare:workers';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { all, first, run } from '../../src/core/db';
import { createApp } from '../../src/index';
import { matchBrandName } from '../../src/modules/clients/brand-match';
import { commitWaveCustomers } from '../../src/modules/import/service';
import { OWNER_ACTOR } from '../helpers';
import { api, clock, ok } from './helpers';
import migration from '../../migrations/5500_client_groups_to_brands.sql?raw';

/**
 * R55 task 1: client groups fold into brands. A group lands on the brand of its name, an unmatched
 * group waits in the Settings, Brands panel, and every way in (form, import, API, MCP)
 * names a brand instead of a group.
 */

/** The 5500 match and move, replayed on data set up the old way. The log table already exists. */
const MOVE = migration.slice(migration.indexOf('CREATE TABLE r55_group_match'));

let mtn = 0;
let ol = 0;

const brandOf = async (id: number) => (await first<{ brand_id: number | null; client_group: string | null }>(env.DB, 'SELECT brand_id, client_group FROM clients WHERE id = ?', id))!;

async function insertClient(name: string, group: string | null, brandId: number | null = null): Promise<number> {
  const res = await run(env.DB, 'INSERT INTO clients (business_id, name_en, client_group, brand_id) VALUES (1, ?, ?, ?)', name, group, brandId);
  return res.lastRowId;
}

beforeAll(async () => {
  mtn = (await first<{ id: number }>(env.DB, 'SELECT id FROM brands WHERE business_id = 1 AND is_default = 1'))!.id;
  await run(env.DB, "UPDATE brands SET name_en = 'MTN' WHERE id = ?", mtn);
  ol = (await run(env.DB, "INSERT INTO brands (business_id, name_en, name_he) VALUES (1, 'Open Ledger IL', 'אופן לדג׳ר')")).lastRowId;
});

beforeEach(() => {
  clock.today = '2026-10-22';
});

describe('R55 the brand match rule', () => {
  it('ignores case and spaces, takes a prefix either way, and prefers an exact name', () => {
    const brands = [
      { id: 1, name_en: 'MTN', name_he: '' },
      { id: 2, name_en: 'Open Ledger IL', name_he: '' },
      { id: 3, name_en: 'MTN Academy', name_he: '' },
    ];
    expect(matchBrandName(brands, 'Open Ledger')).toBe(2);
    expect(matchBrandName(brands, 'openledger')).toBe(2);
    expect(matchBrandName(brands, 'mtn')).toBe(1);
    expect(matchBrandName(brands, 'MTN Academy Plus')).toBe(3);
    expect(matchBrandName(brands, 'Side Studio')).toBeNull();
    expect(matchBrandName(brands, '  ')).toBeNull();
  });
});

describe('R55 migration 5500', () => {
  it('moves each group to the brand of its name, over the R53 backfill, and leaves the rest', async () => {
    const a = await insertClient('Group OL', 'Open Ledger', mtn);
    const b = await insertClient('Group mtn', 'mtn', ol);
    const c = await insertClient('Group Studio', 'Side Studio');
    const d = await insertClient('No group', null, ol);
    for (const sql of MOVE.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(sql).run();
    expect(await brandOf(a)).toEqual({ brand_id: ol, client_group: null });
    expect(await brandOf(b)).toEqual({ brand_id: mtn, client_group: null });
    expect(await brandOf(c)).toEqual({ brand_id: null, client_group: 'Side Studio' });
    expect(await brandOf(d)).toEqual({ brand_id: ol, client_group: null });
    const log = await all<{ client_group: string; brand_id: number | null; clients: number }>(
      env.DB,
      'SELECT client_group, brand_id, clients FROM client_group_brand_log ORDER BY client_group',
    );
    expect(log).toEqual(
      expect.arrayContaining([
        { client_group: 'Open Ledger', brand_id: ol, clients: 1 },
        { client_group: 'mtn', brand_id: mtn, clients: 1 },
        { client_group: 'Side Studio', brand_id: null, clients: 1 },
      ]),
    );
  });
});

describe('R55 the panel of groups with no brand', () => {
  it('lists each group left with its count, and each action settles one', async () => {
    await insertClient('Studio 2', 'Side Studio');
    await insertClient('Studio 1', 'Studio');
    await insertClient('Old 1', 'Old label', ol);
    let groups = (await ok('GET', '/clients/groups')).groups;
    expect(groups).toEqual(
      expect.arrayContaining([
        { name: 'Side Studio', count: 2 },
        { name: 'Studio', count: 1 },
        { name: 'Old label', count: 1 },
      ]),
    );

    const made = await ok('POST', '/clients/groups/create-brand', { group: 'Side Studio' });
    expect(made.moved).toBe(2);
    expect((await first<{ name_en: string }>(env.DB, 'SELECT name_en FROM brands WHERE id = ?', made.brandId))!.name_en).toBe('Side Studio');
    expect(await all(env.DB, "SELECT id FROM clients WHERE name_en IN ('Group Studio', 'Studio 2') AND brand_id = ? AND client_group IS NULL", made.brandId)).toHaveLength(2);

    expect((await api('POST', '/clients/groups/move', { group: 'Studio' })).status).toBe(400);
    const moved = await ok('POST', '/clients/groups/move', { group: 'Studio', brandId: ol });
    expect(moved.moved).toBe(1);

    const dropped = await ok('POST', '/clients/groups/drop', { group: 'Old label' });
    expect(dropped.dropped).toBe(1);
    expect(await first(env.DB, "SELECT brand_id FROM clients WHERE name_en = 'Old 1'")).toEqual({ brand_id: ol });

    groups = (await ok('GET', '/clients/groups')).groups;
    expect(groups).toEqual([]);
    expect((await api('POST', '/clients/groups/drop', { group: 'Old label' })).status).toBe(404);
  });
});

describe('R55 a group given on a client names a brand', () => {
  it('the form and the API: a matching group sets the brand, an unknown one warns and changes nothing', async () => {
    const a = await ok('POST', '/clients', { nameEn: 'Form OL', group: 'open ledger' });
    expect(a.client.brand_id).toBe(ol);
    expect(a.client.client_group).toBeNull();
    expect(a.warnings).toBeUndefined();

    const b = await ok('POST', '/clients', { nameEn: 'Form unknown', group: 'Nowhere Co' });
    expect(b.client.brand_id).toBeNull();
    expect(b.warnings).toEqual(['No brand matches the group "Nowhere Co". The client keeps its brand.']);

    const c = await ok('PATCH', `/clients/${a.client.id}`, { group: 'Nowhere Co' });
    expect(c.client.brand_id).toBe(ol);
    expect(c.warnings).toHaveLength(1);
    // An explicit brand wins over a group.
    const d = await ok('PATCH', `/clients/${a.client.id}`, { group: 'Open Ledger', brandId: mtn });
    expect(d.client.brand_id).toBe(mtn);
  });

  it('the list filters by any set of brands, and a client with no brand counts for the default', async () => {
    const plain = await ok('POST', '/clients', { nameEn: 'List plain' });
    const olc = await ok('POST', '/clients', { nameEn: 'List OL', brandId: ol });
    const names = async (q: string) => (await ok('GET', `/clients${q}`)).clients.map((c: { name_en: string }) => c.name_en);
    expect(await names(`?brands=${ol}`)).toContain('List OL');
    expect(await names(`?brands=${ol}`)).not.toContain('List plain');
    expect(await names(`?brands=${mtn}`)).toContain('List plain');
    expect(await names(`?brands=${mtn},${ol}`)).toEqual(expect.arrayContaining(['List plain', 'List OL']));
    expect(await names('?brands=')).toEqual(expect.arrayContaining(['List plain', 'List OL']));
    expect(plain.client.id).not.toBe(olc.client.id);
  });
});

describe('R55 client import', () => {
  it('maps a group column to the brand of that name and reports an unmatched value per row', async () => {
    const csv = 'Customer Name,Email,Group\nImport OL,import-ol@example.com,Open Ledger\nImport Odd,import-odd@example.com,Nowhere Co\n';
    const bytes = new TextEncoder().encode(csv).buffer as ArrayBuffer;
    const summary = await commitWaveCustomers(env.DB, OWNER_ACTOR, bytes, 'clients.csv');
    expect(summary.created).toBe(2);
    expect(summary.errors).toEqual([{ row: 3, message: 'No brand matches "Nowhere Co". The client keeps its brand.' }]);
    expect(await first(env.DB, "SELECT brand_id FROM clients WHERE name_en = 'Import OL'")).toEqual({ brand_id: ol });
    expect(await first(env.DB, "SELECT brand_id FROM clients WHERE name_en = 'Import Odd'")).toEqual({ brand_id: null });
    expect(await first(env.DB, "SELECT COUNT(*) AS n FROM brands WHERE name_en = 'Nowhere Co'")).toEqual({ n: 0 });
  });
});

describe('R55 MCP', () => {
  const TOKEN = 'r55-mcp-token';
  const app = createApp();
  async function tool(name: string, args: unknown) {
    const res = await app.request(
      '/mcp',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      },
      { ...env, MCP_TOKEN: TOKEN },
    );
    const body = (await res.json()) as { result: { content: { text: string }[]; isError?: boolean } };
    const text = body.result.content[0]!.text;
    return body.result.isError ? { error: text } : JSON.parse(text);
  }

  it('list_clients filters by brand name or id, and by the group alias', async () => {
    await insertClient('MCP Buyer', null, ol);
    await insertClient('MCP Other', null);
    const byName = await tool('list_clients', { brand: 'Open Ledger', includeInactive: true });
    expect(byName.map((c: { nameEn: string }) => c.nameEn)).toContain('MCP Buyer');
    expect(byName.every((c: { brandId: number }) => c.brandId === ol)).toBe(true);
    const byGroup = await tool('list_clients', { group: 'open ledger', includeInactive: true });
    expect(byGroup.map((c: { id: number }) => c.id).sort()).toEqual(byName.map((c: { id: number }) => c.id).sort());
    const byId = await tool('list_clients', { brand: String(mtn) });
    expect(byId.some((c: { nameEn: string }) => c.nameEn === 'MCP Other')).toBe(true);
    expect(byId.find((c: { nameEn: string }) => c.nameEn === 'MCP Other')).toMatchObject({ brandId: mtn, brand: 'MTN' });
    expect((await tool('list_clients', { brand: 'Nowhere Co' })).error).toBeTruthy();
  });
});
