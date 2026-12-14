import type { MiddlewareHandler } from 'hono';
import APP_CSP from './app-csp.json';

/**
 * R80 task 2: security headers on every response.
 *
 * - Every response: HSTS, nosniff and a referrer policy.
 * - The app's HTML: the CSP in app-csp.json, with a sha256 hash for each inline script, so no
 *   script runs inline unless it is the one we built. The same file feeds `web/dist/_headers`
 *   (web/vite.config.ts), which Workers Static Assets applies to the files it serves itself.
 * - HTML the Worker builds (share page, contract signing, the demo gate): it may not be framed,
 *   may load no plugin and may not change its base URL.
 * - Stored files keep the stricter policy from src/core/file-response.ts.
 */

export const BASE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

/** HTML pages the Worker renders itself. They carry inline styles and scripts of their own. */
export const WORKER_PAGE_CSP = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'";

/** The app's CSP, with the given inline-script hashes ("sha256-..." without quotes) added to script-src. */
export function appCsp(scriptHashes: readonly string[] = []): string {
  const policy = APP_CSP as Record<string, string[]>;
  return Object.entries(policy)
    .map(([name, values]) => {
      const all = name === 'script-src' ? [...values, ...scriptHashes.map((h) => `'${h}'`)] : values;
      return `${name} ${all.join(' ')}`;
    })
    .join('; ');
}

/** The inline <script> bodies of an HTML page: scripts with no src attribute. */
export function inlineScripts(html: string): string[] {
  const out: string[] = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (/\ssrc\s*=/i.test(m[1] ?? '')) continue;
    if ((m[2] ?? '').length > 0) out.push(m[2]!);
  }
  return out;
}

async function sha256Base64(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let binary = '';
  for (const b of new Uint8Array(digest)) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** The full CSP for the app's built index.html, hashing each inline script in it. */
export async function appCspForHtml(html: string): Promise<string> {
  const hashes = await Promise.all(inlineScripts(html).map(async (s) => `sha256-${await sha256Base64(s)}`));
  return appCsp(hashes);
}

/** Middleware: the base headers on every response, and a frame-and-plugin CSP on Worker HTML. */
export function securityHeaders(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    if (c.res.status === 101) return;
    const res = new Response(c.res.body, c.res);
    for (const [name, value] of Object.entries(BASE_SECURITY_HEADERS)) if (!res.headers.has(name)) res.headers.set(name, value);
    if ((res.headers.get('content-type') ?? '').includes('text/html') && !res.headers.has('Content-Security-Policy')) {
      res.headers.set('Content-Security-Policy', WORKER_PAGE_CSP);
    }
    c.res = undefined;
    c.res = res;
  };
}
