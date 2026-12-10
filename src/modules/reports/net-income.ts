import { all } from '../../core/db';
import { divRound } from '../../core/money';
import { externalIsIncomeSql, externalSignSql } from '../import/external-kind';
import { getEntityType } from '../legal-mode/business-type';

/**
 * R71: income before VAT, by month, in ILS. The P&L, the annual summary and the dashboard's total
 * income line use it, because recognized expenses are before the VAT the business deducts.
 *
 * An עוסק פטור charges no VAT, so its income is the document total. An עוסק מורשה or a company
 * collects the VAT for the state, so the VAT on the document comes off, credits included. A plain
 * receipt that pays a tax invoice (and a credit of one) adds nothing: the invoice is the income.
 */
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

const INCOME_KINDS = "'receipt', 'credit', 'invoice', 'invoice_receipt', 'credit_invoice'";

/** The receipts that pay a tax invoice. */
const INVOICE_RECEIPTS = `SELECT l.target_id FROM document_links l JOIN documents s ON s.id = l.source_id JOIN document_types st ON st.code = s.type
  WHERE l.kind = 'payment' AND st.kind = 'invoice'`;

/** The ILS amount without its VAT. A foreign document's VAT takes the same share of its ILS total. */
export function beforeVat(ilsMinor: number, totalMinor: number, vatMinor: number): number {
  if (vatMinor === 0 || totalMinor === 0) return ilsMinor;
  if (ilsMinor === totalMinor) return ilsMinor - vatMinor;
  // Credits carry a minus on the total and on the VAT alike, so the share itself is positive.
  const share = divRound(BigInt(ilsMinor) * BigInt(Math.abs(vatMinor)), BigInt(Math.abs(totalMinor)));
  return ilsMinor - Number(share);
}

export async function netIncomeByMonth(db: D1Database, from: string, to: string, businessId: number): Promise<NetIncomeMonth[]> {
  const registered = (await getEntityType(db, businessId)) !== 'osek_patur';
  const rows = await all<Row>(
    db,
    `SELECT strftime('%Y-%m', d.date) AS month, 0 AS imported, d.currency AS currency, d.total_minor AS total, d.vat_amount_minor AS vat, d.total_ils_minor AS ils
       FROM documents d JOIN document_types dt ON dt.code = d.type
      WHERE d.business_id = ? AND d.status = 'final' AND dt.kind IN (${INCOME_KINDS}) AND d.date BETWEEN ? AND ?
        AND d.id NOT IN (${INVOICE_RECEIPTS})
        AND d.id NOT IN (SELECT c.target_id FROM document_links c WHERE c.kind = 'credit' AND c.source_id IN (${INVOICE_RECEIPTS}))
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
