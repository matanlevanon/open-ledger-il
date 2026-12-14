import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { actorFrom } from '../../core/audit';
import { firmLocked, newBusinessTypesFor } from '../../core/edition';
import { isLedgerAdmin, requireFeature, requireLedgerAdmin, requireRole } from '../../core/auth';
import { businessIdOf } from '../../core/business';
import { todayIsrael } from '../../core/db';
import { DomainError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { ModuleDef } from '../../core/module';
import type { AppEnv } from '../../env';
import type { DocumentsModuleOptions } from '../documents';
import { allowedNewBusinessTypes } from '../legal-mode/business-type';
import { switchToMurshe } from '../legal-mode/service';
import { isValidIsraeliId } from '../ops/israeli-id';
import { hasCompleteExport } from '../business-export/service';
import {
  type BrandValueKey,
  allowedSenderDomains,
  brandOwnValues,
  brandProfile,
  defaultBrandId,
  updateBrandIdentity,
} from './brand-profile';
import { COPY_KINDS, copyBrandImages, copyFromBrand, listCopySource } from './brand-copy';
import { setDefaultBrand, startBrandFrom } from './brand-start';
import { createBrand, createBusiness, deleteBrand, getBrand, listBrands, listMyBusinesses, markMovedOut, updateBrand } from './service';

export * from './service';

function brandParam(c: Context<AppEnv>): number {
  const id = Number(c.req.param('id'));
  if (!Number.isSafeInteger(id) || id <= 0) throw new NotFoundError('Brand', c.req.param('id'));
  return id;
}

/** R56: the domains a brand's From address may use: the Ledger sender's, and any in MAIL_DOMAINS. */
function senderDomains(c: Context<AppEnv>): string[] {
  return allowedSenderDomains(c.env.MAIL_FROM ?? '', c.env.MAIL_DOMAINS);
}

function parseIds(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((n): n is number => Number.isSafeInteger(n)) : [];
  } catch {
    return [];
  }
}

const startFromInput = z.object({ startFrom: z.number().int().positive().nullish() });
/** R57: copy chosen items of one kind from another brand. */
const copyFromInput = z.object({
  sourceBrandId: z.number().int().positive(),
  kind: z.enum(COPY_KINDS),
  ids: z.array(z.number().int().positive()).min(1, 'Tick at least one item to copy.').max(500),
});
const copySourceQuery = z.object({ source: z.coerce.number().int().positive(), kind: z.enum(COPY_KINDS) });
/** R57: Profile saved after "Copy from another brand" brings that brand's logo and signature image. */
const imagesFromInput = z.object({ imagesFrom: z.number().int().positive().nullish() });

const text = z.string().trim().max(4000).nullable().optional();
/**
 * R56: the brand-level values Settings writes, each optional. Empty text clears the value. The
 * signature image has its own upload route.
 */
const identityInput = z
  .object({
    bankDetails: text,
    paymentInstructions: text,
    paymentMethodIds: z.array(z.number().int().positive()).max(50).optional(),
    paymentLinkStripe: text,
    paymentLinkPaypal: text,
    senderName: text,
    senderEmail: text,
    replyTo: text,
    bccEmails: text,
    textDocumentEmail: text,
    textReminderEmail: text,
    textContractEmail: text,
    textWhatsapp: text,
  })
  .strict() satisfies z.ZodType<Partial<Record<BrandValueKey, unknown>>>;

async function body(c: Context<AppEnv>): Promise<unknown> {
  const text = await c.req.text();
  try {
    return text ? (JSON.parse(text) as unknown) : {};
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

const newBusinessInput = z.object({
  entityType: z.enum(['osek_patur', 'osek_murshe', 'company']),
  nameEn: z.string().trim().min(1),
  nameHe: z.string().trim().min(1),
  taxId: z
    .string()
    .trim()
    .refine((v) => isValidIsraeliId(v), 'Enter a valid Israeli ID or company number (9 digits).'),
  addressEn: z.string().trim().min(1),
  addressHe: z.string().trim().nullish(),
});

const optionalText = z.string().trim().max(500).nullish();
const movedOutInput = z.object({ confirmName: z.string().max(300), note: z.string().trim().max(1000).nullish() });
const brandInput = z.object({
  nameEn: z.string().trim().max(200).optional(),
  nameHe: z.string().trim().max(200).optional(),
  taglineEn: optionalText,
  taglineHe: optionalText,
  email: optionalText,
  phone: optionalText,
  website: optionalText,
  addressEn: optionalText,
  addressHe: optionalText,
  active: z.boolean().optional(),
});

/** B3, R52: the one-עוסק rule, unless a licensed build's edition hook offers other types. */
async function addableTypes(env: AppEnv['Bindings']) {
  return (await newBusinessTypesFor(env)) ?? (await allowedNewBusinessTypes(env.DB));
}

/**
 * R24 Phase B: /api/businesses. Listing is open to every signed-in person (the top-bar switcher).
 * Adding a business and managing brands are owner actions, in Settings > Businesses and Brands.
 */
export function createBusinessesModule(documentsOptions: DocumentsModuleOptions = {}): ModuleDef {
  const r = new Hono<AppEnv>();

  r.get('/', requireRole('owner', 'assistant', 'accountant'), async (c) =>
    c.json({
      current: businessIdOf(c),
      businesses: await listMyBusinesses(c.env.DB, c.get('user')),
      // B3: the types Add business offers. Only an owner adds one.
      addableTypes: isLedgerAdmin(c.get('user')) ? await addableTypes(c.env) : [],
    }),
  );

  // B4: Add business. The new business starts פטור, then a מורשה or a company runs the
  // `registered` switch for that business, so it is VAT registered from its first day.
  // R48: a Ledger-wide action. Single edition: any owner, as before. Firm edition: Ledger admins.
  r.post('/', requireLedgerAdmin(), async (c) => {
    // R52: a Ledger that ran as a firm keeps its walls without the firm licence, but adds no business.
    if (await firmLocked(c.env)) throw new DomainError('addon_required', 'Adding a business needs the firm licence. Ask MTN to renew it.', 402);
    const input = newBusinessInput.parse(await body(c));
    const user = c.get('user');
    const actor = actorFrom(c);
    const id = await createBusiness(c.env.DB, actor, user, input, await addableTypes(c.env));
    if (input.entityType !== 'osek_patur') {
      await switchToMurshe(
        c.env,
        { documentsOptions },
        {
          kind: 'registered',
          effectiveDate: todayIsrael(),
          reason: null,
          repriceDrafts: false,
          target: input.entityType === 'company' ? 'company' : 'osek_murshe',
          businessId: id,
        },
        { ...user, businessId: id, role: 'owner', businesses: [...user.businesses, { id, role: 'owner' }] },
        { ...actor, businessId: id },
      );
    }
    return c.json({ businessId: id }, 201);
  });

  // R48 task 5: Mark as moved out. Ledger admins, typed confirmation, after a complete export.
  r.post('/:id/moved-out', requireLedgerAdmin(), async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isSafeInteger(id) || !c.get('user').businesses.some((b) => b.id === id)) throw new NotFoundError('Business', c.req.param('id'));
    // R80: only an owner of the business itself may mark it moved out.
    if (!c.get('user').businesses.some((b) => b.id === id && b.role === 'owner')) throw new ForbiddenError('Only an owner of that business can do this.');
    const input = movedOutInput.parse(await body(c));
    await markMovedOut(c.env.DB, actorFrom(c), id, input, hasCompleteExport);
    return c.json({ businesses: await listMyBusinesses(c.env.DB, c.get('user')) });
  });

  r.get('/brands', requireFeature('income_documents'), async (c) => c.json({ brands: await listBrands(c.env.DB, businessIdOf(c)) }));

  // R56: "Start from" copies another brand's values, payment methods, services, templates and designs.
  r.post('/brands', requireRole('owner'), async (c) => {
    const raw = await body(c);
    const { startFrom } = startFromInput.parse(raw);
    if (startFrom) await getBrand(c.env.DB, startFrom, businessIdOf(c));
    const id = await createBrand(c.env.DB, actorFrom(c), brandInput.parse(raw));
    const copied = startFrom ? await startBrandFrom(c.env.DB, actorFrom(c), id, startFrom) : null;
    return c.json({ brandId: id, copied, brands: await listBrands(c.env.DB, businessIdOf(c)) }, 201);
  });

  // R56: a brand's own brand-level values, and the default brand's values a field shows greyed when empty.
  r.get('/brands/:id/identity', requireRole('owner'), async (c) => {
    const id = brandParam(c);
    const businessId = businessIdOf(c);
    const brand = await getBrand(c.env.DB, id, businessId);
    const defId = await defaultBrandId(c.env.DB, businessId);
    const own = await brandOwnValues(c.env.DB, businessId, id);
    const fallback = defId !== null && defId !== id ? await brandOwnValues(c.env.DB, businessId, defId) : null;
    const def = await brandProfile(c.env.DB, businessId, defId);
    return c.json({
      brandId: id,
      isDefault: brand.is_default === 1,
      defaultName: def.nameEn || def.nameHe,
      own: { ...own, paymentMethodIds: parseIds(own.paymentMethodIds) },
      fallback: fallback ? { ...fallback, paymentMethodIds: parseIds(fallback.paymentMethodIds) } : null,
      senderDomains: senderDomains(c),
    });
  });

  r.put('/brands/:id/identity', requireRole('owner'), async (c) => {
    const id = brandParam(c);
    const patch = identityInput.parse(await body(c));
    await updateBrandIdentity(c.env.DB, actorFrom(c), id, patch, senderDomains(c));
    return c.json({ own: await brandOwnValues(c.env.DB, businessIdOf(c), id) });
  });

  r.delete('/brands/:id', requireRole('owner'), async (c) => {
    await deleteBrand(c.env.DB, actorFrom(c), brandParam(c));
    return c.json({ brands: await listBrands(c.env.DB, businessIdOf(c)) });
  });

  r.post('/brands/:id/default', requireRole('owner'), async (c) => {
    await setDefaultBrand(c.env.DB, actorFrom(c), brandParam(c));
    return c.json({ brands: await listBrands(c.env.DB, businessIdOf(c)) });
  });

  // R57: the source brand's items of one kind, each marked when this brand already has its name.
  r.get('/brands/:id/copy-from', requireRole('owner'), async (c) => {
    await getBrand(c.env.DB, brandParam(c), businessIdOf(c));
    const q = copySourceQuery.parse({ source: c.req.query('source'), kind: c.req.query('kind') });
    return c.json({ items: await listCopySource(c.env.DB, businessIdOf(c), brandParam(c), q.source, q.kind) });
  });

  // R57: copy the ticked items. Each copy is a new, independent item of this brand.
  r.post('/brands/:id/copy-from', requireRole('owner'), async (c) => {
    await getBrand(c.env.DB, brandParam(c), businessIdOf(c));
    const input = copyFromInput.parse(await body(c));
    const copied = await copyFromBrand(c.env.DB, actorFrom(c), brandParam(c), input.sourceBrandId, input.kind, input.ids);
    return c.json({ copied }, 201);
  });

  r.patch('/brands/:id', requireRole('owner'), async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isSafeInteger(id) || id <= 0) throw new NotFoundError('Brand', c.req.param('id'));
    const raw = await body(c);
    await updateBrand(c.env.DB, actorFrom(c), id, brandInput.parse(raw));
    const { imagesFrom } = imagesFromInput.parse(raw);
    if (imagesFrom) await copyBrandImages(c.env.DB, actorFrom(c), id, imagesFrom);
    return c.json({ brands: await listBrands(c.env.DB, businessIdOf(c)) });
  });

  return { name: 'businesses', basePath: '/businesses', routes: r };
}
