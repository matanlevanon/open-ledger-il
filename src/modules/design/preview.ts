import { z } from 'zod';
import { first } from '../../core/db';
import { ValidationError } from '../../core/errors';
import { printedIdentity } from '../businesses/service';
import { renderContract } from '../contracts/render';
import type { FieldDef } from '../contracts/types';
import { imageDataUri } from '../pdf/signature-image';
import { renderDocument } from '../pdf/render';
import { fetchBusiness } from '../pdf/store';
import type { RenderDocument } from '../pdf/types';
import { imageKey, putOnce, sha256Bytes } from './assets';
import { prepareDesign } from './render';
import { DESIGN_GROUPS, type DesignGroup, type DesignSpec, designSpec } from './schema';

/**
 * R50 task 4: the live preview on the design page. A sample document of the chosen group, with
 * the business's own header, rendered as HTML through the same renderer as a real PDF. No PDF, no
 * Browser Rendering minutes, unless the owner asks for a sample PDF.
 */

export const previewInput = z
  .object({
    spec: designSpec,
    group: z.enum(DESIGN_GROUPS),
    lang: z.enum(['en', 'he']),
  })
  .strict();
export type PreviewInput = z.infer<typeof previewInput>;

/** The sample type per group. Patur figures, so the sample needs no VAT rate. */
const SAMPLE_TYPE: Record<Exclude<DesignGroup, 'contracts'>, string> = { quotes: 'QT', requests: 'PR', tax: '400' };

async function sampleDocument(db: D1Database, files: R2Bucket, businessId: number, group: Exclude<DesignGroup, 'contracts'>, lang: 'en' | 'he'): Promise<RenderDocument> {
  const code = SAMPLE_TYPE[group];
  const type = await first<{ name_en: string; name_he: string; kind: string }>(db, 'SELECT name_en, name_he, kind FROM document_types WHERE code = ?', code);
  const business = await fetchBusiness(db, businessId, null, null, files);
  const he = lang === 'he';
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: 0,
    seriesId: code,
    type: code,
    typeNameEn: type?.name_en ?? code,
    typeNameHe: type?.name_he ?? code,
    kind: type?.kind ?? 'quote',
    number: null,
    numberText: '0000',
    status: 'draft',
    legalMode: 'patur',
    langVariant: he ? 'bilingual' : 'en',
    date: today,
    issuanceDate: today,
    currency: 'ILS',
    fxRate: null,
    fxRateDate: null,
    fxRateLabel: null,
    subtotalMinor: 480000,
    vatRateBp: null,
    vatAmountMinor: 0,
    totalMinor: 480000,
    totalIlsMinor: null,
    allocationNumber: null,
    printNote: null,
    notes: he ? 'מסמך לדוגמה. הוא לא הופק.' : 'A sample document. It was not issued.',
    paymentInstructions: null,
    paymentMethods: [],
    isOriginal: true,
    source: null,
    lines: [
      { position: 1, descriptionEn: 'Strategy workshop', descriptionHe: 'סדנת אסטרטגיה', detailEn: 'Two sessions', detailHe: 'שני מפגשים', quantityMilli: 1000, unitPriceMinor: 300000, discountMinor: 0, lineTotalMinor: 300000 },
      { position: 2, descriptionEn: 'Monthly report', descriptionHe: 'דוח חודשי', detailEn: null, detailHe: null, quantityMilli: 3000, unitPriceMinor: 60000, discountMinor: 0, lineTotalMinor: 180000 },
    ],
    payments: [],
    client: { nameEn: 'Sample Client Ltd', nameHe: 'לקוח לדוגמה בע"מ', companyId: null, vatNumber: null, country: 'IL', foreignResident: false, addressEn: '1 Sample Street, Tel Aviv', addressHe: 'רחוב הדוגמה 1, תל אביב' },
    business,
  };
}

const SAMPLE_FIELDS: FieldDef[] = [
  { key: 'client_name', kind: 'client', source: 'name', labelEn: 'Client', labelHe: 'לקוח', required: true, options: [], multiple: false, allowOther: false } as FieldDef,
  { key: 'client_signature', kind: 'signature', party: 'client', labelEn: 'Client signature', labelHe: 'חתימת הלקוח', required: true, options: [], multiple: false, allowOther: false } as FieldDef,
];
const SAMPLE_BODY = {
  en: '# Services agreement\n\nBetween us and {{client_name}}.\n\n:::labels\n| Term | Twelve months |\n| Fee | Monthly, in advance |\n\n## Scope\n\n- Strategy and planning\n- Monthly report\n\n{{client_signature}}',
  he: '# הסכם שירותים\n\nבינינו לבין {{client_name}}.\n\n:::labels\n| תקופה | שנים עשר חודשים |\n| תשלום | חודשי, מראש |\n\n## היקף\n\n- אסטרטגיה ותכנון\n- דוח חודשי\n\n{{client_signature}}',
};

/** The preview HTML for one group and language with an unsaved spec. */
export async function previewHtml(db: D1Database, files: R2Bucket, businessId: number, input: PreviewInput): Promise<string> {
  const design = await prepareDesign(db, files, businessId, { id: 0, hash: 'preview', spec: input.spec as DesignSpec });
  if (input.group === 'contracts') {
    const identity = await printedIdentity(db, businessId, null);
    return renderContract({
      title: input.lang === 'he' ? 'הסכם לדוגמה' : 'Sample agreement',
      kind: 'contract',
      language: input.lang,
      bodyEn: SAMPLE_BODY.en,
      bodyHe: SAMPLE_BODY.he,
      fields: SAMPLE_FIELDS,
      values: { client_name: input.lang === 'he' ? 'לקוח לדוגמה בע"מ' : 'Sample Client Ltd' },
      identity: { nameEn: identity.nameEn, nameHe: identity.nameHe, logoDataUri: await imageDataUri(files, identity.logoR2Key) },
      mode: 'preview',
      design,
    }).html;
  }
  const doc = await sampleDocument(db, files, businessId, input.group, input.lang);
  return renderDocument({ ...doc, design }, 'client');
}

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** A background image upload: PNG or JPG by its bytes, 5 MB at most. Stored once by hash. */
export async function uploadImage(files: R2Bucket, bytes: Uint8Array): Promise<{ sha256: string; type: 'image/png' | 'image/jpeg' }> {
  if (bytes.byteLength === 0) throw new ValidationError('Choose an image file.');
  if (bytes.byteLength > IMAGE_MAX_BYTES) throw new ValidationError('The image is over 5 MB. Save it smaller and try again.');
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!png && !jpeg) throw new ValidationError('Upload a PNG or JPG image.');
  const type = png ? 'image/png' : 'image/jpeg';
  const ref = { sha256: await sha256Bytes(bytes), type } as const;
  await putOnce(files, imageKey(ref), bytes, type);
  return ref;
}
