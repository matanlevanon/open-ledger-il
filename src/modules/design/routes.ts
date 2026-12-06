import { type Context, Hono } from 'hono';
import { actorFrom } from '../../core/audit';
import { requireFeature, requireRole } from '../../core/auth';
import { businessIdOf } from '../../core/business';
import { DomainError, NotFoundError, ValidationError } from '../../core/errors';
import type { ModuleDef } from '../../core/module';
import type { AppEnv, Env } from '../../env';
import { addonStatus, hasAddon } from '../addons';
import { type RefreshDeps, readStoredGrant, refreshGrant } from '../addons/broker';
import type { ItaEnv } from '../ita/config';
import { BrowserRenderingPdfEngine, type PdfEngine } from '../pdf/engine';
import {
  DEFAULT_FONT_LIBRARY_URL,
  type FontLibrarySource,
  HttpFontLibrary,
  deleteCustomFont,
  ensureDesignFonts,
  fontLibraryView,
  installLibraryFamily,
  listCustomFonts,
  registerImportedFont,
  uploadFont,
} from './fonts';
import {
  archiveDesign,
  assignDesigns,
  assignInput,
  createDesign,
  createInput,
  designState,
  duplicateDesign,
  exportDesign,
  getDesignRow,
  importDesign,
  updateDesign,
  updateInput,
} from './service';
import { previewHtml, previewInput, uploadImage } from './preview';

export function designId(c: Context<AppEnv>): number {
  const v = Number(c.req.param('id'));
  if (!Number.isSafeInteger(v) || v <= 0) throw new NotFoundError('Design', c.req.param('id'));
  return v;
}

export async function jsonBody(c: Context<AppEnv>): Promise<unknown> {
  const text = await c.req.text();
  try {
    return text ? (JSON.parse(text) as unknown) : {};
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

export interface DesignModuleOptions {
  /** Where library fonts come from. Tests pass a fake. */
  fontSource?: (env: Env) => FontLibrarySource;
  /** The PDF engine for the sample PDF. Tests pass a fake. Default: Browser Rendering. */
  engineFor?: (env: Env) => PdfEngine;
  /** R51: how the page asks the licence broker for the add-on grant. Tests pass a fake fetch. */
  addonDeps?: (env: Env) => RefreshDeps;
}

/** R51: opening the design page asks the broker again, at most every 10 minutes. Check again skips the wait. */
const PAGE_REFRESH_MS = 10 * 60_000;

function defaultEngine(env: Env): PdfEngine {
  if (!env.BROWSER) throw new ValidationError('Browser Rendering is not configured (the BROWSER binding is missing).');
  return new BrowserRenderingPdfEngine(env.BROWSER);
}

const defaultFontSource = (env: Env): FontLibrarySource => new HttpFontLibrary(env.FONT_LIBRARY_URL?.trim() || DEFAULT_FONT_LIBRARY_URL);

/** R50 tasks 1 and 2: /api/design. Owner only, Settings feature, every row scoped by the current business. */
export function createDesignRoutes(options: DesignModuleOptions = {}): Hono<AppEnv> {
  const fontSource = options.fontSource ?? defaultFontSource;
  const r = new Hono<AppEnv>();
  r.use('*', requireRole('owner'), requireFeature('settings'));

  // R50 task 5: without the add-on only the page state answers. Designs stay, nothing changes them.
  r.use('*', async (c, next) => {
    const pageState = c.req.method === 'GET' && /\/api\/design\/?$/.test(c.req.path);
    if (!pageState && !(await hasAddon(c.env, 'design'))) {
      throw new DomainError('addon_required', 'Document design is part of an upgraded licence. Ask MTN to add it to your key.', 402);
    }
    await next();
  });

  const state = async (c: Context<AppEnv>) => ({ ...(await designState(c.env.DB, businessIdOf(c))), addon: await addonStatus(c.env, 'design') });

  r.get('/', async (c) => {
    const last = await readStoredGrant(c.env.DB);
    if (!last || Date.now() - Date.parse(last.checkedAt) > PAGE_REFRESH_MS) {
      await refreshGrant(c.env as ItaEnv, { timeoutMs: 5_000, ...(options.addonDeps?.(c.env) ?? {}) });
    }
    return c.json(await state(c));
  });

  r.post('/', async (c) => {
    const input = createInput.parse(await jsonBody(c));
    if (input.spec) await ensureDesignFonts(c.env.DB, c.env.FILES, fontSource(c.env), businessIdOf(c), input.spec);
    const id = await createDesign(c.env.DB, actorFrom(c), input);
    return c.json({ id, ...(await state(c)) }, 201);
  });

  r.patch('/:id', async (c) => {
    const id = designId(c);
    const input = updateInput.parse(await jsonBody(c));
    await getDesignRow(c.env.DB, businessIdOf(c), id);
    if (input.spec) await ensureDesignFonts(c.env.DB, c.env.FILES, fontSource(c.env), businessIdOf(c), input.spec);
    await updateDesign(c.env.DB, actorFrom(c), id, input);
    return c.json(await state(c));
  });

  r.post('/:id/duplicate', async (c) => {
    const id = await duplicateDesign(c.env.DB, actorFrom(c), designId(c));
    return c.json({ id, ...(await state(c)) }, 201);
  });

  r.post('/:id/archive', async (c) => {
    await archiveDesign(c.env.DB, actorFrom(c), designId(c));
    return c.json(await state(c));
  });

  r.put('/assignments', async (c) => {
    await assignDesigns(c.env.DB, actorFrom(c), assignInput.parse(await jsonBody(c)));
    return c.json(await state(c));
  });

  r.get('/:id/export', async (c) => {
    const id = designId(c);
    const row = await getDesignRow(c.env.DB, businessIdOf(c), id);
    const file = await exportDesign(c.env.DB, c.env.FILES, businessIdOf(c), id);
    const name = row.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') || 'design';
    return new Response(JSON.stringify(file), {
      headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${encodeURIComponent(name)}.oldesign"` },
    });
  });

  r.post('/import', async (c) => {
    const actor = actorFrom(c);
    const id = await importDesign(c.env.DB, c.env.FILES, actor, await jsonBody(c), {
      registerCustomFont: (family, weights) => registerImportedFont(c.env.DB, actor, family, weights),
    });
    return c.json({ id, ...(await state(c)) }, 201);
  });

  // Fonts: the library, uploads, and the copy of a library family into R2 when it is picked.
  r.get('/fonts', async (c) => c.json({ library: fontLibraryView(), custom: await listCustomFonts(c.env.DB, businessIdOf(c)) }));

  r.post('/fonts/library/:family', async (c) => {
    await installLibraryFamily(c.env.FILES, fontSource(c.env), c.req.param('family'));
    return c.json({ ok: true });
  });

  r.post('/fonts', async (c) => {
    const form = await c.req.formData().catch(() => {
      throw new ValidationError('Send the font as a form upload.');
    });
    const file = form.get('file');
    if (!file || typeof file === 'string') throw new ValidationError('Choose a font file.');
    const weight = String(form.get('weight') ?? 'regular');
    if (weight !== 'light' && weight !== 'regular' && weight !== 'bold') throw new ValidationError('Pick light, regular or bold.');
    const familyField = form.get('family');
    const result = await uploadFont(c.env.DB, c.env.FILES, actorFrom(c), {
      name: String(form.get('name') ?? file.name ?? ''),
      weight,
      family: typeof familyField === 'string' && familyField ? familyField : null,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    return c.json({ ...result, custom: await listCustomFonts(c.env.DB, businessIdOf(c)) }, 201);
  });

  // R50 task 4: the live preview, HTML only. A sample PDF only on request.
  r.post('/preview', async (c) => {
    const input = previewInput.parse(await jsonBody(c));
    const html = await previewHtml(c.env.DB, c.env.FILES, businessIdOf(c), input);
    return c.html(html, 200, { 'Cache-Control': 'private, no-store' });
  });

  r.post('/preview/pdf', async (c) => {
    const input = previewInput.parse(await jsonBody(c));
    const html = await previewHtml(c.env.DB, c.env.FILES, businessIdOf(c), input);
    const bytes = await (options.engineFor ?? defaultEngine)(c.env).renderPdf(html);
    return new Response(bytes, {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="design-sample-${input.group}-${input.lang}.pdf"`, 'Cache-Control': 'private, no-store' },
    });
  });

  r.post('/images', async (c) => {
    const form = await c.req.formData().catch(() => {
      throw new ValidationError('Send the image as a form upload.');
    });
    const file = form.get('file');
    if (!file || typeof file === 'string') throw new ValidationError('Choose an image file.');
    return c.json(await uploadImage(c.env.FILES, new Uint8Array(await file.arrayBuffer())), 201);
  });

  r.delete('/fonts/:family', async (c) => {
    await deleteCustomFont(c.env.DB, actorFrom(c), c.req.param('family'));
    return c.json({ custom: await listCustomFonts(c.env.DB, businessIdOf(c)) });
  });

  return r;
}

export function createDesignModule(options: DesignModuleOptions = {}): ModuleDef {
  return { name: 'design', basePath: '/design', routes: createDesignRoutes(options) };
}
