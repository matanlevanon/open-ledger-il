/**
 * R80 task 1: one way to serve a stored file. Every route that streams an R2 object, or bytes the
 * user uploaded, builds its response here, so an uploaded file can never run script on the
 * Ledger's own origin.
 *
 * - The content type comes from the allowlist below, never from what the browser sent at upload.
 *   A type outside it is served as application/octet-stream.
 * - `X-Content-Type-Options: nosniff` stops the browser guessing a type.
 * - A sandbox CSP with `default-src 'none'` stops script in anything the browser renders.
 * - Images, plain text and stored email bodies show inline, always under the sandbox CSP. PDFs show inline too: the in-app preview and the client's share link
 *   read them in the browser's PDF viewer, which runs no script on this origin and does not load
 *   under a sandbox CSP. Everything else downloads as an attachment.
 * - The filename is sent as `filename*=UTF-8''...`, so Hebrew names and quotes are safe.
 */

/** Raster images a logo or signature may be. SVG is not one of them (R80 task 1). */
export const RASTER_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type RasterImageType = (typeof RASTER_IMAGE_TYPES)[number];

/** Types a stored file is served as. Anything else goes out as application/octet-stream. */
const SERVED_TYPES = new Set<string>([
  ...RASTER_IMAGE_TYPES,
  'image/gif',
  'image/heic',
  'image/heif',
  // A logo stored as SVG before R80 keeps showing, under the sandbox CSP, so its script never runs.
  'image/svg+xml',
  'application/pdf',
  // An email body the inbox stored. Shown inline under the sandbox CSP: an opaque origin, no script.
  'text/html',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/json',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'message/rfc822',
]);

const INLINE_TYPES = new Set<string>([...RASTER_IMAGE_TYPES, 'image/gif', 'image/svg+xml', 'application/pdf', 'text/html', 'text/plain']);

/** The CSP every stored file carries, except a PDF (see the module comment). */
export const FILE_CSP = "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";

/** The served type for a stored type: lowercased, parameters dropped, allowlisted or octet-stream. */
export function servedType(stored: string | null | undefined): string {
  const base = (stored ?? '').split(';')[0]!.trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  return SERVED_TYPES.has(base) ? base : 'application/octet-stream';
}

/** `inline; filename*=UTF-8''...` or `attachment; ...`. A name with no usable text becomes "file". */
export function contentDisposition(kind: 'inline' | 'attachment', filename: string | null | undefined): string {
  const name = (filename ?? '').replace(/[\r\n"\\/]+/g, '_').trim() || 'file';
  return `${kind}; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export interface FileResponseOptions {
  /** The type stored with the file, or known from where it came. Allowlisted here. */
  contentType: string | null | undefined;
  filename?: string | null;
  /** Ask for a download even when the type would show inline. */
  download?: boolean;
  /** Defaults to `private, no-store`. */
  cacheControl?: string;
  status?: number;
}

/** The protective headers for a stored file, on their own, for a route that builds its own Response. */
export function fileHeaders(opts: FileResponseOptions): Headers {
  const type = servedType(opts.contentType);
  const inline = !opts.download && INLINE_TYPES.has(type);
  const headers = new Headers();
  headers.set('Content-Type', type);
  headers.set('X-Content-Type-Options', 'nosniff');
  if (type !== 'application/pdf') headers.set('Content-Security-Policy', FILE_CSP);
  headers.set('Content-Disposition', contentDisposition(inline ? 'inline' : 'attachment', opts.filename));
  headers.set('Cache-Control', opts.cacheControl ?? 'private, no-store');
  return headers;
}

/** A Response for stored bytes with the headers above. */
export function fileResponse(body: BodyInit | null, opts: FileResponseOptions): Response {
  return new Response(body, { status: opts.status ?? 200, headers: fileHeaders(opts) });
}

/** A Response for an R2 object, typed from its stored metadata unless the caller knows better. */
export function r2FileResponse(object: R2ObjectBody, opts: Partial<FileResponseOptions> & { filename?: string | null } = {}): Response {
  return fileResponse(object.body, { ...opts, contentType: opts.contentType ?? object.httpMetadata?.contentType ?? null });
}

/**
 * The raster type the first bytes really are, or null. PNG, JPEG and WebP only: an upload is
 * stored under this type, never under the one the browser claimed.
 */
export function sniffRasterImage(bytes: ArrayBuffer | Uint8Array): RasterImageType | null {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}
