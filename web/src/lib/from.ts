/**
 * R81: where a page was opened from, for its Back link. It travels as `from=` in the address, so a
 * reload keeps it. Anyone can write an address, so only the pages below count. Anything else,
 * an outside address included, is ignored.
 */

/** Dashboard > Financy Dashboard. */
export const FINANCY_DASHBOARD_PATH = '/?view=financy';

const KNOWN_PATHS = new Set(['/', '/expenses/bank']);
const MAX_LENGTH = 500;

/** The in-app path `value` names, or null. Never an address outside the app. */
export function safeFrom(value: string | null | undefined): string | null {
  if (!value || value.length > MAX_LENGTH || !/^\/(?![/\\])/.test(value)) return null;
  const base = 'https://app.invalid';
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.origin !== base || !KNOWN_PATHS.has(url.pathname)) return null;
  return `${url.pathname}${url.search}`;
}

/** `path` with the page it is opened from. With no valid `from`, the path as it is. */
export function withFrom(path: string, from: string | null | undefined): string {
  const safe = safeFrom(from);
  return safe ? `${path}${path.includes('?') ? '&' : '?'}from=${encodeURIComponent(safe)}` : path;
}
