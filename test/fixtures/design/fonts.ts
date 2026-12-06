import { brotliCompressSync, deflateSync } from 'node:zlib';

/** R50 task 2: tiny synthetic fonts. One cmap table, format 4 or 12, covering the given ranges. */

function cmapFormat4(ranges: [number, number][]): Uint8Array {
  const segs = [...ranges, [0xffff, 0xffff] as [number, number]];
  const n = segs.length;
  const len = 16 + n * 8;
  const b = new DataView(new ArrayBuffer(len));
  b.setUint16(0, 4);
  b.setUint16(2, len);
  b.setUint16(6, n * 2);
  segs.forEach(([s, e], i) => {
    b.setUint16(14 + i * 2, e);
    b.setUint16(16 + n * 2 + i * 2, s);
    b.setUint16(16 + n * 4 + i * 2, s === 0xffff ? 1 : (1 - s + 0x10000) & 0xffff);
    b.setUint16(16 + n * 6 + i * 2, 0);
  });
  return new Uint8Array(b.buffer);
}

function cmapFormat12(ranges: [number, number][]): Uint8Array {
  const len = 16 + ranges.length * 12;
  const b = new DataView(new ArrayBuffer(len));
  b.setUint16(0, 12);
  b.setUint32(4, len);
  b.setUint32(12, ranges.length);
  ranges.forEach(([s, e], i) => {
    b.setUint32(16 + i * 12, s);
    b.setUint32(20 + i * 12, e);
    b.setUint32(24 + i * 12, 1 + i * 100);
  });
  return new Uint8Array(b.buffer);
}

function cmapTable(ranges: [number, number][], format: 4 | 12): Uint8Array {
  const sub = format === 4 ? cmapFormat4(ranges) : cmapFormat12(ranges);
  const out = new Uint8Array(12 + sub.length);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1);
  v.setUint16(4, 3);
  v.setUint16(6, format === 4 ? 1 : 10);
  v.setUint32(8, 12);
  out.set(sub, 12);
  return out;
}

const tag = (v: DataView, o: number, t: string) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));

export function ttf(ranges: [number, number][], format: 4 | 12 = 4, signature: 'ttf' | 'otf' = 'ttf'): Uint8Array {
  const cmap = cmapTable(ranges, format);
  const out = new Uint8Array(28 + cmap.length);
  const v = new DataView(out.buffer);
  if (signature === 'otf') tag(v, 0, 'OTTO');
  else v.setUint32(0, 0x00010000);
  v.setUint16(4, 1);
  tag(v, 12, 'cmap');
  v.setUint32(20, 28);
  v.setUint32(24, cmap.length);
  out.set(cmap, 28);
  return out;
}

export function woff(ranges: [number, number][]): Uint8Array {
  const cmap = cmapTable(ranges, 4);
  // WOFF stores a table raw when compressing does not make it smaller.
  const deflated = new Uint8Array(deflateSync(cmap));
  const comp = deflated.length < cmap.length ? deflated : cmap;
  const out = new Uint8Array(64 + comp.length);
  const v = new DataView(out.buffer);
  tag(v, 0, 'wOFF');
  v.setUint32(4, 0x00010000);
  v.setUint32(8, out.length);
  v.setUint16(12, 1);
  tag(v, 44, 'cmap');
  v.setUint32(48, 64);
  v.setUint32(52, comp.length);
  v.setUint32(56, cmap.length);
  out.set(comp, 64);
  return out;
}

export function woff2(ranges: [number, number][]): Uint8Array {
  const cmap = cmapTable(ranges, 12);
  const comp = new Uint8Array(brotliCompressSync(cmap));
  // flags 0 (cmap, no transform), then origLength as UIntBase128.
  const base128: number[] = [];
  let n = cmap.length;
  const bytes = [n & 0x7f];
  n = Math.floor(n / 128);
  while (n > 0) {
    bytes.unshift((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  base128.push(...bytes);
  const dir = [0, ...base128];
  const out = new Uint8Array(48 + dir.length + comp.length);
  const v = new DataView(out.buffer);
  tag(v, 0, 'wOF2');
  v.setUint32(4, 0x00010000);
  v.setUint32(8, out.length);
  v.setUint16(12, 1);
  v.setUint32(20, comp.length);
  out.set(dir, 48);
  out.set(comp, 48 + dir.length);
  return out;
}

export const HEBREW: [number, number] = [0x05d0, 0x05ea];
export const UPPER: [number, number] = [0x41, 0x5a];
export const LOWER: [number, number] = [0x61, 0x7a];
