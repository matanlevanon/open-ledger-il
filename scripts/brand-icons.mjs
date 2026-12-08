// R61: the app's icons, rendered from open-ledger-app-icon.svg (Brand/open-ledger, copied
// unchanged to web/src/brand). Run from the repo root: node scripts/brand-icons.mjs
//
// The SVG is a navy rounded square with the symbol cut out of it. BRAND.md asks for the white
// symbol, so each icon puts a white plate behind the cut-out, inside the navy square, and the SVG
// itself is never edited. Writes to web/public/icons:
//   icon-192.png, icon-512.png   rounded square, transparent corners ("any")
//   maskable-512.png             full-bleed navy, the square at 80% inside the safe zone
//   apple-touch-icon.png         180, full-bleed navy (iOS rounds it)
//   favicon-48.png               the browser tab icon
// Uses sharp, which the dev tree already carries through wrangler. Not a runtime dependency.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SVG = join(root, 'web/src/brand/open-ledger-app-icon.svg');
const OUT = join(root, 'web/public/icons');
const NAVY = '#142E4A';

/** The icon at `size`, the cut-out white, the corners transparent. */
async function plated(size) {
  const icon = await sharp(SVG, { density: 600 }).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  // The plate stays inside the rounded square, so the corners keep their transparency.
  const inset = Math.round(size * 0.1);
  const plate = await sharp({ create: { width: size - 2 * inset, height: size - 2 * inset, channels: 4, background: '#FFFFFF' } }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: plate, left: inset, top: inset },
      { input: icon, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
}

/** Full-bleed navy with the plated icon at `scale` of the canvas, centred. */
async function fullBleed(size, scale) {
  const inner = Math.round(size * scale);
  const offset = Math.round((size - inner) / 2);
  return sharp({ create: { width: size, height: size, channels: 4, background: NAVY } })
    .composite([{ input: await plated(inner), left: offset, top: offset }])
    .png()
    .toBuffer();
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon-192.png': await plated(192),
  'icon-512.png': await plated(512),
  'maskable-512.png': await fullBleed(512, 0.8),
  'apple-touch-icon.png': await fullBleed(180, 1),
  'favicon-48.png': await plated(48),
};
for (const [name, buf] of Object.entries(files)) writeFileSync(join(OUT, name), buf);
console.log(`Wrote ${Object.keys(files).join(', ')} to web/public/icons.`);
