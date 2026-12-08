// @vitest-environment node
// esbuild (used by the Vite build below) needs a real TextEncoder/Uint8Array, which jsdom's
// environment breaks; run this one file under plain Node instead of the suite's jsdom default.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

const webRoot = fileURLToPath(new URL('../../', import.meta.url));

/**
 * R61: the app's type is Inter for Latin and Heebo for Hebrew, both self-hosted (fonts.css). This
 * builds the real web app once with Vite and inspects the emitted CSS and assets: both faces ship
 * as local woff2 files, and the old app fonts (Hanken Grotesk, Bricolage Grotesque) are gone.
 */
describe('built web CSS', () => {
  it('ships Inter and Heebo as local files, and no old app font', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'open-ledger-il-fonts-build-'));
    try {
      await build({
        root: webRoot,
        configFile: join(webRoot, 'vite.config.ts'),
        logLevel: 'silent',
        build: { outDir, emptyOutDir: true, write: true },
      });
      const assetsDir = join(outDir, 'assets');
      const cssFiles = readdirSync(assetsDir).filter((f) => f.endsWith('.css'));
      expect(cssFiles.length).toBeGreaterThan(0);
      const css = cssFiles.map((f) => readFileSync(join(assetsDir, f), 'utf8')).join('\n');
      expect(css).toMatch(/font-family:\s*["']?Inter/);
      expect(css).toMatch(/font-family:\s*["']?Heebo/);
      expect(css).not.toMatch(/Hanken Grotesk|Bricolage Grotesque/);
      expect(css).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
      const fonts = readdirSync(assetsDir).filter((f) => f.endsWith('.woff2'));
      expect(fonts.some((f) => f.startsWith('inter-latin'))).toBe(true);
      expect(fonts.some((f) => f.startsWith('heebo-hebrew'))).toBe(true);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 60_000);
});
