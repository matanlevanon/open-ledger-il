import type { Env } from '../../env';
import { isDemo } from '../demo/config';

/**
 * R50 task 5: paid add-ons. One source in this run, the `ADDONS` variable (comma separated, for
 * example `design`). R51 adds the licence broker as a second source behind the same interface, so
 * callers never change. The demo turns every add-on on.
 */

export const ADDONS = ['design'] as const;
export type Addon = (typeof ADDONS)[number];

export type AddonEnv = Pick<Env, 'ADDONS' | 'DEMO_MODE'>;

export interface AddonSource {
  /** The add-ons this source turns on. Unknown names are ignored. */
  addons(env: AddonEnv): Promise<Addon[]>;
}

/** The `ADDONS` variable: a plain Worker variable, set by hand on one Ledger. */
export const varAddonSource: AddonSource = {
  async addons(env) {
    const wanted = (env.ADDONS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return ADDONS.filter((a) => wanted.includes(a));
  },
};

/** The sources consulted. Any source that turns an add-on on wins. R51 appends the broker. */
const sources: AddonSource[] = [varAddonSource];

export async function activeAddons(env: AddonEnv): Promise<Addon[]> {
  if (isDemo(env)) return [...ADDONS];
  const on = new Set<Addon>();
  for (const s of sources) for (const a of await s.addons(env)) on.add(a);
  return ADDONS.filter((a) => on.has(a));
}

export async function hasAddon(env: AddonEnv, addon: Addon): Promise<boolean> {
  return (await activeAddons(env)).includes(addon);
}
