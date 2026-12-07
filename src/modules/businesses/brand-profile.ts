import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { first, nowIso, stmt, transaction } from '../../core/db';
import { NotFoundError, ValidationError } from '../../core/errors';

/**
 * R56: a brand is a full business identity. Everything a client sees resolves here, for
 * documents, contracts and work orders, PDFs, emails, WhatsApp, reminders, recurring runs and the
 * public signing page. No other code reads these values from the business or from `settings`
 * (test/modules/businesses/brand-profile-readers.test.ts fails when one does).
 *
 * The order for each value: the brand's own, then the default brand's, never an empty print.
 * The printed name, tagline, logo and contact block end on the business's own value, as before
 * R56, since the business row holds the legal name and address. The entity keeps the legal name,
 * tax ID, numbering, tax and the PDF certifying signature.
 */

export interface MessageTexts {
  documentEmail: string | null;
  reminderEmail: string | null;
  contractEmail: string | null;
  whatsapp: string | null;
}

export interface BrandProfile {
  /** The brand the values came from. The default brand when none was given, null when the business has none. */
  brandId: number | null;
  nameEn: string;
  nameHe: string;
  taglineEn: string | null;
  taglineHe: string | null;
  logoR2Key: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  addressEn: string | null;
  addressHe: string | null;
  /** The owner's signature image printed on documents and contracts. */
  signatureR2Key: string | null;
  bankDetails: string | null;
  paymentInstructions: string | null;
  /** The payment methods a new document of this brand starts with. */
  paymentMethodIds: number[];
  paymentLinks: { stripe: string | null; paypal: string | null };
  /** The display name in From. */
  senderName: string;
  /** The From address. Null: the Ledger's configured sender. */
  senderEmail: string | null;
  replyTo: string | undefined;
  /** Blind copies on every document email. */
  bcc: string[];
  texts: MessageTexts;
}

type Row = Record<string, string | number | null>;

const IDENTITY = ['name_en', 'name_he', 'tagline_en', 'tagline_he', 'logo_r2_key', 'email', 'phone', 'website', 'address_en', 'address_he'] as const;

/** The brand-level columns a brand holds beyond its profile. Settings writes them through `updateBrandIdentity`. */
export const BRAND_VALUE_COLUMNS = {
  signatureR2Key: 'signature_r2_key',
  bankDetails: 'bank_details',
  paymentInstructions: 'payment_instructions',
  paymentMethodIds: 'payment_method_ids',
  paymentLinkStripe: 'payment_link_stripe',
  paymentLinkPaypal: 'payment_link_paypal',
  senderName: 'sender_name',
  senderEmail: 'sender_email',
  replyTo: 'reply_to',
  bccEmails: 'bcc_emails',
  textDocumentEmail: 'text_document_email',
  textReminderEmail: 'text_reminder_email',
  textContractEmail: 'text_contract_email',
  textWhatsapp: 'text_whatsapp',
} as const;
export type BrandValueKey = keyof typeof BRAND_VALUE_COLUMNS;

const filled = (v: string | number | null | undefined): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v);
  return s.trim() === '' ? null : s;
};

const firstOf = (...values: (string | number | null | undefined)[]): string | null => {
  for (const v of values) {
    const f = filled(v);
    if (f !== null) return f;
  }
  return null;
};

function parseIds(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isSafeInteger(n) && (n as number) > 0) : [];
  } catch {
    return [];
  }
}

export function splitAddresses(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes('@'));
}

const isAddress = (s: string | null): s is string => s !== null && s.includes('@');

/** The default brand's id, or null when the business has none. */
export async function defaultBrandId(db: D1Database, businessId: number): Promise<number | null> {
  const row = await first<{ id: number }>(db, 'SELECT id FROM brands WHERE business_id = ? AND is_default = 1', businessId);
  return row?.id ?? null;
}

/** Every brand-level value for one brand of one business. A null brand is the default brand. */
export async function brandProfile(db: D1Database, businessId: number, brandId: number | null): Promise<BrandProfile> {
  const business = await first<Row>(db, `SELECT ${IDENTITY.join(', ')} FROM businesses WHERE id = ?`, businessId);
  const def = await first<Row>(db, 'SELECT * FROM brands WHERE business_id = ? AND is_default = 1', businessId);
  const own =
    brandId === null || (def && Number(def.id) === brandId)
      ? def
      : ((await first<Row>(db, 'SELECT * FROM brands WHERE id = ? AND business_id = ?', brandId, businessId)) ?? def);
  const isDefault = own === def;
  const chain = (col: string) => firstOf(own?.[col], def?.[col]);
  const identity = (col: (typeof IDENTITY)[number]) => firstOf(own?.[col], def?.[col], business?.[col]);

  const nameEn = identity('name_en') ?? '';
  const nameHe = identity('name_he') ?? '';
  const replyTo = [filled(own?.reply_to), isDefault ? null : filled(own?.email), filled(def?.reply_to), filled(business?.email)].find(isAddress);

  return {
    brandId: own ? Number(own.id) : null,
    nameEn,
    nameHe,
    taglineEn: identity('tagline_en'),
    taglineHe: identity('tagline_he'),
    logoR2Key: identity('logo_r2_key'),
    email: identity('email'),
    phone: identity('phone'),
    website: identity('website'),
    addressEn: identity('address_en'),
    addressHe: identity('address_he'),
    signatureR2Key: chain('signature_r2_key'),
    bankDetails: chain('bank_details'),
    paymentInstructions: chain('payment_instructions'),
    paymentMethodIds: parseIds(chain('payment_method_ids')),
    paymentLinks: { stripe: chain('payment_link_stripe'), paypal: chain('payment_link_paypal') },
    // The From name is the brand's own: an Open Ledger IL email never goes out under MTN's name.
    senderName: filled(own?.sender_name) ?? (nameEn.trim() || nameHe.trim() || 'Your supplier'),
    senderEmail: chain('sender_email'),
    replyTo,
    bcc: splitAddresses(chain('bcc_emails')),
    texts: {
      documentEmail: chain('text_document_email'),
      reminderEmail: chain('text_reminder_email'),
      contractEmail: chain('text_contract_email'),
      whatsapp: chain('text_whatsapp'),
    },
  };
}

/** The values one brand holds itself, unresolved, for Settings. Empty means it uses the default brand's. */
export async function brandOwnValues(db: D1Database, businessId: number, brandId: number): Promise<Record<BrandValueKey, string | null>> {
  const row = await first<Row>(db, 'SELECT * FROM brands WHERE id = ? AND business_id = ?', brandId, businessId);
  if (!row) throw new NotFoundError('Brand', brandId);
  return Object.fromEntries(Object.entries(BRAND_VALUE_COLUMNS).map(([key, col]) => [key, filled(row[col])])) as Record<BrandValueKey, string | null>;
}

/**
 * The domains a brand's From address may use: the domain of the Ledger's sender, and any listed in
 * the MAIL_DOMAINS Worker variable (comma separated). The mail service sends only from a domain it
 * has verified, so any other domain is refused here with a plain message.
 */
export function allowedSenderDomains(mailFrom: string, extra: string | null | undefined): string[] {
  const own = /@([^>\s]+)/.exec(mailFrom)?.[1]?.toLowerCase();
  const listed = (extra ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
  return [...new Set([...(own ? [own] : []), ...listed])];
}

export function assertSenderDomain(address: string, allowed: string[]): void {
  const domain = address.split('@')[1]?.trim().toLowerCase() ?? '';
  if (!address.includes('@') || !allowed.includes(domain)) {
    throw new ValidationError(
      `The mail service sends only from a verified domain (${allowed.join(', ') || 'none set'}). Verify ${domain || 'this domain'} with the mail service first, then add it to MAIL_DOMAINS.`,
    );
  }
}

/** Sets brand-level values on one brand. A null brand id is the default brand. */
export async function updateBrandIdentity(
  db: D1Database,
  actor: AuditActor,
  brandId: number | null,
  patch: Partial<Record<BrandValueKey, string | number[] | null>>,
  senderDomains?: string[],
): Promise<void> {
  const businessId = actorBiz(actor);
  const id = brandId ?? (await defaultBrandId(db, businessId));
  if (id === null) throw new NotFoundError('Brand');
  const exists = await first<{ id: number }>(db, 'SELECT id FROM brands WHERE id = ? AND business_id = ?', id, businessId);
  if (!exists) throw new NotFoundError('Brand', id);
  const sets = (Object.keys(patch) as BrandValueKey[]).filter((k) => k in BRAND_VALUE_COLUMNS && patch[k] !== undefined);
  if (sets.length === 0) return;
  const value = (k: BrandValueKey): string | null => {
    const v = patch[k];
    if (Array.isArray(v)) return v.length > 0 ? JSON.stringify(v) : null;
    return filled(v as string | null);
  };
  const sender = value('senderEmail');
  if (sets.includes('senderEmail') && sender !== null && senderDomains) assertSenderDomain(sender, senderDomains);
  for (const k of ['replyTo', 'senderEmail'] as const) {
    const v = value(k);
    if (sets.includes(k) && v !== null && !isAddress(v)) throw new ValidationError('Enter a full email address.');
  }
  await transaction(db, [
    stmt(
      db,
      `UPDATE brands SET ${sets.map((k) => `${BRAND_VALUE_COLUMNS[k]} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND business_id = ?`,
      ...sets.map(value),
      nowIso(),
      id,
      businessId,
    ),
    auditStatement(db, actor, 'brand.identity_update', 'brand', id, { fields: sets.map((k) => BRAND_VALUE_COLUMNS[k]) }),
  ]);
}

/**
 * Sets one brand-level value without an audit row, for the settings that never had one (the BCC
 * list and the payment links). A null brand id is the default brand. No brand: nothing to set.
 */
export async function setBrandValue(db: D1Database, businessId: number, brandId: number | null, key: BrandValueKey, value: string | null): Promise<void> {
  const id = brandId ?? (await defaultBrandId(db, businessId));
  if (id === null) return;
  await db
    .prepare(`UPDATE brands SET ${BRAND_VALUE_COLUMNS[key]} = ?, updated_at = ? WHERE id = ? AND business_id = ?`)
    .bind(filled(value), nowIso(), id, businessId)
    .run();
}
