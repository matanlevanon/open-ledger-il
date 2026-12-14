import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';
import { defineConfig, type Plugin } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * R67: pdf.js at /vendor/pdfjs/, a fixed address the field editor and the Worker's signing page
 * both load from. The legacy build, for older phone browsers. Copied from node_modules at build
 * time and served from there in dev, so the files are never checked in.
 */
const PDFJS_FILES = ['pdf.min.mjs', 'pdf.worker.min.mjs'];
const pdfjsFile = (name: string) => fileURLToPath(new URL(`../node_modules/pdfjs-dist/legacy/build/${name}`, import.meta.url));

function pdfjsVendor(): Plugin {
  return {
    name: 'pdfjs-vendor',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = /^\/vendor\/pdfjs\/([a-z.]+)$/.exec(req.url?.split('?')[0] ?? '')?.[1];
        if (!name || !PDFJS_FILES.includes(name)) return next();
        res.setHeader('Content-Type', 'text/javascript');
        res.end(readFileSync(pdfjsFile(name)));
      });
    },
    generateBundle() {
      for (const name of PDFJS_FILES) this.emitFile({ type: 'asset', fileName: `vendor/pdfjs/${name}`, source: readFileSync(pdfjsFile(name)) });
    },
  };
}

/**
 * R80 task 2: `_headers` for Workers Static Assets, which serves the app's pages and files without
 * the Worker. The CSP comes from src/core/app-csp.json, the same file the Worker reads, with a
 * sha256 hash for each inline script in the built index.html. Keep in step with
 * src/core/security-headers.ts.
 */
function securityHeadersFile(): Plugin {
  return {
    name: 'security-headers-file',
    apply: 'build',
    writeBundle(options) {
      const dir = options.dir ?? fileURLToPath(new URL('./dist', import.meta.url));
      const html = readFileSync(`${dir}/index.html`, 'utf8');
      const hashes: string[] = [];
      for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (/\ssrc\s*=/i.test(m[1] ?? '') || !m[2]) continue;
        hashes.push(`'sha256-${createHash('sha256').update(m[2]).digest('base64')}'`);
      }
      const policy = JSON.parse(readFileSync(fileURLToPath(new URL('../src/core/app-csp.json', import.meta.url)), 'utf8')) as Record<string, string[]>;
      const csp = Object.entries(policy)
        .map(([name, values]) => `${name} ${(name === 'script-src' ? [...values, ...hashes] : values).join(' ')}`)
        .join('; ');
      const lines = [
        '/*',
        '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
        '  X-Content-Type-Options: nosniff',
        '  Referrer-Policy: strict-origin-when-cross-origin',
        `  Content-Security-Policy: ${csp}`,
        '',
      ];
      writeFileSync(`${dir}/_headers`, lines.join('\n'));
    },
  };
}

export default defineConfig({
  root,
  plugins: [react(), pdfjsVendor(), securityHeadersFile()],
  css: {
    postcss: {
      plugins: [tailwindcss({ config: fileURLToPath(new URL('./tailwind.config.ts', import.meta.url)) }), autoprefixer()],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
});
