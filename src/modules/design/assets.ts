import { FONT_WEIGHTS, type FontWeightName, type ImageRef } from './schema';

/**
 * R50: where design files live in the Ledger's own R2 (FILES). Library fonts are copied in on
 * first pick, uploaded fonts are stored once per content hash, background images by content hash.
 * After that, rendering never calls out.
 */

export const FONT_TYPES = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
} as const;
export type FontExt = keyof typeof FONT_TYPES;

export const IMAGE_EXT: Record<ImageRef['type'], string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };

export function fontKey(family: string, weight: FontWeightName, ext: FontExt): string {
  return `design/fonts/${family}/${FONT_WEIGHTS[weight]}.${ext}`;
}

export function imageKey(ref: ImageRef): string {
  return `design/images/${ref.sha256}.${IMAGE_EXT[ref.type]}`;
}

/** The stored file of one weight of a family, whatever its format. Null when none is stored. */
export async function readFont(files: R2Bucket, family: string, weight: FontWeightName): Promise<{ ext: FontExt; bytes: Uint8Array } | null> {
  for (const ext of Object.keys(FONT_TYPES) as FontExt[]) {
    const object = await files.get(fontKey(family, weight, ext));
    if (object) return { ext, bytes: new Uint8Array(await object.arrayBuffer()) };
  }
  return null;
}

export async function readImage(files: R2Bucket, ref: ImageRef): Promise<Uint8Array | null> {
  const object = await files.get(imageKey(ref));
  return object ? new Uint8Array(await object.arrayBuffer()) : null;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Writes once: the same key always holds the same bytes, and the files bucket never overwrites. */
export async function putOnce(files: R2Bucket, key: string, bytes: Uint8Array, contentType: string): Promise<void> {
  if (await files.head(key)) return;
  await files.put(key, bytes, { httpMetadata: { contentType } });
}
