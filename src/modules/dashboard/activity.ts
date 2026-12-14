import { all } from '../../core/db';

/**
 * Recent activity for the phone Quick page: the latest documents and expenses, newest first.
 * A document counts from the moment it was issued (finalized_at), a draft from when it was
 * created. An expense counts from when it was uploaded or imported.
 */
export interface ActivityItem {
  kind: 'document' | 'expense';
  id: number;
  at: string;
  /** Document type code, for example 400 or PR. Null for an expense. */
  type: string | null;
  number: number | null;
  status: string;
  /** Client name for a document, supplier name for an expense. */
  name: string | null;
  nameHe: string | null;
  currency: string;
  amountMinor: number;
}

export const ACTIVITY_DEFAULT_LIMIT = 15;
export const ACTIVITY_MAX_LIMIT = 50;

/** R80: what the person may see. An accountant sees no quote, and no area whose switch is off. */
export interface ActivityScope {
  quotes: boolean;
  documents: boolean;
  expenses: boolean;
}

const SEE_ALL: ActivityScope = { quotes: true, documents: true, expenses: true };

export async function recentActivity(db: D1Database, limit: number, businessId: number, scope: ActivityScope = SEE_ALL): Promise<ActivityItem[]> {
  const n = Math.min(Math.max(1, Math.trunc(limit) || ACTIVITY_DEFAULT_LIMIT), ACTIVITY_MAX_LIMIT);
  return all<ActivityItem>(
    db,
    `SELECT * FROM (
       SELECT 'document' AS kind, d.id AS id, COALESCE(d.finalized_at, d.created_at) AS at, d.type AS type,
              d.number AS number, d.status AS status, c.name_en AS name, c.name_he AS nameHe,
              d.currency AS currency, d.total_minor AS amountMinor
         FROM documents d LEFT JOIN clients c ON c.id = d.client_id
        WHERE d.business_id = ? AND ${scope.documents ? '1' : '0'} AND ${scope.quotes ? '1' : "d.type <> 'QT'"}
       UNION ALL
       SELECT 'expense', e.id, e.created_at, NULL, NULL, e.status, s.name, NULL, e.currency, e.amount_minor
         FROM expenses e LEFT JOIN suppliers s ON s.id = e.supplier_id
        WHERE e.business_id = ? AND ${scope.expenses ? '1' : '0'}
     )
     ORDER BY at DESC, kind, id DESC
     LIMIT ?`,
    businessId,
    businessId,
    n,
  );
}
