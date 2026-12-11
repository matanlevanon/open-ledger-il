import { Hono } from 'hono';
import { actorFrom, auditStatement } from '../../core/audit';
import { requireFeature } from '../../core/auth';
import { businessIdOf } from '../../core/business';
import { first, nowIso, stmt, transaction } from '../../core/db';
import type { ModuleDef } from '../../core/module';
import type { AppEnv, Env } from '../../env';
import { isDemo } from '../demo/config';
import { itaEnvironment } from '../ita/config';
import { type StepId, type StepState, businessFacts, missingRequired, stepStates } from './requirements';

export interface OnboardingState {
  steps: StepState[];
  /** Open the walkthrough by itself now: never seen, a required step open, not the demo. */
  autoOpen: boolean;
  /** The dashboard's Finish setup card: the required steps still open, empty when hidden or done. */
  card: StepId[];
}

function parseHidden(text: string | null): StepId[] {
  try {
    const v = JSON.parse(text ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function itaEnvOf(env: Env): string | null {
  try {
    return itaEnvironment(env);
  } catch {
    return null;
  }
}

const factsOf = (env: Env, businessId: number) => businessFacts(env.DB, businessId, itaEnvOf(env));

export async function onboardingState(env: Env, businessId: number): Promise<OnboardingState> {
  const steps = stepStates(await factsOf(env, businessId));
  const missing = missingRequired(steps);
  const row = await first<{ onboarding_seen_at: string | null; onboarding_card_hidden: string | null }>(
    env.DB,
    'SELECT onboarding_seen_at, onboarding_card_hidden FROM businesses WHERE id = ?',
    businessId,
  );
  const hidden = row?.onboarding_card_hidden ? parseHidden(row.onboarding_card_hidden) : null;
  const cardHidden = hidden !== null && missing.every((id) => hidden.includes(id));
  return {
    steps,
    autoOpen: !isDemo(env) && !row?.onboarding_seen_at && missing.length > 0,
    card: cardHidden ? [] : missing,
  };
}

/** R75: /api/onboarding. Owner and firm users with the settings feature, for the current business. */
export const onboardingModule: ModuleDef = (() => {
  const r = new Hono<AppEnv>();
  r.use('*', requireFeature('settings'));

  r.get('/', async (c) => c.json(await onboardingState(c.env, businessIdOf(c))));

  // Opened, by itself or by hand: it does not open by itself again.
  r.post('/seen', async (c) => {
    const businessId = businessIdOf(c);
    await transaction(c.env.DB, [
      stmt(c.env.DB, 'UPDATE businesses SET onboarding_seen_at = COALESCE(onboarding_seen_at, ?) WHERE id = ?', nowIso(), businessId),
      auditStatement(c.env.DB, actorFrom(c), 'onboarding.seen', 'business', businessId, {}),
    ]);
    return c.json(await onboardingState(c.env, businessId));
  });

  // Hide the Finish setup card until a new required step opens.
  r.post('/card/hide', async (c) => {
    const businessId = businessIdOf(c);
    const missing = missingRequired(stepStates(await factsOf(c.env, businessId)));
    await transaction(c.env.DB, [
      stmt(c.env.DB, 'UPDATE businesses SET onboarding_card_hidden = ? WHERE id = ?', JSON.stringify(missing), businessId),
      auditStatement(c.env.DB, actorFrom(c), 'onboarding.card_hide', 'business', businessId, { missing }),
    ]);
    return c.json(await onboardingState(c.env, businessId));
  });

  return { name: 'onboarding', basePath: '/onboarding', routes: r };
})();
