import { env } from 'cloudflare:workers';
import { createApp } from '../../../src/index';

export const app = createApp();

/** Calls /api/design as the owner of business 1, or with a different env (ADDONS off, demo). */
export async function api(method: string, path: string, body?: unknown, extraEnv: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const res = await app.request(
    `/api/design${path === '/' ? '' : path}`,
    { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) },
    { ...env, ...extraEnv },
  );
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  return { status: res.status, body: parsed, headers: res.headers };
}
