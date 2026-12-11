import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { run } from '../../../src/core/db';
import { createApp } from '../../../src/index';
import { setupIncomplete } from '../../../src/modules/legal-mode/business-type';
import { onboardingModule, onboardingState } from '../../../src/modules/onboarding';
import { BUSINESS_DETAIL_FIELDS, REQUIREMENTS, businessFacts, stepStates } from '../../../src/modules/onboarding/requirements';
import { REQUIRED_BUSINESS_FIELDS, assertBusinessReady, missingBusinessFields } from '../../../src/modules/ops/settings-service';
import { createFinancyModule } from '../../../src/modules/financy';

/** R75 task 3: the onboarding registry, the automatic opening and the Finish setup card. Fictional data. */

const OWNER = 'owner@example.com';
const app = createApp({ modules: [onboardingModule, createFinancyModule(() => ({ fetch: async () => new Response('{}') }))] });

async function call(method: string, path: string, extra: Record<string, unknown> = {}) {
  const res = await app.request(`/api${path}`, { method, headers: { 'X-Business-Id': '1' } }, { ...env, DEV_AUTH_EMAIL: OWNER, ITA_ENV: 'sandbox', ...extra });
  return { status: res.status, body: (await res.json()) as any };
}

/** Business 1 with every step done, as an osek murshe. */
async function everythingDone() {
  await run(env.DB, "UPDATE businesses SET entity_type = 'osek_murshe', name_en = 'Sample Studio', name_he = 'סטודיו דוגמה', tax_id = '000000018', address_en = '1 Sample St', logo_r2_key = 'logo/x', onboarding_seen_at = NULL, onboarding_card_hidden = NULL WHERE id = 1");
  await run(env.DB, "UPDATE brands SET bank_details = 'Sample Bank 12-345-678', signature_r2_key = 'sig/x' WHERE business_id = 1 AND is_default = 1");
  await run(env.DB, "INSERT OR REPLACE INTO ita_tokens (business_id, environment, refresh_token_enc, refresh_expires_at, login_at, relogin_due_at, status) VALUES (1, 'sandbox', 'x', '2099-01-01', '2026-01-01', '2099-01-01', 'active')");
  await run(env.DB, "INSERT INTO payment_methods (display_name, type, business_id) VALUES ('Sample transfer', 'bank_transfer', 1)");
  await run(env.DB, 'INSERT OR REPLACE INTO business_tax_profile (business_id) VALUES (1)');
  await run(env.DB, "INSERT OR REPLACE INTO financy_connection (business_id, client_id, client_secret_enc, secret_last4, user_id, status) VALUES (1, 'c', 'e', 'abcd', 'u', 'connected')");
}

const states = async () => stepStates(await businessFacts(env.DB, 1, 'sandbox'));
const stateOf = async (id: string) => (await states()).find((s) => s.id === id);

describe('R75: onboarding', () => {
  beforeEach(async () => {
    await run(env.DB, 'DELETE FROM payment_methods');
    await run(env.DB, 'DELETE FROM ita_tokens');
    await run(env.DB, 'DELETE FROM business_tax_profile');
    await run(env.DB, 'DELETE FROM financy_connection');
    await everythingDone();
  });

  it('requirements registry matches every gate', async () => {
    // Business details: the registry's fields are the fields the first-run checks refuse on.
    expect(REQUIRED_BUSINESS_FIELDS).toEqual(BUSINESS_DETAIL_FIELDS);
    expect(REQUIREMENTS.map((r) => r.id)).toEqual(['type', 'details', 'ita', 'branding', 'payments', 'bankDetails', 'taxProfile', 'bankConnection']);
    for (const field of BUSINESS_DETAIL_FIELDS) {
      await everythingDone();
      await run(env.DB, `UPDATE businesses SET ${field} = '' WHERE id = 1`);
      expect((await stateOf('details'))?.complete).toBe(false);
      expect(await missingBusinessFields(env.DB, 1)).toEqual([field]);
      expect(await setupIncomplete(env.DB, 1)).toBe(true);
      await expect(assertBusinessReady(env.DB, 1)).rejects.toThrow();
    }
    await everythingDone();
    expect((await stateOf('details'))?.complete).toBe(true);
    expect(await setupIncomplete(env.DB, 1)).toBe(false);
    await expect(assertBusinessReady(env.DB, 1)).resolves.toBeUndefined();

    // Allocation numbers: the ITA token of this environment only, and never for an osek patur.
    expect((await stateOf('ita'))?.complete).toBe(true);
    expect((await stepStates(await businessFacts(env.DB, 1, 'production')).find((s) => s.id === 'ita'))?.complete).toBe(false);
    await run(env.DB, "UPDATE ita_tokens SET status = 'reconnect_required'");
    expect((await stateOf('ita'))?.complete).toBe(false);
    // The type never returns to osek patur in the database (trigger), so the facts are changed here.
    const facts = await businessFacts(env.DB, 1, 'sandbox');
    expect(stepStates({ ...facts, entityType: 'osek_patur' }).find((s) => s.id === 'ita')).toBeUndefined();

    // Bank connection: the same answer Bank activity gives.
    expect((await stateOf('bankConnection'))?.complete).toBe(true);
    await run(env.DB, "UPDATE financy_connection SET status = 'disconnected'");
    expect((await stateOf('bankConnection'))?.complete).toBe(false);
    expect((await call('GET', '/financy/accounts')).status).toBe(409);

    // Every step names where it lives.
    for (const r of REQUIREMENTS) expect(r.path).toMatch(/^\/(settings\?tab=\w+|ita)$/);
  });

  it('bank details count from a bank transfer payment method too', async () => {
    await run(env.DB, "UPDATE brands SET bank_details = NULL WHERE business_id = 1");
    await run(env.DB, "UPDATE businesses SET bank_details = NULL WHERE id = 1");
    expect((await stateOf('bankDetails'))?.complete).toBe(true);
    await run(env.DB, "UPDATE payment_methods SET type = 'bit'");
    expect((await stateOf('bankDetails'))?.complete).toBe(false);
    expect((await stateOf('payments'))?.complete).toBe(true);
  });

  it('walkthrough opens once for an existing business with a missing step', async () => {
    await run(env.DB, 'DELETE FROM business_tax_profile');
    expect((await call('GET', '/onboarding')).body).toMatchObject({ autoOpen: true, card: ['taxProfile'] });
    expect((await call('POST', '/onboarding/seen')).body.autoOpen).toBe(false);
    expect((await call('GET', '/onboarding')).body.autoOpen).toBe(false);
  });

  it('no automatic walkthrough when nothing is missing', async () => {
    // Optional steps left open do not count.
    await run(env.DB, "UPDATE businesses SET logo_r2_key = NULL WHERE id = 1");
    await run(env.DB, 'DELETE FROM financy_connection');
    const state = (await call('GET', '/onboarding')).body;
    expect(state).toMatchObject({ autoOpen: false, card: [] });
    expect(state.steps.filter((s: any) => !s.complete).map((s: any) => s.id)).toEqual(['branding', 'bankConnection']);
  });

  it('finish setup card lists only incomplete required steps, hides, and comes back for a new one', async () => {
    await run(env.DB, 'DELETE FROM business_tax_profile');
    await run(env.DB, "UPDATE businesses SET logo_r2_key = NULL WHERE id = 1");
    expect((await call('GET', '/onboarding')).body.card).toEqual(['taxProfile']);
    expect((await call('POST', '/onboarding/card/hide')).body.card).toEqual([]);
    expect((await call('GET', '/onboarding')).body.card).toEqual([]);
    // Bank details stay done: the text is still on the brand.
    await run(env.DB, 'DELETE FROM payment_methods');
    expect((await call('GET', '/onboarding')).body.card).toEqual(['payments', 'taxProfile']);
  });

  it('demo never opens it', async () => {
    await run(env.DB, "UPDATE businesses SET tax_id = '' WHERE id = 1");
    // The demo signs in through its start page, so the state is read without the route here.
    expect((await onboardingState({ ...env, DEMO_MODE: '1', ITA_ENV: 'sandbox' } as never, 1)).autoOpen).toBe(false);
    expect((await call('GET', '/onboarding')).body.autoOpen).toBe(true);
  });
});
