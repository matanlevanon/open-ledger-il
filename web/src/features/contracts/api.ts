import { ApiError, type ApiErrorBody, apiGet } from '../../api/client';
import { apiSend } from '../documents/api';

/** R25: /api/contracts. */

export type TemplateKind = 'contract' | 'work_order';
export type ContractLanguage = 'en' | 'he' | 'both';
export type ContractStatus = 'draft' | 'sent' | 'viewed' | 'signed' | 'declined' | 'expired' | 'void';
export type FieldKind = 'client' | 'business' | 'owner_input' | 'signer_input' | 'signature' | 'signed_date' | 'choice';

export interface ChoiceOption {
  value: string;
  labelEn: string;
  labelHe: string;
  freeText: boolean;
}

export interface FieldDef {
  key: string;
  labelEn: string;
  labelHe: string;
  kind: FieldKind;
  required: boolean;
  party?: 'owner' | 'client' | null;
  source?: string | null;
  inputType?: string | null;
  options: ChoiceOption[];
  multiple: boolean;
  allowOther: boolean;
  binding?: 'services' | null;
  defaultValue?: string | null;
  mapsTo?: 'amount' | 'currency' | 'start_date' | 'description' | null;
  /** R25b: the work order field that holds the date the Standard Terms were signed. */
  role?: 'terms_date' | null;
}

/** R25b: the Standard Terms printed before a work order. */
export interface IncludedTemplate {
  id: number;
  name: string;
  version: number;
}

export interface TemplateSection {
  key: string;
  label: string;
  optional: boolean;
}

export interface Template {
  id: number;
  name: string;
  kind: TemplateKind;
  version: number;
  active: boolean;
  bodyEn: string;
  bodyHe: string;
  fields: FieldDef[];
  /** R50: the sections the bodies declare. The contract form keeps or drops each optional one. */
  sections?: TemplateSection[];
  fieldCount: number;
  usedCount: number;
  updatedAt: string;
  /** R53: the brand its contracts start with. Null: the default brand. Older servers leave it out. */
  brandId?: number | null;
  /** R65: a reminder line for the Attachments section. No files on templates. */
  attachmentReminder?: string | null;
  /** R67: 'pdf' for a saved PDF with its field layout. Older servers leave it out. */
  format?: 'text' | 'pdf';
  pdf?: { fileName: string; pageCount: number; sha256: string; docKind: DocKind; fieldCount: number } | null;
}

/** R67: what an uploaded PDF is. Terms sign as a contract. */
export type DocKind = 'contract' | 'terms' | 'work_order';
export const DOC_KINDS: DocKind[] = ['contract', 'terms', 'work_order'];

export type UploadFieldKind = 'client_signature' | 'client_name' | 'date_signed' | 'client_initials' | 'text' | 'my_signature';
export const UPLOAD_FIELD_KINDS: UploadFieldKind[] = ['client_signature', 'client_name', 'date_signed', 'client_initials', 'text', 'my_signature'];

/** R67: a field placed on an uploaded PDF. Position and size are fractions of the page as shown. */
export interface UploadField {
  id: string;
  kind: UploadFieldKind;
  /** From 0. */
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string | null;
  required: boolean;
}

export interface UploadInfo {
  docKind: DocKind;
  fileName: string;
  sizeBytes: number;
  pageCount: number;
  sha256: string;
  /** Each page's shown size in points. */
  pages: { w: number; h: number }[];
  fields: UploadField[];
}

export interface UploadDraftInput {
  title: string;
  docKind: DocKind;
  language: 'en' | 'he';
  signer: { name?: string | null; email?: string | null; phone?: string | null };
  linkDays: 7 | 14 | 30;
  brandId?: number | null;
  fields: UploadField[];
}

export interface TemplateInput {
  name: string;
  kind: TemplateKind;
  bodyEn: string;
  bodyHe: string;
  fields: FieldDef[];
  active: boolean;
  /** R53: null is the default brand. Absent: unchanged. */
  brandId?: number | null;
  /** R65: the reminder line. Absent: unchanged. */
  attachmentReminder?: string | null;
}

export interface ServiceItem {
  id: number;
  labelEn: string;
  labelHe: string;
  active: boolean;
}

export interface Service {
  id: number;
  nameEn: string;
  nameHe: string;
  model: 'fixed_fee' | 'monthly_retainer' | 'milestones';
  modelLabelEn: string;
  modelLabelHe: string;
  descriptionEn: string;
  descriptionHe: string;
  sortOrder: number;
  active: boolean;
  /** R54: the brand this service belongs to. */
  brandId?: number | null;
  items: ServiceItem[];
}

export interface ServiceInput {
  nameEn: string;
  nameHe: string;
  model: Service['model'];
  modelLabelEn?: string | null;
  modelLabelHe?: string | null;
  descriptionEn: string;
  descriptionHe: string;
  sortOrder: number;
  active: boolean;
  items: { id?: number | null; labelEn: string; labelHe: string; active: boolean }[];
  /** R54, create only: one brand or more, or all brands. */
  brandIds?: number[];
  allBrands?: boolean;
  /** R54, update only: move to this brand. */
  brandId?: number;
}

export interface Money {
  amountMinor: number;
  currency: string;
}

/** The scope picker value the editor sends. The server copies names and labels in. */
export interface ScopeEntry {
  serviceId: number;
  itemIds: number[];
  other?: string | null;
  note?: string | null;
  fee?: Money | null;
}

export interface ChoiceValue {
  /** R68: one text per ___ in the option label. A single string is an older value, the first blank. */
  selected: { value: string; text?: string | string[] | null }[];
  other?: string | null;
}

export type FieldValue = string | Money | { services: unknown[] } | ChoiceValue | null;
export type FieldValues = Record<string, FieldValue>;

export interface ContractSummary {
  id: number;
  title: string;
  kind: TemplateKind;
  templateName: string;
  status: ContractStatus;
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  expiresAt: string | null;
  signerEmail: string | null;
  /** R28: 'external' for a contract signed outside the Ledger. Older servers leave it out. */
  origin?: 'ledger' | 'external';
  /** R53: the brand it prints under. Null: the default brand. Older servers leave it out. */
  brandId?: number | null;
}

/** R28: what the owner entered for a contract signed elsewhere. */
export interface ExternalRecord {
  signerName: string | null;
  signerRole: string | null;
  signerEmail: string | null;
  signedDate: string;
  startDate: string | null;
  endDate: string | null;
  fee: string | null;
  notes: string | null;
}

export interface ContractEvent {
  id: number;
  kind: string;
  label: string;
  actor: string | null;
  role: string | null;
  ip: string | null;
  userAgent: string | null;
  at: string;
}

export interface ContractOverview {
  services: { name: string; model: string; items: string[]; other: string | null; note: string | null; fee: string | null }[];
  terms: { key: string; label: string; value: string }[];
  signedBy: { name: string; role: string; at: string; ip: string | null; device: string; identity: 'email_code' | 'link_only' | null } | null;
  ownerSignedAt: string | null;
}

export interface ContractDetail extends ContractSummary {
  overview?: ContractOverview;
  clientId: number;
  clientName: string;
  templateId: number;
  templateVersion: number;
  includedTemplate: IncludedTemplate | null;
  language: ContractLanguage;
  values: FieldValues;
  signerValues: Record<string, string> | null;
  fields: FieldDef[];
  signer: { name: string | null; email: string | null; phone: string | null };
  linkDays: number;
  ownerSign: boolean;
  declineReason: string | null;
  sentSha256: string | null;
  signedSha256: string | null;
  identityMethod: 'email_code' | 'link_only' | null;
  linkedDocumentId: number | null;
  events: ContractEvent[];
  external?: ExternalRecord | null;
  /** R65: the appendices, in order. Older servers leave it out. */
  attachments?: Attachment[];
  /** R65: the template's reminder line, like "Attach the accepted quote". */
  attachmentReminder?: string | null;
  /** R67: 'upload' for your own PDF. Older servers leave it out. */
  source?: 'template' | 'upload';
  upload?: UploadInfo | null;
}

/** R65: a PDF agreed earlier, attached to the package as an appendix. */
export interface Attachment {
  id: number;
  position: number;
  /** "Appendix A". */
  name: string;
  /** "נספח א". */
  nameHe: string;
  title: string;
  source: 'upload' | 'document';
  documentId: number | null;
  fileName: string | null;
  sizeBytes: number;
  pageCount: number;
  sha256: string;
}

/** R65: a final document of the same client, for the picker. */
export interface AttachmentCandidate {
  id: number;
  type: string;
  typeName: string;
  number: number | null;
  date: string;
  totalMinor: number;
  currency: string;
  ready: boolean;
}

export interface ContractInput {
  clientId: number;
  templateId: number;
  includeTemplateId?: number | null;
  title?: string | null;
  language: ContractLanguage;
  values: Record<string, unknown>;
  signer: { name?: string | null; email?: string | null; phone?: string | null };
  linkDays: 7 | 14 | 30;
  ownerSign: boolean;
  /** R53: the brand it prints under. Null: the default brand. Absent: the template's, else the client's. */
  brandId?: number | null;
}

export interface NewDefaults {
  templateId: number;
  /** R53: the template's brand, else the client's home brand. Null: the default brand. */
  brandId?: number | null;
  templateVersion: number;
  includedTemplate: IncludedTemplate | null;
  kind: TemplateKind;
  title: string;
  fields: FieldDef[];
  values: FieldValues;
  signer: { name: string; email: string; phone: string };
  linkDays: number[];
  ownerSignature: boolean;
  emailReady: boolean;
}

export interface SendResult {
  url: string;
  whatsappUrl: string;
  expiresAt: string;
  emailed: boolean;
  sha256: string;
}

export const contractsApi = {
  templates: () => apiGet<{ templates: Template[] }>('/contracts/templates'),
  createTemplate: (input: TemplateInput) => apiSend<{ template: Template }>('POST', '/contracts/templates', input),
  updateTemplate: (id: number, input: TemplateInput) => apiSend<{ template: Template }>('PUT', `/contracts/templates/${id}`, input),
  /** R57: "<name> (copy)" at version 1, with the same kind, brand, text and fields. */
  duplicateTemplate: (id: number) => apiSend<{ template: Template }>('POST', `/contracts/templates/${id}/duplicate`),
  /** R57: refused with 409 in_use when a contract was made from it. */
  removeTemplate: (id: number) => apiSend<{ deleted: true }>('DELETE', `/contracts/templates/${id}`),
  removeService: (id: number) => apiSend<{ services: Service[] }>('DELETE', `/contracts/services/${id}`),
  /** R57: a draft only. A sent contract is voided instead. */
  remove: (id: number) => apiSend<{ deleted: true }>('DELETE', `/contracts/${id}`),
  services: (all = false) => apiGet<{ services: Service[] }>(`/contracts/services${all ? '?all=1' : ''}`),
  createService: (input: ServiceInput) => apiSend<{ services: Service[] }>('POST', '/contracts/services', input),
  updateService: (id: number, input: ServiceInput) => apiSend<{ services: Service[] }>('PUT', `/contracts/services/${id}`, input),
  forClient: (clientId: number) => apiGet<{ contracts: ContractSummary[] }>(`/contracts/clients/${clientId}`),
  defaults: (clientId: number, templateId: number, includeTemplateId?: number | null) =>
    apiGet<NewDefaults>(`/contracts/new?clientId=${clientId}&templateId=${templateId}${includeTemplateId ? `&includeTemplateId=${includeTemplateId}` : ''}`),
  get: (id: number) =>
    apiGet<{ contract: ContractDetail; currentTemplateVersion: number; currentFields: FieldDef[]; emailReady: boolean; ownerSignature: boolean }>(`/contracts/${id}`),
  create: (input: ContractInput) => apiSend<{ contract: ContractDetail }>('POST', '/contracts', input),
  update: (id: number, input: ContractInput) => apiSend<{ contract: ContractDetail }>('PUT', `/contracts/${id}`, input),
  send: (id: number, channel: 'email' | 'link') => apiSend<SendResult>('POST', `/contracts/${id}/send`, { channel }),
  remind: (id: number, channel: 'email' | 'link') => apiSend<SendResult>('POST', `/contracts/${id}/remind`, { channel }),
  void: (id: number, reason: string | null) => apiSend<{ contract: ContractDetail }>('POST', `/contracts/${id}/void`, { reason }),
  proforma: (id: number) => apiSend<{ documentId: number }>('POST', `/contracts/${id}/proforma`, {}),
  uploadExternal: (form: FormData) => postForm<{ contract: ContractDetail }>('/contracts/external', form),
  pdfUrl: (id: number, which: 'sent' | 'signed', download = false) => `/api/contracts/${id}/pdf?which=${which}${download ? '&download=1' : ''}`,
  // R65: attachments.
  attachments: (id: number) => apiGet<{ attachments: Attachment[] }>(`/contracts/${id}/attachments`),
  attachmentCandidates: (id: number) => apiGet<{ documents: AttachmentCandidate[] }>(`/contracts/${id}/attachments/candidates`),
  uploadAttachment: (id: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return postForm<{ attachments: Attachment[] }>(`/contracts/${id}/attachments`, form);
  },
  attachDocument: (id: number, documentId: number) => apiSend<{ attachments: Attachment[] }>('POST', `/contracts/${id}/attachments`, { documentId }),
  renameAttachment: (id: number, aid: number, title: string) => apiSend<{ attachments: Attachment[] }>('PUT', `/contracts/${id}/attachments/${aid}`, { title }),
  reorderAttachments: (id: number, ids: number[]) => apiSend<{ attachments: Attachment[] }>('PUT', `/contracts/${id}/attachments/order`, { ids }),
  removeAttachment: (id: number, aid: number) => apiSend<{ attachments: Attachment[] }>('DELETE', `/contracts/${id}/attachments/${aid}`),
  attachmentUrl: (id: number, aid: number) => `/api/contracts/${id}/attachments/${aid}/file`,
  // R67: your own PDF.
  startUpload: (input: { clientId: number; brandId: number | null; docKind: DocKind; title: string; language: 'en' | 'he'; file: File }) => {
    const form = new FormData();
    form.append('clientId', String(input.clientId));
    if (input.brandId) form.append('brandId', String(input.brandId));
    form.append('docKind', input.docKind);
    form.append('title', input.title);
    form.append('language', input.language);
    form.append('file', input.file);
    return postForm<{ contract: ContractDetail }>('/contracts/upload', form);
  },
  fromPdfTemplate: (clientId: number, templateId: number) => apiSend<{ contract: ContractDetail }>('POST', '/contracts/from-pdf-template', { clientId, templateId }),
  saveUpload: (id: number, input: UploadDraftInput) => apiSend<{ contract: ContractDetail }>('PUT', `/contracts/${id}/upload`, input),
  replacePdf: (id: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return postForm<{ cleared: number; contract: ContractDetail }>(`/contracts/${id}/upload/pdf`, form);
  },
  uploadFileUrl: (id: number) => `/api/contracts/${id}/upload/file`,
  saveAsTemplate: (id: number, name: string) => apiSend<{ template: Template }>('POST', `/contracts/${id}/save-template`, { name }),
};

/** A multipart POST. The JSON client sets a JSON content type, so the upload goes direct. */
async function postForm<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api${path}`, { method: 'POST', body: form, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, err?.error.code ?? 'http_error', err?.error.message ?? 'Upload failed.', err?.error.details);
  }
  return (await res.json()) as T;
}

/** The preview is HTML, so it skips the JSON client. */
export async function fetchPreview(input: ContractInput, contractId: number | null = null): Promise<string> {
  // R65: a saved draft previews with its attachments.
  const body = contractId ? { ...input, contractId } : input;
  const res = await fetch('/api/contracts/preview', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/html' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? 'The preview failed.');
  }
  return res.text();
}
