import { imageKey, toBase64 } from './assets';
import { designFonts } from './fonts';
import { FONT_WEIGHTS, type DesignGroup, type DesignSpec } from './schema';
import { designForGroup } from './service';

/**
 * R50 task 3: a design, ready to render. Every CSS value below comes from a validated enum or a
 * #rrggbb colour (schema.ts), so no text a person typed ever reaches the page as CSS. Today's CSS
 * stays the base. A design only adds rules after it.
 *
 * Locked elements (document type and number, original or copy, allocation number, signed badge,
 * signature block, legal lines, "not a tax invoice") are never hidden, moved or set below 8pt
 * here. A design changes their font and colour only.
 */

export interface RenderDesign {
  id: number;
  /** SHA-256 of the design's canonical JSON. Stored with every PDF it made. */
  hash: string;
  spec: DesignSpec;
  fontCss: string;
  headingStack: string;
  bodyStack: string;
  /** Background images as data URIs, when the design has them. */
  firstImage: string | null;
  restImage: string | null;
}

async function imageUri(files: R2Bucket, ref: DesignSpec['background']['first']): Promise<string | null> {
  if (!ref) return null;
  const object = await files.get(imageKey(ref));
  if (!object) return null;
  return `data:${ref.type};base64,${toBase64(new Uint8Array(await object.arrayBuffer()))}`;
}

/** Fonts and images of one design, read from R2 once per render. */
export async function prepareDesign(db: D1Database, files: R2Bucket, businessId: number, d: { id: number; hash: string; spec: DesignSpec }): Promise<RenderDesign> {
  const fonts = await designFonts(db, files, businessId, d.spec);
  const images = d.spec.background.kind === 'images';
  return {
    id: d.id,
    hash: d.hash,
    spec: d.spec,
    fontCss: fonts.css,
    headingStack: fonts.headingStack,
    bodyStack: fonts.bodyStack,
    firstImage: images ? await imageUri(files, d.spec.background.first) : null,
    restImage: images ? await imageUri(files, d.spec.background.rest) : null,
  };
}

/** The design a document group renders with now, or null for today's look. */
export async function loadRenderDesign(db: D1Database, files: R2Bucket, businessId: number, group: DesignGroup): Promise<RenderDesign | null> {
  const d = await designForGroup(db, businessId, group);
  return d ? prepareDesign(db, files, businessId, d) : null;
}

const MARGIN = { normal: '16mm', wide: '24mm' } as const;
const SPACING = { none: 'normal', wide: '0.06em', wider: '0.14em' } as const;
const LOGO_MM = { S: 12, M: 16, L: 24 } as const;
// Heading sizes in pt: business name, document title, section headings. Never below 8pt.
const SIZES = {
  S: { name: 14, title: 12, h1: 13.5, h2: 11, h3: 10 },
  M: { name: 16, title: 13.5, h1: 15, h2: 12, h3: 10.5 },
  L: { name: 19, title: 16, h1: 18, h2: 14, h3: 11.5 },
} as const;

/** @page rules: margins and the background (a fill, a fill with an inset panel, or images on page 1 and the rest). */
function pageCss(d: RenderDesign): string {
  const s = d.spec;
  const margin = MARGIN[s.margins];
  const bg = s.background;
  const rules = [`@page { margin: ${margin}; }`];
  if (bg.kind === 'fill') rules.push(`@page { background: ${bg.fill}; }`);
  if (bg.kind === 'panel') rules.push(`@page { background: linear-gradient(${bg.panel}, ${bg.panel}) center / calc(100% - 16mm) calc(100% - 16mm) no-repeat, ${bg.fill}; }`);
  if (bg.kind === 'images') {
    const first = d.firstImage ?? d.restImage;
    const rest = d.restImage ?? d.firstImage;
    if (rest) rules.push(`@page { background: url("${rest}") 0 0 / 100% 100% no-repeat; }`);
    if (first) rules.push(`@page :first { background: url("${first}") 0 0 / 100% 100% no-repeat; }`);
  }
  return rules.join('\n');
}

function headingRule(d: RenderDesign): string {
  const h = d.spec.headings;
  return `font-family: ${d.headingStack}; font-weight: ${FONT_WEIGHTS[d.spec.fonts.heading.weight]}; text-transform: ${h.uppercase ? 'uppercase' : 'none'}; letter-spacing: ${SPACING[h.letterSpacing]};`;
}

/** Rules a design adds on top of `documentStyles()` for invoices, receipts, quotes and requests. */
export function documentDesignCss(d: RenderDesign): string {
  const s = d.spec;
  const c = s.colors;
  const size = SIZES[s.headings.size];
  const logo = LOGO_MM[s.header.logoSize];
  const header =
    s.header.logo === 'left'
      ? `.header-top { padding-right: 0; padding-left: ${logo + 4}mm; }\n.logo-tile { right: auto; left: 0; width: ${logo}mm; height: ${logo}mm; }\n.logo-tile svg, .logo-tile .logo-image { object-position: left top; }`
      : s.header.logo === 'center'
        ? `.header-top { padding-right: 0; padding-top: ${logo + 3}mm; text-align: center; }\n.header-top .icon-row { justify-content: center; }\n.logo-tile { right: auto; left: 50%; transform: translateX(-50%); width: ${logo}mm; height: ${logo}mm; }\n.logo-tile svg, .logo-tile .logo-image { object-position: center top; }`
        : `.header-top { padding-right: ${logo + 4}mm; }\n.logo-tile { width: ${logo}mm; height: ${logo}mm; }`;
  const table =
    s.table === 'striped'
      ? `table.items tbody tr:nth-child(even) td { background: ${c.headerFill}; }\ntable.items th, table.items td { border-bottom-color: ${c.lines}; }`
      : s.table === 'minimal'
        ? `table.items td { border-bottom: none; }\ntable.items thead th { border-bottom: 1px solid ${c.lines}; }`
        : `table.items th, table.items td { border-bottom-color: ${c.lines}; }`;
  return `
/* R50 document design ${d.id} */
${d.fontCss}
${pageCss(d)}
body { font-family: ${d.bodyStack}; font-weight: ${FONT_WEIGHTS[s.fonts.body.weight]}; color: ${c.text}; }
.business-name, .doc-title, .block-title, .client-name { ${headingRule(d)} }
.business-name { font-size: ${size.name}pt; }
.doc-title { font-size: ${size.title}pt; }
.muted, .tagline, .line-detail, .grand-ccy, .footer, .icon { color: ${c.muted}; }
.rule, .section + .section, .footer { border-color: ${c.lines}; }
.rule { border-top-color: ${c.lines}; }
.badge, .badge .icon { color: ${c.accent}; }
table.items thead th { background: ${c.headerFill}; color: ${c.text}; }
${table}
${s.totals === 'filled' ? `.totals tr.grand td { background: ${c.accent}; color: #ffffff; }\n.totals tr.grand .grand-ccy { color: #ffffff; }\ntable.items tfoot tr.grand td { background: ${c.accent}; color: #ffffff; }` : ''}
${header}
${s.header.details === 'block' ? '.header-top .icon-row { flex-direction: column; align-items: flex-start; gap: 1mm; }' : ''}
${s.header.tagline ? '' : '.tagline { display: none; }'}
.design-footer { margin-top: 6mm; font-size: 8.5pt; color: ${c.muted}; text-align: center; }
`.trim();
}

/** Rules a design adds on top of the contract styles. */
export function contractDesignCss(d: RenderDesign): string {
  const s = d.spec;
  const c = s.colors;
  const size = SIZES[s.headings.size];
  const logo = LOGO_MM[s.header.logoSize];
  const head =
    s.header.logo === 'left'
      ? '.head { flex-direction: row-reverse; }'
      : s.header.logo === 'center'
        ? '.head { flex-direction: column-reverse; justify-content: center; text-align: center; }'
        : '';
  const table =
    s.table === 'striped'
      ? `table.md-table th, table.md-table td { border: none; border-bottom: 1px solid ${c.lines}; }\ntable.md-table tbody tr:nth-child(even) td { background: ${c.headerFill}; }`
      : s.table === 'minimal'
        ? `table.md-table th, table.md-table td { border: none; }\ntable.md-table thead th { border-bottom: 1px solid ${c.lines}; }`
        : `table.md-table th, table.md-table td { border-color: ${c.lines}; }`;
  return `
/* R50 contract design ${d.id} */
${d.fontCss}
${pageCss(d)}
body { font-family: ${d.bodyStack}; font-weight: ${FONT_WEIGHTS[s.fonts.body.weight]}; color: ${c.text}; }
h1, h2, h3, h4, .head .biz { ${headingRule(d)} }
h1 { font-size: ${size.h1}pt; } h2 { font-size: ${size.h2}pt; } h3, h4 { font-size: ${size.h3}pt; }
h1, h2, h3, h4 { color: ${c.accent}; }
.head { border-bottom-color: ${c.lines}; }
.head img { max-height: ${logo}mm; }
${head}
hr, .body + .body { border-top-color: ${c.lines}; }
table.md-table thead th { background: ${c.headerFill}; }
${table}
table.md-labels td, table.md-labels th { border: none; background: none; }
table.md-labels td:first-child { color: ${c.accent}; }
.scope-desc { color: ${c.muted}; }
.design-footer { margin-top: 6mm; font-size: 8.5pt; color: ${c.muted}; text-align: center; }
`.trim();
}

/** The design's footer line for a language, or '' when it has none. */
export function designFooterText(d: RenderDesign | null | undefined, lang: 'en' | 'he'): string {
  if (!d) return '';
  const f = d.spec.footer;
  return (lang === 'he' ? f.he || f.en : f.en || f.he).trim();
}
