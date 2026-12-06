import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { all, first, stmt, transaction } from '../../core/db';
import { ConflictError, DomainError, NotFoundError, ValidationError } from '../../core/errors';
import { FONT_TYPES, type FontExt, fontKey, putOnce, sha256Bytes, toBase64 } from './assets';
import { FontReadError, glyphCoverage } from './glyphs';
import { BUNDLED, DEFAULT_HEBREW, FONT_LIBRARY, UNICODE_RANGES, type Subset, libraryFamily } from './library';
import { FONT_WEIGHTS, type DesignSpec, type FontWeightName, designSpec } from './schema';

/**
 * R50 task 2: fonts. Library families are copied from the product site into R2 the first time a
 * design picks them, behind `FontLibrarySource` (tests use the fake, no test calls the internet).
 * Uploaded fonts are checked (type, size, glyphs) and stored once per content.
 */

export interface FontLibrarySource {
  /** One file of the library, by its path under /fonts/. Null when the site does not have it. */
  get(path: string): Promise<Uint8Array | null>;
}

export const DEFAULT_FONT_LIBRARY_URL = 'https://open-ledger.dev';

export class HttpFontLibrary implements FontLibrarySource {
  constructor(private readonly baseUrl: string) {}
  async get(path: string): Promise<Uint8Array | null> {
    const res = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/fonts/${path}`);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  }
}

export class FakeFontLibrary implements FontLibrarySource {
  readonly requested: string[] = [];
  constructor(private readonly files: Record<string, Uint8Array> = {}) {}
  async get(path: string): Promise<Uint8Array | null> {
    this.requested.push(path);
    return this.files[path] ?? null;
  }
}

export const MAX_FONT_BYTES = 2 * 1024 * 1024;

const weightName = (n: number): FontWeightName => (n <= 300 ? 'light' : n >= 700 ? 'bold' : 'regular');

/** The family's own weight closest to the one asked for, as CSS font matching would pick it. */
function nearestWeight(available: number[], wanted: number): number {
  return [...available].sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted) || a - b)[0] ?? wanted;
}

/**
 * Copies a library family (and its Hebrew pair) into R2, skipping files already there and faces
 * the Worker bundles. `weights` limits the copy to the weights a design uses; omitted, all of them.
 */
export async function installLibraryFamily(files: R2Bucket, source: FontLibrarySource, id: string, weights?: number[]): Promise<void> {
  const family = libraryFamily(id);
  if (!family) throw new ValidationError('That font is not in the library.');
  const wanted = weights ? new Set(weights.map((w) => nearestWeight(family.weights, w))) : null;
  for (const [weight, subsets] of Object.entries(family.files)) {
    if (wanted && !wanted.has(Number(weight))) continue;
    if (BUNDLED[id]?.includes(Number(weight))) continue;
    for (const subset of subsets) {
      const key = `design/fonts/${id}/${weight}-${subset}.woff2`;
      if (await files.head(key)) continue;
      const bytes = await source.get(`${id}/${weight}-${subset}.woff2`);
      if (!bytes) throw new DomainError('font_download_failed', `The font ${family.name} could not be downloaded. Try again in a minute.`, 502);
      await putOnce(files, key, bytes, 'font/woff2');
    }
  }
  if (family.hebrewPair && family.hebrewPair !== id) await installLibraryFamily(files, source, family.hebrewPair, weights);
}

/** The weights each family of a design renders with: the role's weight, and bold for emphasis in body text. */
export function designWeights(spec: DesignSpec): Map<string, number[]> {
  const out = new Map<string, Set<number>>();
  const add = (family: string, ...w: number[]) => out.set(family, new Set([...(out.get(family) ?? []), ...w]));
  add(spec.fonts.heading.family, FONT_WEIGHTS[spec.fonts.heading.weight]);
  add(spec.fonts.body.family, FONT_WEIGHTS[spec.fonts.body.weight], 700);
  return new Map([...out].map(([k, v]) => [k, [...v]]));
}

/** Before a design is saved: its library fonts are copied in, and its uploaded fonts belong to the business. */
export async function ensureDesignFonts(db: D1Database, files: R2Bucket, source: FontLibrarySource, businessId: number, spec: DesignSpec): Promise<void> {
  for (const [family, weights] of designWeights(spec)) {
    if (family.startsWith('custom-')) {
      const row = await first(db, 'SELECT 1 FROM design_fonts WHERE business_id = ? AND family = ?', businessId, family);
      if (!row) throw new ValidationError('That uploaded font is not in this business. Upload it again.');
    } else await installLibraryFamily(files, source, family, weights);
  }
}

export interface CustomFontView {
  family: string;
  name: string;
  weights: { weight: FontWeightName; ext: FontExt; sizeBytes: number }[];
  hebrew: boolean;
  latin: boolean;
}

interface FontRow {
  family: string;
  name: string;
  weight: FontWeightName;
  ext: FontExt;
  size_bytes: number;
  hebrew: number;
  latin: number;
}

export async function listCustomFonts(db: D1Database, businessId: number): Promise<CustomFontView[]> {
  const rows = await all<FontRow>(db, 'SELECT * FROM design_fonts WHERE business_id = ? ORDER BY name, family, weight', businessId);
  const out = new Map<string, CustomFontView>();
  for (const r of rows) {
    const view = out.get(r.family) ?? { family: r.family, name: r.name, weights: [], hebrew: true, latin: true };
    view.weights.push({ weight: r.weight, ext: r.ext, sizeBytes: r.size_bytes });
    view.hebrew &&= r.hebrew === 1;
    view.latin &&= r.latin === 1;
    out.set(r.family, view);
  }
  return [...out.values()];
}

export function fontLibraryView() {
  return FONT_LIBRARY.filter((f) => f.picker).map(({ id, name, category, weights, hebrew, latin, hebrewPair, licence }) => ({
    id,
    name,
    category,
    weights: weights.map(weightName),
    hebrew,
    latin,
    hebrewPair,
    licence,
  }));
}

export interface UploadResult {
  family: string;
  weight: FontWeightName;
  hebrew: boolean;
  latin: boolean;
  /** What the screen says about the glyphs found. */
  message: string;
}

/** One uploaded weight. A new family gets the id custom-<sha256 of its first file>. */
export async function uploadFont(
  db: D1Database,
  files: R2Bucket,
  actor: AuditActor,
  input: { name: string; weight: FontWeightName; family?: string | null; bytes: Uint8Array },
): Promise<UploadResult> {
  const businessId = actorBiz(actor);
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new ValidationError('Give the font a name.');
  if (input.bytes.length > MAX_FONT_BYTES) throw new ValidationError('A font file can be 2 MB at most.');
  let coverage;
  try {
    coverage = glyphCoverage(input.bytes);
  } catch (err) {
    if (err instanceof FontReadError) throw new ValidationError(err.message);
    throw err;
  }
  const sha256 = await sha256Bytes(input.bytes);
  let family = `custom-${sha256}`;
  if (input.family) {
    const own = await first(db, 'SELECT 1 FROM design_fonts WHERE business_id = ? AND family = ?', businessId, input.family);
    if (!own) throw new NotFoundError('Font', input.family);
    family = input.family;
  }
  await putOnce(files, fontKey(family, input.weight, coverage.ext), input.bytes, FONT_TYPES[coverage.ext]);
  await transaction(db, [
    stmt(
      db,
      `INSERT INTO design_fonts (business_id, family, name, weight, ext, sha256, size_bytes, hebrew, latin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(business_id, family, weight) DO UPDATE SET name = excluded.name, ext = excluded.ext, sha256 = excluded.sha256,
         size_bytes = excluded.size_bytes, hebrew = excluded.hebrew, latin = excluded.latin`,
      businessId,
      family,
      name,
      input.weight,
      coverage.ext,
      sha256,
      input.bytes.length,
      coverage.hebrew ? 1 : 0,
      coverage.latin ? 1 : 0,
    ),
    stmt(db, 'UPDATE design_fonts SET name = ? WHERE business_id = ? AND family = ?', name, businessId, family),
    auditStatement(db, actor, 'design.font_upload', 'design_font', family, { name, weight: input.weight, ext: coverage.ext, hebrew: coverage.hebrew, latin: coverage.latin }),
  ]);
  const message = coverage.hebrew && coverage.latin
    ? 'Hebrew and Latin letters found.'
    : coverage.hebrew
      ? 'Hebrew letters found. No Latin letters: English text uses the default font.'
      : coverage.latin
        ? 'Latin letters found. No Hebrew letters: Hebrew text uses the default Hebrew font.'
        : 'No Hebrew or Latin letters found. Text uses the default fonts.';
  return { family, weight: input.weight, hebrew: coverage.hebrew, latin: coverage.latin, message };
}

/** Same as `uploadFont` for a font that arrives inside an imported design file. */
export async function registerImportedFont(db: D1Database, actor: AuditActor, family: string, weights: { weight: FontWeightName; ext: FontExt; bytes: Uint8Array }[]): Promise<void> {
  const businessId = actorBiz(actor);
  const statements: D1PreparedStatement[] = [];
  for (const w of weights) {
    let coverage = { hebrew: false, latin: false };
    try {
      coverage = glyphCoverage(w.bytes);
    } catch {
      /* stored as not covering either script */
    }
    statements.push(
      stmt(
        db,
        `INSERT INTO design_fonts (business_id, family, name, weight, ext, sha256, size_bytes, hebrew, latin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(business_id, family, weight) DO NOTHING`,
        businessId,
        family,
        'Imported font',
        w.weight,
        w.ext,
        await sha256Bytes(w.bytes),
        w.bytes.length,
        coverage.hebrew ? 1 : 0,
        coverage.latin ? 1 : 0,
      ),
    );
  }
  if (statements.length) await transaction(db, statements);
}

/** Removes an uploaded font from the business. Refused while a design that is not archived uses it. */
export async function deleteCustomFont(db: D1Database, actor: AuditActor, family: string): Promise<void> {
  const businessId = actorBiz(actor);
  const own = await first(db, 'SELECT 1 FROM design_fonts WHERE business_id = ? AND family = ?', businessId, family);
  if (!own) throw new NotFoundError('Font', family);
  const designs = await all<{ name: string; json: string }>(db, 'SELECT name, json FROM document_designs WHERE business_id = ? AND archived_at IS NULL', businessId);
  const users = designs.filter((d) => {
    const spec = designSpec.safeParse(JSON.parse(d.json));
    return spec.success && (spec.data.fonts.heading.family === family || spec.data.fonts.body.family === family);
  });
  if (users.length > 0) throw new ConflictError('font_in_use', `This font is used by ${users.map((u) => u.name).join(', ')}. Pick another font there first.`);
  await transaction(db, [
    stmt(db, 'DELETE FROM design_fonts WHERE business_id = ? AND family = ?', businessId, family),
    auditStatement(db, actor, 'design.font_delete', 'design_font', family),
  ]);
}

// ---------------------------------------------------------------------------
// Rendering: @font-face rules and font stacks for one design
// ---------------------------------------------------------------------------

const CSS_FORMAT: Record<FontExt, string> = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };

// The Worker bundles these two at 400 and 700 under their own names. Their other weights join the
// same family name, so font matching never picks a light face for regular text.
const BUNDLED_NAMES: Record<string, string> = { 'hanken-grotesk': 'Hanken Grotesk', 'noto-sans-hebrew': 'Noto Sans Hebrew' };

export const cssFamily = (id: string) => BUNDLED_NAMES[id] ?? `od-${id}`;

/** The system end of every stack: the Worker's bundled faces, then the system sans. */
export const BASE_STACK = "'Hanken Grotesk', 'Noto Sans Hebrew', sans-serif";

export interface DesignFonts {
  css: string;
  headingStack: string;
  bodyStack: string;
}

async function familyFaces(files: R2Bucket, id: string): Promise<string[]> {
  const listed = await files.list({ prefix: `design/fonts/${id}/` });
  const faces: string[] = [];
  for (const obj of listed.objects) {
    const m = /\/(\d{3})(?:-(hebrew|latin))?\.(woff2|woff|ttf|otf)$/.exec(obj.key);
    if (!m) continue;
    const object = await files.get(obj.key);
    if (!object) continue;
    const ext = m[3] as FontExt;
    const range = m[2] ? ` unicode-range: ${UNICODE_RANGES[m[2] as Subset]};` : '';
    faces.push(
      `@font-face { font-family: '${cssFamily(id)}'; font-style: normal; font-weight: ${m[1]}; font-display: block; src: url(data:${FONT_TYPES[ext]};base64,${toBase64(new Uint8Array(await object.arrayBuffer()))}) format('${CSS_FORMAT[ext]}');${range} }`,
    );
  }
  return faces;
}

async function hasHebrew(db: D1Database, businessId: number, id: string): Promise<boolean> {
  if (!id.startsWith('custom-')) return libraryFamily(id)?.hebrew ?? false;
  const row = await first<{ n: number }>(db, 'SELECT MIN(hebrew) AS n FROM design_fonts WHERE business_id = ? AND family = ?', businessId, id);
  return row?.n === 1;
}

/**
 * The faces a design needs and its two font stacks. Fallback chain: the chosen font, then its
 * Hebrew pair (or the default Hebrew font) for Hebrew text, then the system stack.
 */
export async function designFonts(db: D1Database, files: R2Bucket, businessId: number, spec: DesignSpec): Promise<DesignFonts> {
  const css: string[] = [];
  const done = new Set<string>();
  const stackFor = async (id: string): Promise<string> => {
    const chain = [id];
    const pair = libraryFamily(id)?.hebrewPair ?? (!(await hasHebrew(db, businessId, id)) ? DEFAULT_HEBREW : null);
    if (pair && pair !== id) chain.push(pair);
    for (const f of chain) {
      if (done.has(f)) continue;
      done.add(f);
      css.push(...(await familyFaces(files, f)));
    }
    const names = [...new Set([...chain.map(cssFamily), 'Hanken Grotesk', 'Noto Sans Hebrew'])];
    return `${names.map((n) => `'${n}'`).join(', ')}, sans-serif`;
  };
  const headingStack = await stackFor(spec.fonts.heading.family);
  const bodyStack = await stackFor(spec.fonts.body.family);
  return { css: css.join('\n'), headingStack, bodyStack };
}

export { FONT_WEIGHTS };
