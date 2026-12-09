// @vitest-environment node
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { openWith, type PdfJsModule } from './pdfjs';

/** R69: against the real pdf.js, so a version that drops a method fails here and not on screen. */
describe('pdf.js', () => {
  it('opens a document, reads a page and closes without throwing', async () => {
    const made = await PDFDocument.create();
    made.addPage([612, 792]);
    made.addPage([300, 400]);
    const lib = (await import(/* @vite-ignore */ ['pdfjs-dist', 'legacy', 'build', 'pdf.mjs'].join('/'))) as PdfJsModule;
    const doc = await openWith(lib, { data: await made.save() });
    expect(doc.numPages).toBe(2);
    expect(await doc.page(2)).toMatchObject({ width: 300, height: 400 });
    expect(() => doc.destroy()).not.toThrow();
  });
});
