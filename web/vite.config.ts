import { readFileSync } from 'node:fs';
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

export default defineConfig({
  root,
  plugins: [react(), pdfjsVendor()],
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
