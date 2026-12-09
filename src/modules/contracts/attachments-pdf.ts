import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { ValidationError } from '../../core/errors';
import { APPENDIX_LINK_PREFIX } from './render';

/**
 * R65: the attachments of a contract package, merged into its PDF.
 *
 * The renderer prints one cover page per appendix, its heading a link to APPENDIX_LINK_PREFIX + n.
 * This step finds each cover page by that link, removes the link's action so nothing on the page
 * is clickable, and inserts the attachment's own pages right after the cover. The pages are copied
 * as they are: never re-rendered, never redrawn.
 */

function uriOf(annot: PDFDict): string | null {
  const action = annot.lookup(PDFName.of('A'));
  if (!(action instanceof PDFDict)) return null;
  const uri = action.lookup(PDFName.of('URI'));
  if (uri instanceof PDFString || uri instanceof PDFHexString) return uri.decodeText();
  return null;
}

/**
 * The cover page of each appendix, by number from 1. The link stays as an inert annotation: the
 * tagged PDF's structure tree may point at it, and a dangling reference makes Adobe Reader repair
 * the file and call a certified contract changed.
 */
function takeCovers(doc: PDFDocument): Map<number, number> {
  const covers = new Map<number, number>();
  doc.getPages().forEach((page, index) => {
    const annots = page.node.Annots();
    if (!annots) return;
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookup(i);
      if (!(annot instanceof PDFDict)) continue;
      if (annot.lookup(PDFName.of('Subtype')) !== PDFName.of('Link')) continue;
      const uri = uriOf(annot);
      if (!uri || !uri.startsWith(APPENDIX_LINK_PREFIX)) continue;
      const n = Number(uri.slice(APPENDIX_LINK_PREFIX.length));
      if (Number.isInteger(n) && n > 0 && !covers.has(n)) covers.set(n, index);
      annot.delete(PDFName.of('A'));
    }
  });
  return covers;
}

/** Loads an attachment, or says why it cannot be one. */
export async function loadAttachmentPdf(bytes: Uint8Array): Promise<PDFDocument> {
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) throw new ValidationError('Attach a PDF file.');
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/encrypt/i.test(message)) throw new ValidationError('This PDF has a password or is locked. Save it without the lock and attach it again.');
    throw new ValidationError('This PDF could not be read. Save it again as PDF and attach it again.');
  }
  if (doc.isEncrypted) throw new ValidationError('This PDF has a password or is locked. Save it without the lock and attach it again.');
  if (doc.getPageCount() === 0) throw new ValidationError('This PDF has no pages.');
  return doc;
}

/**
 * Inserts each attachment's pages after its cover page. Attachments are in list order: the first
 * is Appendix A, cover link 1. A contract without covers comes back unchanged.
 */
export async function mergeAppendices(pdf: Uint8Array, attachments: Uint8Array[]): Promise<Uint8Array> {
  if (attachments.length === 0) return pdf;
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const covers = takeCovers(doc);
  if (covers.size !== attachments.length) throw new Error(`appendix covers: found ${covers.size}, expected ${attachments.length}`);
  // From the last appendix to the first, so the cover pages before it keep their place.
  for (let n = attachments.length; n >= 1; n--) {
    const src = await loadAttachmentPdf(attachments[n - 1]!);
    const copied = await doc.copyPages(src, src.getPageIndices());
    let at = covers.get(n)! + 1;
    for (const page of copied) {
      // The copied page belongs to no structure tree here. Its form widgets belong to no form.
      page.node.delete(PDFName.of('StructParents'));
      const annots = page.node.Annots();
      if (annots) {
        const kept = annots.asArray().filter((ref) => {
          const a = doc.context.lookup(ref);
          if (!(a instanceof PDFDict)) return false;
          a.delete(PDFName.of('StructParent'));
          return a.lookup(PDFName.of('Subtype')) !== PDFName.of('Widget');
        });
        page.node.set(PDFName.of('Annots'), doc.context.obj(kept) as PDFArray);
      }
      doc.insertPage(at++, page);
    }
  }
  return doc.save({ updateFieldAppearances: false, useObjectStreams: false });
}

/** R65: every signature widget of the named fields: field name and page, in page order. */
export async function signatureWidgetPages(pdf: Uint8Array, names: string[]): Promise<{ name: string; page: number }[]> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const pages = doc.getPages();
  const out: { name: string; page: number }[] = [];
  for (const [field] of doc.catalog.getOrCreateAcroForm().getAllFields()) {
    const dict = field.dict;
    if (dict.lookup(PDFName.of('FT')) !== PDFName.of('Sig')) continue;
    const t = dict.lookup(PDFName.of('T'));
    const name = t instanceof PDFString || t instanceof PDFHexString ? t.decodeText() : '';
    if (!names.includes(name)) continue;
    const kids = dict.lookup(PDFName.of('Kids'));
    const widgets = kids instanceof PDFArray ? kids.asArray().map((k) => doc.context.lookup(k) as PDFDict) : [dict];
    for (const w of widgets) out.push({ name, page: pages.findIndex((p) => p.ref === w.get(PDFName.of('P'))) });
  }
  // The field step keeps a field's widgets later pages first. Page order, the order within a page kept.
  return out.sort((a, b) => a.page - b.page);
}
