/**
 * R51: the signed add-on grant. The licence service (the MTN shop) signs it with Ed25519, the login
 * broker passes it on unchanged, and this Ledger trusts it only when the signature checks against
 * the public key below, the grant has not expired, and it names this Ledger's business tax id and
 * Cloudflare account.
 *
 * The key is a constant in the code, never a setting or a variable, so nothing a Ledger owner sets
 * can swap it. Empty means no grant is ever valid: every Ledger runs the basic set.
 */

/** Base64 of the raw 32-byte Ed25519 public key that tools/shop/addon-keys.mjs prints. */
export const ADDON_GRANT_PUBLIC_KEY = '';

export interface SignedGrant {
  alg: 'Ed25519';
  /** base64url of the JSON payload. The signature covers these characters. */
  payload: string;
  /** base64url of the Ed25519 signature. */
  signature: string;
}

export interface GrantPayload {
  licenceId: number;
  accountId: string;
  taxId: string;
  addons: string[];
  issuedAt: string;
  expiresAt: string;
}

export type GrantCheck =
  | { ok: true; payload: GrantPayload }
  | { ok: false; reason: 'no_key' | 'malformed' | 'bad_signature' | 'expired' | 'other_business' | 'other_account'; payload?: GrantPayload };

export interface GrantExpect {
  /** This Ledger's business tax id (business 1). */
  taxId: string | null;
  /** This Ledger's Cloudflare account id, when the installer set CF_ACCOUNT_ID. */
  accountId: string | null;
  now: Date;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function fromB64(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (ch) => ch.charCodeAt(0));
}

let cached: { raw: string; key: CryptoKey } | null = null;

async function importKey(raw: string): Promise<CryptoKey | null> {
  if (cached?.raw === raw) return cached.key;
  const bytes = fromB64(raw);
  if (bytes.length !== 32) return null;
  const key = await crypto.subtle.importKey('raw', bytes, { name: 'Ed25519' }, false, ['verify']);
  cached = { raw, key };
  return key;
}

function readPayload(grant: SignedGrant): GrantPayload | null {
  try {
    const p = JSON.parse(dec.decode(fromB64(grant.payload))) as Partial<GrantPayload>;
    if (typeof p.licenceId !== 'number' || typeof p.accountId !== 'string' || typeof p.taxId !== 'string') return null;
    if (!Array.isArray(p.addons) || typeof p.issuedAt !== 'string' || typeof p.expiresAt !== 'string' || Number.isNaN(Date.parse(p.expiresAt))) return null;
    return p as GrantPayload;
  } catch {
    return null;
  }
}

/** Checks a grant against a public key (base64 of 32 raw bytes) and this Ledger. Never throws. */
export async function checkGrant(grant: unknown, publicKey: string, expect: GrantExpect): Promise<GrantCheck> {
  if (!publicKey.trim()) return { ok: false, reason: 'no_key' };
  const g = grant as Partial<SignedGrant> | null;
  if (!g || g.alg !== 'Ed25519' || typeof g.payload !== 'string' || typeof g.signature !== 'string') return { ok: false, reason: 'malformed' };
  let good = false;
  try {
    const key = await importKey(publicKey.trim());
    if (!key) return { ok: false, reason: 'no_key' };
    good = await crypto.subtle.verify({ name: 'Ed25519' }, key, fromB64(g.signature), enc.encode(g.payload));
  } catch {
    good = false;
  }
  if (!good) return { ok: false, reason: 'bad_signature' };
  const payload = readPayload(g as SignedGrant);
  if (!payload) return { ok: false, reason: 'malformed' };
  if (Date.parse(payload.expiresAt) <= expect.now.getTime()) return { ok: false, reason: 'expired', payload };
  if (!expect.taxId || payload.taxId !== expect.taxId) return { ok: false, reason: 'other_business', payload };
  if (expect.accountId && payload.accountId !== expect.accountId.trim().toLowerCase()) return { ok: false, reason: 'other_account', payload };
  return { ok: true, payload };
}
