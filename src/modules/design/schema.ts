import { z } from 'zod';

/**
 * R50: a document design is data, never code. Every value is checked here. Colours are #rrggbb,
 * free text is plain text escaped at render time, and nothing in a design reaches the page as CSS.
 * Unknown keys are refused at every level.
 */

export const DESIGN_GROUPS = ['quotes', 'requests', 'tax', 'contracts'] as const;
export type DesignGroup = (typeof DESIGN_GROUPS)[number];

export const FONT_WEIGHTS = { light: 300, regular: 400, bold: 700 } as const;
export type FontWeightName = keyof typeof FONT_WEIGHTS;

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #1a1a1a.');
/** A library family id ("heebo") or an uploaded family ("custom-<sha256>"). */
export const familyId = z.string().regex(/^(?:[a-z0-9][a-z0-9-]{0,39}|custom-[0-9a-f]{64})$/, 'Unknown font.');
const weight = z.enum(['light', 'regular', 'bold']);
// No control characters, no line breaks: one plain line, escaped when it prints.
const line = z
  .string()
  .max(200)
  .regex(/^[^\u0000-\u001f\u007f]*$/, 'Use one line of plain text.');

export const imageRef = z
  .object({
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    type: z.enum(['image/png', 'image/jpeg']),
  })
  .strict();
export type ImageRef = z.infer<typeof imageRef>;

export const designSpec = z
  .object({
    version: z.literal(1),
    fonts: z
      .object({
        heading: z.object({ family: familyId, weight }).strict(),
        body: z.object({ family: familyId, weight }).strict(),
      })
      .strict(),
    headings: z
      .object({
        uppercase: z.boolean(),
        letterSpacing: z.enum(['none', 'wide', 'wider']),
        size: z.enum(['S', 'M', 'L']),
      })
      .strict(),
    colors: z.object({ accent: color, text: color, muted: color, lines: color, headerFill: color }).strict(),
    header: z
      .object({
        logo: z.enum(['left', 'right', 'center']),
        logoSize: z.enum(['S', 'M', 'L']),
        details: z.enum(['line', 'block']),
        tagline: z.boolean(),
      })
      .strict(),
    background: z
      .object({
        kind: z.enum(['none', 'fill', 'panel', 'images']),
        fill: color,
        panel: color,
        first: imageRef.nullable(),
        rest: imageRef.nullable(),
      })
      .strict(),
    table: z.enum(['ruled', 'striped', 'minimal']),
    totals: z.enum(['plain', 'filled']),
    footer: z.object({ en: line, he: line }).strict(),
    margins: z.enum(['normal', 'wide']),
  })
  .strict();
export type DesignSpec = z.infer<typeof designSpec>;

/** The starting point of a new design: today's look, written as design values. */
export function defaultSpec(): DesignSpec {
  return {
    version: 1,
    fonts: { heading: { family: 'hanken-grotesk', weight: 'bold' }, body: { family: 'hanken-grotesk', weight: 'regular' } },
    headings: { uppercase: false, letterSpacing: 'none', size: 'M' },
    colors: { accent: '#2a6fdb', text: '#1a1a1a', muted: '#6b7280', lines: '#dde3eb', headerFill: '#ffffff' },
    header: { logo: 'right', logoSize: 'M', details: 'line', tagline: true },
    background: { kind: 'none', fill: '#ffffff', panel: '#ffffff', first: null, rest: null },
    table: 'ruled',
    totals: 'plain',
    footer: { en: '', he: '' },
    margins: 'normal',
  };
}

export const designName = z.string().trim().min(1, 'Give the design a name.').max(80);

/**
 * The group a document belongs to (R50, "Document groups"): QT is a quote, PR, PF, 300 and 332
 * ask for money, and receipts, invoices and credits are tax documents. Contracts are their own.
 */
export function groupForDocument(type: string, kind: string): Exclude<DesignGroup, 'contracts'> {
  if (type === 'QT' || kind === 'quote') return 'quotes';
  if (kind === 'demand' || ['PR', 'PF', '300', '332'].includes(type)) return 'requests';
  return 'tax';
}

/** Canonical JSON: keys sorted, so the same design always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function sha256Text(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
