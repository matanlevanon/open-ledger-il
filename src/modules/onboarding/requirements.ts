import { first } from '../../core/db';
import { brandProfile } from '../businesses/brand-profile';

/**
 * R75 task 3: everything the Ledger needs to work, one entry per walkthrough step, in order. The
 * walkthrough, the dashboard's Finish setup card, the first-run business check and the installer's
 * type preselection all read this list, so a warning and a gate can never disagree.
 *
 * `stops` names what stops working or prints empty without the step. `gate` names the code that
 * refuses, when there is one. `where` is the Settings tab, as the screen shows it. The screen text
 * for `stops` and `where` is `onboarding.<id>.stops` and `onboarding.<id>.where` in the web app.
 */

export type StepId = 'type' | 'details' | 'ita' | 'branding' | 'payments' | 'bankDetails' | 'taxProfile' | 'bankConnection';

/** What one business holds today, read once for every check. */
export interface BusinessFacts {
  entityType: 'osek_patur' | 'osek_murshe' | 'company';
  nameEn: string;
  nameHe: string;
  taxId: string;
  addressEn: string;
  hasDocuments: boolean;
  itaConnected: boolean;
  hasLogo: boolean;
  hasSignature: boolean;
  activePaymentMethods: number;
  hasBankTransferMethod: boolean;
  bankDetails: string;
  hasTaxProfile: boolean;
  financyConnected: boolean;
  wiseConnected: boolean;
}

export interface Requirement {
  id: StepId;
  /** Required steps warn twice on Skip and count for the Finish setup card. */
  required: boolean;
  /** The fields the step fills. */
  fields: readonly string[];
  /** False when the step does not apply to this business: it is not shown. */
  applies: (b: BusinessFacts) => boolean;
  isComplete: (b: BusinessFacts) => boolean;
  /** The features that stop or print empty without it. */
  stops: readonly string[];
  /** The code that refuses without it. Null: nothing refuses, the documents print without it. */
  gate: string | null;
  /** Settings tab key, as in `/settings?tab=`. Null: its own screen. */
  tab: string | null;
  /** Path the step's Open link goes to. */
  path: string;
}

/** The fields Settings > Business must hold before the business counts as set up. */
export const BUSINESS_DETAIL_FIELDS = ['name_en', 'name_he', 'tax_id', 'address_en'] as const;

const filled = (v: string) => v.trim() !== '';

export const REQUIREMENTS: readonly Requirement[] = [
  {
    id: 'type',
    required: true,
    fields: ['entity_type'],
    applies: () => true,
    // The type always has a value. It counts as chosen once the tax ID is in or a document exists.
    isComplete: (b) => b.hasDocuments || filled(b.taxId),
    stops: ['vat', 'document types', 'ceiling'],
    gate: 'switchBusinessType (locked once documents exist)',
    tab: 'business',
    path: '/settings?tab=business',
  },
  {
    id: 'details',
    required: true,
    fields: [...BUSINESS_DETAIL_FIELDS, 'phone', 'email'],
    applies: () => true,
    isComplete: (b) => filled(b.nameEn) && filled(b.nameHe) && filled(b.taxId) && filled(b.addressEn),
    stops: ['documents'],
    gate: 'assertBusinessReady, setupIncomplete',
    tab: 'business',
    path: '/settings?tab=business',
  },
  {
    id: 'ita',
    required: true,
    fields: ['ita_tokens'],
    // An עוסק פטור issues no tax invoice, so it never needs an allocation number.
    applies: (b) => b.entityType !== 'osek_patur',
    isComplete: (b) => b.itaConnected,
    stops: ['allocation numbers', 'tax invoice PDF and sending above the threshold'],
    gate: 'allocationGate',
    tab: null,
    path: '/ita',
  },
  {
    id: 'branding',
    required: false,
    // Brand values, named as brandProfile names them (R56).
    fields: ['logoR2Key', 'signatureR2Key'],
    applies: () => true,
    isComplete: (b) => b.hasLogo && b.hasSignature,
    stops: [],
    gate: null,
    tab: 'business',
    path: '/settings?tab=business',
  },
  {
    id: 'payments',
    required: true,
    fields: ['payment_methods'],
    applies: () => true,
    isComplete: (b) => b.activePaymentMethods > 0,
    stops: ['how to pay on payment requests and invoices'],
    gate: null,
    tab: 'paymentMethods',
    path: '/settings?tab=paymentMethods',
  },
  {
    id: 'bankDetails',
    required: true,
    fields: ['bankDetails'],
    applies: () => true,
    // A bank transfer payment method carries its own bank details.
    isComplete: (b) => filled(b.bankDetails) || b.hasBankTransferMethod,
    stops: ['bank details on documents'],
    gate: null,
    tab: 'business',
    path: '/settings?tab=business',
  },
  {
    id: 'taxProfile',
    required: true,
    fields: ['business_tax_profile'],
    applies: () => true,
    isComplete: (b) => b.hasTaxProfile,
    stops: ['recognized share of car, phone and home office expenses'],
    gate: null,
    tab: 'business',
    path: '/settings?tab=business',
  },
  {
    id: 'bankConnection',
    required: false,
    fields: ['financy_connection', 'wise_connection'],
    applies: () => true,
    isComplete: (b) => b.financyConnected || b.wiseConnected,
    stops: ['bank activity', 'finance dashboard', 'automatic matching'],
    gate: 'financy_not_connected, wise_not_connected',
    tab: 'expenses',
    path: '/settings?tab=expenses',
  },
];

/** `itaEnv`: the environment ITA_ENV names. Sandbox and production tokens never count for each other. */
export async function businessFacts(db: D1Database, businessId: number, itaEnv: string | null = null): Promise<BusinessFacts> {
  const row = await first<{
    entity_type: BusinessFacts['entityType'];
    name_en: string | null;
    name_he: string | null;
    tax_id: string | null;
    address_en: string | null;
    has_documents: number;
    ita: number;
    methods: number;
    bank_methods: number;
    tax_profile: number;
    financy: number;
    wise: number;
  }>(
    db,
    `SELECT b.entity_type, b.name_en, b.name_he, b.tax_id, b.address_en,
       EXISTS (SELECT 1 FROM documents d WHERE d.business_id = b.id) AS has_documents,
       EXISTS (SELECT 1 FROM ita_tokens t WHERE t.business_id = b.id AND t.status = 'active' AND (? IS NULL OR t.environment = ?)) AS ita,
       (SELECT COUNT(*) FROM payment_methods m WHERE m.business_id = b.id AND m.active = 1) AS methods,
       (SELECT COUNT(*) FROM payment_methods m WHERE m.business_id = b.id AND m.active = 1 AND m.type = 'bank_transfer') AS bank_methods,
       EXISTS (SELECT 1 FROM business_tax_profile p WHERE p.business_id = b.id) AS tax_profile,
       EXISTS (SELECT 1 FROM financy_connection f WHERE f.business_id = b.id AND f.status <> 'disconnected') AS financy,
       EXISTS (SELECT 1 FROM wise_connection w WHERE w.business_id = b.id AND w.status <> 'disconnected') AS wise
     FROM businesses b WHERE b.id = ?`,
    itaEnv,
    itaEnv,
    businessId,
  );
  // The default brand holds the logo, the bank details and the signature image (R56).
  const brand = await brandProfile(db, businessId, null);
  return {
    entityType: row?.entity_type ?? 'osek_patur',
    nameEn: row?.name_en ?? '',
    nameHe: row?.name_he ?? '',
    taxId: row?.tax_id ?? '',
    addressEn: row?.address_en ?? '',
    hasDocuments: !!row?.has_documents,
    itaConnected: !!row?.ita,
    hasLogo: !!brand.logoR2Key,
    hasSignature: !!brand.signatureR2Key,
    activePaymentMethods: row?.methods ?? 0,
    hasBankTransferMethod: (row?.bank_methods ?? 0) > 0,
    bankDetails: brand.bankDetails ?? '',
    hasTaxProfile: !!row?.tax_profile,
    financyConnected: !!row?.financy,
    wiseConnected: !!row?.wise,
  };
}

export interface StepState {
  id: StepId;
  required: boolean;
  complete: boolean;
  tab: string | null;
  path: string;
}

/** The steps that apply to this business, in order, with their state. */
export function stepStates(facts: BusinessFacts): StepState[] {
  return REQUIREMENTS.filter((r) => r.applies(facts)).map((r) => ({ id: r.id, required: r.required, complete: r.isComplete(facts), tab: r.tab, path: r.path }));
}

/** The required steps still open. */
export const missingRequired = (steps: StepState[]): StepId[] => steps.filter((s) => s.required && !s.complete).map((s) => s.id);

/** The empty business detail fields, by column name. The first-run checks read this. */
export function missingDetailFields(row: Record<string, string | null> | null): string[] {
  return BUSINESS_DETAIL_FIELDS.filter((f) => !row?.[f]?.trim());
}
