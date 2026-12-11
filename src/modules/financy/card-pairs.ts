import { all, nowIso, stmt } from '../../core/db';
import type { transactionValues } from './sync';

type Values = NonNullable<ReturnType<typeof transactionValues>>;

/**
 * R75: one card charge, one line. A card charge comes first as pending, with value_on empty or the
 * purchase day. When the card bill posts, Financy sends it again under a new id with value_on set
 * to the bill date. The posted row takes over its pending line: same account, day, amount,
 * currency and description (letter case and outer spaces ignored). The link is one to one, so two
 * real equal purchases on one day stay two lines.
 */
export const isPendingCard = (kind: string, bookedOn: string, valueOn: string | null) => kind === 'CARD' && (!valueOn || valueOn === bookedOn);
export const isPostedCard = (kind: string, bookedOn: string, valueOn: string | null) => kind === 'CARD' && !!valueOn && valueOn !== bookedOn;

export const normalDescription = (d: string | null) => (d ?? '').trim().toLowerCase();

export function chargeKey(r: { account: string | null; bookedOn: string; amount: number; currency: string; description: string | null }): string {
  return `${r.account ?? ''}|${r.bookedOn}|${r.amount}|${r.currency}|${normalDescription(r.description)}`;
}

interface StoredPending {
  id: number;
  financy_id: string;
  account_financy_id: string | null;
  booked_on: string;
  amount_minor: number;
  currency: string;
  description: string | null;
}

export interface CardPairing {
  /** The values left to upsert: pending rows that a posted row took over are gone. */
  values: Values[];
  /** Run before the upserts: a stored pending line moves to its posted id. */
  before: D1PreparedStatement[];
  /** Run after the upserts: the old pending ids, kept as aliases of the line they became. */
  after: D1PreparedStatement[];
}

/**
 * Pairs new posted card rows with pending lines, stored or in the same pull. `known` holds the ids
 * already stored. `aliased` holds old pending ids that already became another line: those rows
 * are dropped, so a sync never brings a pending line back.
 */
export async function pairCardCharges(db: D1Database, businessId: number, pulled: Values[], known: Set<string>, aliased: Set<string>): Promise<CardPairing> {
  const values = pulled.filter((v) => !aliased.has(v.financyId));
  const posted = values.filter((v) => !known.has(v.financyId) && isPostedCard(v.kind, v.bookedOn, v.valueOn));
  if (posted.length === 0) return { values, before: [], after: [] };
  const key = (v: Values) => chargeKey({ account: v.accountId, bookedOn: v.bookedOn, amount: v.amount, currency: v.currency, description: v.description });

  // Pending lines, oldest first: stored ones, then new pending rows of this pull.
  const pool = new Map<string, ({ stored: StoredPending } | { fresh: Values })[]>();
  const add = (k: string, item: { stored: StoredPending } | { fresh: Values }) => pool.set(k, [...(pool.get(k) ?? []), item]);
  const stored = await all<StoredPending>(
    db,
    `SELECT id, financy_id, account_financy_id, booked_on, amount_minor, currency, description FROM bank_transactions
     WHERE business_id = ? AND kind = 'CARD' AND (value_on IS NULL OR value_on = booked_on) ORDER BY id`,
    businessId,
  );
  for (const s of stored) add(chargeKey({ account: s.account_financy_id, bookedOn: s.booked_on, amount: s.amount_minor, currency: s.currency, description: s.description }), { stored: s });
  for (const v of values) if (!known.has(v.financyId) && isPendingCard(v.kind, v.bookedOn, v.valueOn)) add(key(v), { fresh: v });

  const dropped = new Set<string>();
  const before: D1PreparedStatement[] = [];
  const after: D1PreparedStatement[] = [];
  for (const p of posted) {
    const pending = pool.get(key(p))?.shift();
    if (!pending) continue;
    const oldId = 'stored' in pending ? pending.stored.financy_id : pending.fresh.financyId;
    // The same pull can still carry the pending row under its old id: it is the same charge.
    dropped.add(oldId);
    if ('stored' in pending) {
      // id, match_status, matched_expense_id, matched_document_id, flow and flow_locked stay.
      before.push(
        stmt(db, 'UPDATE bank_transactions SET financy_id = ?, value_on = ?, description = ?, merchant = ?, updated_at = ? WHERE id = ?', p.financyId, p.valueOn, p.description, p.merchant, nowIso(), pending.stored.id),
      );
    }
    after.push(
      stmt(
        db,
        'INSERT OR IGNORE INTO bank_transaction_aliases (business_id, financy_id, row_id) SELECT ?, ?, id FROM bank_transactions WHERE business_id = ? AND financy_id = ?',
        businessId,
        oldId,
        businessId,
        p.financyId,
      ),
    );
  }
  return { values: values.filter((v) => !dropped.has(v.financyId)), before, after };
}
