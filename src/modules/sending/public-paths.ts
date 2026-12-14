/**
 * Path prefixes under /api that `authenticate()` (src/index.ts) never gates: the consent-accept
 * page and the WhatsApp PDF share link are opened by the client, who has no Cloudflare Access
 * session. Authorization for these lives in the signed token itself (tokens.ts), checked inside
 * each route. A future run adding its own public, client-facing link extends this array.
 */
// R35: the email inbox checks its own HMAC signature (src/modules/expenses/inbox.ts).
export const PUBLIC_API_PREFIXES = ['/sending/public/'] as const;
/** R80 task 7: exact public paths. /api/inbox and /api/inbox/ only, never /api/inboxes or /api/inbox/x. */
export const PUBLIC_API_EXACT = ['/inbox'] as const;

export function isPublicApiPath(path: string): boolean {
  if (PUBLIC_API_EXACT.some((p) => path === `/api${p}` || path === `/api${p}/`)) return true;
  return PUBLIC_API_PREFIXES.some((p) => path.startsWith(`/api${p}`));
}
