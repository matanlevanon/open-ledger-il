import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { AuditActor } from '../../../src/core/audit';
import { FakeFontLibrary, designFonts, ensureDesignFonts, installLibraryFamily, uploadFont } from '../../../src/modules/design/fonts';
import { glyphCoverage } from '../../../src/modules/design/glyphs';
import { FONT_LIBRARY } from '../../../src/modules/design/library';
import { defaultSpec } from '../../../src/modules/design/schema';
import hanken from '../../../src/modules/pdf/assets/fonts/HankenGrotesk-Regular.woff2';
import noto from '../../../src/modules/pdf/assets/fonts/NotoSansHebrew-Regular.woff2';
import { HEBREW, LOWER, UPPER, ttf, woff, woff2 } from '../../fixtures/design/fonts';
import { api, app } from './helpers';

const OWNER: AuditActor = { userId: null, email: 'owner@example.com', role: 'owner', ip: null, userAgent: 'vitest', businessId: 1 };

/** Library files for one family, in the shape the site serves them. */
function libraryFiles(id: string): Record<string, Uint8Array> {
  const fam = FONT_LIBRARY.find((f) => f.id === id)!;
  const out: Record<string, Uint8Array> = {};
  for (const [w, subsets] of Object.entries(fam.files)) for (const s of subsets) out[`${id}/${w}-${s}.woff2`] = woff2(s === 'hebrew' ? [HEBREW] : [UPPER, LOWER]);
  return out;
}

describe('R50 glyph coverage (cmap reader)', () => {
  it('reads TrueType, OpenType, WOFF and WOFF2, format 4 and 12', () => {
    expect(glyphCoverage(ttf([UPPER, LOWER, HEBREW]))).toEqual({ ext: 'ttf', hebrew: true, latin: true });
    expect(glyphCoverage(ttf([UPPER, LOWER], 12, 'otf'))).toEqual({ ext: 'otf', hebrew: false, latin: true });
    expect(glyphCoverage(woff([HEBREW]))).toEqual({ ext: 'woff', hebrew: true, latin: false });
    // A large cmap is stored compressed.
    const many: [number, number][] = Array.from({ length: 40 }, (_, i) => [0x100 + i * 4, 0x101 + i * 4]);
    expect(glyphCoverage(woff([UPPER, LOWER, ...many, HEBREW]))).toEqual({ ext: 'woff', hebrew: true, latin: true });
    expect(glyphCoverage(woff2([UPPER, LOWER, HEBREW]))).toEqual({ ext: 'woff2', hebrew: true, latin: true });
  });

  it('needs every Hebrew letter, not just some', () => {
    expect(glyphCoverage(ttf([UPPER, LOWER, [0x05d0, 0x05e0]])).hebrew).toBe(false);
  });

  it('reads the real bundled fonts', () => {
    expect(glyphCoverage(new Uint8Array(noto))).toMatchObject({ ext: 'woff2', hebrew: true });
    expect(glyphCoverage(new Uint8Array(hanken))).toEqual({ ext: 'woff2', hebrew: false, latin: true });
  });

  it('refuses a file that is not a font', () => {
    expect(() => glyphCoverage(new TextEncoder().encode('<svg>not a font</svg>'))).toThrow('not a font file');
  });
});

describe('R50 font library', () => {
  it('copies a family and its Hebrew pair into R2 on first pick, and never again', async () => {
    const source = new FakeFontLibrary({ ...libraryFiles('bodoni-moda'), ...libraryFiles('frank-ruhl-libre') });
    await installLibraryFamily(env.FILES, source, 'bodoni-moda');
    expect(source.requested).toContain('bodoni-moda/400-latin.woff2');
    expect(source.requested).toContain('frank-ruhl-libre/300-hebrew.woff2');
    expect(await env.FILES.head('design/fonts/bodoni-moda/700-latin.woff2')).not.toBeNull();
    const again = source.requested.length;
    await installLibraryFamily(env.FILES, source, 'bodoni-moda');
    expect(source.requested.length).toBe(again);
  });

  it('skips the faces the Worker bundles', async () => {
    const source = new FakeFontLibrary(libraryFiles('hanken-grotesk'));
    await installLibraryFamily(env.FILES, source, 'hanken-grotesk', [400, 700]);
    expect(source.requested).toEqual([]);
    await installLibraryFamily(env.FILES, new FakeFontLibrary({ ...libraryFiles('hanken-grotesk'), ...libraryFiles('noto-sans-hebrew') }), 'hanken-grotesk', [300]);
    expect(await env.FILES.head('design/fonts/hanken-grotesk/300-latin.woff2')).not.toBeNull();
    expect(await env.FILES.head('design/fonts/hanken-grotesk/400-latin.woff2')).toBeNull();
  });

  it('says so when the site does not answer', async () => {
    await expect(installLibraryFamily(env.FILES, new FakeFontLibrary(), 'rubik')).rejects.toMatchObject({ code: 'font_download_failed' });
  });

  it('builds faces and stacks: chosen font, Hebrew pair, then the system stack', async () => {
    const source = new FakeFontLibrary({ ...libraryFiles('playfair-display'), ...libraryFiles('frank-ruhl-libre'), ...libraryFiles('heebo') });
    const spec = { ...defaultSpec(), fonts: { heading: { family: 'playfair-display', weight: 'bold' as const }, body: { family: 'heebo', weight: 'light' as const } } };
    await ensureDesignFonts(env.DB, env.FILES, source, 1, spec);
    const fonts = await designFonts(env.DB, env.FILES, 1, spec);
    expect(fonts.headingStack).toBe("'od-playfair-display', 'od-frank-ruhl-libre', 'Hanken Grotesk', 'Noto Sans Hebrew', sans-serif");
    expect(fonts.bodyStack).toBe("'od-heebo', 'Hanken Grotesk', 'Noto Sans Hebrew', sans-serif");
    expect(fonts.css).toContain("font-family: 'od-heebo'; font-style: normal; font-weight: 300; font-display: block;");
    expect(fonts.css).toContain('unicode-range: U+0307-0308,U+0590-05FF');
  });
});

describe('R50 font upload', () => {
  async function upload(bytes: Uint8Array, fields: Record<string, string>, filename = 'Studio.ttf') {
    const form = new FormData();
    form.set('file', new File([bytes], filename));
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const res = await app.request('/api/design/fonts', { method: 'POST', body: form }, env);
    return { status: res.status, body: (await res.json()) as any };
  }

  it('stores a font, reports its glyphs, and adds weights to the same family', async () => {
    const latinOnly = await upload(ttf([UPPER, LOWER]), { name: 'Studio Sans', weight: 'regular' });
    expect(latinOnly.status).toBe(201);
    expect(latinOnly.body).toMatchObject({ hebrew: false, latin: true, message: 'Latin letters found. No Hebrew letters: Hebrew text uses the default Hebrew font.' });
    const family = latinOnly.body.family;
    expect(family).toMatch(/^custom-[0-9a-f]{64}$/);
    expect(await env.FILES.head(`design/fonts/${family}/400.ttf`)).not.toBeNull();

    const light = await upload(woff([UPPER, LOWER]), { name: 'Studio Sans', weight: 'light', family }, 'Studio-Light.woff');
    expect(light.status).toBe(201);
    expect(light.body.custom.find((f: any) => f.family === family).weights.map((w: any) => w.weight).sort()).toEqual(['light', 'regular']);

    const listed = await api('GET', '/fonts');
    expect(listed.body.library.map((f: any) => f.id)).toHaveLength(10);
    expect(listed.body.custom.some((f: any) => f.family === family)).toBe(true);
  });

  it('refuses a file over 2 MB and a file that is not a font', async () => {
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(ttf([UPPER]));
    expect((await upload(big, { name: 'Big', weight: 'regular' })).status).toBe(400);
    expect((await upload(new TextEncoder().encode('hello'), { name: 'Text', weight: 'regular' })).status).toBe(400);
  });

  it('a Hebrew font needs no fallback, a Latin one falls back to the default Hebrew font', async () => {
    const he = await uploadFont(env.DB, env.FILES, OWNER, { name: 'Hebrew face', weight: 'regular', bytes: ttf([UPPER, LOWER, HEBREW], 12) });
    const spec = { ...defaultSpec(), fonts: { heading: { family: he.family, weight: 'regular' as const }, body: { family: he.family, weight: 'regular' as const } } };
    const fonts = await designFonts(env.DB, env.FILES, 1, spec);
    expect(fonts.bodyStack).toBe(`'od-${he.family}', 'Hanken Grotesk', 'Noto Sans Hebrew', sans-serif`);
    expect(fonts.css).toContain("format('truetype')");

    const la = await uploadFont(env.DB, env.FILES, OWNER, { name: 'Latin face', weight: 'regular', bytes: ttf([UPPER, LOWER], 4) });
    const spec2 = { ...defaultSpec(), fonts: { heading: { family: la.family, weight: 'regular' as const }, body: { family: la.family, weight: 'regular' as const } } };
    expect((await designFonts(env.DB, env.FILES, 1, spec2)).bodyStack).toBe(`'od-${la.family}', 'Noto Sans Hebrew', 'Hanken Grotesk', sans-serif`);
  });

  it('deletes an unused font and refuses one a design uses', async () => {
    const used = await uploadFont(env.DB, env.FILES, OWNER, { name: 'Used', weight: 'regular', bytes: ttf([[0x30, 0x39], UPPER, LOWER]) });
    const spec = { ...defaultSpec(), fonts: { heading: { family: used.family, weight: 'regular' }, body: { family: 'hanken-grotesk', weight: 'regular' } } };
    const created = await api('POST', '/', { name: 'Uses font', spec });
    expect(created.status).toBe(201);
    expect((await api('DELETE', `/fonts/${used.family}`)).status).toBe(409);
    await api('POST', `/${created.body.id}/archive`);
    expect((await api('DELETE', `/fonts/${used.family}`)).status).toBe(200);
    expect((await api('DELETE', `/fonts/${used.family}`)).status).toBe(404);
  });
});
