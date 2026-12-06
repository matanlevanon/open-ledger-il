import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { settingKey } from '../../core/business';
import { all, first, stmt, transaction } from '../../core/db';
import { NotFoundError, ValidationError } from '../../core/errors';
import { FONT_TYPES, type FontExt, fontKey, fromBase64, imageKey, putOnce, readFont, readImage, sha256Bytes, toBase64 } from './assets';
import {
  DESIGN_GROUPS,
  type DesignGroup,
  type DesignSpec,
  type FontWeightName,
  canonicalJson,
  defaultSpec,
  designName,
  designSpec,
  sha256Text,
} from './schema';
import { z } from 'zod';

/** R50 task 1: designs per business, the group table, export and import. */

export const DEFAULT_KEY = 'design.default_id';

interface DesignRow {
  id: number;
  business_id: number;
  name: string;
  json: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface DesignView {
  id: number;
  name: string;
  spec: DesignSpec;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface DesignState {
  designs: DesignView[];
  defaultId: number | null;
  groups: Record<DesignGroup, number | null>;
}

function toView(row: DesignRow): DesignView {
  return { id: row.id, name: row.name, spec: designSpec.parse(JSON.parse(row.json)), createdAt: row.created_at, updatedAt: row.updated_at, archivedAt: row.archived_at };
}

export async function getDesignRow(db: D1Database, businessId: number, id: number): Promise<DesignRow> {
  const row = await first<DesignRow>(db, 'SELECT * FROM document_designs WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Design', id);
  return row;
}

async function activeRow(db: D1Database, businessId: number, id: number): Promise<DesignRow> {
  const row = await getDesignRow(db, businessId, id);
  if (row.archived_at) throw new ValidationError('This design is archived.');
  return row;
}

export async function defaultDesignId(db: D1Database, businessId: number): Promise<number | null> {
  const row = await first<{ value: string }>(db, 'SELECT value FROM settings WHERE key = ?', settingKey(businessId, DEFAULT_KEY));
  const id = row ? Number(row.value) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function designState(db: D1Database, businessId: number): Promise<DesignState> {
  const rows = await all<DesignRow>(db, 'SELECT * FROM document_designs WHERE business_id = ? ORDER BY archived_at IS NOT NULL, name, id', businessId);
  const groupRows = await all<{ group_key: DesignGroup; design_id: number | null }>(
    db,
    'SELECT group_key, design_id FROM document_design_groups WHERE business_id = ?',
    businessId,
  );
  const groups = Object.fromEntries(DESIGN_GROUPS.map((g) => [g, null])) as Record<DesignGroup, number | null>;
  for (const g of groupRows) groups[g.group_key] = g.design_id;
  return { designs: rows.map(toView), defaultId: await defaultDesignId(db, businessId), groups };
}

export const createInput = z.object({ name: designName, spec: designSpec.optional() }).strict();
export const updateInput = z.object({ name: designName.optional(), spec: designSpec.optional() }).strict();

export async function createDesign(db: D1Database, actor: AuditActor, input: z.infer<typeof createInput>): Promise<number> {
  const businessId = actorBiz(actor);
  const spec = input.spec ?? defaultSpec();
  const result = await db
    .prepare('INSERT INTO document_designs (business_id, name, json) VALUES (?, ?, ?)')
    .bind(businessId, input.name, JSON.stringify(spec))
    .run();
  const id = Number(result.meta.last_row_id);
  await transaction(db, [auditStatement(db, actor, 'design.create', 'document_design', id, { name: input.name })]);
  return id;
}

export async function updateDesign(db: D1Database, actor: AuditActor, id: number, input: z.infer<typeof updateInput>): Promise<void> {
  const businessId = actorBiz(actor);
  const row = await activeRow(db, businessId, id);
  const now = new Date().toISOString();
  await transaction(db, [
    stmt(
      db,
      'UPDATE document_designs SET name = ?, json = ?, updated_at = ? WHERE id = ? AND business_id = ?',
      input.name ?? row.name,
      input.spec ? JSON.stringify(input.spec) : row.json,
      now,
      id,
      businessId,
    ),
    auditStatement(db, actor, 'design.update', 'document_design', id, { name: input.name ?? row.name, spec: input.spec ? true : false }),
  ]);
}

export async function duplicateDesign(db: D1Database, actor: AuditActor, id: number): Promise<number> {
  const row = await getDesignRow(db, actorBiz(actor), id);
  const name = `${row.name} (copy)`.slice(0, 80);
  return createDesign(db, actor, { name, spec: designSpec.parse(JSON.parse(row.json)) });
}

/** Archive: the design stays (old PDFs name it), and the groups that used it fall back to the default. */
export async function archiveDesign(db: D1Database, actor: AuditActor, id: number): Promise<void> {
  const businessId = actorBiz(actor);
  await activeRow(db, businessId, id);
  const now = new Date().toISOString();
  const statements = [
    stmt(db, 'UPDATE document_designs SET archived_at = ?, updated_at = ? WHERE id = ? AND business_id = ?', now, now, id, businessId),
    stmt(db, 'UPDATE document_design_groups SET design_id = NULL WHERE business_id = ? AND design_id = ?', businessId, id),
    auditStatement(db, actor, 'design.archive', 'document_design', id),
  ];
  if ((await defaultDesignId(db, businessId)) === id) statements.push(stmt(db, 'DELETE FROM settings WHERE key = ?', settingKey(businessId, DEFAULT_KEY)));
  await transaction(db, statements);
}

export const assignInput = z
  .object({
    defaultId: z.number().int().positive().nullable().optional(),
    groups: z
      .object(Object.fromEntries(DESIGN_GROUPS.map((g) => [g, z.number().int().positive().nullable().optional()])) as Record<DesignGroup, z.ZodOptional<z.ZodNullable<z.ZodNumber>>>)
      .strict()
      .optional(),
  })
  .strict();

/** Sets the default design and the design of each group. null means today's look, or "follow the default" for a group. */
export async function assignDesigns(db: D1Database, actor: AuditActor, input: z.infer<typeof assignInput>): Promise<void> {
  const businessId = actorBiz(actor);
  const statements: D1PreparedStatement[] = [];
  if (input.defaultId !== undefined) {
    if (input.defaultId === null) statements.push(stmt(db, 'DELETE FROM settings WHERE key = ?', settingKey(businessId, DEFAULT_KEY)));
    else {
      await activeRow(db, businessId, input.defaultId);
      statements.push(
        stmt(
          db,
          `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          settingKey(businessId, DEFAULT_KEY),
          String(input.defaultId),
          new Date().toISOString(),
        ),
      );
    }
  }
  for (const [group, designId] of Object.entries(input.groups ?? {}) as [DesignGroup, number | null | undefined][]) {
    if (designId === undefined) continue;
    if (designId !== null) await activeRow(db, businessId, designId);
    statements.push(
      stmt(
        db,
        `INSERT INTO document_design_groups (business_id, group_key, design_id) VALUES (?, ?, ?)
         ON CONFLICT(business_id, group_key) DO UPDATE SET design_id = excluded.design_id`,
        businessId,
        group,
        designId,
      ),
    );
  }
  if (statements.length === 0) return;
  statements.push(auditStatement(db, actor, 'design.assign', 'document_design', null, input));
  await transaction(db, statements);
}

/** The design a group renders with: its own, else the default, else none (today's look). Archived designs never render. */
export async function designForGroup(db: D1Database, businessId: number, group: DesignGroup): Promise<{ id: number; spec: DesignSpec; hash: string } | null> {
  const own = await first<{ design_id: number | null }>(
    db,
    'SELECT design_id FROM document_design_groups WHERE business_id = ? AND group_key = ?',
    businessId,
    group,
  );
  const id = own?.design_id ?? (await defaultDesignId(db, businessId));
  if (id === null) return null;
  const row = await first<DesignRow>(db, 'SELECT * FROM document_designs WHERE id = ? AND business_id = ? AND archived_at IS NULL', id, businessId);
  if (!row) return null;
  const spec = designSpec.parse(JSON.parse(row.json));
  return { id: row.id, spec, hash: await sha256Text(canonicalJson(spec)) };
}

// ---------------------------------------------------------------------------
// Export and import (.oldesign)
// ---------------------------------------------------------------------------

export const DESIGN_FILE_FORMAT = 'open-ledger-design';
export const DESIGN_FILE_VERSION = 1;

const fontEntry = z
  .object({
    family: z.string().regex(/^(?:[a-z0-9][a-z0-9-]{0,39}|custom-[0-9a-f]{64})$/),
    weight: z.enum(['light', 'regular', 'bold']),
    ext: z.enum(['woff2', 'woff', 'ttf', 'otf']),
    data: z.string().max(3_000_000),
  })
  .strict();
const imageEntry = z
  .object({
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    type: z.enum(['image/png', 'image/jpeg']),
    data: z.string().max(7_000_000),
  })
  .strict();

export const designFile = z
  .object({
    format: z.literal(DESIGN_FILE_FORMAT),
    version: z.literal(DESIGN_FILE_VERSION),
    name: designName,
    design: designSpec,
    fonts: z.array(fontEntry).max(12),
    images: z.array(imageEntry).max(2),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
export type DesignFile = z.infer<typeof designFile>;

const MAX_FONT_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function usedWeights(spec: DesignSpec): Map<string, Set<FontWeightName>> {
  const out = new Map<string, Set<FontWeightName>>();
  for (const role of [spec.fonts.heading, spec.fonts.body]) {
    const set = out.get(role.family) ?? new Set<FontWeightName>();
    set.add(role.weight);
    // Bold text inside the body (totals, labels) uses the family's bold when it has one.
    set.add('bold');
    out.set(role.family, set);
  }
  return out;
}

/** One design as a self-contained file: its fonts and background images inside, and a hash over the content. */
export async function exportDesign(db: D1Database, files: R2Bucket, businessId: number, id: number): Promise<DesignFile> {
  const row = await getDesignRow(db, businessId, id);
  const spec = designSpec.parse(JSON.parse(row.json));
  const fonts: DesignFile['fonts'] = [];
  for (const [family, weights] of usedWeights(spec)) {
    for (const weight of weights) {
      const font = await readFont(files, family, weight);
      if (font) fonts.push({ family, weight, ext: font.ext, data: toBase64(font.bytes) });
    }
  }
  const images: DesignFile['images'] = [];
  for (const ref of [spec.background.first, spec.background.rest]) {
    if (!ref || images.some((i) => i.sha256 === ref.sha256)) continue;
    const bytes = await readImage(files, ref);
    if (bytes) images.push({ ...ref, data: toBase64(bytes) });
  }
  const body = { format: DESIGN_FILE_FORMAT, version: DESIGN_FILE_VERSION, name: row.name, design: spec, fonts, images } as const;
  return { ...body, sha256: await sha256Text(canonicalJson(body)) };
}

export interface ImportHooks {
  /** Called for each uploaded (custom) font family in the file, after its files are stored. */
  registerCustomFont?: (family: string, weights: { weight: FontWeightName; ext: FontExt; bytes: Uint8Array }[]) => Promise<void>;
}

/** Reads a .oldesign file: the same schema, unknown keys refused, the hash checked, then a new design. */
export async function importDesign(db: D1Database, files: R2Bucket, actor: AuditActor, raw: unknown, hooks: ImportHooks = {}): Promise<number> {
  const parsed = designFile.safeParse(raw);
  if (!parsed.success) throw new ValidationError('This is not a design file, or it was changed.', parsed.error.issues.slice(0, 5));
  const file = parsed.data;
  const { sha256, ...body } = file;
  if ((await sha256Text(canonicalJson(body))) !== sha256) throw new ValidationError('The design file does not match its checksum. It was changed or is damaged.');

  const custom = new Map<string, { weight: FontWeightName; ext: FontExt; bytes: Uint8Array }[]>();
  for (const f of file.fonts) {
    const bytes = fromBase64(f.data);
    if (bytes.length > MAX_FONT_BYTES) throw new ValidationError('A font in the file is larger than 2 MB.');
    await putOnce(files, fontKey(f.family, f.weight, f.ext), bytes, FONT_TYPES[f.ext]);
    if (f.family.startsWith('custom-')) custom.set(f.family, [...(custom.get(f.family) ?? []), { weight: f.weight, ext: f.ext, bytes }]);
  }
  for (const img of file.images) {
    const bytes = fromBase64(img.data);
    if (bytes.length > MAX_IMAGE_BYTES) throw new ValidationError('An image in the file is larger than 5 MB.');
    if ((await sha256Bytes(bytes)) !== img.sha256) throw new ValidationError('An image in the design file is damaged.');
    await putOnce(files, imageKey(img), bytes, img.type);
  }
  for (const [family, weights] of custom) await hooks.registerCustomFont?.(family, weights);
  return createDesign(db, actor, { name: file.name, spec: file.design });
}
