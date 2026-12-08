import { apiGet } from './client';
import { apiSend } from '../features/documents/api';

export type EntityType = 'osek_patur' | 'osek_murshe' | 'company';

export interface BusinessSummary {
  id: number;
  nameEn: string;
  nameHe: string;
  taxId: string | null;
  entityType: EntityType;
  role: 'owner' | 'assistant' | 'accountant';
  /** R48: a client that moved to its own Ledger. Read-only here. */
  status?: 'active' | 'moved_out';
}

export interface BusinessList {
  current: number;
  businesses: BusinessSummary[];
  /** The types Add business offers. Empty for anyone but an owner. */
  addableTypes: EntityType[];
}

export const fetchBusinesses = () => apiGet<BusinessList>('/businesses');

export interface NewBusinessInput {
  entityType: EntityType;
  nameEn: string;
  nameHe: string;
  taxId: string;
  addressEn: string;
  addressHe?: string | null;
}

export const createBusiness = (input: NewBusinessInput) => apiSend<{ businessId: number }>('POST', '/businesses', input);

export interface Brand {
  id: number;
  business_id: number;
  name_en: string;
  name_he: string;
  tagline_en: string | null;
  tagline_he: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address_en: string | null;
  address_he: string | null;
  is_default: number;
  active: number;
}

export interface BrandInput {
  nameEn?: string;
  nameHe?: string;
  taglineEn?: string | null;
  taglineHe?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  addressEn?: string | null;
  addressHe?: string | null;
  active?: boolean;
}

export const fetchBrands = () => apiGet<{ brands: Brand[] }>('/businesses/brands');
/** R56: `startFrom` copies that brand's values, payment methods, services, templates and designs. */
export const createBrand = (input: BrandInput & { startFrom?: number | null }) =>
  apiSend<{ brandId: number; brands: Brand[]; copied: { paymentMethods: number; services: number; templates: number; designs: number } | null }>(
    'POST',
    '/businesses/brands',
    input,
  );
export const setDefaultBrand = (id: number) => apiSend<{ brands: Brand[] }>('POST', `/businesses/brands/${id}/default`);

/** R57: an unused brand that is not the default. A brand in use answers 409: turn it off instead. */
export const deleteBrand = (id: number) => apiSend<{ brands: Brand[] }>('DELETE', `/businesses/brands/${id}`);

/** R56: the brand-level values a brand holds itself. Empty: it uses the default brand's. */
export interface BrandValues {
  signatureR2Key: string | null;
  bankDetails: string | null;
  paymentInstructions: string | null;
  paymentMethodIds: number[];
  paymentLinkStripe: string | null;
  paymentLinkPaypal: string | null;
  senderName: string | null;
  senderEmail: string | null;
  replyTo: string | null;
  bccEmails: string | null;
  textDocumentEmail: string | null;
  textReminderEmail: string | null;
  textContractEmail: string | null;
  textWhatsapp: string | null;
}
export type BrandValueKey = keyof BrandValues;

export interface BrandIdentity {
  brandId: number;
  isDefault: boolean;
  /** The default brand's name, for "Using MTN's value". */
  defaultName: string;
  own: BrandValues;
  /** The default brand's own values. Null for the default brand itself. */
  fallback: BrandValues | null;
  /** The domains a From address may use. */
  senderDomains: string[];
}

export const fetchBrandIdentity = (id: number) => apiGet<BrandIdentity>(`/businesses/brands/${id}/identity`);
export const saveBrandIdentity = (id: number, patch: Partial<Omit<BrandValues, 'signatureR2Key'>>) =>
  apiSend<{ own: BrandValues }>('PUT', `/businesses/brands/${id}/identity`, patch);
/** R57: `imagesFrom` brings that brand's logo and signature image along with the save. */
export const updateBrand = (id: number, input: BrandInput & { imagesFrom?: number | null }) => apiSend<{ brands: Brand[] }>('PATCH', `/businesses/brands/${id}`, input);

/** R57: the lists "Copy from another brand" works on. */
export type CopyKind = 'paymentMethods' | 'services' | 'workOrderServices' | 'templates' | 'designs';
export interface CopyItem {
  id: number;
  name: string;
  /** This brand already has an item of this name. It starts unticked. */
  alreadyHere: boolean;
}
export const fetchCopySource = (id: number, sourceBrandId: number, kind: CopyKind) =>
  apiGet<{ items: CopyItem[] }>(`/businesses/brands/${id}/copy-from?source=${sourceBrandId}&kind=${kind}`);
export const copyFromBrand = (id: number, sourceBrandId: number, kind: CopyKind, ids: number[]) =>
  apiSend<{ copied: { kind: CopyKind; ids: number[] } }>('POST', `/businesses/brands/${id}/copy-from`, { sourceBrandId, kind, ids });
