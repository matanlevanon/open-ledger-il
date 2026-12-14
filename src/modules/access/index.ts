import { Hono } from 'hono';
import { r2FileResponse } from '../../core/file-response';
import { hasFeature } from '../../core/auth';
import { todayIsrael } from '../../core/db';
import { ForbiddenError, NotFoundError } from '../../core/errors';
import type { ModuleDef } from '../../core/module';
import type { AppEnv, Env } from '../../env';
import { verifyDownloadToken } from './downloads';
import { runAccessExpiryCheck } from './expiry';
import { logRoutes } from './log';
import { SlackAccessNotifier } from './notifier';
import { declareManualAuth } from './route-guard';
import { usersRoutes } from './users';

export { signDownloadUrl } from './downloads';

/** Daily cron. Enabled in wrangler.toml's [triggers] block. */
export const ACCESS_EXPIRY_CRON = '0 7 * * *';

const routes = new Hono<AppEnv>();

routes.route('/users', usersRoutes);
routes.route('/log', logRoutes);

// The feature that gates this download lives inside the signed token, chosen by whoever called
// signDownloadUrl. Authorization is the hasFeature check below, not a static requireFeature.
routes.get(
  '/downloads/:token',
  declareManualAuth('feature is embedded in the signed token, enforced by hasFeature() below'),
  async (c) => {
    const payload = await verifyDownloadToken(c.env, c.req.param('token'));
    // R48: the link names its business. The person must hold the feature in that business.
    const user = c.get('user');
    const grant = user.businesses.find((b) => b.id === (payload.businessId ?? 1));
    if (!grant) throw new ForbiddenError();
    if (!hasFeature({ ...user, role: grant.role, businessId: grant.id }, payload.feature)) throw new ForbiddenError();

    const object = await c.env.FILES.get(payload.key);
    if (!object) throw new NotFoundError('file', payload.key);

    // R80: one helper sets the type from the allowlist, nosniff, the sandbox CSP and the filename.
    const filename = payload.filename ?? payload.key.split('/').pop();
    return r2FileResponse(object, { filename, download: (payload.disposition ?? 'attachment') === 'attachment' });
  },
);

export const accessModule: ModuleDef = {
  name: 'access',
  basePath: '/access',
  routes,
  crons: [ACCESS_EXPIRY_CRON],
  async scheduled(controller: ScheduledController, env: Env) {
    if (controller.cron !== ACCESS_EXPIRY_CRON) return;
    await runAccessExpiryCheck(env.DB, new SlackAccessNotifier(env.SLACK_WEBHOOK_URL), todayIsrael());
  },
};
