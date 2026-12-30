import type { Brand } from '../../api/businesses';
import { BrandChip, brandName, manyBrands, useBrands } from '../../components/brands';
import { type ReactNode, useState } from 'react';
import { useIssuing } from '../../app/issuing';
import { Link, useNavigate } from 'react-router-dom';
import { usePreferences } from '../../app/preferences';
import { type MessageKey, useT } from '../../i18n';
import { type DocListItem, docsApi } from './api';
import { clientName, hasAmount, money, totalsText } from './format';
import { ImportedDocuments, type ImportedKind } from './ImportedDocuments';
import { SortHeader, type SortState, useSort } from './sort';
import { Card, ErrorNote, Loading, PageTitle, StatusChip, btnPrimary, input, useLoad } from './ui';
import { showDate } from '../../lib/dates';

/** Which imported past documents belong on a list, by the list's type codes. */
function importedKindsFor(types: string): ImportedKind[] {
  const codes = types.split(',');
  const kinds: ImportedKind[] = [];
  if (codes.some((c) => ['400', '405', '305', '320', '330'].includes(c))) kinds.push('receipt');
  if (codes.some((c) => ['300', 'PF'].includes(c))) kinds.push('proforma');
  if (codes.includes('QT')) kinds.push('quote');
  if (codes.includes('PR')) kinds.push('request');
  return kinds;
}

const TABS: { key: 'unpaid' | 'draft' | 'all'; label: MessageKey }[] = [
  { key: 'unpaid', label: 'documents.list.tabUnpaid' },
  { key: 'draft', label: 'documents.list.tabDraft' },
  { key: 'all', label: 'documents.list.tabAll' },
];

type Tab = (typeof TABS)[number]['key'];

interface ListPageProps {
  title: string;
  /** Comma list of type codes. */
  types: string;
  newPath: string;
  newLabel: string;
  /** Quotes never owe money, so they have no Unpaid tab. */
  hasUnpaid?: boolean;
}

export function DocumentListPage({ title, types, newPath, newLabel, hasUnpaid = true }: ListPageProps) {
  const t = useT();
  const issuing = useIssuing();
  const tabs = hasUnpaid ? TABS : TABS.filter((t) => t.key !== 'unpaid');
  const [tab, setTab] = useState<Tab>(hasUnpaid ? 'unpaid' : 'all');
  // R53: a brand filter beside the tabs, for a business with more than one brand. '' is every brand.
  const brands = useBrands();
  const [brand, setBrand] = useState('');
  const { data, error } = useLoad(() => docsApi.list({ tab, type: types, ...(brand ? { brand } : {}) }), [tab, types, brand], `documents:${types}:${tab}:${brand}`);
  // R61: search and a date range sit with the status tabs in one filter bar. They filter the loaded rows.
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { locale } = usePreferences();
  const shown = data ? filterDocs(data.items, query, from, to, locale) : [];

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-6xl">
      <PageTitle
        actions={
          issuing ? (
            <Link to={newPath} className={btnPrimary}>
              {newLabel}
            </Link>
          ) : undefined
        }
      >
        {title}
      </PageTitle>
      {!issuing && <p className="-mt-3 mb-4 rounded-md bg-surface px-3 py-2 text-sm text-muted">{t('issuing.offNote')}</p>}
      {hasUnpaid && data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          {/* LED-06: red only when something is overdue, and a zero shows its currency. */}
          <SummaryTile label={t('documents.list.overdueTile')} value={totalsText(data.summary.overdue, 'ILS')} tone={hasAmount(data.summary.overdue) ? 'text-danger' : undefined} />
          <SummaryTile label={t('documents.list.dueSoonTile')} value={totalsText(data.summary.due_soon, 'ILS')} />
          <SummaryTile label={t('documents.list.openTile')} value={totalsText(data.summary.open, 'ILS')} />
        </div>
      )}
      <div data-testid="document-filter-bar" className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-line bg-canvas p-3">
        <div role="tablist" aria-label={t('documents.list.filterAriaLabel')} className="flex gap-1 rounded-control bg-surface p-1">
          {tabs.map((tb) => (
            <button
              key={tb.key}
              role="tab"
              type="button"
              aria-selected={tab === tb.key}
              className={`rounded-control px-3 py-1.5 text-sm ${tab === tb.key ? 'bg-canvas font-semibold text-brand shadow-[0_0_0_1px_rgb(var(--color-line))]' : 'text-muted hover:text-ink'}`}
              onClick={() => setTab(tb.key)}
            >
              {t(tb.label)}
            </button>
          ))}
        </div>
        <input
          type="search"
          className={`${input} min-w-[12rem] flex-1 md:w-auto`}
          placeholder={t('documents.list.searchPlaceholder')}
          aria-label={t('documents.list.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted">
          {t('documents.list.dateFrom')}
          <input type="date" className={`${input} w-auto`} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted">
          {t('documents.list.dateTo')}
          <input type="date" className={`${input} w-auto`} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        {manyBrands(brands) && (
          <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted">
            {t('documents.list.brandFilter')}
            <select className={`${input} w-auto`} value={brand} onChange={(e) => setBrand(e.target.value)} data-testid="document-brand-filter">
              <option value="">{t('clients.list.allBrands')}</option>
              {brands.filter((b) => b.active === 1).map((b) => (
                <option key={b.id} value={b.id}>
                  {brandName(b, t('brands.sameAsBusiness'))}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <ErrorNote error={error} />
      {!data ? (
        !error && <Loading />
      ) : (
        <Rows
          items={shown}
          brands={brands}
          empty={
            // LED-07: the empty list offers the page's own action.
            issuing ? (
              <div className="py-6 text-center">
                <p className="text-muted">{t('documents.list.noDocuments')}</p>
                <Link to={newPath} className={`${btnPrimary} mt-4 inline-block`}>
                  {newLabel}
                </Link>
              </div>
            ) : undefined
          }
        />
      )}
      {tab === 'all' && importedKindsFor(types).length > 0 && (
        <div className="mt-6">
          <ImportedDocuments kinds={importedKindsFor(types)} />
        </div>
      )}
    </section>
  );
}

/** R61: the filter bar's search (number, client, type) and date range, on the rows already loaded. */
export function filterDocs(items: DocListItem[], query: string, from: string, to: string, locale: 'en' | 'he'): DocListItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((d) => {
    if (from && d.date < from) return false;
    if (to && d.date > to) return false;
    if (!q) return true;
    const hay = [d.display_number ?? '', clientName({ name_en: d.client_name_en, name_he: d.client_name_he }, locale), d.client_name_en ?? '', d.client_name_he ?? '', d.type_name_en];
    return hay.some((s) => s.toLowerCase().includes(q));
  });
}

function SummaryTile({ label, value, tone = 'text-ink' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-card border border-line bg-canvas p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={`ltr-nums figure mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

/** Documents of one client, for the client page. */
export function DocumentTable({ clientId }: { clientId: number }) {
  const t = useT();
  const { data, error } = useLoad(() => docsApi.list({ tab: 'all', clientId }), [clientId], `client-documents:${clientId}`);
  // R53: one client can have documents under two brands. Each row shows its brand.
  const brands = useBrands();
  return (
    <>
      <Card title={t('documents.list.documentsTitle')}>
        <ErrorNote error={error} />
        {!data ? !error && <Loading /> : <Rows items={data.items} defaultSort={{ key: 'date', dir: 'desc' }} brands={brands} />}
      </Card>
      <div className="mt-6">
        <ImportedDocuments clientId={clientId} />
      </div>
    </>
  );
}

const hasIls = (d: DocListItem) => ['receipt', 'credit'].includes(d.kind) && d.currency !== 'ILS' && d.total_ils_minor !== null;

type DocSortKey = 'status' | 'date' | 'due' | 'number' | 'client' | 'type' | 'amount' | 'open';

/**
 * The documents table. Every column header sorts. `defaultSort` orders the rows before any click
 * (a client's documents open newest first); without it the rows keep the server's order.
 */
function Rows({
  items,
  defaultSort = null,
  brands = [],
  empty,
}: {
  items: DocListItem[];
  defaultSort?: SortState<DocSortKey> | null;
  brands?: Brand[];
  /** Shown instead of the plain line when the list is empty. */
  empty?: ReactNode;
}) {
  const t = useT();
  const { locale } = usePreferences();
  const { sort, toggle, apply } = useSort<DocSortKey>(defaultSort, ['date', 'due', 'amount', 'open']);
  const sorted = apply(items, {
    status: (d) => d.state,
    date: (d) => d.date,
    due: (d) => d.due_date ?? '',
    type: (d) => d.type_name_en,
    number: (d) => d.display_number,
    client: (d) => clientName({ name_en: d.client_name_en, name_he: d.client_name_he }, locale),
    amount: (d) => d.total_ils_minor ?? d.total_minor,
    open: (d) => d.remaining_minor,
  });
  const head = (column: DocSortKey, key: MessageKey, align: 'start' | 'end' = 'start') => (
    <SortHeader label={t(key)} column={column} sort={sort} onSort={toggle} align={align} />
  );
  if (items.length === 0) return empty ? <>{empty}</> : <p className="py-6 text-center text-muted">{t('documents.list.noDocuments')}</p>;
  return (
    <div className="overflow-x-auto rounded-card border border-line">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="bg-surface text-start text-xs font-medium uppercase tracking-wide text-muted">
          <tr>
            {head('number', 'documents.list.colNumber')}
            {head('client', 'documents.list.colClient')}
            {head('type', 'documents.list.colType')}
            {head('date', 'documents.list.colDate')}
            {head('due', 'documents.list.colDue')}
            {head('amount', 'documents.list.colAmount', 'end')}
            {head('status', 'documents.list.colStatus')}
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((d) => (
            <tr key={d.id} className="border-t border-line hover:bg-surface">
              <td className="px-3 py-2">
                <Link to={`/income/documents/${d.id}`} className="font-medium text-brand hover:underline">
                  {d.display_number ?? t('documents.page.draftFallbackTitle', { typeName: d.type_name_en })}
                </Link>
                <BrandChip brands={brands} brandId={d.brand_id} />
                {/* R61: related documents stay reachable, under the number. */}
                {(d.related ?? []).map((r) => (
                  <Link key={r.id} to={`/income/documents/${r.id}`} title={t('documents.list.colRelated')} className="block text-xs text-accent-2 hover:underline">
                    {locale === 'he' ? r.name_he : r.name_en} / {r.number ?? t('documents.list.relatedDraft')}
                  </Link>
                ))}
              </td>
              <td className="px-3 py-2">{clientName({ name_en: d.client_name_en, name_he: d.client_name_he }, locale) || t('documents.noClient')}</td>
              <td className="px-3 py-2 text-muted">{d.type_name_en}</td>
              <td className="ltr-nums px-3 py-2 tabular-nums">{showDate(d.date)}</td>
              <td className={`ltr-nums px-3 py-2 tabular-nums ${d.overdue ? 'text-danger' : ''}`}>{d.due_date ? showDate(d.due_date) : ''}</td>
              <td className="ltr-nums px-3 py-2 text-end tabular-nums">
                {money(d.total_minor, d.currency)}
                {hasIls(d) && <span className="block text-xs text-muted">{money(d.total_ils_minor!, 'ILS')}</span>}
                {/* R61: the open balance stays, under the amount. */}
                {d.remaining_minor ? (
                  <span className="block text-xs text-muted">
                    {t('documents.list.colOpen')} {money(d.remaining_minor, d.currency)}
                  </span>
                ) : null}
              </td>
              <td className="px-3 py-2">
                <StatusChip state={d.state} overdue={d.overdue} />
              </td>
              <td className="px-3 py-2 text-end">
                <RowAction doc={d} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Kinds a copy can be made of. A credit is made from the document it credits. */
export const DUPLICABLE_KINDS = ['quote', 'demand', 'invoice', 'receipt', 'invoice_receipt'];

function RowAction({ doc }: { doc: DocListItem }) {
  const t = useT();
  const issuing = useIssuing();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const to = `/income/documents/${doc.id}`;
  let text = t('documents.list.actionView');
  if (doc.state === 'draft') text = t('documents.list.actionFinishDraft');
  else if (doc.kind === 'demand' && (doc.remaining_minor ?? 0) > 0) text = t('documents.list.actionRecordPayment');
  // Duplicate opens the new draft in the editor, so only the dates are left to check.
  const duplicate = () => {
    setBusy(true);
    docsApi
      .duplicate(doc.id)
      .then((v) => navigate(`/income/documents/${v.document.id}/edit`))
      .catch(() => setBusy(false));
  };
  return (
    <span className="flex justify-end gap-3 whitespace-nowrap">
      {issuing && DUPLICABLE_KINDS.includes(doc.kind) && doc.status !== 'cancelled' && (
        <button type="button" disabled={busy} onClick={duplicate} className="text-sm text-muted hover:text-brand hover:underline disabled:opacity-50">
          {t('documents.list.actionDuplicate')}
        </button>
      )}
      <Link to={to} className="text-sm font-semibold text-brand hover:underline">
        {text}
      </Link>
    </span>
  );
}
