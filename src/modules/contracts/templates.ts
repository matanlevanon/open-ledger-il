import { type AuditActor, actorBiz, auditStatement, systemActorFor } from '../../core/audit';
import { settingKey } from '../../core/business';
import { all, first, nowIso, stmt, transaction } from '../../core/db';
import { deleteOrRefuse, ref } from '../../core/deletion';
import { NotFoundError, ValidationError } from '../../core/errors';
import { type SectionDef, sectionProblem, sectionsIn, tokensIn } from './markdown';
import { seedFor } from './seed';
import { brandsForCreate } from '../services/service';
import {
  ATTACHMENTS_TOKEN,
  BUSINESS_SOURCES,
  CLIENT_SOURCES,
  type FieldDef,
  fieldDef,
  MODEL_LABELS,
  OWNER_INPUT_TYPES,
  type ServiceInput,
  type ServiceModel,
  type ServiceUpdateInput,
  SIGNER_INPUT_TYPES,
  type TemplateInput,
  type TemplateKind,
  type TemplateRow,
  type TemplateVersionRow,
} from './types';

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

const SEEDED_KEY = 'contracts.seeded';
/** R25b: set once the work order templates carry the terms date role. */
const TERMS_ROLE_KEY = 'contracts.terms_date_role';
/** The work order field that holds the date the Standard Terms were signed, in the seeds. */
export const TERMS_DATE_KEY = 'terms_signed_date';

/** A version that a sent contract uses, as its template or as its included template. */
export const VERSION_USED_SQL = `SELECT 1 FROM contracts WHERE status <> 'draft' AND (
  (template_id = ?1 AND template_version = ?2) OR (included_template_id = ?1 AND included_template_version = ?2)) LIMIT 1`;

/**
 * Seeds a business's templates and services the first time Contract templates opens. The seeded
 * flag is the first statement of the batch, so two requests at once seed once: the second batch
 * fails on the flag's primary key and is ignored.
 */
export async function ensureSeeded(db: D1Database, businessId: number): Promise<void> {
  const key = settingKey(businessId, SEEDED_KEY);
  if (await first(db, 'SELECT 1 FROM settings WHERE key = ?', key)) return ensureTermsDateRole(db, businessId);
  if ((await first<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM businesses WHERE id = ?', businessId))?.n !== 1) return;
  const seed = seedFor(businessId);
  const now = nowIso();
  const statements: D1PreparedStatement[] = [
    stmt(db, 'INSERT INTO settings (key, value) VALUES (?, ?)', key, now),
    // The seeds already carry the terms date role.
    stmt(db, 'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', settingKey(businessId, TERMS_ROLE_KEY), now),
  ];
  seed.services.forEach((s, i) => {
    statements.push(
      stmt(
        db,
        `INSERT INTO contract_services (business_id, name_en, name_he, model, model_label_en, description_en, description_he, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        businessId,
        s.nameEn,
        s.nameHe,
        s.model,
        s.modelLabelEn ?? null,
        s.descriptionEn,
        s.descriptionHe,
        i + 1,
      ),
    );
    s.items.forEach((item, j) => {
      statements.push(
        stmt(
          db,
          `INSERT INTO contract_service_items (service_id, business_id, label_en, label_he, sort_order)
           VALUES ((SELECT id FROM contract_services WHERE business_id = ? AND sort_order = ? ORDER BY id DESC LIMIT 1), ?, ?, ?, ?)`,
          businessId,
          i + 1,
          businessId,
          item.labelEn,
          item.labelHe,
          j + 1,
        ),
      );
    });
  });
  for (const t of seed.templates) {
    statements.push(stmt(db, 'INSERT INTO contract_templates (business_id, name, kind, current_version) VALUES (?, ?, ?, 1)', businessId, t.name, t.kind));
    statements.push(
      stmt(
        db,
        `INSERT INTO contract_template_versions (template_id, business_id, version, name, kind, body_en, body_he, fields_json)
         VALUES ((SELECT MAX(id) FROM contract_templates WHERE business_id = ?), ?, 1, ?, ?, ?, ?, ?)`,
        businessId,
        businessId,
        t.name,
        t.kind,
        t.bodyEn,
        t.bodyHe,
        JSON.stringify(t.fields),
      ),
    );
  }
  try {
    await transaction(db, statements);
  } catch (err) {
    // Another request seeded first.
    if (await first(db, 'SELECT 1 FROM settings WHERE key = ?', key)) return;
    throw err;
  }
}

/**
 * R25b, once per business seeded before this run: marks the terms date field of each work order
 * template with role terms_date. The current version changes in place while no sent contract uses
 * it, else the change writes the next version, the normal versioning rule.
 */
export async function ensureTermsDateRole(db: D1Database, businessId: number): Promise<void> {
  const flag = settingKey(businessId, TERMS_ROLE_KEY);
  if (await first(db, 'SELECT 1 FROM settings WHERE key = ?', flag)) return;
  const now = nowIso();
  const statements: D1PreparedStatement[] = [stmt(db, 'INSERT INTO settings (key, value) VALUES (?, ?)', flag, now)];
  const templates = await all<TemplateRow>(db, "SELECT * FROM contract_templates WHERE business_id = ? AND kind = 'work_order'", businessId);
  for (const t of templates) {
    const v = await first<TemplateVersionRow>(db, 'SELECT * FROM contract_template_versions WHERE template_id = ? AND version = ?', t.id, t.current_version);
    if (!v) continue;
    const fields = JSON.parse(v.fields_json) as FieldDef[];
    if (fields.some((f) => f.role === 'terms_date')) continue;
    const target = fields.find((f) => f.key === TERMS_DATE_KEY && f.kind === 'owner_input');
    if (!target) continue;
    const next = JSON.stringify(fields.map((f) => (f === target ? { ...f, role: 'terms_date' } : f)));
    if (await first(db, VERSION_USED_SQL, t.id, v.version)) {
      statements.push(
        stmt(
          db,
          `INSERT INTO contract_template_versions (template_id, business_id, version, name, kind, body_en, body_he, fields_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          t.id,
          businessId,
          v.version + 1,
          v.name,
          v.kind,
          v.body_en,
          v.body_he,
          next,
        ),
        stmt(db, 'UPDATE contract_templates SET current_version = ?, updated_at = ? WHERE id = ? AND current_version = ?', v.version + 1, now, t.id, v.version),
      );
    } else {
      statements.push(stmt(db, 'UPDATE contract_template_versions SET fields_json = ? WHERE id = ?', next, v.id));
    }
    statements.push(auditStatement(db, systemActorFor(businessId), 'contract_template.terms_date_role', 'contract_template', t.id, { fromVersion: v.version }));
  }
  try {
    await transaction(db, statements);
  } catch (err) {
    // Another request ran it first.
    if (await first(db, 'SELECT 1 FROM settings WHERE key = ?', flag)) return;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Field checks
// ---------------------------------------------------------------------------

/** Checks a field list against its bodies. Every token needs a field, keys are unique. */
export function checkFields(fields: FieldDef[], bodies: string[]): FieldDef[] {
  const parsed = fields.map((x) => fieldDef.parse(x));
  const keys = new Set<string>();
  for (const field of parsed) {
    if (keys.has(field.key)) throw new ValidationError(`The field key ${field.key} is used twice.`);
    keys.add(field.key);
    if (field.kind === 'client' && !(CLIENT_SOURCES as readonly string[]).includes(field.source ?? '')) throw new ValidationError(`Pick what ${field.key} reads from the client.`);
    if (field.kind === 'business' && !(BUSINESS_SOURCES as readonly string[]).includes(field.source ?? '')) throw new ValidationError(`Pick what ${field.key} reads from the business.`);
    if (field.kind === 'owner_input' && !(OWNER_INPUT_TYPES as readonly string[]).includes(field.inputType ?? '')) throw new ValidationError(`Pick an input type for ${field.key}.`);
    if (field.kind === 'signer_input' && !(SIGNER_INPUT_TYPES as readonly string[]).includes(field.inputType ?? '')) throw new ValidationError(`Pick an input type for ${field.key}.`);
    if ((field.kind === 'signature' || field.kind === 'signed_date') && !field.party) throw new ValidationError(`Pick whose ${field.kind === 'signature' ? 'signature' : 'date'} ${field.key} is.`);
    if (field.kind === 'choice' && field.binding !== 'services' && field.options.length === 0) throw new ValidationError(`Add at least one option to ${field.key}.`);
    if (field.role === 'terms_date' && (field.kind !== 'owner_input' || field.inputType !== 'date')) throw new ValidationError(`The terms date ${field.key} is a date the owner fills.`);
  }
  if (parsed.filter((f) => f.role === 'terms_date').length > 1) throw new ValidationError('Mark one field as the terms date.');
  for (const b of bodies) {
    const problem = sectionProblem(b);
    if (problem) throw new ValidationError(problem);
  }
  const used = bodies.flatMap((b) => tokensIn(b));
  const unknown = used.filter((k) => !keys.has(k) && k !== ATTACHMENTS_TOKEN);
  if (unknown.length > 0) throw new ValidationError(`The text uses fields that are not in the list: ${[...new Set(unknown)].join(', ')}.`);
  return parsed;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export interface TemplateView {
  id: number;
  name: string;
  kind: TemplateKind;
  version: number;
  active: boolean;
  bodyEn: string;
  bodyHe: string;
  fields: FieldDef[];
  fieldCount: number;
  usedCount: number;
  updatedAt: string;
  /** R50: the sections the text declares, English first, then any only the Hebrew text has. */
  sections: SectionDef[];
  /** R53: the brand its contracts start with. Null: the default brand. */
  brandId: number | null;
  /** R65: the reminder line for the Attachments section of its contracts. */
  attachmentReminder: string | null;
  /** R67: 'pdf' for a saved PDF with its field layout. */
  format: 'text' | 'pdf';
  /** R67: the PDF of a PDF template. Null for a text template. */
  pdf: { fileName: string; pageCount: number; sha256: string; docKind: 'contract' | 'terms' | 'work_order'; fieldCount: number } | null;
}

/** R50: the sections of a template, from both texts, each key once. */
export function templateSections(bodyEn: string, bodyHe: string): SectionDef[] {
  const out = sectionsIn(bodyEn);
  for (const s of sectionsIn(bodyHe)) if (!out.some((o) => o.key === s.key)) out.push(s);
  return out;
}

function toView(t: TemplateRow, v: TemplateVersionRow, usedCount: number): TemplateView {
  const fields = JSON.parse(v.fields_json) as FieldDef[];
  return {
    id: t.id,
    name: t.name,
    kind: t.kind,
    version: v.version,
    active: t.active === 1,
    bodyEn: v.body_en,
    bodyHe: v.body_he,
    fields,
    fieldCount: fields.length,
    usedCount,
    updatedAt: t.updated_at,
    sections: templateSections(v.body_en, v.body_he),
    brandId: t.brand_id ?? null,
    attachmentReminder: t.attachment_reminder ?? null,
    format: t.format === 'pdf' ? 'pdf' : 'text',
    pdf: t.format === 'pdf' ? pdfInfo(t) : null,
  };
}

function pdfInfo(t: TemplateRow): NonNullable<TemplateView['pdf']> {
  let fieldCount = 0;
  try {
    fieldCount = (JSON.parse(t.pdf_fields_json ?? '[]') as unknown[]).length;
  } catch {
    fieldCount = 0;
  }
  return {
    fileName: t.pdf_file_name ?? '',
    pageCount: t.pdf_page_count ?? 0,
    sha256: t.pdf_sha256 ?? '',
    docKind: t.pdf_doc_kind ?? (t.kind === 'work_order' ? 'work_order' : 'contract'),
    fieldCount,
  };
}

export async function listTemplates(db: D1Database, businessId: number): Promise<TemplateView[]> {
  await ensureSeeded(db, businessId);
  const rows = await all<TemplateRow & { v_id: number; used: number }>(
    db,
    `SELECT t.*, v.id AS v_id, (SELECT COUNT(*) FROM contracts c WHERE (c.template_id = t.id OR c.included_template_id = t.id) AND c.status <> 'draft') AS used
     FROM contract_templates t JOIN contract_template_versions v ON v.template_id = t.id AND v.version = t.current_version
     WHERE t.business_id = ? AND t.origin = 'ledger' AND t.format <> 'pdf_base' ORDER BY t.active DESC, t.id`,
    businessId,
  );
  const out: TemplateView[] = [];
  for (const r of rows) {
    const v = (await first<TemplateVersionRow>(db, 'SELECT * FROM contract_template_versions WHERE id = ?', r.v_id))!;
    out.push(toView(r, v, r.used));
  }
  return out;
}

export async function getTemplate(db: D1Database, businessId: number, id: number): Promise<TemplateRow> {
  const row = await first<TemplateRow>(db, 'SELECT * FROM contract_templates WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Template', id);
  return row;
}

/** A template the owner manages and sends from. The hidden template of contracts signed elsewhere reads as not found. */
export async function getLedgerTemplate(db: D1Database, businessId: number, id: number): Promise<TemplateRow> {
  const row = await getTemplate(db, businessId, id);
  if (row.origin !== 'ledger' || row.format === 'pdf_base') throw new NotFoundError('Template', id);
  return row;
}

/** One version of a template. Without `version`, the current one. */
export async function templateVersion(db: D1Database, businessId: number, templateId: number, version?: number): Promise<TemplateVersionRow> {
  const t = await getTemplate(db, businessId, templateId);
  const row = await first<TemplateVersionRow>(
    db,
    'SELECT * FROM contract_template_versions WHERE template_id = ? AND version = ? AND business_id = ?',
    t.id,
    version ?? t.current_version,
    businessId,
  );
  if (!row) throw new NotFoundError('Template version', `${templateId}/${version ?? t.current_version}`);
  return row;
}

export async function templateView(db: D1Database, businessId: number, id: number): Promise<TemplateView> {
  const t = await getLedgerTemplate(db, businessId, id);
  const v = await templateVersion(db, businessId, id);
  const used = (await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM contracts WHERE (template_id = ?1 OR included_template_id = ?1) AND status <> 'draft'", id))!.n;
  return toView(t, v, used);
}

/** R53: a brand of this business, turned on. Another business's brand reads as not found. */
async function templateBrand(db: D1Database, businessId: number, brandId: number): Promise<number> {
  const row = await first<{ active: number }>(db, 'SELECT active FROM brands WHERE id = ? AND business_id = ?', brandId, businessId);
  if (!row) throw new NotFoundError('Brand', brandId);
  if (row.active !== 1) throw new ValidationError('This brand is turned off.');
  return brandId;
}

export async function createTemplate(db: D1Database, actor: AuditActor, input: TemplateInput): Promise<TemplateView> {
  const businessId = actorBiz(actor);
  const fields = checkFields(input.fields, [input.bodyEn, input.bodyHe]);
  const brandId = input.brandId ? await templateBrand(db, businessId, input.brandId) : null;
  const res = await transaction(db, [
    stmt(
      db,
      'INSERT INTO contract_templates (business_id, name, kind, current_version, active, brand_id, attachment_reminder) VALUES (?, ?, ?, 1, ?, ?, ?)',
      businessId,
      input.name,
      input.kind,
      input.active ? 1 : 0,
      brandId,
      input.attachmentReminder?.trim() || null,
    ),
    stmt(
      db,
      `INSERT INTO contract_template_versions (template_id, business_id, version, name, kind, body_en, body_he, fields_json, created_by)
       VALUES ((SELECT MAX(id) FROM contract_templates WHERE business_id = ?), ?, 1, ?, ?, ?, ?, ?, ?)`,
      businessId,
      businessId,
      input.name,
      input.kind,
      input.bodyEn,
      input.bodyHe,
      JSON.stringify(fields),
      actor.userId,
    ),
    auditStatement(db, actor, 'contract_template.create', 'contract_template', null, { name: input.name, kind: input.kind }),
  ]);
  return templateView(db, businessId, Number(res[0]!.meta.last_row_id));
}

/**
 * R57 task 2: Duplicate. A new template named "<name> (copy)", with the same kind, brand, English
 * and Hebrew text and fields as the current version, at version 1. The original and its sent
 * contracts are untouched.
 */
export async function duplicateTemplate(db: D1Database, actor: AuditActor, id: number): Promise<TemplateView> {
  const businessId = actorBiz(actor);
  const t = await getLedgerTemplate(db, businessId, id);
  const v = await templateVersion(db, businessId, id);
  const suffix = ' (copy)';
  const name = `${t.name.slice(0, 200 - suffix.length)}${suffix}`;
  const res = await transaction(db, [
    stmt(
      db,
      `INSERT INTO contract_templates (business_id, name, kind, current_version, active, brand_id, attachment_reminder,
         format, pdf_r2_key, pdf_sha256, pdf_file_name, pdf_size_bytes, pdf_page_count, pdf_pages_json, pdf_fields_json, pdf_doc_kind)
       VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      businessId,
      name,
      t.kind,
      t.brand_id ?? null,
      t.attachment_reminder ?? null,
      // R67: a PDF template duplicates with its PDF and its field layout.
      t.format === 'pdf' ? 'pdf' : 'text',
      t.pdf_r2_key ?? null,
      t.pdf_sha256 ?? null,
      t.pdf_file_name ?? null,
      t.pdf_size_bytes ?? null,
      t.pdf_page_count ?? null,
      t.pdf_pages_json ?? null,
      t.pdf_fields_json ?? null,
      t.pdf_doc_kind ?? null,
    ),
    stmt(
      db,
      `INSERT INTO contract_template_versions (template_id, business_id, version, name, kind, body_en, body_he, fields_json, created_by)
       VALUES ((SELECT MAX(id) FROM contract_templates WHERE business_id = ?), ?, 1, ?, ?, ?, ?, ?, ?)`,
      businessId,
      businessId,
      name,
      t.kind,
      v.body_en,
      v.body_he,
      v.fields_json,
      actor.userId,
    ),
    auditStatement(db, actor, 'contract_template.duplicate', 'contract_template', id, { name, from: id, version: t.current_version }),
  ]);
  return templateView(db, businessId, Number(res[0]!.meta.last_row_id));
}

/**
 * Saves a template. The current version changes in place while no sent contract uses it. Once a
 * sent contract uses it, the edit writes the next version and that contract keeps its own.
 */
export async function updateTemplate(db: D1Database, actor: AuditActor, id: number, input: TemplateInput): Promise<TemplateView> {
  const businessId = actorBiz(actor);
  const t = await getLedgerTemplate(db, businessId, id);
  if (input.kind !== t.kind) throw new ValidationError('A template keeps its kind. Make a new template instead.');
  // R67: a PDF template keeps its PDF and its fields. Its name, brand and switch change.
  if (t.format === 'pdf') {
    const pdfBrand = input.brandId === undefined ? (t.brand_id ?? null) : input.brandId === null ? null : await templateBrand(db, businessId, input.brandId);
    await transaction(db, [
      stmt(db, 'UPDATE contract_templates SET name = ?, active = ?, brand_id = ?, updated_at = ? WHERE id = ?', input.name, input.active ? 1 : 0, pdfBrand, nowIso(), id),
      auditStatement(db, actor, 'contract_template.update', 'contract_template', id, { format: 'pdf', brandId: pdfBrand }),
    ]);
    return templateView(db, businessId, id);
  }
  const fields = checkFields(input.fields, [input.bodyEn, input.bodyHe]);
  // R53: the brand is not part of the text, so it changes without a new version. Absent: unchanged.
  const brandId = input.brandId === undefined ? (t.brand_id ?? null) : input.brandId === null ? null : await templateBrand(db, businessId, input.brandId);
  const used = await first(db, VERSION_USED_SQL, id, t.current_version);
  const now = nowIso();
  const statements: D1PreparedStatement[] = [];
  let version = t.current_version;
  if (used) {
    version = t.current_version + 1;
    statements.push(
      stmt(
        db,
        `INSERT INTO contract_template_versions (template_id, business_id, version, name, kind, body_en, body_he, fields_json, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        businessId,
        version,
        input.name,
        t.kind,
        input.bodyEn,
        input.bodyHe,
        JSON.stringify(fields),
        actor.userId,
      ),
    );
  } else {
    statements.push(
      stmt(
        db,
        'UPDATE contract_template_versions SET name = ?, body_en = ?, body_he = ?, fields_json = ? WHERE template_id = ? AND version = ?',
        input.name,
        input.bodyEn,
        input.bodyHe,
        JSON.stringify(fields),
        id,
        version,
      ),
    );
  }
  statements.push(
    stmt(
      db,
      'UPDATE contract_templates SET name = ?, active = ?, current_version = ?, brand_id = ?, attachment_reminder = ?, updated_at = ? WHERE id = ?',
      input.name,
      input.active ? 1 : 0,
      version,
      brandId,
      // R65: the reminder is not part of the text either. Absent: unchanged.
      input.attachmentReminder === undefined ? (t.attachment_reminder ?? null) : input.attachmentReminder?.trim() || null,
      now,
      id,
    ),
    auditStatement(db, actor, 'contract_template.update', 'contract_template', id, { version, newVersion: Boolean(used), brandId }),
  );
  await transaction(db, statements);
  return templateView(db, businessId, id);
}

// ---------------------------------------------------------------------------
// Services (the Work Order scope picker)
// ---------------------------------------------------------------------------

export interface ServiceView {
  id: number;
  nameEn: string;
  nameHe: string;
  model: ServiceModel;
  modelLabelEn: string;
  modelLabelHe: string;
  descriptionEn: string;
  descriptionHe: string;
  sortOrder: number;
  active: boolean;
  /** R54: the brand this service belongs to. */
  brandId: number | null;
  items: { id: number; labelEn: string; labelHe: string; active: boolean }[];
}

interface ServiceRow {
  id: number;
  business_id: number;
  name_en: string;
  name_he: string;
  model: ServiceModel;
  model_label_en: string | null;
  model_label_he: string | null;
  description_en: string;
  description_he: string;
  sort_order: number;
  active: number;
  brand_id: number | null;
}

/**
 * The work order services of a business. R54: with `brandId`, only that brand's. A service with
 * no brand counts as the default brand.
 */
export async function listServices(db: D1Database, businessId: number, opts: { activeOnly?: boolean; brandId?: number | null } = {}): Promise<ServiceView[]> {
  await ensureSeeded(db, businessId);
  const brandWhere = opts.brandId
    ? 'AND COALESCE(brand_id, (SELECT b.id FROM brands b WHERE b.business_id = contract_services.business_id AND b.is_default = 1)) = ?'
    : '';
  const rows = await all<ServiceRow>(
    db,
    `SELECT * FROM contract_services WHERE business_id = ? ${opts.activeOnly ? 'AND active = 1' : ''} ${brandWhere} ORDER BY sort_order, id`,
    businessId,
    ...(opts.brandId ? [opts.brandId] : []),
  );
  const items = await all<{ id: number; service_id: number; label_en: string; label_he: string; active: number }>(
    db,
    `SELECT id, service_id, label_en, label_he, active FROM contract_service_items WHERE business_id = ? ${opts.activeOnly ? 'AND active = 1' : ''} ORDER BY sort_order, id`,
    businessId,
  );
  return rows.map((r) => ({
    id: r.id,
    nameEn: r.name_en,
    nameHe: r.name_he,
    model: r.model,
    modelLabelEn: r.model_label_en || MODEL_LABELS[r.model].en,
    modelLabelHe: r.model_label_he || MODEL_LABELS[r.model].he,
    descriptionEn: r.description_en,
    descriptionHe: r.description_he,
    sortOrder: r.sort_order,
    active: r.active === 1,
    brandId: r.brand_id ?? null,
    items: items.filter((i) => i.service_id === r.id).map((i) => ({ id: i.id, labelEn: i.label_en, labelHe: i.label_he, active: i.active === 1 })),
  }));
}

function requireName(input: ServiceInput): void {
  if (!input.nameEn && !input.nameHe) throw new ValidationError('Name the service in English or Hebrew.');
}

/**
 * R54: one copy per chosen brand, each with its own items, in one transaction, audited once with
 * the new ids. A multi-brand business must name the brands or ask for all of them.
 */
export async function createService(
  db: D1Database,
  actor: AuditActor,
  input: ServiceInput,
  choice: { brandIds?: number[] | undefined; allBrands?: boolean | undefined } = {},
): Promise<ServiceView[]> {
  requireName(input);
  const businessId = actorBiz(actor);
  await ensureSeeded(db, businessId);
  const brandIds = await brandsForCreate(db, businessId, choice);
  const top = await first<{ id: number }>(db, 'SELECT COALESCE(MAX(id), 0) AS id FROM contract_services');
  const ids = brandIds.map((_, i) => (top?.id ?? 0) + 1 + i);
  const items = input.items.filter((item) => item.labelEn || item.labelHe);
  const statements: D1PreparedStatement[] = [];
  brandIds.forEach((brandId, i) => {
    statements.push(
      stmt(
        db,
        `INSERT INTO contract_services (id, business_id, name_en, name_he, model, model_label_en, model_label_he, description_en, description_he, sort_order, active, brand_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ids[i]!,
        businessId,
        input.nameEn,
        input.nameHe,
        input.model,
        input.modelLabelEn ?? null,
        input.modelLabelHe ?? null,
        input.descriptionEn,
        input.descriptionHe,
        input.sortOrder,
        input.active ? 1 : 0,
        brandId,
      ),
      ...items.map((item, idx) =>
        stmt(
          db,
          'INSERT INTO contract_service_items (service_id, business_id, label_en, label_he, sort_order, active) VALUES (?, ?, ?, ?, ?, ?)',
          ids[i]!,
          businessId,
          item.labelEn,
          item.labelHe,
          idx + 1,
          item.active ? 1 : 0,
        ),
      ),
    );
  });
  statements.push(
    auditStatement(db, actor, 'contract_service.create', 'contract_service', ids.length === 1 ? ids[0]! : null, { ids, brandIds, items: input.items.length }),
  );
  await transaction(db, statements);
  return listServices(db, businessId);
}

export async function updateService(db: D1Database, actor: AuditActor, id: number, input: ServiceUpdateInput): Promise<ServiceView[]> {
  requireName(input);
  const businessId = actorBiz(actor);
  const row = await first<ServiceRow>(db, 'SELECT * FROM contract_services WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Service', id);
  let brandId = row.brand_id;
  if (input.brandId !== undefined && input.brandId !== row.brand_id) {
    // R54: a move. Sent and signed work orders keep the scope snapshot they were sent with.
    const b = await first<{ id: number; active: number }>(db, 'SELECT id, active FROM brands WHERE id = ? AND business_id = ?', input.brandId, businessId);
    if (!b) throw new NotFoundError('Brand', input.brandId);
    if (b.active !== 1) throw new ValidationError('This brand is turned off. Choose an active brand.');
    brandId = b.id;
  }
  await transaction(db, [
    stmt(
      db,
      `UPDATE contract_services SET name_en = ?, name_he = ?, model = ?, model_label_en = ?, model_label_he = ?, description_en = ?, description_he = ?,
         sort_order = ?, active = ?, brand_id = ?, updated_at = ? WHERE id = ?`,
      input.nameEn,
      input.nameHe,
      input.model,
      input.modelLabelEn ?? null,
      input.modelLabelHe ?? null,
      input.descriptionEn,
      input.descriptionHe,
      input.sortOrder,
      input.active ? 1 : 0,
      brandId,
      nowIso(),
      id,
    ),
  ]);
  await writeItems(db, actor, id, input, 'contract_service.update');
  return listServices(db, businessId);
}

/** Items with an id update in place. New items insert. Items left out turn off, never deleted. */
async function writeItems(db: D1Database, actor: AuditActor, serviceId: number, input: ServiceInput, action: string): Promise<void> {
  const businessId = actorBiz(actor);
  const existing = await all<{ id: number }>(db, 'SELECT id FROM contract_service_items WHERE service_id = ? AND business_id = ?', serviceId, businessId);
  const keep = new Set(input.items.filter((i) => i.id).map((i) => i.id!));
  const statements: D1PreparedStatement[] = [];
  input.items.forEach((item, idx) => {
    if (item.id) {
      if (!existing.some((e) => e.id === item.id)) throw new ValidationError('A scope item belongs to another service.');
      statements.push(
        stmt(db, 'UPDATE contract_service_items SET label_en = ?, label_he = ?, sort_order = ?, active = ? WHERE id = ?', item.labelEn, item.labelHe, idx + 1, item.active ? 1 : 0, item.id),
      );
    } else if (item.labelEn || item.labelHe) {
      statements.push(
        stmt(
          db,
          'INSERT INTO contract_service_items (service_id, business_id, label_en, label_he, sort_order, active) VALUES (?, ?, ?, ?, ?, ?)',
          serviceId,
          businessId,
          item.labelEn,
          item.labelHe,
          idx + 1,
          item.active ? 1 : 0,
        ),
      );
    }
  });
  for (const e of existing) if (!keep.has(e.id)) statements.push(stmt(db, 'UPDATE contract_service_items SET active = 0 WHERE id = ?', e.id));
  statements.push(auditStatement(db, actor, action, 'contract_service', serviceId, { items: input.items.length }));
  await transaction(db, statements);
}

/**
 * R57: Delete a template no contract was made from, with its versions. A template behind a contract,
 * draft or sent, is switched off instead. The triggers refuse the same case.
 */
export async function deleteTemplate(db: D1Database, actor: AuditActor, id: number): Promise<void> {
  const businessId = actorBiz(actor);
  const row = await getTemplate(db, businessId, id);
  const versions = await all(db, 'SELECT * FROM contract_template_versions WHERE template_id = ? AND business_id = ? ORDER BY version', id, businessId);
  await deleteOrRefuse(db, {
    actor,
    action: 'contract_template.delete',
    entity: 'contract_template',
    id,
    content: { template: row, versions },
    refs: [ref('contract/contracts', 'SELECT COUNT(*) AS n FROM contracts WHERE template_id = ? OR included_template_id = ?', id, id)],
    deletes: [
      stmt(db, 'DELETE FROM contract_template_versions WHERE template_id = ? AND business_id = ?', id, businessId),
      stmt(db, 'DELETE FROM contract_templates WHERE id = ? AND business_id = ?', id, businessId),
    ],
  });
}

/** R57: Delete a work order service no work order uses, with its items. One in use is switched off instead. */
export async function deleteService(db: D1Database, actor: AuditActor, id: number): Promise<ServiceView[]> {
  const businessId = actorBiz(actor);
  const row = await first<ServiceRow>(db, 'SELECT * FROM contract_services WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Service', id);
  const items = await all(db, 'SELECT * FROM contract_service_items WHERE service_id = ? AND business_id = ?', id, businessId);
  await deleteOrRefuse(db, {
    actor,
    action: 'contract_service.delete',
    entity: 'contract_service',
    id,
    content: { service: row, items },
    refs: [
      ref(
        'work order/work orders',
        "SELECT COUNT(*) AS n FROM contracts c WHERE c.business_id = ? AND json_valid(c.field_values_json) AND EXISTS (SELECT 1 FROM json_tree(c.field_values_json) j WHERE j.key = 'serviceId' AND j.value = ?)",
        businessId,
        id,
      ),
    ],
    deletes: [
      stmt(db, 'DELETE FROM contract_service_items WHERE service_id = ? AND business_id = ?', id, businessId),
      stmt(db, 'DELETE FROM contract_services WHERE id = ? AND business_id = ?', id, businessId),
    ],
  });
  return listServices(db, businessId);
}
