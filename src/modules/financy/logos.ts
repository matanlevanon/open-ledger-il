import { first } from '../../core/db';
import { sniffRasterImage } from '../../core/file-response';
import type { Env } from '../../env';
import { type FinancyDeps, clientFor, credentialsFor, loadConnection } from './connection';

/**
 * Bank and card logos on the Financy Dashboard. Financy's provider list carries an image address
 * for each one. The Worker reads it once, checks it is an image and keeps a copy in R2, so the
 * browser never calls another site. Anything that fails is null, and the web shows letters.
 */

const MAX_BYTES = 256 * 1024;
const LIST_TTL_MS = 60 * 60_000;

/** Provider id in lower case to image address. The list is the same for every Financy user. */
let listed: { at: number; images: Map<string, string> } | null = null;

/** Tests start each case from an empty cache. */
export function clearLogoList(): void {
  listed = null;
}

export interface ProviderLogo {
  bytes: ArrayBuffer;
  type: string;
}

/** PNG, JPEG and WebP by their first bytes, SVG by its root tag. It is served under the sandbox CSP. */
function logoType(bytes: ArrayBuffer): string | null {
  const raster = sniffRasterImage(bytes);
  if (raster) return raster;
  const head = new TextDecoder().decode(bytes.slice(0, 1024)).trimStart();
  return /^(<\?xml|<!--|<!doctype svg|<svg)/i.test(head) && /<svg[\s>]/i.test(head) ? 'image/svg+xml' : null;
}

async function imageAddress(env: Env, deps: FinancyDeps, businessId: number, provider: string): Promise<string | null> {
  if (!listed || Date.now() - listed.at > LIST_TTL_MS) {
    const row = await loadConnection(env.DB, businessId);
    if (!row?.client_secret_enc || row.status === 'disconnected') return null;
    const providers = await clientFor(await credentialsFor(env, row), deps).providers();
    listed = { at: Date.now(), images: new Map(providers.flatMap((p) => (p.providerFriendlyId && p.image ? [[p.providerFriendlyId.toLowerCase(), p.image] as const] : []))) };
  }
  return listed.images.get(provider) ?? null;
}

export async function providerLogo(env: Env, deps: FinancyDeps, businessId: number, id: string): Promise<ProviderLogo | null> {
  const provider = id.toLowerCase();
  if (!/^[a-z0-9_-]{1,60}$/.test(provider)) return null;
  // Only the providers of this business's own accounts.
  if (!(await first(env.DB, 'SELECT 1 AS ok FROM bank_accounts WHERE business_id = ? AND lower(provider_id) = ? LIMIT 1', businessId, provider))) return null;
  const key = `financy-logos/${provider}`;
  try {
    const kept = await env.FILES.get(key);
    if (kept) return { bytes: await kept.arrayBuffer(), type: kept.httpMetadata?.contentType ?? 'application/octet-stream' };
    const address = await imageAddress(env, deps, businessId, provider);
    if (!address || new URL(address).protocol !== 'https:') return null;
    const res = await deps.fetch(address, { headers: { accept: 'image/*' } });
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) {
      await res.body?.cancel();
      return null;
    }
    const bytes = await res.arrayBuffer();
    const type = bytes.byteLength <= MAX_BYTES ? logoType(bytes) : null;
    if (!type) return null;
    await env.FILES.put(key, bytes, { httpMetadata: { contentType: type } });
    return { bytes, type };
  } catch {
    return null;
  }
}
