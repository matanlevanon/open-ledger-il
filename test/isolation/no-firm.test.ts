import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/index';
import { firmLocked, firmManagementOn, ledgerEdition, newBusinessTypesFor, registerEditionHooks, resetEditionHooks } from '../../src/core/edition';
import { testEditionHooks } from '../edition';

/**
 * R52: Open Ledger has no firm edition. No firm route answers, with the walls forced to firm or
 * not, and the edition hook's defaults always answer `single`.
 */

const app = createApp();
const ROUTES: [string, string][] = [
  ['GET', '/api/firm/clients'],
  ['GET', '/api/firm/menu'],
  ['GET', '/api/access/firm-team'],
  ['POST', '/api/access/firm-team'],
  ['PATCH', '/api/access/firm-team/2'],
  ['DELETE', '/api/access/firm-team/2'],
  ['POST', '/api/access/firm-team/2/admin'],
];

describe('R52 Open Ledger without the firm edition', () => {
  it('no firm route answers, in either edition', async () => {
    for (const edition of ['single', 'firm']) {
      for (const [method, path] of ROUTES) {
        const res = await app.request(path, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : '{}' }, { ...env, TEST_EDITION: edition });
        expect(res.status, `${edition} ${method} ${path}`).toBe(404);
      }
    }
  });

  it('the default edition hooks answer single, whatever the env says', async () => {
    resetEditionHooks();
    try {
      for (const extra of [{}, { TEST_EDITION: 'firm' }]) {
        const e = { ...env, ...extra };
        expect(await ledgerEdition(e)).toBe('single');
        expect(await firmManagementOn(e)).toBe(false);
        expect(await newBusinessTypesFor(e)).toBeNull();
        expect(await firmLocked(e)).toBe(false);
      }
    } finally {
      registerEditionHooks(testEditionHooks);
    }
  });
});
