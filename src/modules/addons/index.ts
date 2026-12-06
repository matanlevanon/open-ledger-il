import type { Env } from '../../env';
import { isDemo } from '../demo/config';
import { brokerAddons, checkStoredGrant } from './broker';
import { ADDONS, type Addon } from './names';

/**
 * Paid add-ons (R50, R51). An add-on is a switch on the licence key, set only by the seller. The
 * Ledger learns it from the login broker as a signed grant (./broker.ts, ./grant.ts). Nothing a
 * Ledger owner sets in Cloudflare or in the app turns one on. The demo turns every add-on on.
 */

export { ADDONS, type Addon } from './names';

export type AddonEnv = Pick<Env, 'DB' | 'DEMO_MODE' | 'CF_ACCOUNT_ID'>;

export interface AddonSource {
  /** The add-ons this source turns on. Unknown names are ignored. */
  addons(env: AddonEnv, now?: Date): Promise<Addon[]>;
}

/** The signed grant the licence broker passed on, kept in settings. */
export const brokerAddonSource: AddonSource = {
  addons: (env, now) => brokerAddons(env, now),
};

/** The sources a Ledger consults. Any source that turns an add-on on wins. */
export const defaultAddonSources: readonly AddonSource[] = [brokerAddonSource];

let sources: readonly AddonSource[] = defaultAddonSources;

/** Tests only: replace the sources. Pass null to go back to the defaults. Production code never calls this. */
export function useAddonSourcesForTests(list: readonly AddonSource[] | null): void {
  sources = list ?? defaultAddonSources;
}

export async function activeAddons(env: AddonEnv, now = new Date()): Promise<Addon[]> {
  if (isDemo(env)) return [...ADDONS];
  const on = new Set<Addon>();
  for (const s of sources) for (const a of await s.addons(env, now)) on.add(a);
  return ADDONS.filter((a) => on.has(a));
}

export async function hasAddon(env: AddonEnv, addon: Addon, now = new Date()): Promise<boolean> {
  return (await activeAddons(env, now)).includes(addon);
}

export type AddonReason = 'on' | 'none' | 'not_in_licence' | 'expired' | 'invalid';

export interface AddonStatus {
  on: boolean;
  /**
   * on: the add-on is on. none: no grant yet (no broker, or the licence has no add-ons).
   * not_in_licence: a valid grant without it. expired: the grant ran out. invalid: a grant that does
   * not check (signature, business or account).
   */
  reason: AddonReason;
  /** When the Ledger last asked the broker, and when the current grant runs out. */
  checkedAt: string | null;
  expiresAt: string | null;
  /** The last ask failed with this, or null. */
  error: string | null;
}

/** What the design page shows about one add-on. */
export async function addonStatus(env: AddonEnv, addon: Addon, now = new Date()): Promise<AddonStatus> {
  const on = await hasAddon(env, addon, now);
  const { stored, check } = await checkStoredGrant(env, now);
  const base = { checkedAt: stored?.checkedAt ?? null, expiresAt: check?.ok || check?.reason === 'expired' ? (check.payload?.expiresAt ?? null) : null, error: stored?.error ?? null };
  if (on) return { on, reason: 'on', ...base };
  if (!check) return { on, reason: 'none', ...base };
  if (check.ok) return { on, reason: 'not_in_licence', ...base };
  if (check.reason === 'expired') return { on, reason: check.payload?.addons.includes(addon) ? 'expired' : 'not_in_licence', ...base };
  return { on, reason: 'invalid', ...base };
}
