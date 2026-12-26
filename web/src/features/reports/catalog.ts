import type { MessageKey } from '../../i18n';
import type { PeriodPreset } from './period';

/**
 * R21 reports list, grouped like SUMIT's "דוחות מערכת". `catalog` reports render through the
 * shared view over /api/reports/r/:id. The others keep their own panels.
 */

export type ReportGroup = 'clients' | 'income' | 'expenses' | 'tax';

export interface ReportEntry {
  id: string;
  label: MessageKey;
  group: ReportGroup | null;
  catalog: boolean;
  /** Default period preset. Null: the report reads open items as of today, with no period. */
  period: PeriodPreset | null;
  /** Offer compare-to-previous-period. The ILS column it compares. */
  compare?: string;
  /** R79: an old id. Opens this report with these filters, so old links keep working. */
  alias?: { id: string; filters: Record<string, string> };
}

export const REPORT_GROUPS: { id: ReportGroup; label: MessageKey }[] = [
  { id: 'clients', label: 'rep.group.clients' },
  { id: 'income', label: 'rep.group.income' },
  { id: 'expenses', label: 'rep.group.expenses' },
  { id: 'tax', label: 'rep.group.tax' },
];

export const REPORT_ENTRIES: ReportEntry[] = [
  { id: 'client-statement', label: 'rep.clientStatement', group: 'clients', catalog: false, period: 'thisYear' },
  { id: 'open-documents', label: 'rep.openDocuments', group: 'clients', catalog: true, period: null },
  { id: 'income-by-client', label: 'rep.incomeByClient', group: 'clients', catalog: true, period: 'thisYear', compare: 'ils' },
  { id: 'hours-by-client', label: 'rep.hoursByClient', group: 'clients', catalog: true, period: 'thisMonth' },

  { id: 'income', label: 'rep.income', group: 'income', catalog: false, period: 'thisYear' },
  { id: 'all-documents', label: 'rep.allDocuments', group: 'income', catalog: true, period: 'thisYear' },
  { id: 'sales-by-service', label: 'rep.salesByService', group: 'income', catalog: true, period: 'thisYear', compare: 'ils' },
  { id: 'income-by-payment-method', label: 'rep.incomeByPaymentMethod', group: 'income', catalog: true, period: 'thisYear', compare: 'ils' },
  { id: 'credits-issued', label: 'rep.creditsIssued', group: 'income', catalog: true, period: 'thisYear' },

  { id: 'expenses', label: 'rep.expenses', group: 'expenses', catalog: false, period: 'thisYear' },
  { id: 'purchases-by-supplier', label: 'rep.purchasesBySupplier', group: 'expenses', catalog: true, period: 'thisYear', compare: 'ils' },
  { id: 'expenses-by-category', label: 'rep.expensesByCategory', group: 'expenses', catalog: true, period: 'thisYear', compare: 'ils' },
  { id: 'recognition-by-category', label: 'recognition.report.byCategory', group: 'expenses', catalog: true, period: 'thisYear' },
  { id: 'fixed-assets', label: 'recognition.report.fixedAssets', group: 'expenses', catalog: true, period: 'thisYear' },
  { id: 'vat-report', label: 'rep.vatReport', group: 'tax', catalog: false, period: null },
  { id: 'input-vat', label: 'recognition.report.inputVat', group: 'tax', catalog: true, period: 'thisYear' },
  { id: 'fixed-vs-one-off', label: 'rep.fixedVsOneOff', group: 'expenses', catalog: true, period: 'thisYear' },
  { id: 'bank-vs-books', label: 'rep.bankVsBooks', group: 'expenses', catalog: true, period: 'thisYear' },

  { id: 'profit-loss', label: 'rep.profitLoss', group: 'tax', catalog: false, period: 'thisYear' },
  { id: 'cash-flow', label: 'rep.cashFlow', group: 'tax', catalog: true, period: 'last12' },
  { id: 'annual-summary', label: 'rep.annualSummary', group: 'tax', catalog: true, period: 'lastYear' },
  { id: 'ceiling', label: 'rep.ceiling', group: 'tax', catalog: false, period: null },
  { id: 'pack', label: 'rep.pack', group: 'tax', catalog: false, period: null },
  { id: 'documents-zip', label: 'rep.documentsZip', group: 'tax', catalog: false, period: 'lastMonth' },

  // Drill-down target only, not in the list.
  { id: 'expense-items', label: 'rep.expenseItems', group: null, catalog: true, period: 'thisYear' },
  { id: 'income-vs-received', label: 'rep.incomeVsReceived', group: null, catalog: true, period: 'thisYear' },

  // R79: old ids. Each opens Open documents, filtered or grouped the same way.
  { id: 'open-proformas', label: 'rep.openDocuments', group: null, catalog: true, period: null, alias: { id: 'open-documents', filters: { type: 'proforma' } } },
  { id: 'open-payment-requests', label: 'rep.openDocuments', group: null, catalog: true, period: null, alias: { id: 'open-documents', filters: { type: 'payment-request' } } },
  { id: 'aged-receivables', label: 'rep.openDocuments', group: null, catalog: true, period: null, alias: { id: 'open-documents', filters: { group: 'bucket' } } },
  { id: 'debtors', label: 'rep.openDocuments', group: null, catalog: true, period: null, alias: { id: 'open-documents', filters: { group: 'clientKey' } } },
];

export const DEFAULT_REPORT = 'income';

export function reportEntry(id: string | null): ReportEntry {
  return REPORT_ENTRIES.find((r) => r.id === id) ?? REPORT_ENTRIES.find((r) => r.id === DEFAULT_REPORT)!;
}

/** URL filters a report may carry from a drill-down. */
export const FILTER_KEYS = ['clientId', 'clientName', 'type', 'status', 'bucket', 'supplierId', 'categoryId', 'fixed', 'service', 'method', 'group', 'late'];

/** R79: filters a report sets with its own controls, so no chip repeats them. */
export const OWN_CONTROL_KEYS: Record<string, string[]> = {
  'all-documents': ['type'],
  'open-documents': ['type', 'group', 'late', 'clientId', 'clientName'],
};
