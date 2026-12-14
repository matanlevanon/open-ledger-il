import { Hono } from 'hono';
import { fileResponse } from '../../core/file-response';
import { type ManualFile, ManualExpenseSchema, attachExpenseFile, createManualExpense, deleteSeries, getSeries } from './manual';
import { businessIdOf } from '../../core/business';
import { readerStatus } from '../ai';
import { z } from 'zod';
import { actorFrom } from '../../core/audit';
import { hasFeature, requireFeature, requireLedgerAdmin, requireRole } from '../../core/auth';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { AppEnv } from '../../env';
import { todayIsrael } from '../../core/db';
import * as driveImport from './drive-import';
import { addBusinessCategory, businessCategories, changeBusinessCategory, changeCategoryRates, deleteBusinessCategory } from './categories';
import { VAT_RULES, VEHICLE_KINDS } from './recognition';
import { applyPast, capYears, capsForYear, getTaxProfile, previewPast, saveCap, saveTaxProfile } from './recognition-service';
import { getEntityType } from '../legal-mode/business-type';
import { expenseUploadType, readFile } from './files';
import * as service from './service';
import { registerInboxSettingsRoutes } from './inbox-routes';
import type { Deps } from './service';
import {
  CategoryInputSchema,
  CategoryUpdateSchema,
  EXPENSE_STATUSES,
  type ExpenseStatus,
  ExpenseAccountantUpdateSchema,
  ExpenseUpdateSchema,
  StatusUpdateSchema,
  SupplierInputSchema,
} from './types';

function idParam(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Expected a positive integer id.');
  return id;
}

function isStatus(value: string | undefined): value is ExpenseStatus {
  return value !== undefined && (EXPENSE_STATUSES as readonly string[]).includes(value);
}

const listQuerySchema = z.object({
  categoryId: z.coerce.number().int().positive().optional(),
  supplierId: z.coerce.number().int().positive().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

// R48 task 6: a business's change to one category, and a category of its own.
const BusinessCategoryChange = z.object({
  nameEn: z.string().trim().max(100).nullish(),
  nameHe: z.string().trim().max(100).nullish(),
  hidden: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10000).nullish(),
});
const BusinessCategoryAdd = z.object({ nameEn: z.string().trim().min(1).max(100), nameHe: z.string().trim().max(100).nullish() });
// R70: the rates of a category for one business. Null resets to the legal default.
const PercentInput = z.number().min(0).max(100);
const CategoryRatesInput = z.object({
  rates: z
    .object({
      incomeTaxPercent: PercentInput.optional(),
      vatRule: z.enum(VAT_RULES).optional(),
      vatPercent: PercentInput.optional(),
      fixedAsset: z.boolean().optional(),
      depreciationPercent: PercentInput.optional(),
    })
    .nullable(),
});
const TaxProfileInput = z.object({
  vehicleKind: z.enum(VEHICLE_KINDS),
  carMainUseBusiness: z.boolean(),
  phoneMainUseBusiness: z.boolean(),
  homeOfficeBp: z.number().int().min(0).max(10000),
  homeIsMainPlace: z.boolean(),
});
const CapInput = z.object({
  amountMinor: z.number().int().min(0).max(1_000_000_000).optional(),
  verified: z.boolean().optional(),
  sourceUrl: z.string().trim().url().startsWith('https://').max(1000).nullable().optional(),
});
const capYear = (value: string | undefined): number => {
  const year = Number(value ?? todayIsrael().slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ValidationError('Pick a year.');
  return year;
};
// R70: the fields of a preview, from the query string. An empty value clears the field.
const RecognitionQuery = z
  .object({
    supplierId: z.string(),
    categoryId: z.string(),
    documentDate: z.string(),
    currency: z.string(),
    amount: z.string(),
    vatAmount: z.string(),
    incomeTaxPercent: z.string(),
    vatPercent: z.string(),
    giftRecipient: z.string(),
    giftAbroad: z.enum(['true', 'false']),
    tripNights: z.string(),
    tripDays: z.string(),
  })
  .partial();
const NUMBER_FIELDS = ['supplierId', 'categoryId', 'incomeTaxPercent', 'vatPercent', 'tripNights', 'tripDays'];

const driveRootFolderInput = z.object({ folderId: z.string().trim().min(1) });
const importMonthInput = z.object({ yearMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').optional() });
const dailySyncInput = z.object({ enabled: z.boolean() });
const indexTitleInput = z.object({ pattern: z.string().trim().min(1).max(200) });
const driveCheckInput = z.object({ folderId: z.string().trim().min(1).max(200).optional() });

/** Builds the /expenses router. `resolveDeps` reads env at request time (Drive, extractor and FX need secrets/bindings). */
export function createExpensesRoutes(resolveDeps: (env: AppEnv['Bindings']) => Deps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use('*', requireFeature('expenses'));

  app.get('/', async (c) => {
    const q = c.req.query();
    const status = isStatus(q.status) ? q.status : undefined;
    const parsed = listQuerySchema.parse(q);
    const rows = await service.listExpenses(c.env.DB, { status, ...parsed }, businessIdOf(c));
    return c.json({ expenses: rows });
  });

  app.get('/next', async (c) => {
    const exclude = c.req.query('excludeId');
    const row = await service.nextForReview(c.env.DB, businessIdOf(c), exclude ? idParam(exclude) : undefined);
    return c.json({ expense: row });
  });

  app.get('/suppliers', async (c) => c.json({ suppliers: await service.listSuppliers(c.env.DB, businessIdOf(c)) }));

  app.post('/suppliers', requireRole('owner', 'assistant'), async (c) => {
    const input = SupplierInputSchema.parse(await c.req.json());
    const supplier = await service.createSupplier(c.env.DB, input, actorFrom(c));
    return c.json({ supplier }, 201);
  });

  app.delete('/suppliers/:id', requireRole('owner'), async (c) => {
    await service.deleteSupplier(c.env.DB, idParam(c.req.param('id')), actorFrom(c));
    return c.json({ deleted: true });
  });

  app.patch('/suppliers/:id', requireRole('owner', 'assistant'), async (c) => {
    const input = SupplierInputSchema.partial().parse(await c.req.json());
    const supplier = await service.updateSupplier(c.env.DB, idParam(c.req.param('id')), input, actorFrom(c));
    return c.json({ supplier });
  });

  // R48 task 6: the categories of the current business: defaults minus hidden, plus its own.
  app.get('/categories', async (c) => c.json({ categories: await businessCategories(c.env.DB, businessIdOf(c), c.req.query('all') === '1') }));

  // R48: the shared defaults as they are, for the Ledger admin's screen.
  app.get('/categories/defaults', requireLedgerAdmin(), async (c) => c.json({ categories: await service.listCategories(c.env.DB, true) }));

  // R48 task 6: Settings > Expenses > Categories of this business. Rename, hide, reorder, add.
  app.put('/business-categories/:key', requireRole('owner'), async (c) => {
    const input = BusinessCategoryChange.parse(await c.req.json().catch(() => ({})));
    return c.json({ categories: await changeBusinessCategory(c.env.DB, actorFrom(c), c.req.param('key'), input) });
  });

  // R70: the rates of one category for this business, and Reset to the legal default.
  app.put('/business-categories/:key/rates', requireRole('owner'), async (c) => {
    const { rates } = CategoryRatesInput.parse(await c.req.json().catch(() => ({})));
    return c.json({ categories: await changeCategoryRates(c.env.DB, actorFrom(c), c.req.param('key'), rates) });
  });

  // R70: the facts that change the rates, per business.
  app.get('/tax-profile', async (c) => c.json({ profile: await getTaxProfile(c.env.DB, businessIdOf(c)), entityType: await getEntityType(c.env.DB, businessIdOf(c)) }));

  app.put('/tax-profile', requireRole('owner'), async (c) => {
    const input = TaxProfileInput.parse(await c.req.json().catch(() => ({})));
    return c.json({ profile: await saveTaxProfile(c.env.DB, actorFrom(c), input) });
  });

  // R70: annual caps. The law's amounts are the same for every business, so a Ledger admin edits them.
  app.get('/tax-caps', async (c) => {
    const year = capYear(c.req.query('year'));
    const caps = await capsForYear(c.env.DB, year);
    return c.json({ year, caps, years: await capYears(c.env.DB) });
  });

  app.put('/tax-caps/:year/:key', requireLedgerAdmin(), async (c) => {
    const year = capYear(c.req.param('year'));
    const caps = await saveCap(c.env.DB, actorFrom(c), year, c.req.param('key'), CapInput.parse(await c.req.json().catch(() => ({}))));
    return c.json({ year, caps, years: await capYears(c.env.DB) });
  });

  // R70 task 6: Apply to past expenses. The preview first, then the change.
  app.get('/apply-rates', requireRole('owner'), async (c) => c.json({ preview: await previewPast(c.env.DB, resolveDeps(c.env).fx, businessIdOf(c)) }));

  app.post('/apply-rates', requireRole('owner'), async (c) => {
    z.object({ confirm: z.literal(true) }).parse(await c.req.json().catch(() => ({})));
    return c.json({ applied: await applyPast(c.env.DB, resolveDeps(c.env).fx, actorFrom(c)) });
  });

  app.delete('/business-categories/:key', requireRole('owner'), async (c) => {
    return c.json({ categories: await deleteBusinessCategory(c.env.DB, actorFrom(c), c.req.param('key')) });
  });

  app.post('/business-categories', requireRole('owner'), async (c) => {
    const input = BusinessCategoryAdd.parse(await c.req.json().catch(() => ({})));
    return c.json({ categories: await addBusinessCategory(c.env.DB, actorFrom(c), input) }, 201);
  });

  // R48: expense_categories is shared by every business. Admins edit the defaults.
  app.post('/categories', requireLedgerAdmin(), async (c) => {
    const input = CategoryInputSchema.parse(await c.req.json());
    const category = await service.createCategory(c.env.DB, input, actorFrom(c));
    return c.json({ category }, 201);
  });

  app.delete('/categories/:id', requireLedgerAdmin(), async (c) => {
    await service.deleteCategory(c.env.DB, idParam(c.req.param('id')), actorFrom(c));
    return c.json({ deleted: true });
  });

  app.patch('/categories/:id', requireLedgerAdmin(), async (c) => {
    const input = CategoryUpdateSchema.parse(await c.req.json());
    const category = await service.updateCategory(c.env.DB, idParam(c.req.param('id')), input, actorFrom(c));
    return c.json({ category });
  });

  // docs/accountant-access.md: the accountant's Expenses rights are "view files, set status,
  // set category" only. Creating a new expense record/file is an owner action, same as the
  // Drive ingest route below.
  app.post('/upload', requireRole('owner', 'assistant'), async (c) => {
    const form = await c.req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new ValidationError('Attach a file under the "file" field.');
    const contentType = expenseUploadType(file.name);
    const deps = resolveDeps(c.env);
    const result = await service.ingestFile(
      c.env,
      deps,
      { bytes: await file.arrayBuffer(), filename: file.name, contentType, source: 'upload' },
      actorFrom(c),
    );
    // `read: false`: the file is saved as an expense, the reader failed and the reason is in its note.
    return c.json({ expense: result!.expense, read: result!.read }, 201);
  });

  app.get('/settings/drive-root-folder', requireRole('owner'), async (c) =>
    c.json({ folderId: await service.getDriveRootFolder(c.env.DB, businessIdOf(c)) }),
  );

  app.put('/settings/drive-root-folder', requireRole('owner'), async (c) => {
    const { folderId } = driveRootFolderInput.parse(await c.req.json());
    await service.setDriveRootFolder(c.env.DB, folderId, actorFrom(c));
    return c.json({ folderId });
  });

  // R20: the Settings > Expenses tab reads this in one call.
  app.get('/settings/drive', requireRole('owner'), async (c) =>
    c.json({
      folderId: await driveImport.effectiveDriveRoot(c.env.DB, businessIdOf(c)),
      folderIdSaved: (await service.getDriveRootFolder(c.env.DB, businessIdOf(c))) !== null,
      indexTitlePattern: await driveImport.getIndexTitlePattern(c.env.DB, businessIdOf(c)),
      dailySync: await driveImport.getDailySync(c.env.DB, businessIdOf(c)),
      runs: await driveImport.listImportRuns(c.env.DB, businessIdOf(c)),
      // R24: who reads documents and whether its key is set. Never the key.
      reader: readerStatus(c.env),
    }),
  );

  // The Check folder button: is the id right, is it shared with the service account, what is inside.
  app.post('/settings/drive/check', requireRole('owner'), async (c) => {
    const body = driveCheckInput.parse(await c.req.json().catch(() => ({})));
    const folderId = body.folderId ?? (await driveImport.effectiveDriveRoot(c.env.DB, businessIdOf(c)));
    return c.json({ check: await driveImport.checkDriveFolder(resolveDeps(c.env).drive, folderId) });
  });

  app.put('/settings/drive-daily-sync', requireRole('owner'), async (c) => {
    const { enabled } = dailySyncInput.parse(await c.req.json());
    await driveImport.setDailySync(c.env.DB, enabled, actorFrom(c));
    return c.json({ dailySync: enabled });
  });

  app.put('/settings/drive-index-title', requireRole('owner'), async (c) => {
    const { pattern } = indexTitleInput.parse(await c.req.json());
    await driveImport.setIndexTitlePattern(c.env.DB, pattern, actorFrom(c));
    return c.json({ indexTitlePattern: pattern });
  });

  app.get('/import/runs', requireRole('owner'), async (c) => c.json({ runs: await driveImport.listImportRuns(c.env.DB, businessIdOf(c)) }));

  // Import month button. Works whether the daily sync is on or off. Defaults to this month.
  app.post('/import/month', requireRole('owner'), async (c) => {
    const body = importMonthInput.parse(await c.req.json().catch(() => ({})));
    const yearMonth = body.yearMonth ?? todayIsrael().slice(0, 7);
    const summary = await driveImport.importMonth(c.env, resolveDeps(c.env), yearMonth, 'manual', actorFrom(c));
    return c.json({ summary });
  });

  // R35: Settings > Expenses > Email inbox. Owner only, never in the demo.
  registerInboxSettingsRoutes(app, resolveDeps);

  app.get('/files/:id/download', async (c) => {
    const fileId = idParam(c.req.param('id'));
    const file = await service.getExpenseFile(c.env.DB, fileId, businessIdOf(c));
    const object = await readFile(c.env, file.r2_key);
    if (!object) throw new NotFoundError('File', fileId);
    // R35: an email body is stored as HTML. R80: the file helper serves it sandboxed, so it runs no
    // script and loads nothing remote, and names the file as filename*=UTF-8''...
    return fileResponse(object.body, { contentType: file.content_type, filename: file.filename, download: c.req.query('download') === '1' });
  });

  // R75: an expense typed by hand, alone or repeating monthly. JSON, or multipart with `data` (JSON) and an optional `file`.
  app.post('/manual', requireRole('owner', 'assistant'), async (c) => {
    let data: unknown;
    let file: ManualFile | null = null;
    if ((c.req.header('content-type') ?? '').includes('multipart/form-data')) {
      const form = await c.req.formData();
      data = JSON.parse(String(form.get('data') ?? '{}'));
      const f = form.get('file');
      if (f instanceof File) file = { bytes: await f.arrayBuffer(), filename: f.name, contentType: expenseUploadType(f.name) };
    } else data = await c.req.json();
    const result = await createManualExpense(c.env, resolveDeps(c.env).fx, ManualExpenseSchema.parse(data), file, actorFrom(c));
    return c.json(result, 201);
  });

  app.get('/series/:id', async (c) => c.json({ series: await getSeries(c.env.DB, idParam(c.req.param('id')), businessIdOf(c)) }));

  app.delete('/series/:id', requireRole('owner', 'assistant'), async (c) =>
    c.json(await deleteSeries(c.env.DB, resolveDeps(c.env).fx, idParam(c.req.param('id')), actorFrom(c))),
  );

  // R75: the file of an expense saved without one.
  app.post('/:id/file', requireRole('owner', 'assistant'), async (c) => {
    // Another business's expense is refused before the upload is read.
    await service.getExpense(c.env.DB, idParam(c.req.param('id')), businessIdOf(c));
    const form = await c.req.formData();
    const f = form.get('file');
    if (!(f instanceof File)) throw new ValidationError('Attach a file under the "file" field.');
    const expense = await attachExpenseFile(c.env, idParam(c.req.param('id')), { bytes: await f.arrayBuffer(), filename: f.name, contentType: expenseUploadType(f.name) }, actorFrom(c));
    return c.json({ expense });
  });

  app.get('/:id', async (c) => c.json({ expense: await service.getExpense(c.env.DB, idParam(c.req.param('id')), businessIdOf(c)) }));

  // R70: the rates and the result for the fields on the screen. Reads only.
  app.get('/:id/recognition', async (c) => {
    const query = RecognitionQuery.parse(c.req.query());
    const fields = Object.fromEntries(Object.entries(query).map(([k, v]) => [k, v === '' ? null : k === 'giftAbroad' ? v === 'true' : NUMBER_FIELDS.includes(k) ? Number(v) : v]));
    const update = ExpenseUpdateSchema.parse(fields);
    return c.json({ recognition: await service.previewRecognition(c.env.DB, resolveDeps(c.env), idParam(c.req.param('id')), update, businessIdOf(c)) });
  });

  app.patch('/:id', requireRole('owner', 'assistant'), async (c) => {
    const deps = resolveDeps(c.env);
    const input = ExpenseUpdateSchema.parse(await c.req.json());
    const expense = await service.updateExpense(c.env.DB, deps, idParam(c.req.param('id')), input, actorFrom(c));
    return c.json({ expense });
  });

  // R39: read the file of an unread expense again. A failed read answers 200 with the reason.
  app.post('/:id/read', requireRole('owner', 'assistant'), async (c) => {
    const result = await service.rereadExpense(c.env, resolveDeps(c.env), idParam(c.req.param('id')), actorFrom(c));
    return c.json({ expense: result.expense, read: result.read, message: result.message });
  });

  // A mistaken upload, before review. Owner and assistant only, New and Duplicate only.
  app.delete('/:id', requireRole('owner', 'assistant'), async (c) => {
    await service.deleteExpense(c.env.DB, idParam(c.req.param('id')), actorFrom(c), resolveDeps(c.env).fx);
    return c.json({ deleted: true });
  });

  app.patch('/:id/review', async (c) => {
    const input = ExpenseAccountantUpdateSchema.parse(await c.req.json());
    // R80: notes need the notes switch. A category change alone does not.
    if (input.notes !== undefined && !hasFeature(c.get('user'), 'notes')) throw new ForbiddenError();
    const expense = await service.updateExpenseCategoryAndNotes(c.env.DB, idParam(c.req.param('id')), input, actorFrom(c), resolveDeps(c.env));
    return c.json({ expense });
  });

  app.post('/:id/status', async (c) => {
    const input = StatusUpdateSchema.parse(await c.req.json());
    const expense = await service.setStatus(c.env.DB, idParam(c.req.param('id')), input, actorFrom(c), resolveDeps(c.env).fx);
    return c.json({ expense });
  });

  return app;
}
