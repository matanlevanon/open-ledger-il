import { type AuditActor, auditStatement } from './audit';
import { type SqlValue, first, stmt, transaction } from './db';
import { DomainError } from './errors';

/**
 * R57 task 3: Every Add has a Delete. An item the user added deletes, with its children, unless a
 * record points at it. Then the answer is 409 `in_use`, names what uses it and how many, and the
 * screen offers Switch off instead. The check runs here, on the server.
 */

/** One kind of record that keeps an item alive. `sql` counts them: `SELECT COUNT(*) AS n ...`. */
export interface Reference {
  /** The noun for one and for many, for example "work order/work orders". */
  label: string;
  sql: string;
  params: SqlValue[];
}

export interface InUse {
  label: string;
  count: number;
}

/** "work order/work orders" read for a count. */
function noun(label: string, count: number): string {
  const [one, many] = label.split('/');
  return count === 1 ? one! : (many ?? one!);
}

/** 409: something points at the item. The screen offers Switch off and says why. */
export class InUseError extends DomainError {
  constructor(readonly uses: InUse[]) {
    super('in_use', `Used on ${uses.map((u) => `${u.count} ${noun(u.label, u.count)}`).join(' and ')}. Switch off instead.`, 409, { uses, switchOff: true });
  }
}

/** Counts every reference. Empty when nothing uses the item. */
export async function usesOf(db: D1Database, refs: Reference[]): Promise<InUse[]> {
  const out: InUse[] = [];
  for (const r of refs) {
    const row = await first<{ n: number }>(db, r.sql, ...r.params);
    const count = Number(row?.n ?? 0);
    if (count > 0) out.push({ label: r.label, count });
  }
  return out;
}

export interface DeleteSpec {
  actor: AuditActor;
  /** Audit action, for example `service.delete`. */
  action: string;
  entity: string;
  id: number;
  /** The item's content, kept in the audit row. */
  content: unknown;
  refs: Reference[];
  /** The deletes, children first. They run in one batch with the audit row. */
  deletes: D1PreparedStatement[];
}

/** Refuses with InUseError when something uses the item, else deletes it and audits its content. */
export async function deleteOrRefuse(db: D1Database, spec: DeleteSpec): Promise<void> {
  const uses = await usesOf(db, spec.refs);
  if (uses.length) throw new InUseError(uses);
  await transaction(db, [...spec.deletes, auditStatement(db, spec.actor, spec.action, spec.entity, spec.id, { deleted: spec.content })]);
}

/** A COUNT(*) reference in one line. */
export function ref(label: string, sql: string, ...params: SqlValue[]): Reference {
  return { label, sql, params };
}

export { stmt };
