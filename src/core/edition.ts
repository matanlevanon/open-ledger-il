import type { Env } from '../env';

/**
 * R48, R52: the Ledger edition. `single` is one person or one company and their staff. `firm` is
 * an accounting firm that runs many client businesses in one Ledger, where the owners of two
 * businesses are strangers to each other.
 *
 * The walls between businesses (src/core/auth.ts, businessGrants) follow the edition and live
 * here in the core. Turning the firm edition on is paid code: Open Ledger ships the defaults
 * below, so it always runs as `single`. A licensed build overlays src/pro/index.ts, which
 * replaces these hooks at start up (R52).
 */
export type Edition = 'single' | 'firm';

/** The business types Add business can offer. Same names as legal-mode's EntityType. */
export type NewBusinessType = 'osek_patur' | 'osek_murshe' | 'company';

/** What the hooks read: the Worker's bindings. */
export type EditionEnv = Pick<Env, 'DB'> & Partial<Env>;

export interface EditionHooks {
  /** The edition the walls and the Ledger-admin rules follow. */
  edition(env: EditionEnv): Promise<Edition>;
  /** True when the firm features may be used now: firm team changes, the Clients page, adding a business. */
  firmManagement(env: EditionEnv): Promise<boolean>;
  /** The types Add business offers in place of the one-עוסק rule, or null to keep that rule. */
  newBusinessTypes(env: EditionEnv): Promise<NewBusinessType[] | null>;
}

const DEFAULT_HOOKS: EditionHooks = {
  edition: async () => 'single',
  firmManagement: async () => false,
  newBusinessTypes: async () => null,
};

let hooks: EditionHooks = DEFAULT_HOOKS;

/** Called by src/pro/index.ts at start up, and by tests that force an edition. */
export function registerEditionHooks(next: EditionHooks): void {
  hooks = next;
}

/** Back to the defaults: always `single`. */
export function resetEditionHooks(): void {
  hooks = DEFAULT_HOOKS;
}

export function ledgerEdition(env: EditionEnv): Promise<Edition> {
  return hooks.edition(env);
}

export function firmManagementOn(env: EditionEnv): Promise<boolean> {
  return hooks.firmManagement(env);
}

export function newBusinessTypesFor(env: EditionEnv): Promise<NewBusinessType[] | null> {
  return hooks.newBusinessTypes(env);
}

/**
 * True when the walls run as firm but the firm features are locked: a Ledger that ran as firm and
 * has no valid firm licence now. The firm management routes answer 402 then.
 */
export async function firmLocked(env: EditionEnv): Promise<boolean> {
  return (await ledgerEdition(env)) === 'firm' && !(await firmManagementOn(env));
}
