import {
  PDFArray,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  type PDFPage,
  type PDFRef,
  concatTransformationMatrix,
  degrees,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import { ValidationError } from '../../core/errors';
import type { PdfEngine } from '../pdf/engine';
import { FONT_STACK, fontFaceCss } from '../pdf/fonts';
import { loadAttachmentPdf } from './attachments-pdf';
import { escapeHtml as esc } from './markdown';
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_PAGES, type UploadField, type UploadFieldKind, type UploadPage } from './types';

/**
 * R67: the owner's own PDF, signed in the Ledger.
 *
 * The uploaded pages are never re-rendered. Values are stamped on top: text through the same
 * Chrome engine as every contract (so Hebrew and mixed text lay out right), each value rendered in
 * a box of its field's size and drawn onto the page at the field's place. Signatures become
 * signature fields whose appearance is the signature image. The original content of every page
 * stays as it was, under the stamps.
 */

/** The AcroForm name of each field kind. Text boxes are named per field: text_<id>. */
export const UPLOAD_FIELD_NAMES: Record<Exclude<UploadFieldKind, 'text'>, string> = {
  client_signature: 'sig_client',
  client_initials: 'sig_initials',
  my_signature: 'sig_owner',
  client_name: 'client_name',
  date_signed: 'date_signed',
};

export const uploadFieldName = (f: Pick<UploadField, 'kind' | 'id'>): string => (f.kind === 'text' ? `text_${f.id}` : UPLOAD_FIELD_NAMES[f.kind]);

const SIGNATURE_KINDS: UploadFieldKind[] = ['client_signature', 'client_initials', 'my_signature'];
export const isSignatureKind = (k: UploadFieldKind) => SIGNATURE_KINDS.includes(k);
/** The places the client signs: signatures and initials. */
export const isClientMark = (k: UploadFieldKind) => k === 'client_signature' || k === 'client_initials';

/** Reading order: page, then top to bottom, then left to right. Places and widgets both use it. */
export function inReadingOrder<T extends Pick<UploadField, 'page' | 'x' | 'y'>>(fields: T[]): T[] {
  return [...fields].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
}

function rotationOf(page: PDFPage): number {
  return (((page.getRotation().angle % 360) + 360) % 360) as number;
}

/** A page as shown: the crop box, turned by the page's rotation. */
export function shownSize(page: PDFPage): UploadPage {
  const box = page.getCropBox();
  const rot = rotationOf(page);
  const turned = rot === 90 || rot === 270;
  return { w: Math.round((turned ? box.height : box.width) * 100) / 100, h: Math.round((turned ? box.width : box.height) * 100) / 100 };
}

export interface LoadedUpload {
  doc: PDFDocument;
  pages: UploadPage[];
}

/** Checks an upload: a PDF, not locked, 1 to 50 pages, at most 10 MB. Says why when it is not. */
export async function loadUploadPdf(bytes: Uint8Array): Promise<LoadedUpload> {
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new ValidationError('This PDF is larger than 10 MB. Make it smaller and upload it again.');
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) throw new ValidationError('Upload a PDF file.');
  const doc = await loadAttachmentPdf(bytes);
  const count = doc.getPageCount();
  if (count > MAX_UPLOAD_PAGES) throw new ValidationError(`This PDF has ${count} pages. Upload one with 50 pages or fewer.`);
  return { doc, pages: doc.getPages().map(shownSize) };
}

/** A point on the page as shown (points from the top left) in the page's own coordinates. */
function toUser(page: PDFPage, dx: number, dy: number): { x: number; y: number } {
  const { x: cx, y: cy, width: cw, height: ch } = page.getCropBox();
  switch (rotationOf(page)) {
    case 90:
      return { x: cx + dy, y: cy + dx };
    case 180:
      return { x: cx + cw - dx, y: cy + dy };
    case 270:
      return { x: cx + cw - dy, y: cy + ch - dx };
    default:
      return { x: cx + dx, y: cy + ch - dy };
  }
}

export interface FieldGeometry {
  /** The field in the page's own coordinates: [x1, y1, x2, y2]. */
  rect: [number, number, number, number];
  /** Its size as shown, in points. */
  shown: { w: number; h: number };
  /** Where its shown bottom-left corner falls, in the page's coordinates, and the page's rotation. */
  anchor: { x: number; y: number };
  rotation: number;
}

/** Where a placed field sits on its page. */
export function fieldGeometry(page: PDFPage, f: Pick<UploadField, 'x' | 'y' | 'w' | 'h'>): FieldGeometry {
  const size = shownSize(page);
  const dx = f.x * size.w;
  const dy = f.y * size.h;
  const w = f.w * size.w;
  const h = f.h * size.h;
  const a = toUser(page, dx, dy);
  const b = toUser(page, dx + w, dy + h);
  return {
    rect: [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)],
    shown: { w, h },
    anchor: toUser(page, dx, dy + h),
    rotation: rotationOf(page),
  };
}

function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

/** The signature image as a widget appearance, upright on a rotated page too. */
async function imageAppearance(doc: PDFDocument, bytes: Uint8Array, g: FieldGeometry): Promise<PDFRef> {
  const image = isPng(bytes) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const uw = g.rect[2] - g.rect[0];
  const uh = g.rect[3] - g.rect[1];
  const { w: dw, h: dh } = g.shown;
  const scale = Math.min(dw / image.width, dh / image.height);
  const iw = image.width * scale;
  const ih = image.height * scale;
  // The shown frame's origin inside the box, turned with the page, so the image reads upright.
  const turn: Record<number, [number, number, number, number, number, number]> = {
    0: [1, 0, 0, 1, 0, 0],
    90: [0, 1, -1, 0, uw, 0],
    180: [-1, 0, 0, -1, uw, uh],
    270: [0, -1, 1, 0, 0, uh],
  };
  const m = turn[g.rotation] ?? turn[0]!;
  const stream = doc.context.formXObject(
    [pushGraphicsState(), concatTransformationMatrix(...m), concatTransformationMatrix(iw, 0, 0, ih, (dw - iw) / 2, (dh - ih) / 2), drawObject('Im0'), popGraphicsState()],
    { BBox: [0, 0, uw, uh], Resources: { XObject: { Im0: image.ref } } },
  );
  return doc.context.register(stream);
}

/** Font size for a value in a box of this height, in points. */
function fontSizeFor(kind: UploadFieldKind, h: number): number {
  const size = Math.max(6, Math.min(kind === 'text' ? 11 : 13, h * 0.62));
  return Math.round(size * 10) / 10;
}

/**
 * The stamp of every text value: one A4 page per value, the value in a box of its field's size at
 * the top left. Transparent, so only the text reaches the uploaded page.
 */
export function stampHtml(entries: { kind: UploadFieldKind; value: string; w: number; h: number }[]): string {
  const boxes = entries
    .map(
      (e, i) =>
        `${i > 0 ? '<div class="page-break"></div>' : ''}<div class="v${e.kind === 'text' ? ' wrap' : ''}" dir="auto" style="width:${e.w.toFixed(2)}pt;height:${e.h.toFixed(2)}pt;font-size:${fontSizeFor(e.kind, e.h)}pt">${esc(e.value)}</div>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>stamp</title><style>${fontFaceCss()}
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; background: transparent; }
body { font-family: ${FONT_STACK}; color: #111; }
.page-break { break-before: page; height: 0; margin: 0; padding: 0; }
.v { overflow: hidden; white-space: nowrap; line-height: 1.15; display: flex; align-items: center; unicode-bidi: plaintext; }
.v.wrap { white-space: pre-wrap; overflow-wrap: anywhere; align-items: flex-start; }
</style></head><body>${boxes}</body></html>`;
}

export interface StampOptions {
  /** Text by AcroForm name: client_name, date_signed, text_<id>. Empty or absent: nothing drawn. */
  values: Record<string, string>;
  /** One image for every place of a signature field, by AcroForm name. */
  signatureImages?: Record<string, Uint8Array>;
  /** An image per place, by AcroForm name and the place's rank in reading order. Wins over signatureImages. */
  placeImages?: Record<string, (Uint8Array | undefined)[]>;
  /** True when the field locks (read-only). */
  lock: (name: string) => boolean;
}

/**
 * Stamps the values and signatures on the uploaded PDF and adds a form field at every place. Text
 * fields carry their value and an empty appearance: the stamp already shows it. Returns the bytes.
 */
export async function stampUpload(engine: PdfEngine, original: Uint8Array, fields: UploadField[], opts: StampOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original, { updateMetadata: false });
  const pages = doc.getPages();
  const placed = inReadingOrder(fields).filter((f) => f.page < pages.length);
  const geometry = new Map(placed.map((f) => [f, fieldGeometry(pages[f.page]!, f)]));

  // Text values: one Chrome render for all of them, then each drawn at its field.
  const texts = placed.filter((f) => !isSignatureKind(f.kind) && (opts.values[uploadFieldName(f)] ?? '').trim());
  if (texts.length > 0) {
    const html = stampHtml(texts.map((f) => ({ kind: f.kind, value: opts.values[uploadFieldName(f)]!.trim(), ...geometry.get(f)!.shown })));
    const stamp = await PDFDocument.load(new Uint8Array(await engine.renderPdf(html)), { updateMetadata: false });
    const stampPages = stamp.getPages();
    for (let i = 0; i < texts.length; i++) {
      const src = stampPages[i];
      if (!src) break;
      // A page with no content stream has nothing to draw: an empty value.
      if (!src.node.Contents()) continue;
      const g = geometry.get(texts[i]!)!;
      const top = src.getHeight();
      const embedded = await doc.embedPage(src, { left: 0, bottom: top - g.shown.h, right: g.shown.w, top });
      pages[texts[i]!.page]!.drawPage(embedded, { x: g.anchor.x, y: g.anchor.y, rotate: degrees(g.rotation) });
    }
  }

  const form = doc.getForm();
  const byName = new Map<string, UploadField[]>();
  for (const f of placed) byName.set(uploadFieldName(f), [...(byName.get(uploadFieldName(f)) ?? []), f]);
  for (const [name, list] of byName) {
    if (isSignatureKind(list[0]!.kind)) {
      const fieldDict = doc.context.obj({ FT: 'Sig', T: PDFString.of(name), Kids: [] });
      if (opts.lock(name)) fieldDict.set(PDFName.of('Ff'), PDFNumber.of(1));
      const fieldRef = doc.context.register(fieldDict);
      const kids = fieldDict.lookup(PDFName.of('Kids'), PDFArray);
      for (let rank = 0; rank < list.length; rank++) {
        const f = list[rank]!;
        const g = geometry.get(f)!;
        const page = pages[f.page]!;
        const widget = doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: g.rect, F: 4, P: page.ref, Parent: fieldRef });
        const image = opts.placeImages?.[name]?.[rank] ?? opts.signatureImages?.[name];
        if (image) widget.set(PDFName.of('AP'), doc.context.obj({ N: await imageAppearance(doc, image, g) }));
        const widgetRef = doc.context.register(widget);
        kids.push(widgetRef);
        page.node.addAnnot(widgetRef);
      }
      form.acroForm.addField(fieldRef);
      continue;
    }
    const field = form.createTextField(name);
    if (list[0]!.kind === 'text') field.enableMultiline();
    for (const f of list) {
      const [x1, y1, x2, y2] = geometry.get(f)!.rect;
      field.addToPage(pages[f.page]!, { x: x1, y: y1, width: x2 - x1, height: y2 - y1, borderWidth: 0, borderColor: undefined, backgroundColor: undefined });
    }
    const value = (opts.values[name] ?? '').trim();
    if (value) field.acroField.setValue(PDFHexString.fromText(value));
    if (opts.lock(name)) field.enableReadOnly();
  }
  // As for template contracts: no /NeedAppearances, or a certified PDF reads as changed.
  form.acroForm.dict.delete(PDFName.of('NeedAppearances'));
  return doc.save({ updateFieldAppearances: false, useObjectStreams: false });
}

/** Appends the pages of `extra` after the pages of `base`. */
export async function appendPdf(base: Uint8Array, extra: Uint8Array | null): Promise<Uint8Array> {
  if (!extra) return base;
  const doc = await PDFDocument.load(base, { updateMetadata: false });
  const src = await PDFDocument.load(extra, { updateMetadata: false });
  const copied = await doc.copyPages(src, src.getPageIndices());
  for (const page of copied) {
    // The copied pages belong to no structure tree here.
    page.node.delete(PDFName.of('StructParents'));
    const annots = page.node.Annots();
    if (annots) for (let i = 0; i < annots.size(); i++) (annots.lookup(i) as { delete?: (k: PDFName) => void }).delete?.(PDFName.of('StructParent'));
    doc.addPage(page);
  }
  return doc.save({ updateFieldAppearances: false, useObjectStreams: false });
}
