/**
 * R51: the seam between the PDF and contract renderers and Document design. The public Ledger
 * ships the no-op defaults below, so every PDF and contract keeps today's look. A licensed build
 * overlays src/pro/index.ts, which fills these hooks at start up. pdf/ and contracts/ import from
 * this file only, never from a design module.
 */

/** The document groups a design can be assigned to. Kept here, since pdf/ needs the mapping. */
export const DESIGN_GROUPS = ['quotes', 'requests', 'tax', 'contracts'] as const;
export type DesignGroup = (typeof DESIGN_GROUPS)[number];

/**
 * The group a document belongs to (R50, "Document groups"): QT is a quote, PR, PF, 300 and 332
 * ask for money, and receipts, invoices and credits are tax documents. Contracts are their own.
 */
export function groupForDocument(type: string, kind: string): Exclude<DesignGroup, 'contracts'> {
  if (type === 'QT' || kind === 'quote') return 'quotes';
  if (kind === 'demand' || ['PR', 'PF', '300', '332'].includes(type)) return 'requests';
  return 'tax';
}

/** A design ready to render. The renderers only read id and hash. The rest belongs to the hooks. */
export interface RenderDesign {
  id: number;
  /** SHA-256 of the design's canonical JSON. Stored with every PDF it made. */
  hash: string;
  spec: unknown;
  fontCss: string;
  headingStack: string;
  bodyStack: string;
  firstImage: string | null;
  restImage: string | null;
}

/** What a sent contract stores, so its signing page and signed PDF keep the look it was sent with. */
export interface DesignSnapshot {
  id: number;
  hash: string;
  spec: unknown;
}

export interface DesignHooks {
  /** The design a group renders with now, or null for today's look. `env` is the Worker env. R56: per brand, null is the default brand. */
  loadRenderDesign(db: D1Database, files: R2Bucket, env: object, businessId: number, group: DesignGroup, brandId: number | null): Promise<RenderDesign | null>;
  /** A stored snapshot made ready to render again, or null. */
  loadSnapshotDesign(db: D1Database, files: R2Bucket, businessId: number, snapshot: DesignSnapshot): Promise<RenderDesign | null>;
  /** CSS added after today's document CSS. */
  documentDesignCss(d: RenderDesign): string;
  /** CSS added after today's contract CSS. */
  contractDesignCss(d: RenderDesign): string;
  /** The design's footer line for a language, or null when there is none. */
  designFooterText(d: RenderDesign, lang: 'en' | 'he'): string | null;
}

const noHooks: DesignHooks = {
  loadRenderDesign: async () => null,
  loadSnapshotDesign: async () => null,
  documentDesignCss: () => '',
  contractDesignCss: () => '',
  designFooterText: () => null,
};

let hooks: DesignHooks = noHooks;

/** Called once by src/pro/index.ts in a licensed build. */
export function registerDesignHooks(next: Partial<DesignHooks>): void {
  hooks = { ...noHooks, ...next };
}

/** Back to the no-op defaults. For tests. */
export function resetDesignHooks(): void {
  hooks = noHooks;
}

export const loadRenderDesign: DesignHooks['loadRenderDesign'] = (...a) => hooks.loadRenderDesign(...a);
export const loadSnapshotDesign: DesignHooks['loadSnapshotDesign'] = (...a) => hooks.loadSnapshotDesign(...a);
export const documentDesignCss = (d: RenderDesign): string => hooks.documentDesignCss(d);
export const contractDesignCss = (d: RenderDesign): string => hooks.contractDesignCss(d);

/** The footer line, or '' without a design or a line. */
export function designFooterText(d: RenderDesign | null | undefined, lang: 'en' | 'he'): string {
  return d ? (hooks.designFooterText(d, lang) ?? '') : '';
}
