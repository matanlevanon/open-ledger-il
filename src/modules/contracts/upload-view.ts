import { escapeHtml as esc } from './markdown';
import { uploadFieldName } from './upload-pdf';
import type { UploadField } from './types';

/**
 * R67: the uploaded PDF as the signing page shows it. pdf.js draws each page of the sent PDF to a
 * canvas, and the client's fields sit on top at their places: a Sign button in each signature and
 * initials box, a dashed frame with a label in each box the client fills. Works on phones, where a
 * PDF cannot be embedded. pdf.js is served from the app's static files, never from the Worker.
 */

export const PDFJS_BASE = '/vendor/pdfjs/';

const WORDS = {
  en: { sign: 'Sign', initials: 'Initials', name: 'Your name', date: 'Date', text: 'Text', open: 'Open the PDF', loading: 'Loading the document…', failed: 'This browser could not show the pages.' },
  he: { sign: 'לחתימה', initials: 'ראשי תיבות', name: 'השם שלך', date: 'תאריך', text: 'טקסט', open: 'פתיחת ה-PDF', loading: 'טוען את המסמך…', failed: 'הדפדפן הזה לא הצליח להציג את העמודים.' },
};

export interface UploadViewInput {
  title: string;
  lang: 'en' | 'he';
  /** The sent PDF, without the Sign buttons drawn in. */
  pdfUrl: string;
  /** The signing step of the signing page. */
  signUrl: string;
  /** Fields as placed. My signature is already stamped in the sent PDF, so it shows no box. */
  fields: UploadField[];
  /** The uploaded pages. Later pages (appendices) show with no boxes. */
  pageCount: number;
}

export function uploadViewHtml(input: UploadViewInput): string {
  const w = WORDS[input.lang];
  const boxes = input.fields
    .filter((f) => f.kind !== 'my_signature' && f.page < input.pageCount)
    .map((f) => ({
      page: f.page,
      x: f.x,
      y: f.y,
      w: f.w,
      h: f.h,
      sign: f.kind === 'client_signature' || f.kind === 'client_initials',
      label: f.kind === 'client_signature' ? w.sign : f.kind === 'client_initials' ? w.initials : f.kind === 'client_name' ? w.name : f.kind === 'date_signed' ? w.date : f.label || w.text,
      name: uploadFieldName(f),
    }));
  const data = JSON.stringify({ pdf: input.pdfUrl, sign: input.signUrl, base: PDFJS_BASE, boxes }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="${input.lang}" dir="${input.lang === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(input.title)}</title><style>
body { margin: 0; background: #eef1f5; font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif; }
#pages { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 12px; }
.pg { position: relative; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.15); width: 100%; max-width: 900px; }
.pg canvas { display: block; width: 100%; height: auto; }
.bx { position: absolute; box-sizing: border-box; border: 1.5px dashed #1f5fd1; background: rgba(31,95,209,.06); border-radius: 3px; color: #1f5fd1; font-size: 11px; display: flex; align-items: center; justify-content: center; overflow: hidden; text-align: center; line-height: 1.1; }
a.bx { background: #1f5fd1; border-style: solid; color: #fff; font-weight: 700; font-size: 14px; text-decoration: none; cursor: pointer; }
#note { text-align: center; color: #4b5563; padding: 24px 12px; font-size: 14px; }
</style></head><body><div id="pages"></div><p id="note">${esc(w.loading)}</p><p id="open" style="text-align:center" hidden><a href="${esc(input.pdfUrl)}" target="_blank" rel="noopener">${esc(w.open)}</a></p>
<script type="module">
const D = ${data};
const note = document.getElementById('note');
const jump = (e) => { try { parent.document.getElementById('signature').scrollIntoView({ behavior: 'smooth', block: 'center' }); e.preventDefault(); } catch (_) {} };
try {
  const pdfjs = await import(D.base + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = D.base + 'pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ url: D.pdf }).promise;
  const holder = document.getElementById('pages');
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const width = Math.min(holder.clientWidth - 24, 900);
    const scale = (width / base.width) * Math.min(window.devicePixelRatio || 1, 2);
    const view = page.getViewport({ scale });
    const div = document.createElement('div');
    div.className = 'pg';
    div.style.aspectRatio = base.width + ' / ' + base.height;
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(view.width);
    canvas.height = Math.floor(view.height);
    div.appendChild(canvas);
    for (const b of D.boxes.filter((x) => x.page === i - 1)) {
      const el = document.createElement(b.sign ? 'a' : 'div');
      el.className = 'bx';
      el.dataset.field = b.name;
      el.style.left = b.x * 100 + '%';
      el.style.top = b.y * 100 + '%';
      el.style.width = b.w * 100 + '%';
      el.style.height = b.h * 100 + '%';
      el.textContent = b.label;
      if (b.sign) { el.href = D.sign; el.target = '_top'; el.addEventListener('click', jump); }
      div.appendChild(el);
    }
    holder.appendChild(div);
    await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport: view }).promise;
  }
  note.remove();
} catch (err) {
  note.textContent = ${JSON.stringify(w.failed)};
  document.getElementById('open').hidden = false;
}
</script></body></html>`;
}
