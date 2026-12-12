// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** R61: the Open Ledger design system holds. Colours live in tokens.css, text is readable, icons exist. */

const src = fileURLToPath(new URL('../', import.meta.url));
const web = fileURLToPath(new URL('../../', import.meta.url));
const tokens = readFileSync(join(src, 'styles/tokens.css'), 'utf8');

/**
 * Files allowed a raw hex colour, each for a reason that is data, not the app's look: the banks'
 * own colours, the document designer's stored defaults (a document's colours, not the UI), the
 * Tax Authority printout, and the white behind a photo turned into a JPEG.
 */
const HEX_ALLOWED: Record<string, string> = {
  'features/financy/FinancyDashboard.tsx': "each bank's own mark colour",
  'features/design/api.ts': "a document design's default colours, stored with the document",
  'features/exports/UnifiedFilePage.tsx': 'the Tax Authority printout, a fixed print format',
  'features/quick/image.ts': 'the white behind a photo flattened to JPEG',
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![0-9a-fA-F])/;

describe('colours', () => {
  it('no component uses a raw hex colour outside tokens.css', () => {
    const offenders = files(src)
      .filter((f) => /\.(tsx|ts|css)$/.test(f) && !/\.test\.tsx?$/.test(f))
      .map((f) => relative(src, f).replace(/\\/g, '/'))
      .filter((rel) => rel !== 'styles/tokens.css' && !rel.startsWith('brand/') && !(rel in HEX_ALLOWED))
      .filter((rel) =>
        readFileSync(join(src, rel), 'utf8')
          .split('\n')
          .some((line) => HEX.test(line) && !/&#x?[0-9a-fA-F]+;/.test(line)),
      );
    expect(offenders).toEqual([]);
  });
});

/** The RGB triples of one theme block: `:root {` for light, `:root[data-theme='dark'] {` for dark. */
function palette(selector: string): Record<string, [number, number, number]> {
  const start = tokens.indexOf(`${selector} {`);
  const block = tokens.slice(start, tokens.indexOf('\n}', start));
  const out: Record<string, [number, number, number]> = {};
  for (const m of block.matchAll(/--color-([a-z0-9-]+):\s*(\d+)\s+(\d+)\s+(\d+)/g)) out[m[1]!] = [Number(m[2]), Number(m[3]), Number(m[4])];
  return out;
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ['ink', 'muted', 'accent-ink', 'accent-2', 'brand', 'danger', 'success', 'warning', 'info'];
const GROUNDS = ['canvas', 'page', 'surface', 'chrome'];

describe.each([
  ['light', ':root'],
  ['dark', ":root[data-theme='dark']"],
])('text contrast, %s', (_name, selector) => {
  const p = palette(selector);
  it.each(TEXT.flatMap((t) => GROUNDS.map((g) => [t, g])))('%s on %s passes 4.5:1', (text, ground) => {
    expect(p[text], text).toBeDefined();
    expect(contrast(p[text]!, p[ground]!)).toBeGreaterThanOrEqual(4.5);
  });
  it('text on a primary button passes 4.5:1', () => {
    expect(contrast(p['brand-ink']!, p.brand!)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['tile-blue', 'tile-green', 'tile-peach', 'tile-lilac', 'tile-red'])('ink on the %s chip tint passes 4.5:1', (tint) => {
    expect(contrast(p.ink!, p[tint]!)).toBeGreaterThanOrEqual(4.5);
  });
});

/** Width and height from a PNG's IHDR chunk. */
function pngSize(path: string): string {
  const buf = readFileSync(path);
  return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
}

describe('app icons', () => {
  const manifest = JSON.parse(readFileSync(join(web, 'public/manifest.webmanifest'), 'utf8')) as { icons: { src: string; sizes: string; purpose: string }[] };

  it('the manifest lists 192, 512, the 180 apple-touch icon and a maskable icon', () => {
    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512', '180x180']));
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  it.each(manifest.icons.map((i) => [i.src, i.sizes]))('%s exists at %s', (src, sizes) => {
    const path = join(web, 'public', src);
    expect(existsSync(path)).toBe(true);
    expect(pngSize(path)).toBe(sizes);
  });

  it('the favicon exists', () => {
    expect(pngSize(join(web, 'public/icons/favicon-48.png'))).toBe('48x48');
  });
});
