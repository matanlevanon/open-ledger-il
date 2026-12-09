/**
 * R67: pdf.js, loaded from the app's own static files at /vendor/pdfjs/ (vite.config.ts copies the
 * legacy build there). The field editor draws each page of an uploaded PDF with it. Loaded on
 * demand, so it never weighs on other screens. Tests mock this module.
 */

export const PDFJS_BASE = '/vendor/pdfjs/';

export interface PdfPage {
  /** Size at scale 1, in points, rotation applied. */
  width: number;
  height: number;
  render(canvas: HTMLCanvasElement, scale: number): Promise<void>;
}

export interface PdfDoc {
  numPages: number;
  page(n: number): Promise<PdfPage>;
  destroy(): void;
}

interface PdfJsModule {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(src: { url: string; withCredentials?: boolean }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getViewport(o: { scale: number }): { width: number; height: number };
        render(o: { canvasContext: CanvasRenderingContext2D; canvas: HTMLCanvasElement; viewport: unknown }): { promise: Promise<void> };
      }>;
      destroy(): Promise<void>;
    }>;
  };
}

let loaded: Promise<PdfJsModule> | null = null;

function pdfjs(): Promise<PdfJsModule> {
  loaded ??= import(/* @vite-ignore */ `${PDFJS_BASE}pdf.min.mjs`).then((m: PdfJsModule) => {
    m.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}pdf.worker.min.mjs`;
    return m;
  });
  return loaded;
}

export async function openPdf(url: string): Promise<PdfDoc> {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ url, withCredentials: true }).promise;
  return {
    numPages: doc.numPages,
    async page(n) {
      const p = await doc.getPage(n);
      const base = p.getViewport({ scale: 1 });
      return {
        width: base.width,
        height: base.height,
        async render(canvas, scale) {
          const viewport = p.getViewport({ scale });
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          await p.render({ canvasContext: ctx, canvas, viewport }).promise;
        },
      };
    },
    destroy() {
      void doc.destroy();
    },
  };
}
