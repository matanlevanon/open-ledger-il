import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { recall, remember, writeCount } from '../../api/remember';
import { useIssuing } from '../../app/issuing';
import { useRole } from '../../app/role';
import { CreateDocumentMenu } from '../documents/CreateDocumentMenu';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ComposedChart, LabelList, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  type AgingBucket,
  type DashboardCard,
  type DashboardData,
  type DashboardQuery,
  DEFAULT_LAYOUT,
  type LayoutEntry,
  type OpenItem,
  type PeriodCard,
  type Range,
  fetchDashboard,
} from '../../api/dashboard';
import { usePreferences } from '../../app/preferences';
import { NoSigningKeyBanner } from './NoSigningKeyBanner';
import { FinishSetupCard } from '../onboarding/FinishSetupCard';
import { usePendingApprovals } from '../documents/Recurring';
import { btnPrimary } from '../documents/ui';
import { SalaryCard, YearIncomeLine } from './SalaryCard';
import { WhatsAppDue } from './WhatsAppDue';
import { FinancyDashboard } from '../financy/FinancyDashboard';
import { receiptForImported } from '../documents/ImportedDocuments';
import { CeilingMeter } from '../../components/CeilingMeter';
import { EmptyState } from '../../components/EmptyState';
import { MoneyCell } from '../../components/MoneyCell';
import { StatusChip } from '../../components/StatusChip';
import { type MessageKey, useT } from '../../i18n';
import { formatMoney } from '../../lib/money';
import { type Period, type PeriodPreset, PeriodControl, todayIsrael, usePeriod } from '../reports/period';
import {
  AXIS,
  ChartTable,
  DonutWithTable,
  GRID,
  INK,
  MoneyTooltip,
  SERIES,
  SERIES_SOFT,
  Swatch,
  compactIls,
  originalAmounts,
  useIsRtl,
  useMonthLabel,
} from './charts';
import { showDate } from '../../lib/dates';
import { periodName } from '../vat-report/api';

/**
 * R21 dashboard, modelled on Wave's dashboard and SUMIT's "תקציר מנהלים". Cards render in the
 * order and visibility set in Settings > Dashboard. The first load is one API call that returns
 * the layout and every visible card. Changing one card's period refetches that card alone.
 */

type TileIcon = 'quote' | 'request' | 'payment' | 'upload' | 'import';

interface Tile {
  label: MessageKey;
  to: string;
  icon: TileIcon;
}

const TILES: Tile[] = [
  { label: 'dashboard.tileNewQuote', to: '/income/quotes/new', icon: 'quote' },
  { label: 'dashboard.tileNewPaymentRequest', to: '/income/payment-requests/new', icon: 'request' },
  { label: 'dashboard.tileRecordPayment', to: '/income/documents/new?type=400', icon: 'payment' },
  { label: 'dashboard.tileUploadExpense', to: '/expenses', icon: 'upload' },
];

/** With issuing off, the tiles that start a document give way to import. */
const TILES_NO_ISSUING: Tile[] = [
  { label: 'dashboard.tileUploadExpense', to: '/expenses', icon: 'upload' },
  { label: 'dashboard.tileImportDocuments', to: '/import', icon: 'import' },
];

/** R63: quick actions are small secondary buttons, 32px tall, sized to their label. */
const ACTION_CLASS =
  'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border border-line bg-canvas px-3 text-sm font-medium text-ink hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-2';

const ICON_PATHS: Record<TileIcon, string> = {
  quote: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h3',
  request: 'M7 3h7l4 4v14H7zM14 3v4h4M12 10v7M9.5 14.5 12 17l2.5-2.5',
  payment: 'M3 6h18v13H3zM3 10h18M7 15h4',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4',
  import: 'M12 4v12M7 11l5 5 5-5M4 16v4h16v-4',
};

function ActionIcon({ icon }: { icon: TileIcon }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted">
      <path d={ICON_PATHS[icon]} />
    </svg>
  );
}

/** R63: one compact row under the figures. On a phone it scrolls sideways on one line. */
export function QuickActionsRow({ issuing }: { issuing: boolean }) {
  const t = useT();
  return (
    <nav aria-label={t('dash.card.quickActions')} data-testid="quick-actions" className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-1">
      {(issuing ? TILES : TILES_NO_ISSUING).map((tile) => (
        <Link key={tile.label} to={tile.to} className={ACTION_CLASS}>
          <ActionIcon icon={tile.icon} />
          {t(tile.label)}
        </Link>
      ))}
    </nav>
  );
}

export const CARD_TITLES: Record<DashboardCard, MessageKey> = {
  quickActions: 'dash.card.quickActions',
  overdue: 'dash.card.overdue',
  cashFlow: 'dash.card.cashFlow',
  profitLoss: 'dash.card.profitLoss',
  incomeByMonth: 'dash.card.incomeByMonth',
  topClients: 'dash.card.topClients',
  topServices: 'dash.card.topServices',
  expenseCategories: 'dash.card.expenseCategories',
  salary: 'dash.card.salary',
  yearComparison: 'dash.card.yearComparison',
  aging: 'dash.card.aging',
  ceiling: 'dashboard.osekPaturCeiling',
  vat: 'dashboard.vatDue',
  ita: 'dashboard.itaStatus',
};

/** The report behind each card, for its "View report" link. */
const CARD_REPORT: Partial<Record<DashboardCard, string>> = {
  overdue: 'open-documents',
  cashFlow: 'cash-flow',
  profitLoss: 'profit-loss',
  incomeByMonth: 'income',
  topClients: 'income-by-client',
  topServices: 'sales-by-service',
  expenseCategories: 'expenses-by-category',
  yearComparison: 'annual-summary',
  aging: 'open-documents',
  ceiling: 'ceiling',
};

const WIDE: DashboardCard[] = ['quickActions', 'overdue', 'cashFlow'];

const PERIOD_DEFAULTS: Record<PeriodCard, { preset: PeriodPreset; options?: PeriodPreset[] }> = {
  cashFlow: { preset: 'last12', options: ['last12', 'last24'] },
  profitLoss: { preset: 'last12' },
  incomeByMonth: { preset: 'thisYear' },
  topClients: { preset: 'thisYear' },
  topServices: { preset: 'thisYear' },
  expenseCategories: { preset: 'thisYear' },
};

export function reportLink(report: string, params: Record<string, string> = {}): string {
  return `/reports?${new URLSearchParams({ report, ...params }).toString()}`;
}

function Card({ id, title, period, children, wide, reportTo }: { id: string; title: string; period?: ReactNode; children: ReactNode; wide?: boolean; reportTo?: string }) {
  const t = useT();
  return (
    <section aria-labelledby={`card-${id}`} data-card={id} className={`flex flex-col rounded-card border border-line bg-canvas p-5 shadow-card ${wide ? 'lg:col-span-2' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`card-${id}`} className="text-sm font-semibold uppercase tracking-wide text-muted">
          {title}
        </h2>
        {period}
      </div>
      <div className="mt-3 flex-1">{children}</div>
      {reportTo && (
        <div className="mt-3 border-t border-line pt-3">
          <Link to={reportTo} className="text-sm font-semibold text-accent-2 hover:underline">
            {t('dash.viewReport')}
          </Link>
        </div>
      )}
    </section>
  );
}

function ImportedNote({ show }: { show: boolean }) {
  const t = useT();
  if (!show) return null;
  return (
    <p className="mt-2 text-xs text-muted">
      <Swatch color={SERIES_SOFT} />
      {t('dash.importedNote')}
    </p>
  );
}

/** Legend labels wear the ink token. The swatch beside them carries the series color. */
const legendText = (value: unknown) => <span style={{ color: INK }}>{String(value)}</span>;

function useAxis() {
  const rtl = useIsRtl();
  const month = useMonthLabel();
  return {
    x: { dataKey: 'month', stroke: AXIS, fontSize: 11, tickFormatter: month, reversed: rtl, tickLine: false },
    y: { stroke: AXIS, fontSize: 11, width: 56, tickFormatter: compactIls, orientation: rtl ? ('right' as const) : ('left' as const), axisLine: false, tickLine: false },
    month,
  };
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

/**
 * The row action, the same as on a client's Documents tab: an imported document gets Create receipt
 * (or opens the receipt already linked to it), a Ledger document links to its page to record payment.
 */
function OpenItemAction({ item }: { item: OpenItem }) {
  const t = useT();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!item.imported) {
    return (
      <Link to={`/income/documents/${item.documentId}`} className="whitespace-nowrap text-sm font-semibold text-accent-2 hover:underline">
        {t('documents.list.actionRecordPayment')}
      </Link>
    );
  }
  const create = () => {
    setBusy(true);
    setError(null);
    receiptForImported(item.documentId)
      .then((id) => navigate(`/income/documents/${id}`))
      .catch((e) => {
        setError(e instanceof Error ? e.message : String(e));
        setBusy(false);
      });
  };
  return (
    <span className="whitespace-nowrap">
      <button type="button" disabled={busy} onClick={create} className="text-sm font-semibold text-accent-2 hover:underline disabled:opacity-50">
        {t('documents.imported.createReceipt')}
      </button>
      {error && <span className="block text-xs text-danger">{error}</span>}
    </span>
  );
}

/** Also on the phone home page (/quick), in a collapsible card. */
export function OverdueCard({ data }: { data: NonNullable<DashboardData['cards']['overdue']> }) {
  const t = useT();
  const { locale } = usePreferences();
  const issuing = useIssuing();
  if (data.items.length === 0) return <EmptyState title={t('dashboard.nothingOverdue')} description={t('dash.overdue.emptyDescription')} />;
  const shown = data.items.slice(0, 8);
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-sm">
        {data.overdueRequests.map((r) => (
          <span key={`r-${r.currency}`} className="flex items-center gap-2">
            <StatusChip tone="danger">{t('dashboard.overdue')}</StatusChip>
            {r.count === 1 ? t('dashboard.requestCount', { count: r.count }) : t('dashboard.requestCountPlural', { count: r.count })}
            <span className="ltr-nums font-semibold">{formatMoney(r.totalMinor, r.currency)}</span>
          </span>
        ))}
        {data.openProformas.map((r) => (
          <span key={`p-${r.currency}`} className="flex items-center gap-2">
            <StatusChip tone="neutral">{t('dash.overdue.openProformas')}</StatusChip>
            <span className="ltr-nums font-semibold">{formatMoney(r.totalMinor, r.currency)}</span>
          </span>
        ))}
      </div>
      <ChartTable
        caption={t('dash.card.overdue')}
        rows={shown}
        rowKey={(i) => (i.imported ? `x${i.documentId}` : String(i.documentId))}
        columns={[
          {
            key: 'doc',
            header: t('dash.col.document'),
            render: (i) => {
              const label = (locale === 'he' ? i.typeNameHe : i.typeNameEn) + (i.displayNumber ? ` ${i.displayNumber}` : '');
              // An imported document opens its original PDF.
              return i.imported ? (
                <a href={`/api/import/external-documents/${i.documentId}/file`} target="_blank" rel="noreferrer" className="text-accent-2 hover:underline" dir="auto">
                  {label}
                </a>
              ) : (
                <Link to={`/income/documents/${i.documentId}`} className="text-accent-2 hover:underline">
                  {label}
                </Link>
              );
            },
          },
          {
            key: 'client',
            header: t('dash.col.client'),
            render: (i) => {
              const name = (locale === 'he' ? i.clientNameHe : i.clientNameEn) || t('dash.noClient');
              return i.clientId ? (
                <Link to={`/clients/${i.clientId}`} className="text-accent-2 hover:underline" dir="auto">
                  {name}
                </Link>
              ) : (
                name
              );
            },
          },
          {
            key: 'age',
            header: t('dash.col.age'),
            numeric: true,
            render: (i) => (i.daysOverdue > 0 ? t('dash.daysOverdue', { days: i.daysOverdue }) : t('dash.notDueYet')),
          },
          { key: 'amount', header: t('dash.col.open'), numeric: true, render: (i) => <MoneyCell amountMinor={i.remainingMinor} currency={i.currency} ilsMinor={i.ilsMinor} /> },
          ...(issuing ? [{ key: 'action', header: '', numeric: true, render: (i: OpenItem) => <OpenItemAction item={i} /> }] : []),
        ]}
      />
      {data.items.length > shown.length && <p className="mt-2 text-xs text-muted">{t('dash.moreItems', { count: data.items.length - shown.length })}</p>}
    </div>
  );
}

function CashFlowCard({ data }: { data: NonNullable<DashboardData['cards']['cashFlow']> }) {
  const t = useT();
  const axis = useAxis();
  const hasImported = data.months.some((m) => m.importedInflowIlsMinor !== 0);
  const total = (k: 'inflowIlsMinor' | 'importedInflowIlsMinor' | 'outflowIlsMinor' | 'netIlsMinor') => data.months.reduce((s, m) => s + m[k], 0);
  return (
    <div>
      <div className="h-60" role="img" aria-label={t('dash.card.cashFlow')}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data.months} stackOffset="sign" barGap={2}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis {...axis.x} />
            <YAxis {...axis.y} />
            <ReferenceLine y={0} stroke={AXIS} />
            <Tooltip content={<MoneyTooltip labelFormat={axis.month} />} />
            <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
            <Bar dataKey="inflowIlsMinor" stackId="flow" name={t('dash.inflow')} fill={SERIES[0]} isAnimationActive={false} />
            {hasImported && <Bar dataKey="importedInflowIlsMinor" stackId="flow" name={t('dash.importedInflow')} fill={SERIES_SOFT} isAnimationActive={false} />}
            <Bar dataKey="outflowIlsMinor" stackId="flow" name={t('dash.outflow')} fill={SERIES[1]} radius={[0, 0, 4, 4]} isAnimationActive={false} />
            <Line dataKey="netIlsMinor" name={t('dash.netChange')} stroke={SERIES[2]} strokeWidth={2} dot={{ r: 4, strokeWidth: 0, fill: SERIES[2] }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ImportedNote show={hasImported} />
      <ChartTable
        caption={t('dash.card.cashFlow')}
        rows={data.months}
        rowKey={(m) => m.month}
        columns={[
          { key: 'month', header: t('dash.col.month'), render: (m) => axis.month(m.month) },
          { key: 'in', header: t('dash.inflow'), numeric: true, render: (m) => formatMoney(m.inflowIlsMinor + m.importedInflowIlsMinor, 'ILS') },
          { key: 'out', header: t('dash.outflow'), numeric: true, render: (m) => formatMoney(m.outflowIlsMinor, 'ILS') },
          { key: 'net', header: t('dash.netChange'), numeric: true, render: (m) => formatMoney(m.netIlsMinor, 'ILS') },
        ]}
        footer={
          <tr>
            <td className="py-1 pe-2">{t('dash.total')}</td>
            <td className="ltr-nums py-1 pe-2 text-end">{formatMoney(total('inflowIlsMinor') + total('importedInflowIlsMinor'), 'ILS')}</td>
            <td className="ltr-nums py-1 pe-2 text-end">{formatMoney(total('outflowIlsMinor'), 'ILS')}</td>
            <td className="ltr-nums py-1 pe-2 text-end">{formatMoney(total('netIlsMinor'), 'ILS')}</td>
          </tr>
        }
      />
    </div>
  );
}

function ProfitLossCard({ data }: { data: NonNullable<DashboardData['cards']['profitLoss']> }) {
  const t = useT();
  const axis = useAxis();
  const hasImported = data.months.some((m) => m.importedIncomeIlsMinor !== 0);
  const sum = (k: 'incomeIlsMinor' | 'importedIncomeIlsMinor' | 'expensesIlsMinor' | 'netIlsMinor') => data.months.reduce((s, m) => s + m[k], 0);
  return (
    <div>
      <div className="h-56" role="img" aria-label={t('dash.card.profitLoss')}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.months} barGap={2}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis {...axis.x} />
            <YAxis {...axis.y} />
            <Tooltip content={<MoneyTooltip labelFormat={axis.month} />} />
            <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
            <Bar dataKey="incomeIlsMinor" stackId="income" name={t('dashboard.income')} fill={SERIES[0]} radius={hasImported ? undefined : [4, 4, 0, 0]} isAnimationActive={false} />
            {hasImported && <Bar dataKey="importedIncomeIlsMinor" stackId="income" name={t('dash.importedIncome')} fill={SERIES_SOFT} radius={[4, 4, 0, 0]} isAnimationActive={false} />}
            <Bar dataKey="expensesIlsMinor" name={t('dashboard.expenses')} fill={SERIES[1]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ImportedNote show={hasImported} />
      <ChartTable
        caption={t('dash.card.profitLoss')}
        rows={data.months}
        rowKey={(m) => m.month}
        columns={[
          { key: 'month', header: t('dash.col.month'), render: (m) => axis.month(m.month) },
          { key: 'income', header: t('dashboard.income'), numeric: true, render: (m) => formatMoney(m.incomeIlsMinor + m.importedIncomeIlsMinor, 'ILS') },
          { key: 'expenses', header: t('dashboard.expenses'), numeric: true, render: (m) => formatMoney(m.expensesIlsMinor, 'ILS') },
          { key: 'net', header: t('dash.net'), numeric: true, render: (m) => formatMoney(m.netIlsMinor, 'ILS') },
        ]}
        footer={
          <tr>
            <td className="py-1 pe-2">{t('dash.total')}</td>
            <td className="ltr-nums py-1 pe-2 text-end">{formatMoney(sum('incomeIlsMinor') + sum('importedIncomeIlsMinor'), 'ILS')}</td>
            <td className="ltr-nums py-1 pe-2 text-end">{formatMoney(sum('expensesIlsMinor'), 'ILS')}</td>
            <td className="ltr-nums py-1 pe-2 text-end">{formatMoney(sum('netIlsMinor'), 'ILS')}</td>
          </tr>
        }
      />
    </div>
  );
}

function IncomeByMonthCard({ data }: { data: NonNullable<DashboardData['cards']['incomeByMonth']> }) {
  const t = useT();
  const axis = useAxis();
  const hasImported = data.importedIlsMinor !== 0;
  const legend = `${t('dashboard.income')} ${formatMoney(data.totalIlsMinor, 'ILS')}`;
  return (
    <div>
      <div className="h-56" role="img" aria-label={t('dash.card.incomeByMonth')}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.months} margin={{ top: 18 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis {...axis.x} />
            <YAxis {...axis.y} />
            <Tooltip content={<MoneyTooltip labelFormat={axis.month} />} />
            <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
            <Bar dataKey="issuedIlsMinor" stackId="income" name={legend} fill={SERIES[0]} radius={hasImported ? undefined : [4, 4, 0, 0]} isAnimationActive={false}>
              {!hasImported && <LabelList dataKey="totalIlsMinor" position="top" fontSize={10} fill={INK} formatter={(v: unknown) => (Number(v) ? compactIls(Number(v)) : '')} />}
            </Bar>
            {hasImported && (
              <Bar dataKey="importedIlsMinor" stackId="income" name={t('dash.importedIncome')} fill={SERIES_SOFT} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="totalIlsMinor" position="top" fontSize={10} fill={INK} formatter={(v: unknown) => (Number(v) ? compactIls(Number(v)) : '')} />
              </Bar>
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ImportedNote show={hasImported} />
      <ChartTable
        caption={t('dash.card.incomeByMonth')}
        rows={data.months}
        rowKey={(m) => m.month}
        columns={[
          { key: 'month', header: t('dash.col.month'), render: (m) => axis.month(m.month) },
          ...(hasImported ? [{ key: 'imported', header: t('dash.importedIncome'), numeric: true, render: (m: (typeof data.months)[number]) => formatMoney(m.importedIlsMinor, 'ILS') }] : []),
          { key: 'total', header: t('dash.col.amountIls'), numeric: true, render: (m) => formatMoney(m.totalIlsMinor, 'ILS') },
        ]}
        footer={
          <tr>
            <td className="py-1 pe-2">{t('dash.total')}</td>
            {hasImported && <td className="ltr-nums py-1 pe-2 text-end">{formatMoney(data.importedIlsMinor, 'ILS')}</td>}
            <td className="ltr-nums py-1 pe-2 text-end">{formatMoney(data.totalIlsMinor, 'ILS')}</td>
          </tr>
        }
      />
    </div>
  );
}

function YearComparisonCard({ data }: { data: NonNullable<DashboardData['cards']['yearComparison']> }) {
  const t = useT();
  const { previousYear: prev, samePeriodLastYear: same, yearToDate: ytd } = data;
  const change = (now: number, before: number) => (before === 0 ? '' : `${now >= before ? '+' : ''}${Math.round(((now - before) / Math.abs(before)) * 100)}%`);
  const rows = [
    { key: 'income', label: t('dashboard.income'), f: (y: typeof prev) => y.incomeIlsMinor },
    { key: 'expenses', label: t('dashboard.expenses'), f: (y: typeof prev) => y.expensesIlsMinor },
    { key: 'net', label: t('dash.net'), f: (y: typeof prev) => y.netIlsMinor },
  ];
  return (
    <ChartTable
      caption={t('dash.card.yearComparison')}
      rows={rows}
      rowKey={(r) => r.key}
      columns={[
        { key: 'label', header: '', render: (r) => <span className="font-semibold">{r.label}</span> },
        { key: 'prev', header: prev.from.slice(0, 4), numeric: true, render: (r) => formatMoney(r.f(prev), 'ILS') },
        { key: 'same', header: t('dash.samePeriod', { year: same.from.slice(0, 4) }), numeric: true, render: (r) => formatMoney(r.f(same), 'ILS') },
        { key: 'ytd', header: t('dash.yearToDate', { year: ytd.from.slice(0, 4) }), numeric: true, render: (r) => formatMoney(r.f(ytd), 'ILS') },
        { key: 'change', header: t('dash.change'), numeric: true, render: (r) => change(r.f(ytd), r.f(same)) },
      ]}
    />
  );
}

const BUCKET_LABELS: Record<AgingBucket, MessageKey> = {
  current: 'dash.bucket.current',
  '1-30': 'dash.bucket.1to30',
  '31-60': 'dash.bucket.31to60',
  '61-90': 'dash.bucket.61to90',
  '90+': 'dash.bucket.over90',
};

function AgingCard({ data }: { data: NonNullable<DashboardData['cards']['aging']> }) {
  const t = useT();
  const max = Math.max(1, ...data.buckets.map((b) => b.ilsMinor));
  return (
    <ul className="flex flex-col gap-2">
      {data.buckets.map((b) => {
        const orig = originalAmounts(b.byCurrency);
        return (
          <li key={b.bucket}>
            <Link to={reportLink('open-documents', { bucket: b.bucket })} className="block rounded-md px-2 py-1 hover:bg-surface" title={orig || undefined}>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-ink">{t(BUCKET_LABELS[b.bucket])}</span>
                <span className="text-xs text-muted">{t('dash.count', { count: b.count })}</span>
                <span className="ltr-nums ms-auto font-semibold text-ink">{formatMoney(b.ilsMinor, 'ILS')}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-surface">
                <div className="h-2 rounded-full" style={{ width: `${Math.round((b.ilsMinor / max) * 100)}%`, background: SERIES[0] }} />
              </div>
              {orig && <p className="ltr-nums mt-1 text-xs text-muted">{orig}</p>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

interface DashboardPageProps {
  /** Injected in tests. Defaults to GET /api/dashboard. */
  loadDashboard?: (query: DashboardQuery) => Promise<DashboardData>;
  /** Business date, injected in tests. Default: today in Israel. */
  today?: string;
}

function usePeriodCard(card: PeriodCard, today: string) {
  const d = PERIOD_DEFAULTS[card];
  const [period, setPeriod] = usePeriod(`dashboard.${card}`, d.preset, d.options, today);
  return { card, period, setPeriod, options: d.options };
}

/** R61: the greeting follows the hour in Israel. */
function greetingKey(now = new Date()): MessageKey {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Jerusalem' }).format(now));
  if (hour >= 5 && hour < 12) return 'dashboard.greeting.morning';
  if (hour >= 12 && hour < 18) return 'dashboard.greeting.afternoon';
  return 'dashboard.greeting.evening';
}

/** R61: today written out, e.g. "Monday, 28 September 2026". */
function longDate(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'he' ? 'he-IL' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
}

/** R63: last month's name, for "vs September". `month` is this month, YYYY-MM. */
function previousMonthName(month: string, locale: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale === 'he' ? 'he-IL' : 'en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 2, 1)));
}

/** R63: revenue against last month, as a whole percent. Null when last month had no revenue. */
export function revenueChange(current: number, last: number): number | null {
  if (last <= 0) return null;
  return Math.round(((current - last) / last) * 100);
}

/** R61, R63: four figures for this month, each with a line under it. Amounts in ILS with tabular numerals. */
export function FigureTiles({ figures }: { figures: NonNullable<DashboardData['figures']> }) {
  const t = useT();
  const { locale } = usePreferences();
  const change = revenueChange(figures.incomeIlsMinor, figures.lastMonthIncomeIlsMinor);
  const count = (n: number, one: MessageKey, many: MessageKey) => t(n === 1 ? one : many, { count: String(n) });
  const tiles: { key: string; label: MessageKey; value: number; tone?: string; accent?: boolean; sub: ReactNode }[] = [
    {
      key: 'income',
      label: 'dashboard.fig.income',
      value: figures.incomeIlsMinor,
      sub:
        change === null ? null : (
          <>
            <span dir="ltr" data-testid="revenue-change" className={`font-semibold ${change < 0 ? 'text-danger' : 'text-success'}`}>
              {change < 0 ? '▼' : '▲'} {Math.abs(change)}%
            </span>{' '}
            {t('dashboard.fig.vsMonth', { month: previousMonthName(figures.month, locale) })}
          </>
        ),
    },
    {
      key: 'expenses',
      label: 'dashboard.fig.expenses',
      value: figures.expensesIlsMinor,
      sub: count(figures.expensesCount, 'dashboard.fig.expensesCount.one', 'dashboard.fig.expensesCount'),
    },
    {
      key: 'net',
      label: 'dashboard.fig.net',
      value: figures.netIlsMinor,
      tone: figures.netIlsMinor < 0 ? 'text-danger' : undefined,
      sub: t('dashboard.fig.beforeTax'),
    },
    {
      key: 'due',
      label: 'dashboard.fig.dueThisMonth',
      value: figures.dueThisMonthIlsMinor,
      accent: true,
      sub: figures.dueThisMonthCount === 0 ? t('dashboard.fig.nothingDue') : count(figures.dueThisMonthCount, 'dashboard.fig.dueCount.one', 'dashboard.fig.dueCount'),
    },
  ];
  return (
    <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="figure-tiles">
      {tiles.map((tile) => (
        <div key={tile.key} data-testid={`figure-${tile.key}`} className="relative overflow-hidden rounded-card border border-line bg-canvas p-4 md:p-5">
          {tile.accent && <span aria-hidden="true" data-testid="figure-accent" className="absolute inset-y-0 start-0 w-1 bg-accent" />}
          <p className="text-xs font-medium text-muted">{t(tile.label)}</p>
          <p dir="ltr" className={`figure mt-1 whitespace-nowrap text-start text-lg font-semibold rtl:text-end sm:text-2xl ${tile.tone ?? 'text-ink'}`}>
            {formatMoney(tile.value, 'ILS')}
          </p>
          {tile.sub && <p className="mt-1 text-xs text-muted">{tile.sub}</p>}
        </div>
      ))}
    </div>
  );
}

/** Whole days from one date to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

interface AttentionRow {
  key: string;
  testId?: string;
  tone: 'danger' | 'warning' | 'brand';
  chip: string;
  text: string;
  to: string;
  linkLabel: string;
}

/** R61: one card that gathers what needs the user: overdue documents, approvals, expenses to review, documents expiring. */
export function AttentionCard({ data }: { data: DashboardData }) {
  const t = useT();
  const { locale } = usePreferences();
  const approvals = usePendingApprovals();
  const rows: AttentionRow[] = [];
  const overdue = data.attention?.overdueDocuments ?? 0;
  if (overdue > 0) {
    rows.push({ key: 'overdue', tone: 'danger', chip: t('dashboard.overdue'), text: t('dashboard.attention.overdue', { count: String(overdue) }), to: reportLink(CARD_REPORT.aging ?? 'aging'), linkLabel: t('dashboard.attention.open') });
  }
  if (approvals > 0) {
    rows.push({ key: 'approvals', tone: 'warning', chip: t('dashboard.attention.chipWaiting'), text: t('dashboard.attention.approvals', { count: String(approvals) }), to: '/income/approvals', linkLabel: t('dashboard.attention.open') });
  }
  const review = data.attention?.expensesToReview ?? 0;
  if (review > 0) {
    rows.push({ key: 'expenses', tone: 'brand', chip: t('dashboard.attention.chipReview'), text: t(review === 1 ? 'dashboard.attention.expenses.one' : 'dashboard.attention.expenses', { count: String(review) }), to: '/expenses', linkLabel: t('dashboard.attention.open') });
  }
  // R74: a VAT report due within a week or late, and a filed report whose figures changed.
  const vat = data.vatReport;
  if (vat && !vat.filed && vat.period.to < data.today && daysBetween(data.today, vat.deadline.date) <= 7) {
    const late = vat.deadline.date < data.today;
    rows.push({
      key: 'vat',
      tone: late ? 'danger' : 'warning',
      chip: t('vat.dash.chipVat'),
      text: t(late ? 'vat.dash.late' : 'vat.dash.due', { period: periodName(vat.period), date: showDate(vat.deadline.date) }),
      to: `/reports?report=vat-report&period=${vat.period.key}`,
      linkLabel: t('dashboard.attention.open'),
    });
  }
  for (const c of vat?.changed ?? []) {
    rows.push({ key: `vat${c.period}`, tone: 'warning', chip: t('vat.dash.chipVat'), text: t('vat.dash.changed', { period: periodName(c) }), to: `/reports?report=vat-report&period=${c.period}`, linkLabel: t('dashboard.attention.open') });
  }
  for (const d of data.expiringDocuments ?? []) {
    rows.push({
      key: `doc${d.id}`,
      testId: 'expiring-document',
      tone: d.daysLeft < 0 ? 'danger' : 'warning',
      chip: t('dashboard.attention.chipExpiring'),
      text: t(d.daysLeft < 0 ? 'dashboard.documentEnded' : 'dashboard.documentEnds', { name: locale === 'he' ? d.typeLabel.he : d.typeLabel.en, date: d.validUntil, days: String(d.daysLeft) }),
      to: '/settings?tab=documents',
      linkLabel: t('dashboard.documentRenew'),
    });
  }
  // R63: with nothing to do, one thin row and no heading block.
  if (rows.length === 0) {
    return (
      <section aria-label={t('dashboard.attention.title')} data-testid="attention-card" data-empty="true" className="mt-4 flex items-center gap-2 rounded-card border border-line bg-canvas px-4 py-2.5 text-sm text-ink">
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" className="shrink-0 text-success" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="10" cy="10" r="8" />
          <path d="m6.5 10.2 2.3 2.3 4.7-4.8" />
        </svg>
        {t('dashboard.attention.none')}
      </section>
    );
  }
  return (
    <section aria-labelledby="attention-title" data-testid="attention-card" className="mt-4 rounded-card border border-line bg-canvas p-5 md:p-6">
      <h2 id="attention-title" className="font-heading text-base font-semibold text-ink">
        {t('dashboard.attention.title')}
      </h2>
      <ul className="mt-3 divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key} data-testid={r.testId} className="flex flex-wrap items-center gap-3 py-2.5 text-sm text-ink">
            <StatusChip tone={r.tone}>{r.chip}</StatusChip>
            <span className="min-w-0 flex-1">{r.text}</span>
            <Link to={r.to} className="font-semibold text-accent-2 hover:underline">
              {r.linkLabel}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DashboardPage({ loadDashboard = fetchDashboard, today = todayIsrael() }: DashboardPageProps) {
  const t = useT();
  // R42: ?view=financy opens the Financy Dashboard tab, so it can be linked and reloaded.
  const [search, setSearch] = useSearchParams();
  const { locale } = usePreferences();
  const issuing = useIssuing();
  const role = useRole();
  const [data, setData] = useState<DashboardData | null>(null);
  const [layout, setLayout] = useState<LayoutEntry[]>(DEFAULT_LAYOUT);
  const [error, setError] = useState<string | null>(null);

  const periods = {
    cashFlow: usePeriodCard('cashFlow', today),
    profitLoss: usePeriodCard('profitLoss', today),
    incomeByMonth: usePeriodCard('incomeByMonth', today),
    topClients: usePeriodCard('topClients', today),
    topServices: usePeriodCard('topServices', today),
    expenseCategories: usePeriodCard('expenseCategories', today),
  };
  const ranges = Object.fromEntries(Object.values(periods).map((p) => [p.card, { from: p.period.from, to: p.period.to }])) as Record<PeriodCard, Range>;
  const rangesRef = useRef(ranges);
  rangesRef.current = ranges;

  useEffect(() => {
    let live = true;
    const show = (d: DashboardData) => {
      setData(d);
      if (d.layout) setLayout(d.layout);
    };
    // The last dashboard shows at once, and a new one comes in the background.
    const keep = `dashboard:${JSON.stringify(rangesRef.current)}`;
    const known = recall<DashboardData>(keep);
    if (known) show(known);
    const before = writeCount();
    loadDashboard({ ranges: rangesRef.current })
      .then((d) => {
        if (writeCount() === before) remember(keep, d);
        if (live) show(d);
      })
      .catch(() => live && setError(t('dashboard.loadError')));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadDashboard]);

  function changePeriod(card: PeriodCard, p: Period) {
    periods[card].setPeriod(p);
    loadDashboard({ cards: [card], ranges: { [card]: { from: p.from, to: p.to } } })
      .then((d) => setData((prev) => (prev ? { ...prev, cards: { ...prev.cards, ...d.cards } } : d)))
      .catch(() => setError(t('dashboard.loadError')));
  }

  function periodControl(card: PeriodCard) {
    const p = periods[card];
    return <PeriodControl value={p.period} onChange={(next) => changePeriod(card, next)} options={p.options} today={today} label={t(CARD_TITLES[card])} />;
  }

  function linkFor(card: DashboardCard): string | undefined {
    const report = CARD_REPORT[card];
    if (!report) return undefined;
    const p = (periods as Partial<Record<DashboardCard, ReturnType<typeof usePeriodCard>>>)[card];
    return reportLink(report, p ? { from: p.period.from, to: p.period.to } : {});
  }

  function renderCard(card: DashboardCard): ReactNode {
    const title = t(CARD_TITLES[card]);
    const common = { id: card, title, wide: WIDE.includes(card), reportTo: linkFor(card) };
    // R63: quick actions render as a row under the figures, not as a card in the grid.
    if (card === 'quickActions') return null;
    if (!data) return null;
    const c = data.cards;
    switch (card) {
      case 'overdue':
        return c.overdue ? <Card {...common}><OverdueCard data={c.overdue} /></Card> : null;
      case 'cashFlow':
        return c.cashFlow ? <Card {...common} period={periodControl('cashFlow')}><CashFlowCard data={c.cashFlow} /></Card> : null;
      case 'profitLoss':
        return c.profitLoss ? <Card {...common} period={periodControl('profitLoss')}><ProfitLossCard data={c.profitLoss} /></Card> : null;
      case 'incomeByMonth':
        return c.incomeByMonth ? <Card {...common} period={periodControl('incomeByMonth')}><IncomeByMonthCard data={c.incomeByMonth} /></Card> : null;
      case 'topClients':
        return c.topClients ? (
          <Card {...common} period={periodControl('topClients')}>
            {c.topClients.rows.length === 0 ? (
              <EmptyState title={t('dash.noIncome')} />
            ) : (
              <DonutWithTable {...c.topClients} caption={title} nameHeader={t('dash.col.client')} importedLabel={t('dash.imported')} />
            )}
          </Card>
        ) : null;
      case 'topServices':
        return c.topServices ? (
          <Card {...common} period={periodControl('topServices')}>
            {c.topServices.rows.length === 0 ? <EmptyState title={t('dash.noIncome')} /> : <DonutWithTable {...c.topServices} caption={title} nameHeader={t('dash.col.service')} />}
          </Card>
        ) : null;
      case 'expenseCategories':
        return c.expenseCategories ? (
          <Card {...common} period={periodControl('expenseCategories')}>
            {c.expenseCategories.rows.length === 0 ? (
              <EmptyState title={t('dashboard.noExpensesYet')} description={t('dash.noExpensesDescription')} />
            ) : (
              <DonutWithTable {...c.expenseCategories} caption={title} nameHeader={t('dash.col.category')} />
            )}
          </Card>
        ) : null;
      case 'salary':
        return c.salary ? <Card {...common}><SalaryCard data={c.salary} /></Card> : null;
      case 'yearComparison':
        return c.yearComparison ? <Card {...common}><YearComparisonCard data={c.yearComparison} /></Card> : null;
      case 'aging':
        return c.aging ? <Card {...common}><AgingCard data={c.aging} /></Card> : null;
      case 'ceiling':
        // R24: only עוסק פטור, and an עוסק מורשה in the year of its switch.
        if (data.businessType && !data.businessType.showCeiling) return null;
        return (
          <Card {...common}>
            {data.ceiling ? (
              <CeilingMeter year={data.ceiling.year} currency={data.ceiling.currency} limitMinor={data.ceiling.limitMinor} currentMinor={data.ceiling.currentMinor} endsOn={data.ceiling.endsOn} />
            ) : (
              <EmptyState title={t('dashboard.noCeilingSet')} description={t('dashboard.noCeilingSetDescription')} />
            )}
          </Card>
        );
      case 'vat': {
        // R24: VAT belongs to עוסק מורשה and a company. A פטור business never sees this card.
        if (!data.vatDue.applicable) return null;
        const p = data.vatDue.period;
        return (
          <Card {...common}>
            <p data-testid="vat-due" className="text-2xl font-semibold text-ink ltr-nums">
              {formatMoney(data.vatDue.amountMinor, data.vatDue.currency)}
            </p>
            {p && (
              <>
                <p className="mt-1 text-sm text-muted ltr-nums">{t('dashboard.vatPeriod', { from: p.from, to: p.to })}</p>
                <p className="text-sm text-ink ltr-nums">{t('dashboard.vatReportBy', { date: p.reportDue })}</p>
              </>
            )}
            {data.vatDue.outputMinor !== undefined && (
              <p className="mt-1 text-xs text-muted ltr-nums">
                {t('dashboard.vatBreakdown', {
                  output: formatMoney(data.vatDue.outputMinor, 'ILS'),
                  input: formatMoney(data.vatDue.inputMinor ?? 0, 'ILS'),
                })}
              </p>
            )}
            {p?.estimated && <p className="mt-1 text-xs text-muted">{t('vat.estimated')}</p>}
            <Link to="/reports?report=vat-report" className="mt-2 inline-block text-sm font-semibold text-accent-2 hover:underline">
              {t('vat.dash.open')}
            </Link>
          </Card>
        );
      }
      case 'ita':
        return (
          <Card {...common}>
            <div className="flex items-center gap-2">
              <StatusChip tone={data.ita.connected ? 'success' : 'neutral'}>{data.ita.connected ? t('dashboard.itaConnected') : t('dashboard.itaNotConnected')}</StatusChip>
              <p className="text-sm text-muted">
                {data.ita.state === 'connected'
                  ? t('dashboard.itaConnectedLine')
                  : data.ita.state === 'not_connected'
                    ? t('dashboard.itaNotConnectedLine')
                    : data.ita.state === 'after_switch'
                      ? t('dashboard.itaAfterSwitchLine')
                      : data.ita.message}
              </p>
            </div>
          </Card>
        );
      default:
        return null;
    }
  }

  const visible = layout.filter((e) => e.visible).map((e) => e.id);
  const financyView = search.get('view') === 'financy' && Boolean(data?.financyTab);
  const openTab = (view: 'main' | 'financy') => setSearch(view === 'financy' ? { view: 'financy' } : {}, { replace: false });

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] text-muted">{longDate(today, locale)}</p>
          <h1 id="page-title" className="font-heading text-[28px] font-bold leading-tight text-ink">
            {t(greetingKey())}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
          {data?.business && (
            <span data-testid="dashboard-business" className="text-sm font-semibold text-ink">
              {locale === 'he' && data.business.nameHe ? data.business.nameHe : data.business.nameEn}
            </span>
          )}
          {data?.businessType && (
            <span data-testid="business-type-pill" title={t('dashboard.businessTypeLabel')} className="rounded-control bg-surface px-3 py-0.5 text-sm font-semibold text-accent-2">
              {t(`businessType.${data.businessType.entityType}` as MessageKey)}
            </span>
          )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {!financyView && (
            <Link to="/settings?tab=dashboard" className="text-sm font-semibold text-accent-2 hover:underline">
              {t('dash.customize')}
            </Link>
          )}
          <CreateDocumentMenu role={role} issuing={issuing} label={t('dashboard.createDocument')} buttonClassName={btnPrimary} align="end" />
        </div>
      </div>
      <FinishSetupCard />
      <NoSigningKeyBanner />

      {data?.financyTab && (
        <div role="tablist" aria-label={t('dashboard.tabs')} className="mt-4 flex gap-1 border-b border-line">
          <button
            type="button"
            role="tab"
            aria-selected={!financyView}
            onClick={() => openTab('main')}
            className={`rounded-t-md px-3 py-2 text-sm ${!financyView ? 'border-b-2 border-brand font-semibold text-brand' : 'text-muted hover:text-ink'}`}
          >
            {t('dashboard.tabMain')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={financyView}
            onClick={() => openTab('financy')}
            className={`inline-flex items-center gap-1.5 rounded-t-md px-3 py-2 text-sm ${financyView ? 'border-b-2 border-brand font-semibold text-brand' : 'text-muted hover:text-ink'}`}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75">
              <path d="M2 6.5 8 3l6 3.5M3 7v5.5M6.3 7v5.5M9.7 7v5.5M13 7v5.5M2 13.5h12" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t('dashboard.tabFinancy')}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-6 text-sm text-danger">
          {error}
        </p>
      )}
      {!data && !error && <p className="mt-6 text-sm text-muted">{t('dashboard.loading')}</p>}
      {financyView && <FinancyDashboard />}
      {!financyView && (
        <>
      {data?.figures && <FigureTiles figures={data.figures} />}
      {data?.figures && data.businessType && data.businessType.entityType !== 'osek_patur' && (
        <p data-testid="income-vat-note" className="mt-2 text-xs text-muted">
          {t('dashboard.incomeVatNote')}
        </p>
      )}
      {data?.figures?.yearIncome && <YearIncomeLine income={data.figures.yearIncome} />}
      {visible.includes('quickActions') && <QuickActionsRow issuing={issuing} />}
      {data && <AttentionCard data={data} />}

      {data?.whatsappDue && data.whatsappDue.length > 0 && <WhatsAppDue items={data.whatsappDue} />}


      {(data?.contracts?.unsigned ?? []).map((c) => (
        <p key={`u${c.id}`} data-testid="contract-unsigned" className="mt-4 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink">
          {t('dashboard.contractUnsigned', { title: c.title, days: String(c.daysSinceSent) })}{' '}
          <Link to={`/contracts/${c.id}`} className="font-semibold text-accent-2 hover:underline">
            {t('dashboard.contractOpen')}
          </Link>
        </p>
      ))}
      {(data?.contracts?.expiring ?? []).map((c) => (
        <p key={`e${c.id}`} data-testid="contract-expiring" className="mt-4 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink">
          {t('dashboard.contractExpiring', { title: c.title, date: showDate(c.expiresAt) })}{' '}
          <Link to={`/contracts/${c.id}`} className="font-semibold text-accent-2 hover:underline">
            {t('dashboard.contractOpen')}
          </Link>
        </p>
      ))}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {visible.map((card) => (
          <Fragment key={card}>{renderCard(card)}</Fragment>
        ))}
      </div>
        </>
      )}
    </section>
  );
}
