import { z } from 'zod';
import { CURRENCY_CODES } from '../../core/money';

/** R25: contracts and work orders. Field model, values and row shapes. */

export const TEMPLATE_KINDS = ['contract', 'work_order'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export const CONTRACT_LANGUAGES = ['en', 'he', 'both'] as const;
export type ContractLanguage = (typeof CONTRACT_LANGUAGES)[number];

export const CONTRACT_STATUSES = ['draft', 'sent', 'viewed', 'signed', 'declined', 'expired', 'void'] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const CONTRACT_ORIGINS = ['ledger', 'external'] as const;
export type ContractOrigin = (typeof CONTRACT_ORIGINS)[number];

export const LINK_DAYS = [7, 14, 30] as const;
export const DEFAULT_LINK_DAYS = 14;

export const SERVICE_MODELS = ['fixed_fee', 'monthly_retainer', 'milestones'] as const;
export type ServiceModel = (typeof SERVICE_MODELS)[number];

export const MODEL_LABELS: Record<ServiceModel, { en: string; he: string }> = {
  fixed_fee: { en: 'Fixed fee', he: 'מחיר קבוע' },
  monthly_retainer: { en: 'Monthly retainer', he: 'ריטיינר חודשי' },
  milestones: { en: 'Milestones', he: 'אבני דרך' },
};

export const FIELD_KINDS = ['client', 'business', 'owner_input', 'signer_input', 'signature', 'signed_date', 'choice'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** Where a `client` field reads from. */
export const CLIENT_SOURCES = ['name', 'name_en', 'name_he', 'tax_id', 'address', 'address_en', 'address_he', 'contact_name', 'contact_email', 'contact_phone', 'email'] as const;
/** Where a `business` field reads from: the business and the contract's brand (R53), else its default brand. */
export const BUSINESS_SOURCES = ['name', 'name_en', 'name_he', 'legal_name', 'tax_id', 'address', 'address_en', 'address_he', 'email', 'phone', 'website'] as const;
export const OWNER_INPUT_TYPES = ['text', 'multiline', 'money', 'date', 'number'] as const;
export const SIGNER_INPUT_TYPES = ['name', 'role', 'text', 'date'] as const;
export const PARTIES = ['owner', 'client'] as const;
export type Party = (typeof PARTIES)[number];
/** What a field feeds when a signed work order becomes a draft pro forma. */
export const MAPS_TO = ['amount', 'currency', 'start_date', 'description'] as const;
/** R25b: what a field means beyond its kind. */
export const FIELD_ROLES = ['terms_date'] as const;

const key = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{0,47}$/, 'A field key uses lowercase letters, digits and underscores, and starts with a letter.');

export const choiceOption = z.object({
  value: z.string().trim().regex(/^[a-z0-9_]{1,40}$/),
  labelEn: z.string().trim().max(300).default(''),
  labelHe: z.string().trim().max(300).default(''),
  /** The option has its own free-text box, for example "On milestones: ___". */
  freeText: z.boolean().default(false),
});

export const fieldDef = z.object({
  key,
  labelEn: z.string().trim().max(200).default(''),
  labelHe: z.string().trim().max(200).default(''),
  kind: z.enum(FIELD_KINDS),
  required: z.boolean().default(false),
  /** `signature` and `signed_date`: whose signature or date. */
  party: z.enum(PARTIES).nullish(),
  /** `client` and `business`: the attribute it reads. */
  source: z.string().trim().max(40).nullish(),
  /** `owner_input` and `signer_input`: the input type. */
  inputType: z.string().trim().max(20).nullish(),
  /** `choice`: the options, single or multiple, with an "Other" free-text option. */
  options: z.array(choiceOption).max(40).default([]),
  multiple: z.boolean().default(false),
  allowOther: z.boolean().default(false),
  /** `choice` bound to Settings > Contract templates > Services: the scope picker. */
  binding: z.enum(['services']).nullish(),
  /** A starting value for `owner_input`, for example the 14 in "within [14] days". */
  defaultValue: z.string().max(2000).nullish(),
  mapsTo: z.enum(MAPS_TO).nullish(),
  /** R25b: `terms_date` marks the work order field that holds the date the Standard Terms were signed. */
  role: z.enum(FIELD_ROLES).nullish(),
});
export type FieldDef = z.infer<typeof fieldDef>;

export const templateInput = z.object({
  name: z.string().trim().min(1, 'Name the template.').max(200),
  kind: z.enum(TEMPLATE_KINDS),
  bodyEn: z.string().max(200_000).default(''),
  bodyHe: z.string().max(200_000).default(''),
  fields: z.array(fieldDef).max(200).default([]),
  active: z.boolean().default(true),
  /** R53: the brand this template's contracts start with. Null: the default brand. Absent: unchanged. */
  brandId: z.number().int().positive().nullish(),
  /** R65: a reminder line shown in the Attachments section, like "Attach the accepted quote". No files. Absent: unchanged. */
  attachmentReminder: z.string().trim().max(300).nullish(),
});
export type TemplateInput = z.infer<typeof templateInput>;

export const serviceInput = z.object({
  nameEn: z.string().trim().max(200).default(''),
  nameHe: z.string().trim().max(200).default(''),
  model: z.enum(SERVICE_MODELS).default('fixed_fee'),
  modelLabelEn: z.string().trim().max(100).nullish(),
  modelLabelHe: z.string().trim().max(100).nullish(),
  descriptionEn: z.string().trim().max(1000).default(''),
  descriptionHe: z.string().trim().max(1000).default(''),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true),
  items: z
    .array(
      z.object({
        id: z.number().int().positive().nullish(),
        labelEn: z.string().trim().max(500).default(''),
        labelHe: z.string().trim().max(500).default(''),
        active: z.boolean().default(true),
      }),
    )
    .max(60)
    .default([]),
});
export type ServiceInput = z.infer<typeof serviceInput>;

/** R54: create asks where, as for document line services. `allBrands` copies it, items too. */
export const serviceCreateInput = serviceInput.extend({
  brandIds: z.array(z.number().int().positive()).min(1).max(50).optional(),
  allBrands: z.boolean().optional(),
});

/** R54: `brandId` moves a work order service to another active brand. */
export const serviceUpdateInput = serviceInput.extend({ brandId: z.number().int().positive().optional() });
export type ServiceUpdateInput = z.infer<typeof serviceUpdateInput>;

/** A money value typed by the owner: integer minor units and a currency. */
export const moneyValue = z.object({
  amountMinor: z.number().int().refine(Number.isSafeInteger),
  currency: z.enum(CURRENCY_CODES as [string, ...string[]]),
});
export type MoneyValue = z.infer<typeof moneyValue>;

/** One ticked service on a Work Order, with the names and items copied in at the time. */
export const scopeService = z.object({
  serviceId: z.number().int().positive(),
  nameEn: z.string().max(200).default(''),
  nameHe: z.string().max(200).default(''),
  modelEn: z.string().max(100).default(''),
  modelHe: z.string().max(100).default(''),
  descriptionEn: z.string().max(1000).default(''),
  descriptionHe: z.string().max(1000).default(''),
  items: z.array(z.object({ itemId: z.number().int().positive(), labelEn: z.string().max(500).default(''), labelHe: z.string().max(500).default('') })).max(60).default([]),
  other: z.string().trim().max(1000).nullish(),
  note: z.string().trim().max(2000).nullish(),
  fee: moneyValue.nullish(),
});
export type ScopeService = z.infer<typeof scopeService>;

export const scopeValue = z.object({ services: z.array(scopeService).max(30).default([]) });
export type ScopeValue = z.infer<typeof scopeValue>;

/** A `choice` field not bound to services: the picked options and their free text. */
export const choiceValue = z.object({
  // R68: one text per blank of the option label, in order. A single string is an older value, the first blank.
  selected: z
    .array(z.object({ value: z.string().max(40), text: z.union([z.string().trim().max(1000), z.array(z.string().trim().max(1000)).max(20)]).nullish() }))
    .max(40)
    .default([]),
  other: z.string().trim().max(1000).nullish(),
});
export type ChoiceValue = z.infer<typeof choiceValue>;

/** Values by field key. Strings for text fields, objects for money, choice and scope. */
export type FieldValue = string | MoneyValue | ScopeValue | ChoiceValue | null;
export type FieldValues = Record<string, FieldValue>;

export const signerInput = z.object({ name: z.string().trim().min(1, 'Add the signer name.').max(200), email: z.string().trim().email(), phone: z.string().trim().max(40).nullish() });

export const contractInput = z.object({
  clientId: z.number().int().positive(),
  templateId: z.number().int().positive(),
  /** R25b: a work order's first engagement includes a contract-kind template, printed before it. */
  includeTemplateId: z.number().int().positive().nullish(),
  title: z.string().trim().max(200).nullish(),
  language: z.enum(CONTRACT_LANGUAGES).default('en'),
  values: z.record(z.string(), z.unknown()).default({}),
  signer: z.object({ name: z.string().trim().max(200).nullish(), email: z.string().trim().max(200).nullish(), phone: z.string().trim().max(40).nullish() }).default({}),
  linkDays: z.union([z.literal(7), z.literal(14), z.literal(30)]).default(DEFAULT_LINK_DAYS),
  ownerSign: z.boolean().default(false),
  /** R53: the brand the contract prints under. Null: the default brand. Absent: the template's, else the client's. */
  brandId: z.number().int().positive().nullish(),
});
export type ContractInput = z.infer<typeof contractInput>;

export interface TemplateRow {
  id: number;
  business_id: number;
  name: string;
  kind: TemplateKind;
  current_version: number;
  active: number;
  /** R28: 'external' marks the hidden template a contract signed elsewhere points at. */
  origin: ContractOrigin;
  /** R53: the brand its contracts start with. Null: the default brand. */
  brand_id?: number | null;
  /** R65: the reminder line for the Attachments section. */
  attachment_reminder?: string | null;
  /** R67: 'pdf' for a saved PDF with its field layout. 'pdf_base' is the hidden template of fresh uploads. */
  format?: 'text' | 'pdf' | 'pdf_base';
  pdf_r2_key?: string | null;
  pdf_sha256?: string | null;
  pdf_file_name?: string | null;
  pdf_size_bytes?: number | null;
  pdf_page_count?: number | null;
  pdf_pages_json?: string | null;
  pdf_fields_json?: string | null;
  pdf_doc_kind?: 'contract' | 'terms' | 'work_order' | null;
  created_at: string;
  updated_at: string;
}

export interface TemplateVersionRow {
  id: number;
  template_id: number;
  business_id: number;
  version: number;
  name: string;
  kind: TemplateKind;
  body_en: string;
  body_he: string;
  fields_json: string;
  created_by: number | null;
  created_at: string;
}

export interface ContractRow {
  id: number;
  /** R50: the design snapshot ({ id, hash, spec }) taken at send. Null renders today's look. */
  design_json?: string | null;
  /** R53: the brand it prints, mails and signs under. Null: the default brand. Fixed at send. */
  brand_id?: number | null;
  business_id: number;
  client_id: number;
  template_id: number;
  template_version: number;
  included_template_id: number | null;
  included_template_version: number | null;
  kind: TemplateKind;
  title: string;
  language: ContractLanguage;
  field_values_json: string;
  signer_values_json: string | null;
  status: ContractStatus;
  signer_name: string | null;
  signer_email: string | null;
  signer_phone: string | null;
  link_days: number;
  owner_sign: number;
  owner_signed_at: string | null;
  owner_signed_by: number | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  viewed_at: string | null;
  signed_at: string | null;
  declined_at: string | null;
  decline_reason: string | null;
  expires_at: string | null;
  void_at: string | null;
  sent_pdf_r2_key: string | null;
  sent_pdf_sha256: string | null;
  signed_pdf_r2_key: string | null;
  signed_pdf_sha256: string | null;
  signed_content_sha256: string | null;
  identity_method: 'email_code' | 'link_only' | null;
  linked_document_id: number | null;
  unsigned_alerted_at: string | null;
  /** R28: 'external' for a contract signed outside the Ledger and filed with its PDF. */
  origin: ContractOrigin;
  /** R60: 1 prints the work order before its included terms. 0 on contracts sent before R60. */
  work_order_first?: number;
  /** R67: 'upload' for a contract made from the owner's own PDF. */
  source?: 'template' | 'upload';
  doc_kind?: 'contract' | 'terms' | 'work_order' | null;
  upload_r2_key?: string | null;
  upload_sha256?: string | null;
  upload_file_name?: string | null;
  upload_size_bytes?: number | null;
  upload_page_count?: number | null;
  upload_pages_json?: string | null;
  upload_fields_json?: string;
}

export interface ContractEventRow {
  id: number;
  contract_id: number;
  business_id: number;
  kind: string;
  actor_email: string | null;
  actor_role: string | null;
  ip: string | null;
  user_agent: string | null;
  details_json: string | null;
  created_at: string;
}

export interface CodeRow {
  id: number;
  contract_id: number;
  code_hash: string;
  sent_to: string;
  expires_at: string;
  attempts: number;
  confirmed_at: string | null;
  superseded: number;
  created_at: string;
}

export const CODE_TTL_MS = 15 * 60 * 1000;
/** A new code waits this long after the last one, so slow inboxes are not flooded. */
export const CODE_COOLDOWN_MS = 60 * 1000;
export const CODE_MAX_TRIES = 5;
/** A dashboard line once a contract sits sent and unsigned this long. */
export const UNSIGNED_AFTER_DAYS = 7;
/** A dashboard line when the link ends within this many days. */
export const EXPIRING_WITHIN_DAYS = 2;
/** Largest signature image accepted from the signing page. */
export const MAX_SIGNATURE_BYTES = 400_000;

/** R65: the token that prints the list of appendices. Not a field: it needs no field definition. */
export const ATTACHMENTS_TOKEN = 'attachments';
/** R65: largest PDF accepted as an attachment, and the most attachments on one contract. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 20;
/** R65: how the client signed a package with more than one signature place. */
export const SIGNATURE_MODES = ['all', 'each'] as const;
export type SignatureMode = (typeof SIGNATURE_MODES)[number];

export interface ContractAttachmentRow {
  id: number;
  contract_id: number;
  business_id: number;
  position: number;
  title: string;
  source: 'upload' | 'document';
  document_id: number | null;
  r2_key: string;
  file_name: string | null;
  size_bytes: number;
  page_count: number;
  sha256: string;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// R67: your own PDF for signature
// ---------------------------------------------------------------------------

export const CONTRACT_SOURCES = ['template', 'upload'] as const;
export type ContractSource = (typeof CONTRACT_SOURCES)[number];

/** What the owner calls an uploaded document. Terms are stored with kind 'contract'. */
export const DOC_KINDS = ['contract', 'terms', 'work_order'] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export const kindOfDoc = (d: DocKind): TemplateKind => (d === 'work_order' ? 'work_order' : 'contract');

/** R67: the largest uploaded PDF and its most pages. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_UPLOAD_PAGES = 50;
export const MAX_UPLOAD_FIELDS = 200;

/** R67: what a placed field is. */
export const UPLOAD_FIELD_KINDS = ['client_signature', 'client_name', 'date_signed', 'client_initials', 'text', 'my_signature'] as const;
export type UploadFieldKind = (typeof UPLOAD_FIELD_KINDS)[number];

const fraction = z.number().min(0).max(1);

/**
 * R67: one field placed on the uploaded PDF. Position and size are fractions of the page as shown
 * (top-left origin, rotation applied), so they hold at any zoom.
 */
export const uploadField = z
  .object({
    id: z.string().regex(/^[a-z0-9]{1,16}$/, 'A field id uses lowercase letters and digits.'),
    kind: z.enum(UPLOAD_FIELD_KINDS),
    page: z.number().int().min(0).max(MAX_UPLOAD_PAGES - 1),
    x: fraction,
    y: fraction,
    w: z.number().min(0.01).max(1),
    h: z.number().min(0.005).max(1),
    /** A text box: what the client sees above it on the signing page. */
    label: z.string().trim().max(120).nullish(),
    /** A text box: the client must fill it. */
    required: z.boolean().default(false),
  })
  .refine((f) => f.x + f.w <= 1.0001 && f.y + f.h <= 1.0001, 'A field must sit inside its page.');
export type UploadField = z.infer<typeof uploadField>;

/** One page of an uploaded PDF as shown, in points. */
export interface UploadPage {
  w: number;
  h: number;
}

/** R67: what the owner sets on a draft made from an upload. The PDF itself changes through its own route. */
export const uploadDraftInput = z.object({
  title: z.string().trim().min(1, 'Add a title.').max(200),
  docKind: z.enum(DOC_KINDS),
  language: z.enum(['en', 'he']).default('en'),
  signer: z.object({ name: z.string().trim().max(200).nullish(), email: z.string().trim().max(200).nullish(), phone: z.string().trim().max(40).nullish() }).default({}),
  linkDays: z.union([z.literal(7), z.literal(14), z.literal(30)]).default(DEFAULT_LINK_DAYS),
  brandId: z.number().int().positive().nullish(),
  fields: z.array(uploadField).max(MAX_UPLOAD_FIELDS).default([]),
});
export type UploadDraftInput = z.infer<typeof uploadDraftInput>;
