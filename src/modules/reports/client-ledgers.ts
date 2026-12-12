import { all, first } from '../../core/db';
import { NotFoundError } from '../../core/errors';
import { type ClientLedger, type LedgerEntry, clientLedger } from '../documents/balances';
import { clientDisplayName } from '../clients/display';
import { uploadService } from '../import';

/**
 * Client ledger (תוספת ה׳), reports module: every document and payment for every client with
 * activity in the period, in date order, with a running balance in ILS and in the document's own
 * currency. `clientLedger` (src/modules/documents/balances.ts) already computes the per-currency
 * running balance correctly (conversions, cancellations, source-document handling); this module
 * reuses it per client rather than duplicating that logic, and adds the ILS running balance on
 * top from each row's own ILS amount (`documents.total_ils_minor`, `payments.amount_ils_minor`).
 *
 * Per docs/currency-and-fx.md ("No revaluation of open balances"), an entry with no ILS amount
 * fixed yet (an open foreign-currency quote or demand) contributes nothing to the ILS running
 * balance; it appears once its receipt or tax invoice fixes a rate, the same rule every other ILS
 * figure in the app already follows.
 */

export interface ClientLedgerEntryWithIls extends LedgerEntry {
  debit_ils_minor: number | null;
  credit_ils_minor: number | null;
  balance_ils_minor: number;
}

export interface ClientLedgerReportRow {
  clientId: number;
  clientName: string;
  ledger: Omit<ClientLedger, 'entries'> & { entries: ClientLedgerEntryWithIls[] };
  /** The ILS balance before the period, from the same ILS amounts as the running balance. */
  openingIlsMinor: number;
  closingIlsMinor: number;
  /** R76: true when the client has no document or payment dated in the period. */
  noActivity: boolean;
  /**
   * R17 task 7: documents uploaded from another system (SUMIT, Wave, other), labeled "Issued in
   * <source>". Listed separately rather than merged into `ledger`'s running balance: that balance
   * reconciles Open Ledger IL's own document-and-payment chain, a different kind of record from an
   * already-settled amount carried over from a prior system.
   */
  externalDocuments: Awaited<ReturnType<typeof uploadService.listExternalDocuments>>;
}

export interface ClientLedgersReport {
  from: string;
  to: string;
  /** R76: set when the report is filtered to one client. */
  clientId: number | null;
  clients: ClientLedgerReportRow[];
}

interface DocIlsInfo {
  ilsMinor: number | null;
  totalMinor: number;
}

async function documentIlsAmounts(db: D1Database, ids: number[]): Promise<Map<number, DocIlsInfo>> {
  const map = new Map<number, DocIlsInfo>();
  if (ids.length === 0) return map;
  const rows = await all<{ id: number; total_ils_minor: number | null; currency: string; total_minor: number }>(
    db,
    `SELECT id, total_ils_minor, currency, total_minor FROM documents WHERE id IN (${ids.map(() => '?').join(',')})`,
    ...ids,
  );
  for (const r of rows) {
    map.set(r.id, { ilsMinor: r.total_ils_minor ?? (r.currency === 'ILS' ? r.total_minor : null), totalMinor: r.total_minor });
  }
  return map;
}

/** Client ids with at least one bookkeeping document (final or cancelled, not a quote) dated in the period. */
async function activeClientIds(db: D1Database, from: string, to: string, businessId: number): Promise<{ id: number; name: string }[]> {
  const rows = await all<{ id: number; name_en: string; name_he: string | null }>(
    db,
    `SELECT DISTINCT c.id, c.name_en, c.name_he
     FROM clients c JOIN documents d ON d.client_id = c.id
     JOIN document_types dt ON dt.code = d.type
     WHERE c.business_id = ? AND d.status IN ('final', 'cancelled') AND dt.kind <> 'quote' AND d.date BETWEEN ? AND ?`,
    businessId,
    from,
    to,
  );
  return rows.map((r) => ({ id: r.id, name: clientDisplayName(r, 'en') })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The client, when it belongs to the business. Another business's client is 404. */
async function ownClient(db: D1Database, clientId: number, businessId: number): Promise<{ id: number; name: string }> {
  const row = await first<{ id: number; name_en: string; name_he: string | null }>(db, 'SELECT id, name_en, name_he FROM clients WHERE id = ? AND business_id = ?', clientId, businessId);
  if (!row) throw new NotFoundError('Client not found.');
  return { id: row.id, name: clientDisplayName(row, 'en') };
}

/** The ILS amount each entry adds to or takes from the ILS balance, null when it has none. */
async function ilsDeltas(db: D1Database, entries: LedgerEntry[]): Promise<{ debit: number | null; credit: number | null }[]> {
  const docIds = [...new Set(entries.filter((e) => e.kind === 'document').map((e) => e.document_id))];
  const ilsByDoc = await documentIlsAmounts(db, docIds);
  return entries.map((e) => {
    if (e.kind === 'document') {
      const info = ilsByDoc.get(e.document_id);
      // Only when the entry's debit is the document's full total, not reduced because it
      // replaces a converted source demand (documents/balances.ts clientLedger): the ILS
      // amount on record is for the whole document, and there is no reliable way to split it
      // proportionally onto a partial debit, so that narrower case is left out of the ILS
      // running balance rather than guessed at.
      // A credit note stores a minus on its total and its ILS total, so compare sizes and take
      // the sign from the entry (R76).
      if (info && info.ilsMinor !== null && e.debit_minor !== 0 && Math.abs(e.debit_minor) === Math.abs(info.totalMinor)) {
        return { debit: Math.sign(e.debit_minor) * Math.abs(info.ilsMinor), credit: null };
      }
    } else if (e.kind === 'payment' && e.credit_minor !== 0) {
      // R79: a shekel payment with no ILS amount stored counts its own amount.
      const ils = e.amount_ils_minor ?? (e.currency === 'ILS' ? e.credit_minor : null);
      if (ils !== null) return { debit: null, credit: ils };
    }
    return { debit: null, credit: null };
  });
}

async function clientRow(db: D1Database, c: { id: number; name: string }, from: string, to: string, businessId: number): Promise<ClientLedgerReportRow> {
  // The whole history to the end of the period, so the ILS balance opens where the per-currency
  // balance opens. Entries before the period only feed the opening balance.
  const history = await clientLedger(db, c.id, undefined, to);
  const deltas = await ilsDeltas(db, history.entries);
  const ledger = await clientLedger(db, c.id, from, to);

  let runningIls = 0;
  let openingIls = 0;
  const entries: ClientLedgerEntryWithIls[] = [];
  history.entries.forEach((e, i) => {
    const d = deltas[i]!;
    runningIls += (d.debit ?? 0) - (d.credit ?? 0);
    if (e.date < from) {
      openingIls = runningIls;
      return;
    }
    entries.push({ ...e, debit_ils_minor: d.debit, credit_ils_minor: d.credit, balance_ils_minor: runningIls });
  });

  const externalDocuments = await uploadService.listExternalDocuments(db, { clientId: c.id, from, to }, businessId);
  return {
    clientId: c.id,
    clientName: c.name,
    // The same entries as `ledger`, in the same order: clientLedger keeps the period by date.
    ledger: { ...ledger, entries },
    openingIlsMinor: openingIls,
    closingIlsMinor: runningIls,
    noActivity: entries.length === 0 && externalDocuments.length === 0,
    externalDocuments,
  };
}

/**
 * Every client with activity in the period, or one client when `clientId` is set (R76). One
 * client is listed even with no activity, so its statement shows the opening balance.
 */
export async function clientLedgersReport(db: D1Database, from: string, to: string, businessId: number, clientId: number | null = null): Promise<ClientLedgersReport> {
  const clients = clientId === null ? await activeClientIds(db, from, to, businessId) : [await ownClient(db, clientId, businessId)];
  const rows: ClientLedgerReportRow[] = [];
  for (const c of clients) rows.push(await clientRow(db, c, from, to, businessId));
  return { from, to, clientId, clients: rows };
}
