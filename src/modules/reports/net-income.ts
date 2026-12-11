import { all } from '../../core/db';
import { divRound } from '../../core/money';
import { externalIsIncomeSql, externalKindSql, externalSignSql } from '../import/external-kind';
import { getEntityType } from '../legal-mode/business-type';

/**
 * R72: what counts as income, in one place. A final document counts when its kind is an income
 * kind. A receipt that pays a tax invoice does not, and neither does a credit of that receipt: the
 * invoice is the income. A receipt that pays an invoice only in part counts the rest.
 *
 * Every reader picks one of two amounts. The printed total has the VAT in it: the Income report,
 * the dashboard and the ceiling. The amount before VAT is for the P&L, the annual summary and the
 * total income line, because recognized expenses are before the VAT the business deducts. An עוסק
 * פטור charges no VAT, so for it the two are the same.
 */
export const INCOME_KINDS = "'receipt', 'credit', 'invoice', 'invoice_receipt', 'credit_invoice'";

/**
 * R73: what a receipt pays of an imported tax invoice. That link carries no amount, so the receipts
 * of one invoice cover it in order, less what was credited, until it is paid in full. A receipt in
 * another currency than the invoice pays it with its whole amount: the rest is an exchange
 * difference, not a sale.
 */
const IMPORTED_INVOICE_PAYMENTS = `SELECT xr.document_id, CASE WHEN x.currency <> xd.currency THEN xd.total_minor ELSE MAX(0, MIN(xd.total_minor, x.total_minor - COALESCE((
            SELECT SUM(e.total_minor + COALESCE((SELECT SUM(c.total_minor) FROM document_links k JOIN documents c ON c.id = k.target_id
                     WHERE k.source_id = e.id AND k.kind = 'credit' AND c.status = 'final'), 0))
              FROM external_document_receipts er JOIN documents e ON e.id = er.document_id
             WHERE er.external_id = x.id AND e.status = 'final' AND e.currency = x.currency AND e.id < xd.id), 0))) END
          FROM external_document_receipts xr JOIN documents xd ON xd.id = xr.document_id JOIN document_types xt ON xt.code = xd.type
          JOIN external_documents x ON x.id = xr.external_id
         WHERE xt.kind = 'receipt' AND ${externalKindSql('x.doc_type')} = 'invoice'`;

/** Joins `inv` to the documents row `d`: the receipt that pays a tax invoice, or the one `d` credits. Binds nothing. */
export const INVOICE_RECEIPT_JOIN = `LEFT JOIN (
    SELECT r.id AS id, r.total_minor AS total, MAX(0, r.total_minor - SUM(pays.amount)) AS counted
      FROM (
        SELECT l.target_id AS receipt_id, l.amount_minor AS amount
          FROM document_links l JOIN documents s ON s.id = l.source_id JOIN document_types st ON st.code = s.type
         WHERE l.kind = 'payment' AND st.kind = 'invoice' AND s.status = 'final'
        UNION ALL
        ${IMPORTED_INVOICE_PAYMENTS}
      ) pays JOIN documents r ON r.id = pays.receipt_id
     GROUP BY r.id
  ) inv ON inv.id = COALESCE((SELECT cl.source_id FROM document_links cl WHERE cl.target_id = d.id AND cl.kind = 'credit' LIMIT 1), d.id)`;

/**
 * The part of an amount that is income, rounded half up, and the same way for a credit. SQLite cuts
 * an integer division towards zero, so the remainder decides. Needs INVOICE_RECEIPT_JOIN.
 */
export const countedSql = (amount: string) =>
  `(CASE WHEN inv.id IS NULL THEN ${amount} WHEN inv.total = 0 THEN 0
    ELSE ${amount} * inv.counted / inv.total + CASE WHEN 2 * ABS(${amount} * inv.counted % inv.total) < inv.total THEN 0 WHEN ${amount} < 0 THEN -1 ELSE 1 END END)`;

/** Whether the business takes the VAT off its income: עוסק מורשה or a company. */
export async function chargesVat(db: D1Database, businessId: number): Promise<boolean> {
  return (await getEntityType(db, businessId)) !== 'osek_patur';
}

/** Income before VAT of one month, in ILS. */
export interface NetIncomeMonth {
  month: string;
  issuedIlsMinor: number;
  importedIlsMinor: number;
}

interface Row {
  month: string;
  imported: number;
  currency: string;
  total: number;
  vat: number;
  ils: number | null;
}

/** The ILS amount without its VAT. A foreign document's VAT takes the same share of its ILS total. */
export function beforeVat(ilsMinor: number, totalMinor: number, vatMinor: number): number {
  if (vatMinor === 0 || totalMinor === 0) return ilsMinor;
  if (ilsMinor === totalMinor) return ilsMinor - vatMinor;
  // Credits carry a minus on the total and on the VAT alike, so the share itself is positive.
  const share = divRound(BigInt(ilsMinor) * BigInt(Math.abs(vatMinor)), BigInt(Math.abs(totalMinor)));
  return ilsMinor - Number(share);
}

export async function netIncomeByMonth(db: D1Database, from: string, to: string, businessId: number): Promise<NetIncomeMonth[]> {
  const registered = await chargesVat(db, businessId);
  const rows = await all<Row>(
    db,
    `SELECT strftime('%Y-%m', d.date) AS month, 0 AS imported, d.currency AS currency, ${countedSql('d.total_minor')} AS total, ${countedSql('d.vat_amount_minor')} AS vat, ${countedSql('d.total_ils_minor')} AS ils
       FROM documents d JOIN document_types dt ON dt.code = d.type ${INVOICE_RECEIPT_JOIN}
      WHERE d.business_id = ? AND d.status = 'final' AND dt.kind IN (${INCOME_KINDS}) AND d.date BETWEEN ? AND ?
     UNION ALL
     SELECT strftime('%Y-%m', x.issue_date), 1, x.currency, ${externalSignSql('x.doc_type')} * x.total_minor, ${externalSignSql('x.doc_type')} * x.vat_amount_minor,
       ${externalSignSql('x.doc_type')} * x.total_ils_minor
       FROM external_documents x
      WHERE x.business_id = ? AND x.issue_date BETWEEN ? AND ? AND ${externalIsIncomeSql('x.doc_type')}`,
    businessId,
    from,
    to,
    businessId,
    from,
    to,
  );
  const months = new Map<string, NetIncomeMonth>();
  for (const r of rows) {
    const gross = r.ils ?? (r.currency === 'ILS' ? r.total : 0);
    const ils = registered ? beforeVat(gross, r.total, r.vat) : gross;
    const m = months.get(r.month) ?? { month: r.month, issuedIlsMinor: 0, importedIlsMinor: 0 };
    if (r.imported === 1) m.importedIlsMinor += ils;
    else m.issuedIlsMinor += ils;
    months.set(r.month, m);
  }
  return [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}
