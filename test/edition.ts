import type { Edition, EditionEnv, EditionHooks } from '../src/core/edition';

/**
 * R52, test only: the edition comes from TEST_EDITION in the request's env, so one test file runs
 * both editions and the walls between businesses stay tested in Open Ledger, which always runs as
 * `single`. Registered by test/apply-migrations.ts. Production code never reads that name.
 */
const firm = (env: EditionEnv) => (env as { TEST_EDITION?: string }).TEST_EDITION === 'firm';

export const testEditionHooks: EditionHooks = {
  edition: async (env) => (firm(env) ? 'firm' : 'single'),
  firmManagement: async (env) => firm(env),
  newBusinessTypes: async (env) => (firm(env) ? ['osek_patur', 'osek_murshe', 'company'] : null),
};

/** The env entry that runs one request as this edition. */
export const editionEnv = (edition: Edition) => ({ TEST_EDITION: edition });
