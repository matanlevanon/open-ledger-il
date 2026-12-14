/**
 * R80 task 4: who really sent the mail (docs/expense-inbox-security.md).
 *
 * Cloudflare Email Routing checks SPF, DKIM and DMARC before it hands a message to a Worker, and
 * prepends one `Authentication-Results` field with the results, authserv-id `mx.cloudflare.net`.
 * The gateway forwards the raw message as Cloudflare received it, so both ways in carry it.
 *
 * Read from the raw message, never from `message.headers`: Headers joins repeated fields, so a
 * sender could add a field of their own. Only the FIRST field counts, and only when its
 * authserv-id is mx.cloudflare.net. Anything else reads as no result.
 *
 * The allowed sender's domain passes when one of these holds:
 * - dkim=pass with header.d aligned to it,
 * - spf=pass for the MAIL FROM (smtp.mailfrom) aligned to it,
 * - dmarc=pass with header.from aligned to it.
 * Aligned means the same domain, or one a subdomain of the other.
 */

export const CLOUDFLARE_AUTHSERV_ID = 'mx.cloudflare.net';

export interface AuthResult {
  method: string;
  result: string;
  props: Record<string, string>;
}

export type SenderCheck = { verified: true; by: 'dkim' | 'spf' | 'dmarc' } | { verified: false; reason: 'no_results' | 'other_authserv' | 'failed' };

/** The header block of a raw message, unfolded, as [name, value] pairs in order. */
export function headerFields(raw: ArrayBuffer | Uint8Array | string): [string, string][] {
  const text = typeof raw === 'string' ? raw : new TextDecoder('latin1').decode(raw instanceof Uint8Array ? raw : new Uint8Array(raw));
  const end = text.search(/\r?\n\r?\n/);
  const block = end >= 0 ? text.slice(0, end) : text;
  const out: [string, string][] = [];
  for (const line of block.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && out.length > 0) {
      out[out.length - 1]![1] += ` ${line.trim()}`;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    out.push([line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()]);
  }
  return out;
}

const stripComments = (value: string): string => {
  let out = '';
  let depth = 0;
  for (const ch of value) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
  }
  return out;
};

/** RFC 8601: authserv-id, then `method=result prop=value ...` units separated by semicolons. */
export function parseAuthenticationResults(value: string): { authservId: string; results: AuthResult[] } {
  const parts = stripComments(value).split(';').map((p) => p.trim());
  const authservId = (parts.shift() ?? '').split(/\s+/)[0]!.toLowerCase();
  const results: AuthResult[] = [];
  for (const part of parts) {
    const tokens = part.split(/\s+/).filter(Boolean);
    const head = tokens.shift();
    if (!head || !head.includes('=')) continue;
    const [method, result] = head.split('=') as [string, string];
    const props: Record<string, string> = {};
    for (const t of tokens) {
      const eq = t.indexOf('=');
      if (eq > 0) props[t.slice(0, eq).toLowerCase()] = t.slice(eq + 1).replace(/^"|"$/g, '').toLowerCase();
    }
    results.push({ method: method.toLowerCase(), result: (result ?? '').toLowerCase(), props });
  }
  return { authservId, results };
}

const domainOf = (value: string): string => {
  const v = value.trim().toLowerCase().replace(/^<|>$/g, '');
  return (v.includes('@') ? v.slice(v.lastIndexOf('@') + 1) : v).replace(/\.$/, '');
};

const aligned = (a: string, b: string): boolean => Boolean(a && b) && (a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`));

/** The first Authentication-Results field of the raw message, when Cloudflare added it. */
export function cloudflareResults(raw: ArrayBuffer | Uint8Array | string): AuthResult[] | 'none' | 'other' {
  const field = headerFields(raw).find(([name]) => name === 'authentication-results');
  if (!field) return 'none';
  const parsed = parseAuthenticationResults(field[1]);
  if (parsed.authservId !== CLOUDFLARE_AUTHSERV_ID) return 'other';
  return parsed.results;
}

/** Does the envelope sender's domain pass, by Cloudflare's own results? */
export function checkSender(raw: ArrayBuffer | Uint8Array | string, envelopeFrom: string): SenderCheck {
  const results = cloudflareResults(raw);
  if (results === 'none') return { verified: false, reason: 'no_results' };
  if (results === 'other') return { verified: false, reason: 'other_authserv' };
  const domain = domainOf(envelopeFrom);
  if (!domain) return { verified: false, reason: 'failed' };
  for (const r of results) {
    if (r.result !== 'pass') continue;
    if (r.method === 'dkim' && aligned(domainOf(r.props['header.d'] ?? r.props['header.i'] ?? ''), domain)) return { verified: true, by: 'dkim' };
    // SPF for the MAIL FROM. A HELO-only result (smtp.helo) does not count.
    if (r.method === 'spf' && !r.props['smtp.helo'] && aligned(domainOf(r.props['smtp.mailfrom'] ?? envelopeFrom), domain)) return { verified: true, by: 'spf' };
    if (r.method === 'dmarc' && aligned(domainOf(r.props['header.from'] ?? ''), domain)) return { verified: true, by: 'dmarc' };
  }
  return { verified: false, reason: 'failed' };
}
