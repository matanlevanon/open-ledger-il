import { type Context, Hono } from 'hono';
import { actorFrom } from '../../core/audit';
import { businessIdOf } from '../../core/business';
import { requireFeature, requireLedgerAdmin } from '../../core/auth';
import { all, nowIso, todayIsrael } from '../../core/db';
import { issuingEnabled } from '../../core/issuing';
import { skipMissedRuns } from '../recurring/service';
import { NotFoundError, ValidationError } from '../../core/errors';
import { setStartNumber } from '../../core/numbering';
import type { AppEnv } from '../../env';
import { type RasterImageType, r2FileResponse, sniffRasterImage } from '../../core/file-response';
import { continueFromManifest, startNumbersFromManifest } from '../import/ledger-move';
import { brandOwnValues } from '../businesses/brand-profile';
import { getBrand, setBrandLogo } from '../businesses/service';
import { runGapCheck } from './checks';
import { runBackup } from './backup';
import { businessPatch, ceilingInput, issuingInput, signatureModeInput, startNumberInput, vatRateInput } from './schemas';
import {
  addVatRate,
  getBusinessProfile,
  getSignatureMode,
  setIssuing,
  missingBusinessFields,
  listCeilings,
  listSeries,
  listVatRates,
  setBusinessLogo,
  setSignatureImage,
  setSignatureMode,
  updateBusinessProfile,
  upsertCeiling,
} from './settings-service';

interface BackupRow {
  id: number;
  kind: string;
  ran_at: string;
  d1_export_key: string;
  manifest_key: string;
  table_count: number;
  document_count: number;
  chain_head_hash: string;
  restore_ok: number;
  restore_error: string | null;
}

async function jsonBody(c: Context<AppEnv>): Promise<unknown> {
  const text = await c.req.text();
  try {
    return text ? (JSON.parse(text) as unknown) : {};
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

const IMAGE_EXTENSIONS: Record<RasterImageType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_ONLY = 'Use a PNG, JPEG or WebP file.';

/**
 * Stores an uploaded logo or signature image in R2 under business/. PNG, JPEG or WebP, up to 2 MB.
 * R80: the first bytes decide the type, never the type the browser sent. SVG is refused.
 */
async function storeImage(c: Context<AppEnv>, kind: 'logo' | 'signature'): Promise<string> {
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw new ValidationError('Attach a file under the "file" field.');
  if (file.size > MAX_IMAGE_BYTES) throw new ValidationError('The image is larger than 2 MB.');
  const bytes = await file.arrayBuffer();
  const type = sniffRasterImage(bytes);
  if (!type) throw new ValidationError(IMAGE_ONLY);
  const ext = IMAGE_EXTENSIONS[type];
  // R24: business 1 keeps its keys. Another business stores under business/<id>/.
  const key = businessIdOf(c) === 1 ? `business/${kind}-${Date.now()}.${ext}` : `business/${businessIdOf(c)}/${kind}-${Date.now()}.${ext}`;
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: type } });
  return key;
}

/** R80: served through the one file helper. An SVG stored before R80 shows under the sandbox CSP. */
async function serveImage(c: Context<AppEnv>, key: string | null, label: string): Promise<Response> {
  if (!key) throw new NotFoundError(label);
  const object = await c.env.FILES.get(key);
  if (!object) throw new NotFoundError(label);
  return r2FileResponse(object, { filename: key.split('/').pop() ?? label, cacheControl: 'private, no-cache' });
}

/** Routes under /api/ops. Every route is owner only, the `settings` feature (CLAUDE.md rule 6). */
export function opsRoutes(): Hono<AppEnv> {
  const r = new Hono<AppEnv>();
  r.use('*', requireFeature('settings'));

  r.get('/business', async (c) => c.json({ business: await getBusinessProfile(c.env.DB, businessIdOf(c)) }));

  r.put('/business', async (c) => {
    const input = businessPatch.parse(await jsonBody(c));
    const business = await updateBusinessProfile(c.env.DB, actorFrom(c), input);
    return c.json({ business });
  });

  r.get('/business/setup', async (c) => {
    const missing = await missingBusinessFields(c.env.DB, businessIdOf(c));
    return c.json({ complete: missing.length === 0, missing });
  });

  r.get('/business/logo', async (c) => serveImage(c, (await getBusinessProfile(c.env.DB, businessIdOf(c))).logo_r2_key, 'Logo'));

  r.post('/business/logo', async (c) => {
    const key = await storeImage(c, 'logo');
    await setBusinessLogo(c.env.DB, actorFrom(c), key);
    return c.json({ logoR2Key: key });
  });

  r.delete('/business/logo', async (c) => {
    await setBusinessLogo(c.env.DB, actorFrom(c), null);
    return c.json({ logoR2Key: null });
  });

  r.get('/business/signature', async (c) => serveImage(c, (await getBusinessProfile(c.env.DB, businessIdOf(c))).signature_r2_key, 'Signature'));

  r.post('/business/signature', async (c) => {
    const key = await storeImage(c, 'signature');
    await setSignatureImage(c.env.DB, actorFrom(c), key);
    return c.json({ signatureR2Key: key });
  });

  r.delete('/business/signature', async (c) => {
    await setSignatureImage(c.env.DB, actorFrom(c), null);
    return c.json({ signatureR2Key: null });
  });

  // R56: each brand's own logo and owner signature image. An empty one prints the default brand's.
  const brandId = (c: Context<AppEnv>): number => {
    const id = Number(c.req.param('id'));
    if (!Number.isSafeInteger(id) || id <= 0) throw new NotFoundError('Brand', c.req.param('id'));
    return id;
  };

  r.get('/brands/:id/logo', async (c) => serveImage(c, (await getBrand(c.env.DB, brandId(c), businessIdOf(c))).logo_r2_key, 'Logo'));

  r.post('/brands/:id/logo', async (c) => {
    const id = brandId(c);
    await getBrand(c.env.DB, id, businessIdOf(c));
    const key = await storeImage(c, 'logo');
    await setBrandLogo(c.env.DB, actorFrom(c), id, key);
    return c.json({ logoR2Key: key });
  });

  r.delete('/brands/:id/logo', async (c) => {
    await setBrandLogo(c.env.DB, actorFrom(c), brandId(c), null);
    return c.json({ logoR2Key: null });
  });

  r.get('/brands/:id/signature', async (c) => serveImage(c, (await brandOwnValues(c.env.DB, businessIdOf(c), brandId(c))).signatureR2Key, 'Signature'));

  r.post('/brands/:id/signature', async (c) => {
    const id = brandId(c);
    await getBrand(c.env.DB, id, businessIdOf(c));
    const key = await storeImage(c, 'signature');
    await setSignatureImage(c.env.DB, actorFrom(c), key, id);
    return c.json({ signatureR2Key: key });
  });

  r.delete('/brands/:id/signature', async (c) => {
    const id = brandId(c);
    await getBrand(c.env.DB, id, businessIdOf(c));
    await setSignatureImage(c.env.DB, actorFrom(c), null, id);
    return c.json({ signatureR2Key: null });
  });

  r.get('/series', async (c) => c.json({ series: await listSeries(c.env.DB, businessIdOf(c)) }));

  r.put('/series/:id/start-number', async (c) => {
    const input = startNumberInput.parse(await jsonBody(c));
    const own = (await listSeries(c.env.DB, businessIdOf(c))) as { id: string }[];
    if (!own.some((s) => s.id === c.req.param('id'))) throw new NotFoundError('Series', c.req.param('id'));
    await setStartNumber(c.env.DB, c.req.param('id'), input.startNumber, actorFrom(c));
    return c.json({ series: await listSeries(c.env.DB, businessIdOf(c)) });
  });

  // R48 task 5: Settings > Numbering > Continue from another Ledger. The manifest.json of the old
  // Ledger's export sets each open series' start number. A series in use is skipped.
  r.post('/series/continue', async (c) => {
    const entries = startNumbersFromManifest(await jsonBody(c));
    const result = await continueFromManifest(c.env.DB, actorFrom(c), entries);
    return c.json({ ...result, series: await listSeries(c.env.DB, businessIdOf(c)) });
  });

  r.get('/ceilings', async (c) => c.json({ ceilings: await listCeilings(c.env.DB) }));

  // R48: ceilings, VAT rates, the gap check and backups are Ledger-wide. Reads of law tables stay open.
  r.put('/ceilings', requireLedgerAdmin(), async (c) => {
    const input = ceilingInput.parse(await jsonBody(c));
    await upsertCeiling(c.env.DB, actorFrom(c), input);
    return c.json({ ceilings: await listCeilings(c.env.DB) });
  });

  r.get('/vat-rates', async (c) => c.json({ vatRates: await listVatRates(c.env.DB) }));

  r.post('/vat-rates', requireLedgerAdmin(), async (c) => {
    const input = vatRateInput.parse(await jsonBody(c));
    await addVatRate(c.env.DB, actorFrom(c), input);
    return c.json({ vatRates: await listVatRates(c.env.DB) }, 201);
  });

  r.get('/issuing', async (c) => c.json({ enabled: await issuingEnabled(c.env.DB, businessIdOf(c)) }));

  r.put('/issuing', async (c) => {
    const input = issuingInput.parse(await jsonBody(c));
    const skipped = input.enabled ? await skipMissedRuns(c.env.DB, todayIsrael(), businessIdOf(c)) : 0;
    await setIssuing(c.env.DB, actorFrom(c), input.enabled, skipped);
    return c.json({ enabled: input.enabled });
  });

  r.get('/signature-mode', async (c) => c.json({ mode: await getSignatureMode(c.env.DB, businessIdOf(c)) }));

  r.put('/signature-mode', async (c) => {
    const input = signatureModeInput.parse(await jsonBody(c));
    await setSignatureMode(c.env.DB, actorFrom(c), input.mode);
    return c.json({ mode: input.mode });
  });

  r.post('/checks/run', requireLedgerAdmin(), async (c) => c.json(await runGapCheck(c.env.DB)));

  r.get('/backups', requireLedgerAdmin(), async (c) => c.json({ backups: await all<BackupRow>(c.env.DB, 'SELECT * FROM backups ORDER BY ran_at DESC LIMIT 50') }));

  r.post('/backups/run', requireLedgerAdmin(), async (c) => {
    const result = await runBackup(c.env, 'manual', nowIso());
    return c.json(result, 201);
  });

  return r;
}
