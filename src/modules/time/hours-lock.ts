import { stmt } from '../../core/db';

/**
 * R84: hours on a document are locked. The documents module adds these statements to its own
 * finalize batch, so the hours and the document always change together. Deleting a draft clears
 * the link through the foreign key, and cancelling a document clears it in a trigger
 * (migrations/6800_time_tracking.sql).
 */

/** A revised payment request takes the hours of the one it replaces. Runs before the old one is cancelled. */
export function hoursFollowRevision(db: D1Database, oldId: number, newId: number): D1PreparedStatement[] {
  return [
    stmt(db, 'UPDATE time_entries SET billed_document_id = ? WHERE billed_document_id = ?', newId, oldId),
    stmt(db, 'INSERT OR REPLACE INTO document_timesheets (document_id, attach) SELECT ?, attach FROM document_timesheets WHERE document_id = ?', newId, oldId),
  ];
}

/**
 * Reopens hours once their document is credited in full. The credit is often on the receipt or
 * the invoice made from the payment request, so this walks up from the credited document to the
 * one that holds the hours, then adds every credit below it. A partial credit leaves them locked.
 * Runs after the credit's own link is in.
 */
export function hoursReopenOnCredit(db: D1Database, creditedId: number): D1PreparedStatement {
  return stmt(
    db,
    `WITH RECURSIVE
       up (id) AS (
         SELECT ? UNION
         SELECT l.source_id FROM document_links l JOIN up ON l.target_id = up.id WHERE l.kind IN ('payment', 'converted')
       ),
       down (root, id) AS (
         SELECT id, id FROM up UNION
         SELECT down.root, l.target_id FROM document_links l JOIN down ON l.source_id = down.id WHERE l.kind IN ('payment', 'converted')
       ),
       credited (root, minor) AS (
         SELECT down.root, SUM(l.amount_minor) FROM down
           JOIN document_links l ON l.source_id = down.id AND l.kind = 'credit'
           JOIN documents t ON t.id = l.target_id AND t.status <> 'cancelled'
          GROUP BY down.root
       )
     UPDATE time_entries SET billed_document_id = NULL, billed_minutes = NULL, billed_rate_minor = NULL
      WHERE billed_document_id IN (SELECT c.root FROM credited c JOIN documents d ON d.id = c.root WHERE c.minor >= d.total_minor)`,
    creditedId,
  );
}
