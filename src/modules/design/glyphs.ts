import { brotliDecompressSync, inflateSync } from 'node:zlib';
import type { FontExt } from './assets';

/**
 * R50 task 2: a small font reader, enough to say which scripts an uploaded font covers. It reads
 * the file type from its first bytes, finds the cmap table (in TrueType and OpenType files, in WOFF
 * through zlib and in WOFF2 through Brotli, both built into the Workers runtime) and checks the
 * Hebrew letters U+05D0 to U+05EA and the Latin letters A to Z and a to z. No new dependency.
 */

export interface GlyphCoverage {
  ext: FontExt;
  hebrew: boolean;
  latin: boolean;
}

export class FontReadError extends Error {}

const tag = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

/** The file type from its signature. Null when it is not a font this reader knows. */
export function fontType(bytes: Uint8Array): FontExt | null {
  if (bytes.length < 12) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sig = tag(v, 0);
  if (sig === 'wOF2') return 'woff2';
  if (sig === 'wOFF') return 'woff';
  if (sig === 'OTTO') return 'otf';
  if (v.getUint32(0) === 0x00010000 || sig === 'true') return 'ttf';
  return null;
}

function sfntCmap(bytes: Uint8Array): Uint8Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = v.getUint16(4);
  for (let i = 0; i < numTables; i++) {
    const o = 12 + i * 16;
    if (tag(v, o) === 'cmap') {
      const offset = v.getUint32(o + 8);
      const length = v.getUint32(o + 12);
      return bytes.subarray(offset, offset + length);
    }
  }
  throw new FontReadError('The font has no character map.');
}

function woffCmap(bytes: Uint8Array): Uint8Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = v.getUint16(12);
  for (let i = 0; i < numTables; i++) {
    const o = 44 + i * 20;
    if (tag(v, o) !== 'cmap') continue;
    const offset = v.getUint32(o + 4);
    const compLength = v.getUint32(o + 8);
    const origLength = v.getUint32(o + 12);
    const data = bytes.subarray(offset, offset + compLength);
    return compLength < origLength ? new Uint8Array(inflateSync(data)) : data;
  }
  throw new FontReadError('The font has no character map.');
}

// The WOFF2 known-table list (W3C WOFF2, section 4.1). Index 0 is cmap, 10 glyf, 11 loca.
const WOFF2_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

function woff2Cmap(bytes: Uint8Array): Uint8Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tag(v, 4) === 'ttcf') throw new FontReadError('Font collections are not supported. Upload one font file per weight.');
  const numTables = v.getUint16(12);
  const totalCompressedSize = v.getUint32(20);
  let p = 48;
  const base128 = () => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const b = v.getUint8(p++);
      value = value * 128 + (b & 0x7f);
      if ((b & 0x80) === 0) return value;
    }
    throw new FontReadError('The font file is damaged.');
  };
  const tables: { tag: string; length: number }[] = [];
  for (let i = 0; i < numTables; i++) {
    const flags = v.getUint8(p++);
    const index = flags & 0x3f;
    let t: string;
    if (index === 0x3f) {
      t = tag(v, p);
      p += 4;
    } else t = WOFF2_TAGS[index] ?? '';
    const transform = (flags >> 6) & 3;
    const origLength = base128();
    const isGlyfLoca = t === 'glyf' || t === 'loca';
    const transformed = isGlyfLoca ? transform === 0 : transform !== 0;
    const length = transformed ? base128() : origLength;
    tables.push({ tag: t, length });
  }
  const stream = new Uint8Array(brotliDecompressSync(bytes.subarray(p, p + totalCompressedSize)));
  let offset = 0;
  for (const t of tables) {
    if (t.tag === 'cmap') return stream.subarray(offset, offset + t.length);
    offset += t.length;
  }
  throw new FontReadError('The font has no character map.');
}

/** A lookup from a code point to "has a glyph", built from the best Unicode subtable. */
function cmapLookup(cmap: Uint8Array): (cp: number) => boolean {
  const v = new DataView(cmap.buffer, cmap.byteOffset, cmap.byteLength);
  const count = v.getUint16(2);
  let best: { offset: number; format: number } | null = null;
  for (let i = 0; i < count; i++) {
    const platform = v.getUint16(4 + i * 8);
    const encoding = v.getUint16(6 + i * 8);
    const offset = v.getUint32(8 + i * 8);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode || offset + 2 > cmap.length) continue;
    const format = v.getUint16(offset);
    if (format === 12 && best?.format !== 12) best = { offset, format };
    else if (format === 4 && !best) best = { offset, format };
  }
  if (!best) throw new FontReadError('The font has no Unicode character map.');
  const o = best.offset;
  if (best.format === 12) {
    const groups = v.getUint32(o + 12);
    return (cp) => {
      for (let g = 0; g < groups; g++) {
        const start = v.getUint32(o + 16 + g * 12);
        const end = v.getUint32(o + 20 + g * 12);
        if (cp >= start && cp <= end) return v.getUint32(o + 24 + g * 12) + (cp - start) !== 0;
      }
      return false;
    };
  }
  const segX2 = v.getUint16(o + 6);
  const ends = o + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const rangeOffsets = deltas + segX2;
  return (cp) => {
    for (let s = 0; s < segX2 / 2; s++) {
      const end = v.getUint16(ends + s * 2);
      if (cp > end) continue;
      const start = v.getUint16(starts + s * 2);
      if (cp < start) return false;
      const delta = v.getUint16(deltas + s * 2);
      const ro = v.getUint16(rangeOffsets + s * 2);
      if (ro === 0) return ((cp + delta) & 0xffff) !== 0;
      const at = rangeOffsets + s * 2 + ro + 2 * (cp - start);
      if (at + 2 > cmap.length) return false;
      const glyph = v.getUint16(at);
      return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0;
    }
    return false;
  };
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const HEBREW_LETTERS = range(0x05d0, 0x05ea);
const LATIN_LETTERS = [...range(0x41, 0x5a), ...range(0x61, 0x7a)];

/** Which scripts a font file covers. Throws FontReadError when the file is not a readable font. */
export function glyphCoverage(bytes: Uint8Array): GlyphCoverage {
  const ext = fontType(bytes);
  if (!ext) throw new FontReadError('This is not a font file. Upload woff2, woff, ttf or otf.');
  let has: (cp: number) => boolean;
  try {
    const cmap = ext === 'woff2' ? woff2Cmap(bytes) : ext === 'woff' ? woffCmap(bytes) : sfntCmap(bytes);
    has = cmapLookup(cmap);
  } catch (err) {
    if (err instanceof FontReadError) throw err;
    throw new FontReadError('The font file is damaged.');
  }
  return { ext, hebrew: HEBREW_LETTERS.every(has), latin: LATIN_LETTERS.every(has) };
}
