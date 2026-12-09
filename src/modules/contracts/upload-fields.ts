import { inReadingOrder, isClientMark, uploadFieldName } from './upload-pdf';
import type { ContractRow, FieldDef, UploadField, UploadPage } from './types';

/**
 * R67: what an uploaded PDF's placed fields mean to the rest of the Ledger. The signing page, the
 * send checks and the evidence read a list of field definitions, as for a template contract. This
 * file makes that list from the layout, one definition per form field.
 */

export interface UploadLayout {
  fields: UploadField[];
  pages: UploadPage[];
}

export function layoutOf(row: Pick<ContractRow, 'upload_fields_json' | 'upload_pages_json'>): UploadLayout {
  const parse = <T>(text: string | null | undefined, fallback: T): T => {
    try {
      return text ? (JSON.parse(text) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  return { fields: parse<UploadField[]>(row.upload_fields_json, []), pages: parse<UploadPage[]>(row.upload_pages_json, []) };
}

const def = (d: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({
  labelEn: '',
  labelHe: '',
  required: false,
  options: [],
  multiple: false,
  allowOther: false,
  ...d,
});

/** The field definitions of an upload contract, in reading order of their first place. */
export function uploadFieldDefs(fields: UploadField[]): FieldDef[] {
  const out: FieldDef[] = [];
  const seen = new Set<string>();
  for (const f of inReadingOrder(fields)) {
    const key = uploadFieldName(f);
    if (seen.has(key)) continue;
    seen.add(key);
    switch (f.kind) {
      case 'client_signature':
        out.push(def({ key, kind: 'signature', party: 'client', labelEn: 'Signature', labelHe: 'חתימה' }));
        break;
      case 'client_initials':
        out.push(def({ key, kind: 'signature', party: 'client', labelEn: 'Initials', labelHe: 'ראשי תיבות' }));
        break;
      case 'my_signature':
        out.push(def({ key, kind: 'signature', party: 'owner', labelEn: 'My signature', labelHe: 'החתימה שלי' }));
        break;
      case 'client_name':
        out.push(def({ key, kind: 'signer_input', inputType: 'name', required: true, labelEn: 'Full name', labelHe: 'שם מלא' }));
        break;
      case 'date_signed':
        out.push(def({ key, kind: 'signed_date', party: 'client', labelEn: 'Date signed', labelHe: 'תאריך החתימה' }));
        break;
      case 'text':
        out.push(def({ key, kind: 'signer_input', inputType: 'text', required: f.required, labelEn: f.label || 'Text', labelHe: f.label || 'טקסט' }));
        break;
    }
  }
  return out;
}

/** One place the client signs on an uploaded PDF: a signature or initials field, in reading order. */
export interface UploadPlace {
  key: string;
  index: number;
  kind: 'client_signature' | 'client_initials';
  /** Page number, from 1. */
  page: number;
}

export function uploadPlaces(fields: UploadField[]): UploadPlace[] {
  const seen = new Map<string, number>();
  return inReadingOrder(fields.filter((f) => isClientMark(f.kind))).map((f) => {
    const key = uploadFieldName(f);
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    return { key, index, kind: f.kind as UploadPlace['kind'], page: f.page + 1 };
  });
}

/** Checks a layout against its pages: every field on a page that exists, ids unique. Drops nothing. */
export function checkLayout(fields: UploadField[], pageCount: number): string | null {
  const ids = new Set<string>();
  for (const f of fields) {
    if (ids.has(f.id)) return 'Two fields share an id. Reload the page and try again.';
    ids.add(f.id);
    if (f.page >= pageCount) return `A field sits on page ${f.page + 1}, and the PDF has ${pageCount} pages.`;
  }
  return null;
}
