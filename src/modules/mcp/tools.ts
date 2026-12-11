import { z } from 'zod';
import type { AuditActor } from '../../core/audit';
import { type AuthUser, FEATURES } from '../../core/auth';
import { legalModeOn } from '../../core/config';
import { all, todayIsrael } from '../../core/db';
import { ValidationError } from '../../core/errors';
import { contractsList } from '../api/contracts';
import { brandByIdOrName } from '../clients/brand-match';
import { getClient, listClients } from '../clients/service';
import { incomeDetail } from '../reports/income';
import { buildDashboard } from '../dashboard';
import { passThroughAllocationRequester } from '../documents/allocation';
import { clientBalances } from '../documents/balances';
import { ceilingGuard } from '../ceiling/guard';
import { getDoc } from '../documents/repo';
import { dateString, draftInput, paymentInput } from '../documents/schemas';
import { type Ctx, createDraft, finalize, recordPayment } from '../documents/service';
import { displayNumber } from '../documents/types';
import { boiRateSource } from '../fx';
import type { Env } from '../../env';
import { recordGivenExpense, listExpenses } from '../expenses/service';
import { EXPENSE_STATUSES, type ExpenseRow, ExtractedExpenseSchema, RATE_FIELDS } from '../expenses/types';
import { assertConnected, listBankAccounts, listBankTransactions } from '../financy/activity';
import { SLIP_STATUSES } from '../salary/types';
import { listSlips, slipView } from '../salary/service';
import { financyDashboard } from '../financy/dashboard';
import { publicVatReport } from '../vat-report/public';
import { vatReport } from '../vat-report/service';

/** MCP acts as the owner of one business. It has no per-request signed-in user, only the bearer token. */
export function mcpUser(businessId: number): AuthUser {
  return {
    id: 0,
    email: 'mcp',
    name: 'MCP client',
    role: 'owner',
    features: [...FEATURES],
    theme: null,
    locale: null,
    businessId,
    businesses: [{ id: businessId, role: 'owner' }],
  };
}

/** Business 1 unless the call names another with the X-Business-Id header. */
export const MCP_USER: AuthUser = mcpUser(1);

export interface McpEnv {
  db: D1Database;
  actor: AuditActor;
  today?: () => string;
  /** R24: the business every tool reads and writes. */
  businessId: number;
  /** The Worker bindings, for tools that store a file in R2 (add_expense). */
  bindings?: Env;
}

export function ctxOf(env: McpEnv): Ctx {
  const today = env.today ?? (() => todayIsrael());
  return {
    db: env.db,
    actor: { ...env.actor, businessId: env.businessId },
    user: mcpUser(env.businessId),
    services: { fx: boiRateSource(env.db), ceiling: ceilingGuard, today, allocation: passThroughAllocationRequester },
  };
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (env: McpEnv, args: unknown) => Promise<unknown>;
}

const confirmTrue = z
  .boolean()
  .default(false)
  .refine((v) => v === true, 'Set confirm: true to acknowledge this changes the books.');

// ---------------------------------------------------------------------------
// list_clients
// ---------------------------------------------------------------------------

const listClientsInput = z.object({
  query: z.string().trim().max(200).optional(),
  includeInactive: z.boolean().default(false),
  /** R55: a brand name or id. */
  brand: z.union([z.string().trim().max(200), z.number().int().positive()]).optional(),
  /** R55: the old group filter, kept one release as an alias of brand. Resolves by the brand match rule. */
  group: z.string().trim().max(60).optional(),
});

/** R55: brand names by id, and the default brand, for the clients tools' answers. */
async function brandNames(db: D1Database, businessId: number): Promise<{ byId: Map<number, string>; defaultId: number | null }> {
  const rows = await all<{ id: number; name_en: string | null; name_he: string | null; is_default: number }>(
    db,
    'SELECT id, name_en, name_he, is_default FROM brands WHERE business_id = ?',
    businessId,
  );
  return {
    byId: new Map(rows.map((b) => [b.id, b.name_en || b.name_he || ''])),
    defaultId: rows.find((b) => b.is_default === 1)?.id ?? null,
  };
}

// ---------------------------------------------------------------------------
// client_balance
// ---------------------------------------------------------------------------

const clientBalanceInput = z.object({ clientId: z.number().int().positive() });

// ---------------------------------------------------------------------------
// create_draft
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// finalize_document
// ---------------------------------------------------------------------------

const finalizeDocumentInput = z.object({
  documentId: z.number().int().positive(),
  confirm: confirmTrue,
  backdateReason: z.string().trim().max(500).nullish(),
});

// ---------------------------------------------------------------------------
// record_payment
// ---------------------------------------------------------------------------

const recordPaymentToolInput = z.object({
  documentId: z.number().int().positive(),
  confirm: confirmTrue,
  date: dateString.optional(),
  payments: z.array(paymentInput).min(1).max(50),
  notes: z.string().max(5000).nullish(),
  finalize: z.boolean().default(true),
  backdateReason: z.string().trim().max(500).nullish(),
});

// ---------------------------------------------------------------------------
// income_report
// ---------------------------------------------------------------------------

const incomeReportInput = z.object({ from: dateString, to: dateString });

/** R72: the Income report's own rows, so a receipt that pays a tax invoice counts once. Imported documents stay out, as before. */
async function incomeReport(db: D1Database, from: string, to: string, businessId: number) {
  const byCurrency = new Map<string, { currency: string; count: number; total_minor: number; total_ils_minor: number; before_vat_minor: number; before_vat_ils_minor: number }>();
  for (const r of await incomeDetail(db, from, to, businessId)) {
    if (r.externalSource || (r.paidInvoices && r.incomeMinor === 0)) continue;
    const c = byCurrency.get(r.currency) ?? { currency: r.currency, count: 0, total_minor: 0, total_ils_minor: 0, before_vat_minor: 0, before_vat_ils_minor: 0 };
    c.count += 1;
    c.total_minor += r.incomeMinor;
    c.total_ils_minor += r.incomeIlsMinor ?? 0;
    c.before_vat_minor += r.beforeVatMinor;
    c.before_vat_ils_minor += r.beforeVatIlsMinor ?? 0;
    byCurrency.set(r.currency, c);
  }
  const rows = [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  return { from, to, byCurrency: rows };
}

// ---------------------------------------------------------------------------
// add_expense, list_expenses
// ---------------------------------------------------------------------------

/** The decoded file may be at most 10 MB, the same order as an email attachment. */
export const MCP_EXPENSE_FILE_MAX_BYTES = 10 * 1024 * 1024;

const FILE_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
};

const addExpenseInput = ExtractedExpenseSchema.extend({
  note: z.string().trim().max(500).nullish(),
  fileBase64: z.string().max(Math.ceil((MCP_EXPENSE_FILE_MAX_BYTES * 4) / 3) + 8).nullish(),
  filename: z.string().trim().min(1).max(200).nullish(),
  // R70: left out, the category decides.
  incomeTaxPercent: RATE_FIELDS.incomeTaxPercent,
  vatPercent: RATE_FIELDS.vatPercent,
  giftRecipient: RATE_FIELDS.giftRecipient,
  giftAbroad: RATE_FIELDS.giftAbroad,
  tripNights: RATE_FIELDS.tripNights,
  tripDays: RATE_FIELDS.tripDays,
});

// R40: pulled bank data, read only.
const bankActivityInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').optional(),
  onlyUnmatched: z.boolean().optional(),
});

const bankSummaryInput = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').optional() });

function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

const listExpensesInput = z.object({
  status: z.enum(EXPENSE_STATUSES).optional(),
  from: dateString.optional(),
  to: dateString.optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

/** R70: what counts, in ILS minor units. Null when the expense has no ILS amount. */
function recognitionOf(e: Pick<ExpenseRow, 'rates_source' | 'income_tax_bp' | 'vat_bp' | 'recognized_it_minor' | 'vat_deductible_minor' | 'vat_nondeductible_minor'>) {
  const percent = (bp: number | null) => (bp === null ? null : bp / 100);
  return {
    ratesSource: e.rates_source ?? 'legacy',
    incomeTaxPercent: percent(e.income_tax_bp),
    vatPercent: percent(e.vat_bp),
    recognizedIlsMinor: e.recognized_it_minor,
    vatDeductibleIlsMinor: e.vat_deductible_minor,
    vatNondeductibleIlsMinor: e.vat_nondeductible_minor,
  };
}

function decodeBase64(text: string): ArrayBuffer {
  const clean = text.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  let binary: string;
  try {
    binary = atob(clean);
  } catch {
    throw new ValidationError('fileBase64 is not valid base64.');
  }
  if (binary.length === 0) throw new ValidationError('fileBase64 is empty.');
  if (binary.length > MCP_EXPENSE_FILE_MAX_BYTES) throw new ValidationError('The file is larger than 10 MB.');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function fileTypeOf(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const type = FILE_TYPES[ext];
  if (!type) throw new ValidationError('Send a PDF or an image (png, jpg, webp, gif, heic). Name the file with its extension.');
  return type;
}

// R60: list_contracts. The same read as GET /v1/contracts.
const listContractsInput = z.object({
  updatedSince: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Use an ISO date and time, for example 2026-12-01T00:00:00Z.')
    .transform((v) => new Date(v).toISOString())
    .optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

// ---------------------------------------------------------------------------
// Tool registry
// ---------------------------------------------------------------------------

export const MCP_TOOLS: McpTool[] = [
  {
    name: 'list_clients',
    description: 'List clients, with their open balance per currency. Optional text search over name, company id and email.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search text.' },
        includeInactive: { type: 'boolean', description: 'Include not-active clients. Default false.' },
        brand: { type: 'string', description: 'Only clients of this brand, by name or id. "Open Ledger" finds "Open Ledger IL".' },
        group: { type: 'string', description: 'Old name of brand, kept for one release. Resolves to a brand the same way.' },
      },
    },
    async handler(env, args) {
      const input = listClientsInput.parse(args ?? {});
      const today = (env.today ?? (() => todayIsrael()))();
      const ref = input.brand ?? input.group;
      const brands = ref === undefined || ref === '' ? [] : [await brandByIdOrName(env.db, env.businessId, ref)];
      const rows = await listClients(env.db, { q: input.query, active: input.includeInactive ? 'all' : '1', brands }, today, env.businessId);
      const names = await brandNames(env.db, env.businessId);
      return rows.map((r) => ({
        id: r.id,
        nameEn: r.name_en,
        nameHe: r.name_he,
        brandId: r.brand_id ?? names.defaultId,
        brand: names.byId.get(r.brand_id ?? names.defaultId ?? 0) ?? null,
        currency: r.currency,
        balances: r.balances,
        overdue: r.overdue,
      }));
    },
  },
  {
    name: 'client_balance',
    description: 'Open balance of one client, per currency, from unpaid or partially paid payment requests and transaction invoices.',
    inputSchema: {
      type: 'object',
      properties: { clientId: { type: 'number', description: 'Client id.' } },
      required: ['clientId'],
    },
    async handler(env, args) {
      const input = clientBalanceInput.parse(args);
      const client = await getClient(env.db, input.clientId, env.businessId);
      const balances = (await clientBalances(env.db, env.businessId)).get(input.clientId) ?? {};
      return { clientId: client.id, nameEn: client.name_en, nameHe: client.name_he, currency: client.currency, balances };
    },
  },
  {
    name: 'create_draft',
    description:
      'Create a draft document (quote, payment request, transaction invoice or receipt). Drafts carry no number and change freely; call finalize_document to issue it.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'Document type code, for example QT, PR, 300 or 400.' },
        clientId: { type: 'number', description: 'Client id.' },
        date: { type: 'string', description: 'YYYY-MM-DD. Defaults to today.' },
        currency: { type: 'string', description: 'ILS, USD, EUR or GBP. Defaults to the client currency.' },
        notes: { type: 'string' },
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              description: { type: 'string' },
              quantityMilli: { type: 'number', description: 'Quantity x1000, so 1000 = 1.' },
              unitPriceMinor: { type: 'number', description: 'Price in minor units (agorot/cents).' },
              discountMinor: { type: 'number' },
            },
            required: ['description', 'unitPriceMinor'],
          },
        },
      },
      required: ['type'],
    },
    async handler(env, args) {
      const input = draftInput.parse(args);
      const ctx = ctxOf(env);
      const id = await createDraft(ctx, input);
      const doc = await getDoc(env.db, id, env.businessId);
      return { documentId: id, type: doc.type, status: doc.status, currency: doc.currency, totalMinor: doc.total_minor };
    },
  },
  {
    name: 'finalize_document',
    description: 'Assign the next number to a draft and freeze it into the hash chain. This cannot be undone; use Cancel or Credit afterwards. Requires confirm: true.',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'number' },
        confirm: { type: 'boolean', description: 'Must be true.' },
        backdateReason: { type: 'string' },
      },
      required: ['documentId', 'confirm'],
    },
    async handler(env, args) {
      const input = finalizeDocumentInput.parse(args);
      const ctx = ctxOf(env);
      const outcome = await finalize(ctx, input.documentId, { backdateReason: input.backdateReason });
      const doc = await getDoc(env.db, input.documentId, env.businessId);
      return { documentId: input.documentId, number: outcome.number, displayNumber: displayNumber(doc.type, outcome.number), alreadyFinal: outcome.alreadyFinal };
    },
  },
  {
    name: 'record_payment',
    description:
      'Record a payment against a payment request or transaction invoice, and by default finalize the resulting receipt in the same step. Requires confirm: true.',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: { type: 'number', description: 'The payment request or transaction invoice being paid.' },
        confirm: { type: 'boolean', description: 'Must be true.' },
        date: { type: 'string' },
        payments: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              method: { type: 'string', enum: ['bank_transfer', 'card', 'cheque', 'cash', 'other'] },
              paidOn: { type: 'string' },
              amountMinor: { type: 'number' },
              reference: { type: 'string' },
            },
            required: ['method', 'paidOn', 'amountMinor'],
          },
        },
        finalize: { type: 'boolean', description: 'Finalize the receipt immediately. Default true.' },
      },
      required: ['documentId', 'confirm', 'payments'],
    },
    async handler(env, args) {
      const input = recordPaymentToolInput.parse(args);
      const ctx = ctxOf(env);
      const result = await recordPayment(ctx, input.documentId, {
        date: input.date,
        payments: input.payments,
        notes: input.notes,
        finalize: input.finalize,
        backdateReason: input.backdateReason,
      });
      return {
        receiptId: result.receiptId,
        finalized: result.finalized ? { number: result.finalized.number, alreadyFinal: result.finalized.alreadyFinal } : null,
      };
    },
  },
  {
    name: 'income_report',
    description: 'Final income (receipts and tax invoices, credits subtracted) between two dates, totaled per currency. A receipt that pays a tax invoice is not counted again. total_minor and total_ils_minor include VAT. before_vat_minor and before_vat_ils_minor do not.',
    inputSchema: {
      type: 'object',
      properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } },
      required: ['from', 'to'],
    },
    async handler(env, args) {
      const input = incomeReportInput.parse(args);
      if (input.from > input.to) throw new ValidationError('"from" must be on or before "to".');
      return incomeReport(env.db, input.from, input.to, env.businessId);
    },
  },
  {
    name: 'add_expense',
    description:
      'Record a supplier invoice or receipt as an expense. You read the document and send its fields; the Ledger does not read it again. ' +
      'The expense waits on the Expenses screen for the owner to check and file, so nothing is final. ' +
      'Attach the original with fileBase64 and filename when you can; otherwise the owner attaches it later. ' +
      'Amounts are decimal strings in major units, for example "117.00", and amount is the total including VAT.',
    inputSchema: {
      type: 'object',
      properties: {
        supplierName: { type: 'string', description: 'Supplier name as printed on the document.' },
        supplierId: { type: 'string', description: 'Supplier tax id (ח.פ. / ע.מ.), if shown.' },
        documentNumber: { type: 'string', description: 'Invoice or receipt number.' },
        date: { type: 'string', description: 'Document date, YYYY-MM-DD.' },
        currency: { type: 'string', description: 'ILS, USD, EUR or GBP.' },
        amount: { type: 'string', description: 'Total including VAT, for example "117.00".' },
        vatAmount: { type: 'string', description: 'VAT part of the total, for example "17.00". Leave out when there is no VAT.' },
        documentType: { type: 'string', description: 'For example tax invoice, receipt, tax invoice receipt.' },
        note: { type: 'string', description: 'Short note saved on the expense.' },
        fileBase64: { type: 'string', description: 'The original file, base64. Up to 10 MB.' },
        filename: { type: 'string', description: 'File name with extension (pdf, png, jpg, webp, gif, heic). Required with fileBase64.' },
        incomeTaxPercent: { type: 'number', description: '0 to 100. The part that counts for income tax. Leave out to use the category.' },
        vatPercent: { type: 'number', description: '0 to 100. The part of the VAT to deduct. Leave out to use the category.' },
        giftRecipient: { type: 'string', description: 'For a client gift: who got it. The yearly cap is per recipient.' },
        giftAbroad: { type: 'boolean', description: 'For a client gift: true when it was given abroad. It has its own yearly cap.' },
        tripNights: { type: 'number', description: 'For lodging abroad: nights.' },
        tripDays: { type: 'number', description: 'For per diem or car rental abroad: days.' },
      },
      required: ['supplierName', 'currency', 'amount'],
    },
    async handler(env, args) {
      const input = addExpenseInput.parse(args);
      const { note, fileBase64, filename, incomeTaxPercent, vatPercent, giftRecipient, giftAbroad, tripNights, tripDays, ...fields } = input;
      let file: { bytes: ArrayBuffer; filename: string; contentType: string } | null = null;
      if (fileBase64) {
        if (!filename) throw new ValidationError('Send filename with fileBase64.');
        if (!env.bindings) throw new ValidationError('This server cannot store files.');
        file = { bytes: decodeBase64(fileBase64), filename, contentType: fileTypeOf(filename) };
      }
      if (!env.bindings) throw new ValidationError('This server cannot record expenses.');
      const result = await recordGivenExpense(
        { ...env.bindings, DB: env.db },
        boiRateSource(env.db),
        { fields, file, note: note ?? (file ? null : 'Added by Claude, no file attached yet.'), source: 'mcp', rates: { incomeTaxPercent, vatPercent, giftRecipient, giftAbroad, tripNights, tripDays } },
        { ...env.actor, businessId: env.businessId },
      );
      if (result.kind === 'duplicate') return { duplicate: true, expenseId: result.expenseId, message: 'This file is already recorded.' };
      const e = result.expense;
      return {
        expenseId: e.id,
        status: e.status,
        statusReason: e.status_reason,
        duplicateOfId: e.duplicate_of_id,
        currency: e.currency,
        amountMinor: e.amount_minor,
        vatAmountMinor: e.vat_amount_minor,
        amountIlsMinor: e.amount_ils_minor,
        fileAttached: e.file_id !== null,
        ...recognitionOf(e),
      };
    },
  },
  {
    name: 'list_contracts',
    description:
      'List contracts and work orders with their status, client, signer, brand and work order fee. With updatedSince, only those whose status changed after that time, oldest change first. Read only.',
    inputSchema: {
      type: 'object',
      properties: {
        updatedSince: { type: 'string', description: 'ISO date and time, for example 2026-12-01T00:00:00Z.' },
        limit: { type: 'number', description: '1 to 200. Default 50.' },
      },
    },
    async handler(env, args) {
      const input = listContractsInput.parse(args ?? {});
      return contractsList(env.db, env.businessId, { updatedSince: input.updatedSince, limit: input.limit });
    },
  },
  {
    name: 'list_expenses',
    description: 'List expenses, newest document date first. Filter by status (new, filed, not_expense, duplicate, returned) and date range.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: [...EXPENSE_STATUSES] },
        from: { type: 'string', description: 'YYYY-MM-DD' },
        to: { type: 'string', description: 'YYYY-MM-DD' },
        limit: { type: 'number', description: '1 to 200. Default 50.' },
      },
    },
    async handler(env, args) {
      const input = listExpensesInput.parse(args ?? {});
      if (input.from && input.to && input.from > input.to) throw new ValidationError('"from" must be on or before "to".');
      const rows = await listExpenses(env.db, { status: input.status, from: input.from, to: input.to, limit: input.limit }, env.businessId);
      return rows.map((r) => ({
        id: r.id,
        status: r.status,
        supplier: r.supplier_name ?? null,
        documentNumber: r.document_number,
        date: r.document_date,
        currency: r.currency,
        amountMinor: r.amount_minor,
        vatAmountMinor: r.vat_amount_minor,
        amountIlsMinor: r.amount_ils_minor,
        category: r.category_name ?? null,
        ...recognitionOf(r),
        fileAttached: r.file_id !== null,
        // R39: read, failed, manual, or null on older expenses.
        readStatus: r.read_status ?? null,
      }));
    },
  },
  {
    name: 'list_salary_slips',
    description: "The owner's own salary slips, newest month first, read only. Not business income: no report includes them. Amounts are ILS minor units.",
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'number', description: 'Tax year, for example 2026.' },
        status: { type: 'string', enum: [...SLIP_STATUSES] },
        limit: { type: 'number', description: '1 to 200. Default 50.' },
      },
    },
    async handler(env, args) {
      const input = z
        .object({ year: z.number().int().min(2000).max(2100).optional(), status: z.enum(SLIP_STATUSES).optional(), limit: z.number().int().min(1).max(200).default(50) })
        .parse(args ?? {});
      return (await listSlips(env.db, env.businessId, input)).map(slipView);
    },
  },
  {
    name: 'bank_activity',
    description:
      'Bank and card transactions pulled from Financy, read only, newest first, with their match status: matched to an expense, ' +
      'unmatched, ignored as not a business expense, or added as an expense. Money out is negative. Amounts are in minor units.',
    inputSchema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM. Leave out for every month pulled.' },
        onlyUnmatched: { type: 'boolean', description: 'Only rows with no expense or document yet.' },
      },
    },
    async handler(env, args) {
      const input = bankActivityInput.parse(args ?? {});
      await assertConnected(env.db, env.businessId);
      const rows = await listBankTransactions(env.db, env.businessId, { month: input.month, status: input.onlyUnmatched ? 'unmatched' : undefined });
      return rows.map((r) => ({
        id: r.id,
        date: r.date,
        kind: r.kind,
        account: r.accountName,
        amountMinor: r.amountMinor,
        currency: r.currency,
        description: r.description,
        merchant: r.merchant,
        category: r.category,
        matchStatus: r.matchStatus,
        // R42: normal, own_transfer or card_payment. Only normal money counts as income or an expense.
        flow: r.flow,
        status: r.status,
        expenseId: r.expenseId,
        suggestedDocument: r.suggestion?.displayNumber ?? null,
      }));
    },
  },
  {
    name: 'bank_summary',
    description:
      'The Financy Dashboard numbers for one month, read only, in shekel minor units: liquidity (checking cash minus current card charges), ' +
      'income, expenses and net against the month before, expenses by category, what waits to be matched, and what was not counted ' +
      '(transfers between own accounts and card bills paid from checking).',
    inputSchema: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM. Defaults to this month.' } } },
    async handler(env, args) {
      const input = bankSummaryInput.parse(args ?? {});
      await assertConnected(env.db, env.businessId);
      const today = (env.today ?? (() => todayIsrael()))();
      const day = input.month && input.month < today.slice(0, 7) ? lastDayOf(input.month) : today;
      const d = await financyDashboard(env.db, boiRateSource(env.db), env.businessId, day, 3);
      if (!d) throw new ValidationError('Pick the business accounts in Settings > Expenses > Financy connection first.');
      return {
        month: d.month.month,
        liquidity: d.liquidity,
        current: d.month.current,
        previous: d.month.previous,
        changePct: d.month.changePct,
        expensesByCategory: d.categories.expenses.rows.map((r) => ({ category: r.label, amount: r.amount, shareBp: r.shareBp })),
        toMatch: d.toMatch,
        notCounted: d.excluded,
        unconverted: d.unconverted,
      };
    },
  },
  {
    name: 'bank_balances',
    description: 'Current balances of the bank and card accounts pulled from Financy, read only. Card balances are the charge so far. Amounts are in minor units.',
    inputSchema: { type: 'object', properties: {} },
    async handler(env) {
      await assertConnected(env.db, env.businessId);
      return (await listBankAccounts(env.db, env.businessId)).map((a) => ({
        type: a.type,
        name: a.name,
        last4: a.last4,
        currency: a.currency,
        balanceMinor: a.balanceMinor,
        balanceType: a.balanceType,
        availableMinor: a.availableMinor,
        creditLimitMinor: a.creditLimitMinor,
        cardDueDate: a.cardDueDate,
        balances: a.balances,
        blocked: a.blocked,
        updatedAt: a.updatedAt,
      }));
    },
  },
  {
    name: 'vat_report',
    description:
      'The periodic VAT report of one period, read only: the figures to type into the Tax Authority form in whole shekels, the due date, the warnings, and whether it was marked as filed. ' +
      'reportType 1 is to pay, 2 refund, 3 zero. An error for a business that charges no VAT.',
    inputSchema: {
      type: 'object',
      properties: { period: { type: 'string', description: 'YYYYMM. A two-month period goes by its even month. Default: the last period that ended.' } },
    },
    async handler(env, args) {
      const input = z.object({ period: z.string().regex(/^\d{6}$/, 'Use YYYYMM.').optional() }).parse(args ?? {});
      if (!env.bindings) throw new ValidationError('The VAT report is not available here.');
      const today = (env.today ?? (() => todayIsrael()))();
      return publicVatReport(await vatReport(env.bindings, env.businessId, input.period ?? null, today));
    },
  },
  {
    name: 'ceiling_status',
    description: 'Legal mode and, in עוסק פטור mode, the annual turnover ceiling meter: this year\'s turnover plus open requests against the ceiling.',
    inputSchema: { type: 'object', properties: {} },
    async handler(env) {
      const today = (env.today ?? (() => todayIsrael()))();
      const [legalMode, dashboard] = await Promise.all([legalModeOn(env.db, today, env.businessId), buildDashboard(env.db, today, env.businessId)]);
      return { legalMode: legalMode.mode, effectiveFrom: legalMode.effective_from, ceiling: dashboard.ceiling };
    },
  },
];

export function findTool(name: string): McpTool | undefined {
  return MCP_TOOLS.find((t) => t.name === name);
}
