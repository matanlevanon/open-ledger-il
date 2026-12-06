import type { Env } from '../../env';
import { ADDON_GRANT_PUBLIC_KEY, type GrantCheck, type SignedGrant, checkGrant } from './grant';
import { type Addon, onlyKnown } from './names';

/**
 * R51: the licence broker as the add-on source. The Ledger asks `<ITA_BROKER_URL>/addons` with its
 * broker client name and key once a day (the daily cron), when the design page opens, and when the
 * owner clicks Check again. It keeps the last grant in `settings` and turns an add-on on only while
 * that grant checks (src/modules/addons/grant.ts). A broker that is down leaves the last grant in
 * place until it expires.
 */

export type BrokerAddonEnv = Pick<Env, 'DB' | 'CF_ACCOUNT_ID'> & { ITA_BROKER_URL?: string; ITA_BROKER_CLIENT?: string; ITA_BROKER_KEY?: string };

/** The login broker's address and this install's name and key there, or null when any is missing. */
function brokerOf(env: BrokerAddonEnv): { url: string; client: string; key: string } | null {
  const url = (env.ITA_BROKER_URL ?? '').trim().replace(/\/+$/, '');
  const client = (env.ITA_BROKER_CLIENT ?? '').trim();
  const key = (env.ITA_BROKER_KEY ?? '').trim();
  return url && client && key ? { url, client, key } : null;
}

export const GRANT_SETTING = 'addon_grant';

export interface StoredGrant {
  grant: SignedGrant | null;
  /** When the broker last answered. */
  fetchedAt: string | null;
  /** When the Ledger last asked, answered or not. */
  checkedAt: string;
  /** Why the last ask failed, or null. */
  error: string | null;
}

let trustedKey = ADDON_GRANT_PUBLIC_KEY;

/** Tests only: trust a key made at test time. Production code never calls this. */
export function trustAddonKeyForTests(publicKey: string | null): void {
  trustedKey = publicKey ?? ADDON_GRANT_PUBLIC_KEY;
}

export async function readStoredGrant(db: D1Database): Promise<StoredGrant | null> {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(GRANT_SETTING).first<{ value: string }>();
  if (!row) return null;
  try {
    return JSON.parse(row.value) as StoredGrant;
  } catch {
    return null;
  }
}

async function store(db: D1Database, value: StoredGrant): Promise<void> {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(GRANT_SETTING, JSON.stringify(value), value.checkedAt)
    .run();
}

export interface RefreshDeps {
  fetch?: typeof fetch;
  now?: Date;
  /** Milliseconds before the broker call gives up. Default 10 s. */
  timeoutMs?: number;
}

export type RefreshResult = { status: 'no_broker' } | { status: 'ok'; addons: Addon[] } | { status: 'failed'; error: string };

/** Asks the broker for the grant and stores the answer. Never throws: a failure keeps the last grant. */
export async function refreshGrant(env: BrokerAddonEnv, deps: RefreshDeps = {}): Promise<RefreshResult> {
  const now = (deps.now ?? new Date()).toISOString();
  const broker = brokerOf(env);
  if (!broker) return { status: 'no_broker' };
  const prior = await readStoredGrant(env.DB);
  try {
    const res = await (deps.fetch ?? fetch)(`${broker.url}/addons`, {
      headers: { 'X-Ita-Client': broker.client, 'X-Ita-Client-Key': broker.key, Accept: 'application/json' },
      signal: AbortSignal.timeout(deps.timeoutMs ?? 10_000),
    });
    if (!res.ok) throw new Error(`The broker answered HTTP ${res.status}.`);
    const body = (await res.json()) as { addons?: unknown; grant?: SignedGrant | null };
    const grant = body.grant && typeof body.grant === 'object' ? body.grant : null;
    await store(env.DB, { grant, fetchedAt: now, checkedAt: now, error: null });
    return { status: 'ok', addons: onlyKnown(Array.isArray(body.addons) ? body.addons : []) };
  } catch (err) {
    const error = err instanceof Error ? err.message.slice(0, 200) : 'The broker did not answer.';
    console.log(`addons.refresh_failed ${error}`);
    await store(env.DB, { grant: prior?.grant ?? null, fetchedAt: prior?.fetchedAt ?? null, checkedAt: now, error });
    return { status: 'failed', error };
  }
}

async function ledgerTaxId(db: D1Database): Promise<string | null> {
  const row = await db.prepare('SELECT tax_id FROM businesses WHERE id = 1').first<{ tax_id: string | null }>();
  return row?.tax_id?.trim() || null;
}

/** The stored grant, checked now against the built-in key and this Ledger. */
export async function checkStoredGrant(env: Pick<Env, 'DB' | 'CF_ACCOUNT_ID'>, now = new Date()): Promise<{ stored: StoredGrant | null; check: GrantCheck | null }> {
  const stored = await readStoredGrant(env.DB);
  if (!stored?.grant) return { stored, check: null };
  const check = await checkGrant(stored.grant, trustedKey, { taxId: await ledgerTaxId(env.DB), accountId: env.CF_ACCOUNT_ID?.trim() || null, now });
  return { stored, check };
}

/** The add-ons the stored grant turns on. Only a grant that checks counts. */
export async function brokerAddons(env: Pick<Env, 'DB' | 'CF_ACCOUNT_ID'>, now = new Date()): Promise<Addon[]> {
  const { check } = await checkStoredGrant(env, now);
  return check?.ok ? onlyKnown(check.payload.addons) : [];
}
