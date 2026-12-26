import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { type Cell, type FilterOption, type MoneyValue, type ReportColumn, type ReportLink, type ReportResult, type ReportRow, type SummaryLine, fetchReport, payslipQuery, reportQuery } from '../../api/reports';
import { usePreferences } from '../../app/preferences';
import { MethodSalarySection, PayslipControls, usePayslipChoice } from './payslips';
import { EmptyState } from '../../components/EmptyState';
import { MoneyCell } from '../../components/MoneyCell';
import { type MessageKey, useT } from '../../i18n';
import { formatMoney } from '../../lib/money';
import { useMonthLabel } from '../dashboard/charts';
import { ErrorNote, Loading } from '../documents/ui';
import { previousRange } from './period';

/** Column headers, keyed by the English header the Worker sends. An unknown header shows as sent. */
const HEADER_KEYS: Record<string, MessageKey> = {
  Document: 'rcol.document',
  Client: 'rcol.client',
  Date: 'rcol.date',
  Due: 'rcol.due',
  'Days late': 'rcol.daysLate',
  Bucket: 'rcol.bucket',
  Open: 'rcol.open',
  'Open ILS': 'rcol.openIls',
  'How late': 'rcol.howLate',
  'Open, original currency': 'rcol.openOriginal',
  'Open documents': 'rcol.openDocuments',
  'Open balance': 'rcol.openBalance',
  Documents: 'rcol.documents',
  'Paid, original currency': 'rcol.paidOriginal',
  'Paid ILS': 'rcol.paidIls',
  'Unpaid ILS': 'rcol.unpaidIls',
  'Total ILS': 'rcol.totalIls',
  Type: 'rcol.type',
  Number: 'rcol.number',
  Status: 'rcol.status',
  Amount: 'rcol.amount',
  'Amount ILS': 'rcol.amountIls',
  Service: 'rcol.service',
  Quantity: 'rcol.quantity',
  Person: 'rcol.person',
  Hours: 'rcol.hours',
  Billed: 'rcol.onDocument',
  Unbilled: 'rcol.notBilledYet',
  'Not billable': 'rcol.notBillable',
  'Unbilled value': 'rcol.notBilledValue',
  'Amount, original currency': 'rcol.amountOriginal',
  'Payment method': 'rcol.paymentMethod',
  Payments: 'rcol.payments',
  Credit: 'rcol.credit',
  Credits: 'rcol.credits',
  Reason: 'rcol.reason',
  Supplier: 'rcol.supplier',
  Expenses: 'rcol.expenses',
  Category: 'rcol.category',
  Month: 'rcol.month',
  'Fixed ILS': 'rcol.fixedIls',
  'One-off ILS': 'rcol.oneOffIls',
  'Not marked ILS': 'rcol.notMarkedIls',
  Fixed: 'rcol.fixed',
  'Money in ILS': 'rcol.moneyIn',
  'Money in, imported ILS': 'rcol.moneyInImported',
  'Money out ILS': 'rcol.moneyOut',
  'Net change ILS': 'rcol.netChange',
  Year: 'rcol.year',
  Line: 'rcol.line',
  'VAT paid ILS': 'recognition.col.vatPaid',
  'VAT deductible ILS': 'recognition.col.vatDeductible',
  'Recognized for income tax ILS': 'recognition.col.recognized',
  'Not recognized ILS': 'recognition.col.notRecognized',
  Asset: 'recognition.col.asset',
  'In service from': 'recognition.expense.inService',
  'Cost ILS': 'recognition.col.cost',
  Rate: 'recognition.col.rate',
  'Depreciation ILS': 'recognition.col.depreciation',
  'Accumulated ILS': 'recognition.col.accumulated',
  'Book value ILS': 'recognition.col.bookValue',
  'VAT period': 'recognition.col.vatPeriod',
  'Income, original currency': 'rcol.incomeOriginal',
  'Income ILS': 'rcol.incomeIls',
  'Still open ILS': 'rcol.stillOpenIls',
  'Income ILS, by document date': 'rcol.incomeByDocDate',
  'Received ILS, by payment date': 'rcol.receivedByPayDate',
  'Difference ILS': 'rcol.differenceIls',
  'Amount, document currency': 'rcol.amountDoc',
  'Amount, expense currency': 'rcol.amountExpense',
  'Credit document': 'rcol.creditDocument',
  Items: 'rcol.items',
};

/**
 * R79: the Income report counts documents by their date, Income by payment method counts money by
 * the date it came in. When the two totals differ, both pages say so and link to the documents behind it.
 */
export function IncomeGapLine({ documentIncome, received, from, to }: { documentIncome: number; received: number; from: string; to: string }) {
  const t = useT();
  if (documentIncome === received) return null;
  return (
    <p className="text-xs text-muted" data-testid="income-gap">
      {t('rep.gap.fromIncome', { amount: formatMoney(documentIncome - received, 'ILS') })}{' '}
      <Link to={linkPath({ kind: 'report', report: 'income-vs-received', params: { from, to } })} className="font-semibold text-accent-2 hover:underline">
        {t('rep.gap.show')}
      </Link>
    </p>
  );
}

/** Fixed cell values the Worker sends in English. */
const VALUE_KEYS: Record<string, MessageKey> = {
  current: 'dash.bucket.current',
  '1-30': 'dash.bucket.1to30',
  '31-60': 'dash.bucket.31to60',
  '61-90': 'dash.bucket.61to90',
  '90+': 'dash.bucket.over90',
  final: 'rval.final',
  cancelled: 'rval.cancelled',
  draft: 'rval.draft',
  imported: 'dash.imported',
  Uncategorized: 'rval.uncategorized',
  'No client': 'dash.noClient',
  Fixed: 'rval.fixed',
  'One-off': 'rval.oneOff',
  'Income, Open Ledger IL documents': 'rval.incomeIssued',
  'Income, imported documents': 'rval.incomeImported',
  'Total income': 'rval.totalIncome',
  'Total expenses': 'rval.totalExpenses',
  'Net income': 'rval.netIncome',
  Depreciation: 'recognition.col.depreciation',
  'Mobile phone, yearly cap': 'recognition.val.mobileCap',
  'Imported, method not recorded': 'rval.importedMethod',
};

export function linkPath(link: ReportLink): string {
  switch (link.kind) {
    case 'document':
      return `/income/documents/${link.id}`;
    case 'expense':
      return `/expenses/${link.id}`;
    case 'client':
      return `/clients/${link.id}`;
    case 'report':
      return `/reports?${new URLSearchParams({ report: link.report, ...link.params }).toString()}`;
  }
}

function isMoney(v: Cell | undefined): v is MoneyValue {
  return typeof v === 'object' && v !== null && 'minor' in v && 'currency' in v;
}

function useCellRenderer() {
  const t = useT();
  const month = useMonthLabel();
  const text = (v: string): string => {
    if (VALUE_KEYS[v]) return t(VALUE_KEYS[v]);
    if (v.startsWith('Expenses: ')) return `${t('rval.expensesPrefix')} ${text(v.slice(10))}`;
    return v;
  };
  return (col: ReportColumn, v: Cell | undefined) => {
    if (v === null || v === undefined || v === '') return '';
    switch (col.kind) {
      case 'ils':
        return <span className="ltr-nums">{formatMoney(v as number, 'ILS')}</span>;
      case 'money':
        return isMoney(v) ? <MoneyCell amountMinor={v.minor} currency={v.currency} /> : '';
      case 'moneyList':
        return (
          <span className="ltr-nums">
            {Object.entries(v as Record<string, number>)
              .map(([c, m]) => formatMoney(m, c))
              // R79: amounts in different currencies sit side by side, never added.
              .join(' · ')}
          </span>
        );
      case 'quantity':
        return <span className="ltr-nums">{quantityText(v as number)}</span>;
      case 'int':
      case 'date':
        return <span className="ltr-nums">{String(v)}</span>;
      case 'month':
        return month(String(v));
      default:
        return text(String(v));
    }
  };
}

/** R79: the All documents summary, as the Worker builds it, over the rows shown. */
const SUMMARY_KINDS: { key: string; kinds: string[] }[] = [
  { key: 'requested', kinds: ['demand'] },
  { key: 'invoiced', kinds: ['invoice', 'invoice_receipt'] },
  { key: 'received', kinds: ['receipt', 'invoice_receipt'] },
  { key: 'credited', kinds: ['credit', 'credit_invoice'] },
];

/** R79: Bank vs books, each line added over the months. */
const BANK_LINES: Record<string, (line: string) => boolean> = {
  bankOut: (l) => l.startsWith('Bank money out'),
  expenses: (l) => l === 'Money out recorded as expenses',
  bankIn: (l) => l === 'Bank money in',
  receipts: (l) => l === 'Money in recorded as receipts',
  gapOut: (l) => l === 'Card and bank charges with no expense',
  gapIn: (l) => l === 'Deposits with no receipt',
};

/** The summary block over the rows shown, so search narrows it as it narrows the table. */
export function summarize(rows: ReportRow[], template: SummaryLine[]): SummaryLine[] {
  const lines = template.map((l) => ({ ...l, count: 0, ilsMinor: 0 }));
  for (const r of rows) {
    if (r.muted) continue;
    const ils = typeof r.cells.ils === 'number' ? r.cells.ils : 0;
    for (const l of lines) {
      const bank = BANK_LINES[l.key];
      if (bank) {
        if (!bank(String(r.cells.line ?? ''))) continue;
        l.count += typeof r.cells.count === 'number' ? r.cells.count : 0;
        l.ilsMinor += ils;
        continue;
      }
      if (!SUMMARY_KINDS.find((k) => k.key === l.key)?.kinds.includes(String(r.cells.kind ?? ''))) continue;
      l.count += 1;
      l.ilsMinor += ils;
    }
    const received = lines.find((l) => l.key === 'received');
    if (received && typeof r.cells.refund === 'number') received.ilsMinor += r.cells.refund;
  }
  return lines;
}

const SUMMARY_KEYS: Record<string, MessageKey> = {
  requested: 'rsum.requested',
  invoiced: 'rsum.invoiced',
  received: 'rsum.received',
  credited: 'rsum.credited',
  bankOut: 'rsum.bankOut',
  expenses: 'rsum.bankExpenses',
  bankIn: 'rsum.bankIn',
  receipts: 'rsum.bankReceipts',
  gapOut: 'rsum.gapOut',
  gapIn: 'rsum.gapIn',
};

/** R79: a summary block, one line per meaning, each with its number and count. No grand total. */
export function SummaryBlock({ lines }: { lines: SummaryLine[] }) {
  const t = useT();
  return (
    <dl data-testid="report-summary" className="grid gap-2 rounded-card border border-line p-3 text-sm sm:grid-cols-2">
      {lines.map((l) => (
        <div key={l.key} data-testid={`summary-${l.key}`} className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">
            {SUMMARY_KEYS[l.key] ? t(SUMMARY_KEYS[l.key]!) : l.label}
            <span className="block text-xs">{t(BANK_LINES[l.key] ? 'rsum.items' : 'rsum.count', { count: String(l.count) })}</span>
          </dt>
          <dd className="ltr-nums font-semibold text-ink">{formatMoney(l.ilsMinor, 'ILS')}</dd>
        </div>
      ))}
    </dl>
  );
}

/** R79: pick one or more document types. Narrows the table and the summary together. */
function TypePicker({ options, value, onChange }: { options: FilterOption[]; value: string | undefined; onChange: (v?: string) => void }) {
  const t = useT();
  const { locale } = usePreferences();
  const picked = new Set((value ?? '').split(',').filter(Boolean));
  const toggle = (v: string) => {
    const next = new Set(picked);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(next.size ? [...next].join(',') : undefined);
  };
  return (
    <details className="relative text-sm" data-testid="type-picker">
      <summary className="cursor-pointer rounded-control border border-line px-3 py-1 text-ink hover:bg-surface">
        {t('rfilter.types')}: {picked.size ? t('rfilter.typesPicked', { count: String(picked.size) }) : t('rfilter.allTypes')}
      </summary>
      <fieldset className="absolute z-10 mt-1 max-h-72 w-64 overflow-auto rounded-card border border-line bg-canvas p-2 shadow-card">
        <legend className="sr-only">{t('rfilter.types')}</legend>
        {options.map((o) => (
          <label key={o.value} className="flex items-center gap-2 px-1 py-1 text-ink">
            <input type="checkbox" checked={picked.has(o.value)} onChange={() => toggle(o.value)} />
            {locale === 'he' ? o.he : o.en}
          </label>
        ))}
      </fieldset>
    </details>
  );
}

/** R79: the figure under the title says what it is. Keyed by the English label the Worker sends. */
const HEADLINE_KEYS: Record<string, MessageKey> = {
  'Open, not yet paid': 'rhead.open',
  'Hours logged in the period': 'rhead.hours',
  'Business income, documents dated in the period': 'rhead.income',
  'Sales before VAT, documents dated in the period': 'rhead.salesBeforeVat',
  'Money received in the period': 'rhead.received',
  'Income less money received': 'rhead.gap',
  'Credits issued in the period': 'rhead.credits',
  'Expenses dated in the period': 'rhead.expenses',
  'Net change in the period': 'rhead.netChange',
  'Recognized for income tax in the period': 'rhead.recognized',
  'Depreciation for the period': 'rhead.depreciation',
  'VAT deductible in the period': 'rhead.vatDeductible',
};

/** R79: a search or a filter narrowed the table. The figures above follow it. */
export function FilteredNote({ shown, all }: { shown: number; all: number }) {
  const t = useT();
  if (shown >= all) return null;
  return (
    <p data-testid="filtered-note" className="text-xs text-muted">
      {t('rep.filtered', { shown: String(shown), all: String(all) })}
    </p>
  );
}

/** Text a search box matches: every text cell, and the names a cell shows. */
const rowText = (r: ReportRow) => Object.values(r.cells).filter((v): v is string => typeof v === 'string');

/** Sums an ILS column over the rows shown. */
/** Thousandths, 1500 is "1.5". */
const quantityText = (milli: number) => (milli / 1000).toLocaleString('en', { maximumFractionDigits: 3 });

const sumColumn = (rows: ReportRow[], key: string) => rows.reduce((s, r) => s + (typeof r.cells[key] === 'number' ? (r.cells[key] as number) : 0), 0);

/** Sums a money column per currency, never across currencies. */
function byCurrency(rows: ReportRow[], key: string): [string, number][] {
  const out = new Map<string, number>();
  for (const r of rows) {
    const v = r.cells[key];
    if (isMoney(v)) out.set(v.currency, (out.get(v.currency) ?? 0) + v.minor);
  }
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/** R79: the figure under the title, with its label. It equals the Total row of its column. */
export function HeadlineFigure({ label, ilsMinor, currencies, value }: { label: string; ilsMinor: number; currencies?: [string, number][]; /** R84: a figure that is not money, ready to show. */ value?: string }) {
  const t = useT();
  return (
    <div data-testid="headline" className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="text-sm text-muted">{HEADLINE_KEYS[label] ? t(HEADLINE_KEYS[label]!) : label}</span>
      <span data-testid="headline-value" className="ltr-nums font-heading text-2xl text-ink">
        {value ?? formatMoney(ilsMinor, 'ILS')}
      </span>
      {currencies && currencies.length > 0 && (
        <span data-testid="headline-currencies" className="ltr-nums text-sm text-muted">
          {currencies.map(([c, m]) => formatMoney(m, c)).join(' · ')}
        </span>
      )}
    </div>
  );
}

const numeric = (c: ReportColumn) => ['ils', 'money', 'moneyList', 'int', 'quantity'].includes(c.kind);

interface CatalogReportProps {
  id: string;
  from: string;
  to: string;
  filters: Record<string, string>;
  /** The ILS column to compare with the previous period, when the toggle is on. */
  compareColumn?: string;
  compare: boolean;
  /** Injected in tests. */
  load?: typeof fetchReport;
  /** R76: offer Include payslips (Income by payment method). */
  payslips?: boolean;
  /** R79: set or clear a URL filter, for the report's own filter controls. */
  onFilter?: (key: string, value?: string) => void;
  /** R79: the report reads open items as of today, with no period. Its empty state says so. */
  asOfToday?: boolean;
}

/** Any catalog report: a table with totals, a link on every row, and CSV and XLSX downloads. */
export function CatalogReport({ id, from, to, filters, compareColumn, compare, load = fetchReport, payslips: offerPayslips = false, onFilter, asOfToday = false }: CatalogReportProps) {
  const t = useT();
  const render = useCellRenderer();
  const [data, setData] = useState<ReportResult | null>(null);
  const [previous, setPrevious] = useState<ReportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filterKey = JSON.stringify(filters);
  const comparing = compare && !!compareColumn;
  const [storedPayslips, setPayslips] = usePayslipChoice(id);
  // Only the current period gets payslips. The comparison column stays business only.
  const payslips = offerPayslips ? storedPayslips : undefined;
  const payslipKey = JSON.stringify(payslips ?? null);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const { locale } = usePreferences();

  useEffect(() => {
    let live = true;
    setData(null);
    setPrevious(null);
    setError(null);
    const prev = previousRange(from, to);
    Promise.all([payslips ? load(id, from, to, filters, payslips) : load(id, from, to, filters), comparing ? load(id, prev.from, prev.to, filters) : Promise.resolve(null)])
      .then(([current, before]) => {
        if (!live) return;
        setData(current);
        setPrevious(before);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : t('documents.error.generic')));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, from, to, filterKey, comparing, payslipKey]);

  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;

  const qs = `${reportQuery(from, to, filters)}${payslipQuery(payslips)}`;
  const prevByKey = new Map((previous?.rows ?? []).map((r) => [r.key, r.cells[compareColumn ?? ''] as number | null]));
  const header = (c: ReportColumn) => (HEADER_KEYS[c.header] ? t(HEADER_KEYS[c.header]!) : c.header);
  const change = (now: number, before: number | null | undefined) => {
    if (!before) return '';
    return `${now >= before ? '+' : ''}${Math.round(((now - before) / Math.abs(before)) * 100)}%`;
  };
  // R79: search narrows the rows on the page. Totals, the headline and the summary follow it.
  const q = search.trim().toLowerCase();
  // R79: a cell with a Hebrew twin (`typeHe`, `documentHe`) shows it on the Hebrew screen.
  const cell = (r: ReportRow, key: string) => (locale === 'he' && typeof r.cells[`${key}He`] === 'string' && r.cells[`${key}He`] ? r.cells[`${key}He`] : r.cells[key]);
  const rows = q ? data.rows.filter((r) => rowText(r).some((v) => v.toLowerCase().includes(q) || render({ key: '', header: '', kind: 'text' }, v).toString().toLowerCase().includes(q))) : data.rows;
  const totals: Record<string, number> = Object.fromEntries(Object.keys(data.totals).map((k) => [k, sumColumn(rows, k)]));
  const allRows = Math.max(data.allRowCount ?? 0, data.rows.length);

  // R79: grouped reports. Each group header shows its count and open total, and folds.
  const groupKey = data.groups ? (data.groups.some((g) => g.key === filters.group) ? filters.group! : data.groups[0]!.key) : null;
  const headlineColumn = data.headline?.column ?? 'openIls';
  const groups: { key: string; label: string; rows: ReportRow[] }[] = [];
  if (groupKey) {
    const byKey = new Map<string, ReportRow[]>();
    for (const r of rows) {
      const k = String(r.cells[groupKey] ?? '');
      byKey.set(k, [...(byKey.get(k) ?? []), r]);
    }
    for (const [k, list] of byKey) {
      const label =
        groupKey === 'typeGroup'
          ? ((o) => (o ? (locale === 'he' ? o.he : o.en) : k))(data.typeOptions?.find((o) => o.value === k))
          : groupKey === 'clientKey'
            ? String(list[0]!.cells.client || t('dash.noClient'))
            : render({ key: groupKey, header: '', kind: 'text' }, k);
      groups.push({ key: k, label: String(label), rows: list });
    }
    if (groupKey === 'clientKey') groups.sort((a, b) => sumColumn(b.rows, headlineColumn) - sumColumn(a.rows, headlineColumn));
  }
  const toggle = (k: string) =>
    setFolded((f) => {
      const next = new Set(f);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const groupLabel = (key: string): MessageKey => (key === 'bucket' ? 'rgroup.late' : key === 'typeGroup' ? 'rgroup.type' : 'rgroup.client');

  return (
    <div className="space-y-3">
      {payslips && <PayslipControls choice={payslips} employers={data.salary?.employers ?? []} onChange={setPayslips} />}
      {data.incomeVat && <p className="text-xs text-muted">{t(data.incomeVat === 'included' ? 'rep.incomeWithVat' : 'rep.incomeBeforeVat')}</p>}
      {data.documentIncomeIlsMinor !== undefined && <IncomeGapLine documentIncome={data.documentIncomeIlsMinor} received={data.totals.ils ?? 0} from={from} to={to} />}
      {data.headline && (
        <HeadlineFigure
          label={data.headline.label}
          value={data.columns.find((c) => c.key === data.headline!.column)?.kind === 'quantity' ? quantityText(sumColumn(rows, data.headline.column)) : undefined}
          ilsMinor={sumColumn(rows, data.headline.column)} currencies={data.headline.byCurrency ? byCurrency(rows, data.headline.byCurrency) : undefined} />
      )}
      {data.summary && <SummaryBlock lines={summarize(rows, data.summary)} />}
      <FilteredNote shown={rows.length} all={allRows} />
      <div className="flex flex-wrap items-center justify-end gap-4">
        {(data.typeOptions || data.groups) && onFilter && (
          <div className="me-auto flex flex-wrap items-center gap-3">
            {data.groups && (
              <label className="flex items-center gap-2 text-sm text-ink">
                {t('rgroup.by')}
                <select value={groupKey ?? ''} onChange={(e) => onFilter('group', e.target.value === data.groups![0]!.key ? undefined : e.target.value)} className="rounded-control border border-line bg-canvas px-2 py-1 text-sm">
                  {data.groups.map((g) => (
                    <option key={g.key} value={g.key}>
                      {t(groupLabel(g.key))}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {data.typeOptions && <TypePicker options={data.typeOptions} value={filters.type} onChange={(v) => onFilter('type', v)} />}
            {data.groups && (
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" data-testid="late-only" checked={filters.late === '1'} onChange={(e) => onFilter('late', e.target.checked ? '1' : undefined)} />
                {t('rfilter.lateOnly')}
              </label>
            )}
          </div>
        )}
        {data.rows.length > 0 && (
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('dataTable.search')}
            aria-label={t('dataTable.search')}
            className="w-48 rounded-control border border-line bg-canvas px-3 py-1 text-sm"
          />
        )}
        <a href={`/api/reports/r/${id}/csv?${qs}`} className="text-sm font-semibold text-accent-2 hover:underline">
          {t('reports.downloadCsv')}
        </a>
        <a href={`/api/reports/r/${id}/xlsx?${qs}`} className="text-sm font-semibold text-accent-2 hover:underline">
          {t('reports.downloadXlsx')}
        </a>
      </div>
      {rows.length === 0 ? (
        // R79: the empty state says why it is empty.
        <EmptyState title={t(rows.length < allRows ? 'rep.emptySearch' : asOfToday ? 'rep.emptyToday' : 'rep.empty')} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold uppercase text-muted">
                {data.columns.map((c) => (
                  <th key={c.key} scope="col" className={`px-2 py-2 ${numeric(c) ? 'text-end' : 'text-start'}`}>
                    {header(c)}
                  </th>
                ))}
                {comparing && (
                  <>
                    <th scope="col" className="px-2 py-2 text-end">
                      {t('rep.previousPeriod')}
                    </th>
                    <th scope="col" className="px-2 py-2 text-end">
                      {t('dash.change')}
                    </th>
                  </>
                )}
                <th className="w-6" />
              </tr>
            </thead>
            <tbody>
              {(groupKey ? groups.flatMap((g) => [{ group: g }, ...(folded.has(g.key) ? [] : g.rows.map((r) => ({ row: r })))]) : rows.map((r) => ({ row: r }))).map((item) => {
                if ('group' in item) {
                  const g = item.group;
                  const open = !folded.has(g.key);
                  return (
                    <tr key={`group:${g.key}`} className="border-t-2 border-line bg-surface" data-testid="group-header">
                      <td colSpan={data.columns.length + (comparing ? 3 : 1)} className="px-2 py-2">
                        <button type="button" aria-expanded={open} onClick={() => toggle(g.key)} className="flex w-full flex-wrap items-baseline gap-x-3 text-start">
                          <span aria-hidden className={`inline-block transition-transform ${open ? 'rotate-90' : 'rtl:rotate-180'}`}>›</span>
                          <span className="font-semibold text-ink">{g.label}</span>
                          <span className="text-xs text-muted">{t('rsum.count', { count: String(g.rows.length) })}</span>
                          <span className="ltr-nums ms-auto font-semibold text-ink">{formatMoney(sumColumn(g.rows, headlineColumn), 'ILS')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                }
                const r = item.row;
                const before = prevByKey.get(r.key);
                const now = (r.cells[compareColumn ?? ''] as number | null) ?? 0;
                return (
                  <tr key={r.key} className={`border-t border-line align-top ${r.muted ? 'opacity-50' : ''}`} data-muted={r.muted ? 'true' : undefined}>
                    {data.columns.map((c, i) => (
                      <td key={c.key} className={`px-2 py-2 ${r.muted ? 'text-muted' : 'text-ink'} ${numeric(c) ? 'text-end' : ''}`}>
                        {i === 0 && r.link ? (
                          <Link to={linkPath(r.link)} className="text-accent-2 hover:underline">
                            {render(c, cell(r, c.key)) || t('rep.open')}
                          </Link>
                        ) : (
                          render(c, cell(r, c.key))
                        )}
                        {i === 0 && r.imported && <span className="ms-2 rounded bg-surface px-1 text-xs uppercase text-muted">{t('dash.imported')}</span>}
                      </td>
                    ))}
                    {comparing && (
                      <>
                        <td className="ltr-nums px-2 py-2 text-end text-muted">{before == null ? '' : formatMoney(before, 'ILS')}</td>
                        <td className="ltr-nums px-2 py-2 text-end">{change(now, before)}</td>
                      </>
                    )}
                    <td className="px-2 py-2 text-end">
                      {r.link && (
                        <Link to={linkPath(r.link)} aria-label={t('rep.drillDown')} className="text-muted hover:text-accent-2">
                          <span aria-hidden className="inline-block rtl:rotate-180">›</span>
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {Object.keys(totals).length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-line font-semibold text-ink">
                  {data.columns.map((c, i) => (
                    <td key={c.key} className={`px-2 py-2 ${numeric(c) ? 'text-end' : ''}`}>
                      {c.key in totals ? render(c, totals[c.key]) : i === 0 ? t('dash.total') : ''}
                    </td>
                  ))}
                  {comparing && (
                    <>
                      <td className="ltr-nums px-2 py-2 text-end text-muted">
                        {previous && compareColumn && compareColumn in previous.totals ? formatMoney(previous.totals[compareColumn]!, 'ILS') : ''}
                      </td>
                      <td className="ltr-nums px-2 py-2 text-end">
                        {previous && compareColumn ? change(totals[compareColumn] ?? 0, previous.totals[compareColumn]) : ''}
                      </td>
                    </>
                  )}
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {data.salary && <MethodSalarySection salary={data.salary} />}
    </div>
  );
}
