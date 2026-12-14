import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNTANT_FEATURES } from '../../../src/core/auth';
import { finalizeDocument } from '../../../src/core/numbering';
import { createApp } from '../../../src/index';
import { modules } from '../../../src/modules';
import { buildDocumentsZip } from '../../../src/modules/reports/documents-zip';
import { OWNER_ACTOR } from '../../helpers';

/** R80 task 5: accountant switches that were defined and never checked. */

const app = createApp({ modules });
const OWNER = 'owner@example.com';
const CPA = 'cpa-r80@example.com';

async function as(email: string, method: string, path: string, body?: unknown) {
  return app.request(
    `/api${path}`,
    { method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, DEV_AUTH_EMAIL: email },
  );
}

let quoteId: number;

beforeAll(async () => {
  // Every switch on except Bank matches and Notes.
  const user = await env.DB.prepare("INSERT INTO users (email, role) VALUES (?, 'accountant')").bind(CPA).run();
  const userId = user.meta.last_row_id as number;
  for (const f of ACCOUNTANT_FEATURES) {
    if (f === 'bank_matches' || f === 'notes') continue;
    await env.DB.prepare('INSERT INTO user_features (user_id, feature, enabled) VALUES (?, ?, 1)').bind(userId, f).run();
  }
  const client = await as(OWNER, 'POST', '/clients', { nameEn: 'R80 Quote Client' });
  const clientId = ((await client.json()) as { client: { id: number } }).client.id;
  const quote = await as(OWNER, 'POST', '/documents', { type: 'QT', clientId, lines: [{ description: 'R80 quote', unitPriceMinor: 10000 }] });
  quoteId = ((await quote.json()) as { document: { id: number } }).document.id;
});

describe('R80: Bank matches is checked', () => {
  it('an accountant without it gets 403 on bank accounts and transactions, the owner does not', async () => {
    expect((await as(CPA, 'GET', '/financy/accounts')).status).toBe(403);
    expect((await as(CPA, 'GET', '/financy/transactions')).status).toBe(403);
    expect((await as(OWNER, 'GET', '/financy/accounts')).status).not.toBe(403);
  });

  it('an accountant without it gets 403 on Bank vs books, the owner gets the report', async () => {
    expect((await as(CPA, 'GET', '/reports/r/bank-vs-books')).status).toBe(403);
    expect((await as(CPA, 'GET', '/reports/r/bank-vs-books/csv')).status).toBe(403);
    expect((await as(OWNER, 'GET', '/reports/r/bank-vs-books')).status).toBe(200);
  });
});

describe('R80: Notes is checked on expense review', () => {
  it('an accountant without Notes cannot write notes, a category change still passes the switch', async () => {
    expect((await as(CPA, 'PATCH', '/expenses/999999/review', { notes: 'planted' })).status).toBe(403);
    expect((await as(CPA, 'PATCH', '/expenses/999999/review', { categoryId: 1 })).status).toBe(404);
    expect((await as(OWNER, 'PATCH', '/expenses/999999/review', { notes: 'fine' })).status).toBe(404);
  });
});

describe('R80: quotes stay owner only', () => {
  it('the HTML preview and the draft PDF of a quote are refused', async () => {
    expect((await as(CPA, 'GET', `/pdf/documents/${quoteId}`)).status).toBe(403);
    expect((await as(CPA, 'GET', `/pdf/documents/${quoteId}/draft.pdf`)).status).toBe(403);
    expect((await as(OWNER, 'GET', `/pdf/documents/${quoteId}`)).status).toBe(200);
  });

  it('the send log of a quote is refused', async () => {
    expect((await as(CPA, 'GET', `/sending/documents/${quoteId}/log`)).status).toBe(403);
    expect((await as(OWNER, 'GET', `/sending/documents/${quoteId}/log`)).status).toBe(200);
  });

  it('dashboard activity shows no quote to the accountant', async () => {
    const cpa = (await (await as(CPA, 'GET', '/dashboard/activity?limit=50')).json()) as { items: { kind: string; type: string | null; id: number }[] };
    expect(cpa.items.some((i) => i.kind === 'document' && i.type === 'QT')).toBe(false);
    const owner = (await (await as(OWNER, 'GET', '/dashboard/activity?limit=50')).json()) as { items: { kind: string; id: number }[] };
    expect(owner.items.some((i) => i.kind === 'document' && i.id === quoteId)).toBe(true);
  });

  it('All documents lists no quote for the accountant', async () => {
    const q = '/reports/r/all-documents?from=2000-01-01&to=2100-12-31&status=all';
    const cpa = (await (await as(CPA, 'GET', q)).json()) as { rows: { link?: { id?: number } }[] };
    expect(cpa.rows.some((r) => r.link?.id === quoteId)).toBe(false);
    const owner = (await (await as(OWNER, 'GET', q)).json()) as { rows: { link?: { id?: number } }[] };
    expect(owner.rows.some((r) => r.link?.id === quoteId)).toBe(true);
  });

  it('the documents ZIP leaves quotes out when asked', async () => {
    await finalizeDocument(env.DB, quoteId, { actor: OWNER_ACTOR });
    const all = await buildDocumentsZip(env, '2000-01-01', '2100-12-31', 1);
    const hidden = await buildDocumentsZip(env, '2000-01-01', '2100-12-31', 1, { hideQuotes: true });
    expect(all.skipped.length - hidden.skipped.length).toBe(1);
  });
});
