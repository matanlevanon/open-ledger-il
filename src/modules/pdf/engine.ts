import { type BrowserWorker, launch } from '@cloudflare/puppeteer';

/**
 * Turns rendered HTML into PDF bytes. `BrowserRenderingPdfEngine` drives Cloudflare Browser
 * Rendering. `FakePdfEngine` returns the HTML itself as bytes, so tests exercise the storage and
 * hashing path without a real browser (R02 rule: no test calls the internet).
 */
export interface PdfEngine {
  renderPdf(html: string): Promise<ArrayBuffer>;
}

export class BrowserRenderingPdfEngine implements PdfEngine {
  constructor(private readonly browser: BrowserWorker) {}

  async renderPdf(html: string): Promise<ArrayBuffer> {
    const browser = await launch(this.browser);
    try {
      const page = await browser.newPage();
      // R80 task 7: the HTML is self-contained, so the page runs no script and loads nothing from
      // the network. Text a client typed can't fetch a URL or run code while the PDF is made.
      // Checked on 24 renders (every type in en and bilingual, two contracts in en and he): same
      // pages, same text, same print screenshot, no request blocked. page.evaluate still runs
      // through DevTools with page scripts off.
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith('data:') || url === 'about:blank') void req.continue();
        else void req.abort();
      });
      // The HTML carries everything inline (fonts, logo, signature as data URIs), so the page needs
      // no network. 'load' plus the fonts promise is enough. 'networkidle0' waited for network
      // silence and timed out at 30 s on Browser Run (10 Nov 2026), so no PDF was made.
      await page.setContent(html, { waitUntil: 'load', timeout: 20_000 });
      await page.evaluate('document.fonts.ready.then(() => true)');
      const stream = await page.createPDFStream({ format: 'A4', printBackground: true });
      return await new Response(stream).arrayBuffer();
    } finally {
      await browser.close();
    }
  }
}

export class FakePdfEngine implements PdfEngine {
  async renderPdf(html: string): Promise<ArrayBuffer> {
    return new TextEncoder().encode(html).buffer as ArrayBuffer;
  }
}
