import { type ExpiringDocument, expiringDocuments } from '../business-documents/service';
import { type ContractLines, contractLines } from '../contracts/service';
import { Hono } from 'hono';
import { z } from 'zod';
import { actorFrom, auditStatement } from '../../core/audit';
import { businessIdOf, readBusinessSetting, settingKey } from '../../core/business';
import { hasFeature, requireFeature, requireFeatureOrAssistant, requireRole } from '../../core/auth';
import { ceilingFor, legalModeOn } from '../../core/config';
import { assertDate, first, nowIso, stmt, todayIsrael, transaction } from '../../core/db';
import { ValidationError } from '../../core/errors';
import { isDemo } from '../demo/config';
import type { ModuleDef } from '../../core/module';
import type { AppEnv } from '../../env';
import { type OpenDemand, openDemands } from '../documents/balances';
import { ACTIVITY_DEFAULT_LIMIT, recentActivity } from './activity';
import { shareDue, whatsappDue } from './whatsapp-due';
import { addDays } from '../fx/rates';
import { financyTabAvailable } from '../financy/connection';
import {
  type EntityType,
  getEntityType,
  getVatReporting,
  ceilingEndsOn,
  mursheRow,
  showsCeiling,
} from '../legal-mode/business-type';
import { uploadService } from '../import';
import { vatDeadline } from '../vat-report/deadlines';
import { periodOn } from '../vat-report/periods';
import { type VatReportStatus, vatReportStatus } from '../vat-report/service';
import { vatDueIn } from '../vat-report/source';
import { INCOME_KINDS, INVOICE_RECEIPT_JOIN, countedSql, netIncomeByMonth } from '../reports/net-income';
import { type SalaryYear, salaryYear } from '../salary/service';
import {
  type AgingRow,
  type Breakdown,
  type CashFlowMonth,
  type IncomeMonth,
  type OpenItem,
  type ProfitLossMonthAgg,
  type YearComparison,
  PAYMENT_REQUEST_TYPES,
  PROFORMA_TYPES,
  agingSummary,
  cashFlowByMonth,
  EXPENSE_ROWS_SQL,
  demandIlsResolver,
  expenseParams,
  expensesByCategory,
  incomeByClient,
  incomeByMonth,
  incomeByService,
  openItems,
  profitLossByMonth,
  yearComparison,
} from '../reports/aggregates';

/**
 * Read-only dashboard (R05, rebuilt in R21). `GET /api/dashboard?cards=...` answers every
 * requested card in one call, each card one SQL aggregate. A card with a period takes it as
 * `<card>=YYYY-MM-DD..YYYY-MM-DD`; without one it uses its default. The ceiling meter, the VAT
 * card and the ITA status are always included. The card order and visibility live in the
 * `settings` table under `dashboard_layout`.
 */

/** Card ids in their default order. Quick actions is static and has no data. */
export const DASHBOARD_CARDS = [
  'quickActions',
  'cashFlow',
  'overdue',
  'profitLoss',
  'incomeByMonth',
  'topClients',
  'topServices',
  'expenseCategories',
  'salary',
  'yearComparison',
  'aging',
  'ceiling',
  'vat',
  'ita',
] as const;
export type DashboardCard = (typeof DASHBOARD_CARDS)[number];

/** Cards that read a period, and their default range. */
const PERIOD_CARDS = ['cashFlow', 'profitLoss', 'incomeByMonth', 'topClients', 'topServices', 'expenseCategories'] as const;
type PeriodCard = (typeof PERIOD_CARDS)[number];

const TOP_LIMIT = 5;

interface CurrencyTotal {
  currency: string;
  count: number;
  totalMinor: number;
}

interface Range {
  from: string;
  to: string;
}

export interface DashboardCards {
  overdue?: { items: OpenItem[]; overdueRequests: CurrencyTotal[]; openProformas: CurrencyTotal[] };
  cashFlow?: Range & { months: CashFlowMonth[] };
  profitLoss?: Range & { months: ProfitLossMonthAgg[] };
  incomeByMonth?: Range & { months: IncomeMonth[]; totalIlsMinor: number; importedIlsMinor: number };
  topClients?: Range & Breakdown;
  topServices?: Range & Breakdown;
  expenseCategories?: Range & Breakdown;
  /** R70: the owner's own salary this tax year. Null when there is none. Never sent to an assistant. */
  salary?: SalaryYear | null;
  yearComparison?: YearComparison;
  aging?: { buckets: AgingRow[] };
}

export interface DashboardData {
  today: string;
  overdueRequests: CurrencyTotal[];
  ceiling: { year: number; currency: string; limitMinor: number; currentMinor: number; endsOn: string | null } | null;
  vatDue: {
    applicable: boolean;
    amountMinor: number;
    currency: string;
    /** R24: the current reporting period and its report date. Null for עוסק פטור. */
    period: { key: string; from: string; to: string; reportDue: string; estimated: boolean; reporting: 'monthly' | 'bimonthly' } | null;
    outputMinor: number;
    inputMinor: number;
  };
  /** state picks the card's translated line: connected, not_connected, or after_switch (עוסק פטור). */
  ita: { connected: boolean; message: string; state?: 'connected' | 'not_connected' | 'after_switch' };
  /** R24: the business type pill, and whether the ceiling card shows at all. */
  businessType: { entityType: EntityType; showCeiling: boolean };
  /** R24 Phase C: certificates that end within 30 days, or ended. One dashboard line each. */
  expiringDocuments: ExpiringDocument[];
  /** R25: contracts sent and not signed after 7 days, and signing links that end within 2 days. */
  contracts: ContractLines;
  cards: DashboardCards;
  /** R61: the four figure tiles, this calendar month in ILS. Only on a full load (no cards named). */
  figures?: DashboardFigures;
  /** R61: counts for the "Attention required" card. Only on a full load. */
  attention?: { overdueDocuments: number; expensesToReview: number };
  /** R74: the VAT report of the last period that ended. Null without VAT. Only on a full load. */
  vatReport?: VatReportStatus | null;
  /** R61: the dashboard header names the business. Only on a full load. */
  business?: { nameEn: string; nameHe: string | null };
}

export interface DashboardFigures {
  month: string;
  incomeIlsMinor: number;
  expensesIlsMinor: number;
  netIlsMinor: number;
  /** R63: last month's income, for the change line under Revenue. */
  lastMonthIncomeIlsMinor: number;
  /** R63: counted expenses this month, for the line under Expenses. */
  expensesCount: number;
  /**
   * R63: open payment requests and pro formas due this calendar month, in ILS at the demand's
   * frozen rate or today's rate. No due date counts by the issue date. Earlier months stay out.
   */
  dueThisMonthIlsMinor: number;
  dueThisMonthCount: number;
  /** R70: business income this year plus taxable salary. An overview, only when there is salary. */
  yearIncome?: { year: number; businessIlsMinor: number; salaryIlsMinor: number; totalIlsMinor: number };
}

/** R63: the open demands whose due date (or issue date) falls in `month` (YYYY-MM). */
export function dueInMonth(items: OpenItem[], month: string): OpenItem[] {
  return items.filter(
    (i) => (PAYMENT_REQUEST_TYPES.includes(i.type) || PROFORMA_TYPES.includes(i.type)) && (i.dueDate ?? i.date).slice(0, 7) === month,
  );
}

/** ILS figure for a row: the stored ILS conversion, or the amount itself when it is already ILS. */
const ILS_AMOUNT = (amountCol: string, currencyCol: string, ilsCol: string) =>
  `COALESCE(${ilsCol}, CASE WHEN ${currencyCol} = 'ILS' THEN ${amountCol} ELSE NULL END)`;

function monthStart(today: string, monthsBack: number): string {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
  return d.toISOString().slice(0, 10);
}

/** Default ranges, matching the web period control's defaults. */
export function defaultRange(card: PeriodCard, today: string): Range {
  const year = today.slice(0, 4);
  if (card === 'cashFlow' || card === 'profitLoss') return { from: monthStart(today, 11), to: today };
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** Open demands past their due date, per currency. Counts what is still open after partial payments. */
function totalsByCurrency(items: { currency: string; remaining_minor?: number; remainingMinor?: number }[]): CurrencyTotal[] {
  const byCurrency = new Map<string, CurrencyTotal>();
  for (const d of items) {
    const t = byCurrency.get(d.currency) ?? { currency: d.currency, count: 0, totalMinor: 0 };
    t.count += 1;
    t.totalMinor += d.remaining_minor ?? d.remainingMinor ?? 0;
    byCurrency.set(d.currency, t);
  }
  return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

function overdueRequests(demands: OpenDemand[], today: string): CurrencyTotal[] {
  return totalsByCurrency(demands.filter((d) => d.due_date !== null && d.due_date < today));
}

/**
 * ILS projection of the open remainder of this year's demands. Exported for `src/modules/ceiling`,
 * which reads the same "turnover plus open requests" meter (docs/legal-requirements.md). A foreign
 * remainder uses the rate frozen on the demand, or else R04's `rateOn` for today from the cache.
 * A currency with no cached rate yet adds nothing.
 */
export async function openRequestsIls(db: D1Database, demands: OpenDemand[], yearStart: string, yearEnd: string, today: string): Promise<number> {
  const toIls = demandIlsResolver(db, today);
  let total = 0;
  for (const d of demands) {
    if (d.date < yearStart || d.date > yearEnd) continue;
    total += (await toIls(d)) ?? 0;
  }
  return total;
}

/**
 * Final, non-cancelled turnover in ILS for a date range. Exported for `src/modules/ceiling`.
 * A credit (405, 330) is stored with a negative total, so a plain SUM subtracts it. R72: printed
 * totals, and a receipt that pays a tax invoice adds nothing.
 */
export async function turnoverIls(db: D1Database, yearStart: string, yearEnd: string, businessId: number): Promise<number> {
  const row = await first<{ total: number | null }>(
    db,
    `SELECT SUM(${countedSql(ILS_AMOUNT('d.total_minor', 'd.currency', 'd.total_ils_minor'))}) as total
     FROM documents d JOIN document_types dt ON dt.code = d.type ${INVOICE_RECEIPT_JOIN}
     WHERE d.business_id = ? AND d.status = 'final' AND dt.kind IN (${INCOME_KINDS}) AND d.date BETWEEN ? AND ?`,
    businessId,
    yearStart,
    yearEnd,
  );
  return row?.total ?? 0;
}

export interface CeilingTurnover {
  turnoverMinor: number;
  openRequestsMinor: number;
  /** R72: the start of עוסק מורשה, from which the ceiling no longer applies. Null when there is no switch. */
  endsOn: string | null;
}

/**
 * What the עוסק פטור ceiling measures in a year: printed turnover plus open requests. After a
 * switch to עוסק מורשה only the documents dated before it count, and open requests no longer do.
 */
export async function ceilingTurnover(db: D1Database, date: string, businessId: number, demands: OpenDemand[]): Promise<CeilingTurnover> {
  const year = Number(date.slice(0, 4));
  const yearStart = `${year}-01-01`;
  const endsOn = ceilingEndsOn(await mursheRow(db, businessId), year);
  const lastDay = endsOn ? addDays(endsOn, -1) : `${year}-12-31`;
  if (lastDay < yearStart) return { turnoverMinor: 0, openRequestsMinor: 0, endsOn };
  const [issued, external, openRequestsMinor] = await Promise.all([
    turnoverIls(db, yearStart, lastDay, businessId),
    // R17 task 7: a document uploaded from another system counts the same as one issued here.
    uploadService.externalTurnoverIls(db, yearStart, lastDay, businessId),
    endsOn && endsOn <= date ? Promise.resolve(0) : openRequestsIls(db, demands, yearStart, `${year}-12-31`, date),
  ]);
  return { turnoverMinor: issued + external, openRequestsMinor, endsOn };
}

export interface DashboardRequest {
  cards?: DashboardCard[];
  ranges?: Partial<Record<PeriodCard, Range>>;
  /** R61: add the figure tiles, the attention counts and the business name. The full page load asks for them. */
  withSummary?: boolean;
  /** R70: read the owner's salary. Off for an assistant, who reads no payslips. */
  withSalary?: boolean;
}

async function itaCard(db: D1Database, businessId: number, murshe: boolean): Promise<DashboardData['ita']> {
  const row = await first<{ status: string }>(db, "SELECT status FROM ita_tokens WHERE business_id = ? AND status = 'active' ORDER BY login_at DESC LIMIT 1", businessId);
  if (row) return { connected: true, state: 'connected', message: 'Connected. Allocation numbers are requested on their own.' };
  if (!murshe) return { connected: false, state: 'after_switch', message: 'Connects after the switch to עוסק מורשה.' };
  return { connected: false, state: 'not_connected', message: 'Not connected yet.' };
}

export async function buildDashboard(db: D1Database, today: string, businessId: number, request: DashboardRequest = {}): Promise<DashboardData> {
  const year = Number(today.slice(0, 4));
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const wanted = new Set<DashboardCard>(request.cards ?? DASHBOARD_CARDS);
  const range = (card: PeriodCard) => request.ranges?.[card] ?? defaultRange(card, today);

  const [legalMode, demands, entityType, murshe] = await Promise.all([
    legalModeOn(db, today, businessId),
    openDemands(db, businessId),
    getEntityType(db, businessId),
    mursheRow(db, businessId),
  ]);
  const showCeiling = showsCeiling(entityType, murshe, today);
  const vatApplicable = entityType !== 'osek_patur';
  // R61: the full page load also carries the figure tiles, the attention counts and the business name.
  const full = request.withSummary === true;
  const needsItems = full || wanted.has('overdue') || wanted.has('aging');

  const [ceiling, turnover, items] = await Promise.all([
    ceilingFor(db, today),
    ceilingTurnover(db, today, businessId, demands),
    needsItems ? openItems(db, today, businessId, demands) : Promise.resolve([] as OpenItem[]),
  ]);

  const cards: DashboardCards = {};
  const salary = request.withSalary && (full || wanted.has('salary')) ? await salaryYear(db, businessId, year) : null;
  const jobs: Promise<void>[] = [];
  const job = (card: DashboardCard, run: () => Promise<void>) => {
    if (wanted.has(card)) jobs.push(run());
  };

  job('overdue', async () => {
    const overdueRequestItems = items.filter((i) => PAYMENT_REQUEST_TYPES.includes(i.type) && i.dueDate !== null && i.dueDate < today);
    const proformaItems = items.filter((i) => PROFORMA_TYPES.includes(i.type));
    cards.overdue = {
      items: [...overdueRequestItems, ...proformaItems].sort((a, b) => b.daysOverdue - a.daysOverdue),
      overdueRequests: totalsByCurrency(overdueRequestItems),
      openProformas: totalsByCurrency(proformaItems),
    };
  });
  job('cashFlow', async () => {
    const r = range('cashFlow');
    cards.cashFlow = { ...r, months: await cashFlowByMonth(db, r.from, r.to, businessId) };
  });
  job('profitLoss', async () => {
    const r = range('profitLoss');
    cards.profitLoss = { ...r, months: await profitLossByMonth(db, r.from, r.to, businessId) };
  });
  job('incomeByMonth', async () => {
    const r = range('incomeByMonth');
    const months = await incomeByMonth(db, r.from, r.to, businessId);
    cards.incomeByMonth = {
      ...r,
      months,
      totalIlsMinor: months.reduce((s, m) => s + m.totalIlsMinor, 0),
      importedIlsMinor: months.reduce((s, m) => s + m.importedIlsMinor, 0),
    };
  });
  job('topClients', async () => {
    const r = range('topClients');
    cards.topClients = { ...r, ...(await incomeByClient(db, businessId, r.from, r.to, TOP_LIMIT)) };
  });
  job('topServices', async () => {
    const r = range('topServices');
    cards.topServices = { ...r, ...(await incomeByService(db, businessId, r.from, r.to, TOP_LIMIT)) };
  });
  job('expenseCategories', async () => {
    const r = range('expenseCategories');
    cards.expenseCategories = { ...r, ...(await expensesByCategory(db, businessId, r.from, r.to, TOP_LIMIT)) };
  });
  job('salary', async () => {
    if (request.withSalary) cards.salary = salary;
  });
  job('yearComparison', async () => {
    cards.yearComparison = await yearComparison(db, today, businessId);
  });
  job('aging', async () => {
    cards.aging = { buckets: agingSummary(items) };
  });
  let figures: DashboardFigures | undefined;
  let attention: DashboardData['attention'];
  let business: DashboardData['business'];
  if (full) {
    const from = monthStart(today, 0);
    const lastFrom = monthStart(today, 1);
    const [months, lastMonths, expenseCount, toReview, biz] = await Promise.all([
      profitLossByMonth(db, from, today, businessId),
      profitLossByMonth(db, lastFrom, lastFrom.slice(0, 7) + '-31', businessId),
      first<{ n: number }>(db, `SELECT COUNT(*) AS n FROM (${EXPENSE_ROWS_SQL})`, ...expenseParams(businessId, from, today)),
      first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM expenses WHERE business_id = ? AND status = 'new'", businessId),
      first<{ name_en: string; name_he: string | null }>(db, 'SELECT name_en, name_he FROM businesses WHERE id = ?', businessId),
    ]);
    if (biz) business = { nameEn: biz.name_en, nameHe: biz.name_he };
    const income = months.reduce((s, m) => s + m.incomeIlsMinor, 0);
    const expenses = months.reduce((s, m) => s + m.expensesIlsMinor, 0);
    // R71: the business part is before VAT.
    const businessIncome = salary ? (await netIncomeByMonth(db, yearStart, yearEnd, businessId)).reduce((s, m) => s + m.issuedIlsMinor + m.importedIlsMinor, 0) : 0;
    const due = dueInMonth(items, from.slice(0, 7));
    figures = {
      month: from.slice(0, 7),
      incomeIlsMinor: income,
      expensesIlsMinor: expenses,
      netIlsMinor: income - expenses,
      lastMonthIncomeIlsMinor: lastMonths.reduce((s, m) => s + m.incomeIlsMinor, 0),
      expensesCount: expenseCount?.n ?? 0,
      dueThisMonthIlsMinor: due.reduce((s, i) => s + (i.ilsMinor ?? 0), 0),
      dueThisMonthCount: due.length,
      ...(salary
        ? {
            yearIncome: {
              year,
              businessIlsMinor: businessIncome,
              salaryIlsMinor: salary.taxableMinor,
              totalIlsMinor: businessIncome + salary.taxableMinor,
            },
          }
        : {}),
    };
    attention = {
      overdueDocuments: items.filter((i) => i.daysOverdue > 0).length,
      expensesToReview: toReview?.n ?? 0,
    };
  }
  await Promise.all(jobs);
  // The lines around the cards do not need each other either.
  const [ita, expiring, contracts, vatReport] = await Promise.all([
    // The Tax Authority connection of this business, from its stored tokens.
    itaCard(db, businessId, legalMode.mode === 'murshe'),
    expiringDocuments(db, businessId, today),
    contractLines(db, businessId),
    full ? vatReportStatus(db, businessId, today) : null,
  ]);

  // R24: output VAT minus input VAT for the period that holds today. The due date comes from the deadline calendar.
  let vatDue: DashboardData['vatDue'] = { applicable: false, amountMinor: 0, currency: 'ILS', period: null, outputMinor: 0, inputMinor: 0 };
  if (vatApplicable) {
    const reporting = await getVatReporting(db, businessId);
    const period = periodOn(today, reporting);
    const due = await vatDeadline(db, businessId, period.key);
    vatDue = {
      applicable: true,
      currency: 'ILS',
      period: { key: period.key, from: period.from, to: period.to, reportDue: due.date, estimated: due.estimated, reporting },
      ...(await vatDueIn(db, period, businessId)),
    };
  }

  return {
    today,
    overdueRequests: overdueRequests(demands, today),
    ceiling: ceiling && showCeiling
      ? { year: ceiling.year, currency: ceiling.currency, limitMinor: ceiling.amount_minor, currentMinor: turnover.turnoverMinor + turnover.openRequestsMinor, endsOn: turnover.endsOn }
      : null,
    // VAT reporting belongs to עוסק מורשה and a company. עוסק פטור owes no VAT.
    vatDue,
    ita,
    businessType: { entityType, showCeiling },
    expiringDocuments: expiring,
    contracts,
    cards,
    ...(figures ? { figures, attention, vatReport, ...(business ? { business } : {}) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Request parsing
// ---------------------------------------------------------------------------

const isCard = (v: string): v is DashboardCard => (DASHBOARD_CARDS as readonly string[]).includes(v);

/** Parses `cards=a,b` and `<card>=from..to`. Unknown card ids are a validation error. */
export function parseDashboardQuery(query: Record<string, string | undefined>): DashboardRequest {
  const request: DashboardRequest = {};
  if (query.cards !== undefined && query.cards !== '') {
    const ids = query.cards.split(',').map((s) => s.trim()).filter(Boolean);
    const unknown = ids.filter((id) => !isCard(id));
    if (unknown.length > 0) throw new ValidationError(`Unknown dashboard card: ${unknown.join(', ')}.`);
    request.cards = ids as DashboardCard[];
  }
  for (const card of PERIOD_CARDS) {
    const raw = query[card];
    if (!raw) continue;
    const [from, to] = raw.split('..');
    if (!from || !to) throw new ValidationError(`${card} must be YYYY-MM-DD..YYYY-MM-DD.`);
    assertDate(from, `${card} from`);
    assertDate(to, `${card} to`);
    if (from > to) throw new ValidationError(`${card}: "from" must not be after "to".`);
    request.ranges = { ...request.ranges, [card]: { from, to } };
  }
  return request;
}

// ---------------------------------------------------------------------------
// Layout setting
// ---------------------------------------------------------------------------

export const DASHBOARD_LAYOUT_KEY = 'dashboard_layout';

export interface LayoutEntry {
  id: DashboardCard;
  visible: boolean;
}

const layoutSchema = z.object({
  cards: z
    .array(z.object({ id: z.enum(DASHBOARD_CARDS), visible: z.boolean() }))
    .max(DASHBOARD_CARDS.length)
    .refine((cards) => new Set(cards.map((c) => c.id)).size === cards.length, 'Each card may appear once.'),
});

/** Stored order first, then any card the stored value does not know yet, visible, in default order. */
export function normalizeLayout(stored: LayoutEntry[] | null): LayoutEntry[] {
  const out: LayoutEntry[] = [];
  const seen = new Set<string>();
  for (const e of stored ?? []) {
    if (!isCard(e.id) || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push({ id: e.id, visible: e.visible !== false });
  }
  for (const id of DASHBOARD_CARDS) if (!seen.has(id)) out.push({ id, visible: true });
  return out;
}

export async function getDashboardLayout(db: D1Database, businessId: number): Promise<LayoutEntry[]> {
  const value = await readBusinessSetting(db, businessId, DASHBOARD_LAYOUT_KEY, false);
  if (!value) return normalizeLayout(null);
  try {
    const parsed = layoutSchema.safeParse({ cards: JSON.parse(value) });
    return normalizeLayout(parsed.success ? parsed.data.cards : null);
  } catch {
    return normalizeLayout(null);
  }
}

/**
 * R24: cards that do not apply to this business type. Customize hides them too. The ceiling card
 * belongs to עוסק פטור (and the year of the switch), the VAT card to עוסק מורשה and a company.
 */
export async function unavailableCards(db: D1Database, today: string, businessId: number): Promise<DashboardCard[]> {
  const [entityType, murshe] = await Promise.all([getEntityType(db, businessId), mursheRow(db, businessId)]);
  const out: DashboardCard[] = [];
  if (!showsCeiling(entityType, murshe, today)) out.push('ceiling');
  if (entityType === 'osek_patur') out.push('vat');
  return out;
}

export interface DashboardModuleOptions {
  /** Business date. Default: today in Israel. */
  today?: () => string;
}

export function createDashboardModule(options: DashboardModuleOptions = {}): ModuleDef {
  const today = options.today ?? (() => todayIsrael());
  const routes = new Hono<AppEnv>();
  // Without `cards`, the stored layout picks the visible cards and rides along in the answer,
  // so the page renders from this one call.
  routes.get('/', requireFeatureOrAssistant('reports'), async (c) => {
    const request = parseDashboardQuery(c.req.query());
    const businessId = businessIdOf(c);
    // R25: unsigned contracts are not the accountant's to see.
    const scoped = (d: DashboardData): DashboardData => (c.get('user').role === 'accountant' ? { ...d, contracts: { unsigned: [], expiring: [] } } : d);
    // R28: reminders due on WhatsApp today, for the owner and the assistant who share them.
    const role = c.get('user').role;
    // R70: payslips are personal data. The owner and an accountant who reads income see them.
    const withSalary = role === 'owner' || (role === 'accountant' && hasFeature(c.get('user'), 'income_documents'));
    const staff = role === 'owner' || role === 'assistant';
    // R42: the Financy Dashboard tab, for the owner and the assistant, when Financy is connected and an account is picked.
    // R43: the demo shows the tab too, on the sample company's invented bank data.
    // The three reads do not need each other, so they run side by side.
    const [due, financyTab, layout] = await Promise.all([
      staff ? whatsappDue(c.env.DB, businessId, today()) : [],
      staff ? financyTabAvailable(c.env.DB, businessId) : false,
      request.cards ? null : getDashboardLayout(c.env.DB, businessId),
    ]);
    // R29: in the demo the Tax Authority always shows as connected, as on its own page.
    const demoIta = (d: DashboardData): DashboardData =>
      isDemo(c.env) ? { ...d, ita: { connected: true, state: 'connected', message: 'Connected. Allocation numbers are requested on their own.' } } : d;
    if (!layout) return c.json({ ...scoped(demoIta(await buildDashboard(c.env.DB, today(), businessId, { ...request, withSalary }))), whatsappDue: due, financyTab });
    const cards = layout.filter((e) => e.visible).map((e) => e.id);
    return c.json({ ...scoped(demoIta(await buildDashboard(c.env.DB, today(), businessId, { ...request, cards, withSummary: true, withSalary }))), whatsappDue: due, financyTab, layout });
  });
  // R28: Share on WhatsApp for a due reminder. Returns the prefilled message link and logs it shared.
  routes.post('/reminders/:id/share', requireRole('owner', 'assistant'), async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Not a valid id.');
    const baseUrl = c.env.PUBLIC_APP_URL || new URL(c.req.url).origin;
    return c.json(await shareDue(c.env, actorFrom(c), businessIdOf(c), id, today(), baseUrl));
  });
  // Phone Quick page: the latest documents and expenses, newest first.
  routes.get('/activity', requireFeatureOrAssistant('reports'), async (c) => {
    const limit = Number(c.req.query('limit') ?? ACTIVITY_DEFAULT_LIMIT);
    const user = c.get('user');
    // R80: quotes are owner only, and each area follows its switch.
    const scope = { quotes: hasFeature(user, 'quotes'), documents: hasFeature(user, 'income_documents'), expenses: hasFeature(user, 'expenses') };
    return c.json({ items: await recentActivity(c.env.DB, limit, businessIdOf(c), scope) });
  });
  routes.get('/layout', requireFeatureOrAssistant('reports'), async (c) => {
    return c.json({
      cards: await getDashboardLayout(c.env.DB, businessIdOf(c)),
      unavailable: await unavailableCards(c.env.DB, today(), businessIdOf(c)),
    });
  });
  // Settings > Dashboard. Owner only, like every other setting.
  routes.put('/layout', requireRole('owner'), async (c) => {
    const body = await c.req.json().catch(() => {
      throw new ValidationError('The request body is not valid JSON.');
    });
    const parsed = layoutSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid dashboard layout.');
    const cards = normalizeLayout(parsed.data.cards);
    await transaction(c.env.DB, [
      stmt(
        c.env.DB,
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        settingKey(businessIdOf(c), DASHBOARD_LAYOUT_KEY),
        JSON.stringify(cards),
        nowIso(),
      ),
      auditStatement(c.env.DB, actorFrom(c), 'dashboard.layout_set', 'settings', DASHBOARD_LAYOUT_KEY, { cards }),
    ]);
    return c.json({ cards });
  });
  return { name: 'dashboard', basePath: '/dashboard', routes };
}

export const dashboardModule = createDashboardModule();
