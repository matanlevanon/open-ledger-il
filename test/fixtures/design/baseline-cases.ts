import { renderContract } from '../../../src/modules/contracts/render';
import { SAMPLE_SEED } from '../../../src/modules/contracts/seed';
import { renderDocument } from '../../../src/modules/pdf/render';
import type { RenderDocument } from '../../../src/modules/pdf/types';
import { sampleRenderDocument } from '../pdf/sample';

/**
 * R50 task 1: every document type, both variants, both languages, draft and final, plus the
 * seeded contract templates in both modes. The hashes in baseline.json were taken from the
 * renderer before R50 changed it. With no design, the output must stay identical to the byte.
 */

const TYPES: [string, string, string, string][] = [
  ['QT', 'quote', 'Quote', 'הצעת מחיר'],
  ['PR', 'demand', 'Payment request', 'דרישת תשלום'],
  ['PF', 'demand', 'Proforma invoice', 'חשבון עסקה'],
  ['300', 'demand', 'Transaction invoice', 'חשבון עסקה'],
  ['332', 'demand', 'Transaction invoice with advance approval', 'חשבון עסקה באישור מראש'],
  ['400', 'receipt', 'Receipt', 'קבלה'],
  ['405', 'credit', 'Credit receipt', 'קבלת זיכוי'],
  ['305', 'invoice', 'Tax invoice', 'חשבונית מס'],
  ['320', 'invoice_receipt', 'Tax invoice receipt', 'חשבונית מס/קבלה'],
  ['330', 'credit_invoice', 'Credit tax invoice', 'חשבונית זיכוי'],
];

export function documentCases(): { name: string; doc: RenderDocument; variant: 'client' | 'filed' }[] {
  const out: { name: string; doc: RenderDocument; variant: 'client' | 'filed' }[] = [];
  for (const [type, kind, en, he] of TYPES) {
    for (const langVariant of ['en', 'bilingual'] as const) {
      for (const status of ['final', 'draft'] as const) {
        for (const variant of ['client', 'filed'] as const) {
          const doc = sampleRenderDocument({
            type,
            seriesId: type,
            kind,
            typeNameEn: en,
            typeNameHe: he,
            langVariant,
            status,
            number: status === 'draft' ? null : 42,
            allocationNumber: type === '305' || type === '320' ? '123456789' : null,
            notes: 'Thank you.',
            totalIlsMinor: type === '400' ? 371200 : null,
            signed: status === 'final',
          });
          out.push({ name: `${type}-${langVariant}-${status}-${variant}`, doc, variant });
        }
      }
    }
  }
  return out;
}

export function documentHtml(c: { doc: RenderDocument; variant: 'client' | 'filed' }): string {
  return renderDocument(c.doc, c.variant);
}

export function contractCases(): { name: string; html: () => string }[] {
  const out: { name: string; html: () => string }[] = [];
  for (const [setName, set] of [['sample', SAMPLE_SEED]] as const) {
    for (const t of set.templates) {
      for (const mode of ['preview', 'pdf'] as const) {
        for (const language of ['en', 'he', 'both'] as const) {
          out.push({
            name: `${setName}-${t.name}-${mode}-${language}`,
            html: () =>
              renderContract({
                title: t.name,
                kind: t.kind,
                language,
                bodyEn: t.bodyEn,
                bodyHe: t.bodyHe,
                fields: t.fields,
                values: {},
                identity: { nameEn: 'Sample Business', nameHe: 'עסק לדוגמה' },
                mode,
              }).html,
          });
        }
      }
    }
  }
  return out;
}
