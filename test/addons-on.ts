import type { AddonSource } from '../src/modules/addons';

/**
 * R51, test only: the design tests run with Document design on, as if a signed grant were stored.
 * A test turns it off with TEST_ADDONS_OFF in its env. Production code never reads that name. The
 * real sources are tested in test/modules/addons/addons.test.ts.
 */
export const testAddonSource: AddonSource = {
  addons: async (env) => ((env as { TEST_ADDONS_OFF?: string }).TEST_ADDONS_OFF ? [] : ['design']),
};
