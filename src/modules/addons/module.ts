import { Hono } from 'hono';
import { requireRole } from '../../core/auth';
import type { ModuleDef } from '../../core/module';
import type { AppEnv, Env } from '../../env';
import { DRIVE_DAILY_CRON } from '../expenses/drive-import';
import type { ItaEnv } from '../ita/config';
import { type RefreshDeps, refreshGrant } from './broker';

/**
 * R51: /api/addons. POST /refresh asks the broker again at once (the Check again button on the
 * design page), owner only. The daily cron asks once a day, on the existing daily schedule.
 */
export function createAddonsModule(deps: (env: Env) => RefreshDeps = () => ({})): ModuleDef {
  const r = new Hono<AppEnv>();
  r.use('*', requireRole('owner'));
  r.post('/refresh', async (c) => {
    const result = await refreshGrant(c.env as ItaEnv, deps(c.env));
    return c.json(result);
  });
  return {
    name: 'addons',
    basePath: '/addons',
    routes: r,
    crons: [DRIVE_DAILY_CRON],
    async scheduled(controller, env) {
      if (controller.cron !== DRIVE_DAILY_CRON) return;
      await refreshGrant(env as ItaEnv);
    },
  };
}
