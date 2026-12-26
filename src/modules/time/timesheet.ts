import { all, first } from '../../core/db';
import type { Env } from '../../env';
import type { DocRow } from '../documents/repo';
import { displayNumber } from '../documents/types';
import { fetchBusiness } from '../pdf/store';
import type { PdfEngine } from '../pdf/engine';
import { FONT_STACK, fontFaceCss } from '../pdf/fonts';
import { formatDate, formatQuantity } from '../pdf/format';
import { logoMarkup } from '../pdf/logo';
import { ENTRY_SQL, type EntryRow, type EntryView, entryView, hoursMilli } from './service';

/**
 * The timesheet: a plain work record that goes out next to a document. It has no number, no
 * price and no tax meaning, and says so at the bottom. A bilingual document gets a bilingual one.
 */

const esc = (v: string | null | undefined) => (v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 90 is "1:30". */
export const clock = (minutes: number): string => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;

const TEXT = {
  title: ['Timesheet', 'דוח שעות'],
  attached: ['Attached to', 'מצורף ל'],
  to: ['to', 'עד'],
  date: ['Date', 'תאריך'],
  service: ['Service', 'שירות'],
  work: ['Work', 'עבודה'],
  hours: ['Hours', 'שעות'],
  total: ['Total', 'סה"כ'],
  note: ['Work record only. This is not a tax document.', 'רישום עבודה בלבד. זה אינו מסמך מס.'],
} as const;

export interface TimesheetData {
  business: { nameEn: string; nameHe: string | null; logoDataUri: string | null };
  client: { nameEn: string | null; nameHe: string | null };
  documentLabel: string | null;
  bilingual: boolean;
  entries: EntryView[];
}

export function timesheetHtml(d: TimesheetData): string {
  const both = (en: string, he: string) => (d.bilingual ? `${esc(en)} / <span dir="rtl" lang="he">${esc(he)}</span>` : esc(en));
  const t = (key: keyof typeof TEXT) => both(TEXT[key][0], TEXT[key][1]);
  const auto = (v: string | null) => (v ? `<bdi>${esc(v)}</bdi>` : '');
  const name = (en: string | null, he: string | null) => {
    const first = en || he;
    return d.bilingual && en && he && en !== he ? `${auto(en)} / ${auto(he)}` : auto(first);
  };
  const dates = d.entries.map((e) => e.date).sort();
  const total = d.entries.reduce((s, e) => s + e.billMinutes, 0);
  const services = new Map<number, { name: string; minutes: number }>();
  for (const e of d.entries) {
    const s = services.get(e.itemId) ?? { name: name(e.serviceNameEn, e.serviceNameHe), minutes: 0 };
    s.minutes += e.billMinutes;
    services.set(e.itemId, s);
  }
  const rows = d.entries
    .map(
      (e) =>
        `<tr><td class="num">${formatDate(e.date)}</td><td>${name(e.serviceNameEn, e.serviceNameHe)}</td><td>${auto(e.note)}</td><td class="num end">${clock(e.billMinutes)}</td></tr>`,
    )
    .join('');
  const sums = [...services.values()].map((s) => `<tr><td>${s.name}</td><td class="num end">${formatQuantity(hoursMilli(s.minutes))}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Timesheet</title><style>
${fontFaceCss()}
@page { size: A4; margin: 16mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: ${FONT_STACK}; font-size: 10.5pt; color: #1a1a1a; background: #fff; }
header { position: relative; padding-right: 20mm; min-height: 16mm; }
.logo { position: absolute; top: 0; right: 0; width: 16mm; height: 16mm; }
.logo svg, .logo img { width: 100%; height: 100%; object-fit: contain; }
.business { font-size: 16pt; font-weight: 700; }
.muted { color: #4b5563; font-size: 9.5pt; }
hr { border: 0; border-top: 1px solid #dde3eb; margin: 4mm 0; }
h1 { font-size: 13.5pt; margin: 0 0 1mm; }
table { width: 100%; border-collapse: collapse; margin-top: 5mm; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th { text-align: left; font-size: 9pt; color: #4b5563; font-weight: 700; border-bottom: 1px solid #1a1a1a; padding: 1.5mm 2mm 1.5mm 0; }
td { border-bottom: 1px solid #dde3eb; padding: 2mm 2mm 2mm 0; vertical-align: top; overflow-wrap: anywhere; }
.num { direction: ltr; white-space: nowrap; font-variant-numeric: tabular-nums; }
.end { text-align: right; padding-right: 0; }
tr.total td { font-weight: 700; border-bottom: 0; }
.sums { width: 60mm; margin-left: auto; break-inside: avoid; }
@media screen { body { max-width: 210mm; margin: 0 auto; padding: 12mm; } }
footer { margin-top: 8mm; color: #4b5563; font-size: 9pt; }
</style></head><body>
<header><div class="business">${auto(d.business.nameEn || d.business.nameHe)}</div>
${d.documentLabel ? `<div class="muted">${t('attached')} <span class="num">${esc(d.documentLabel)}</span></div>` : ''}
<div class="logo">${logoMarkup(d.business.logoDataUri)}</div></header><hr>
<h1>${t('title')}</h1>
<div class="muted">${name(d.client.nameEn, d.client.nameHe)}${dates.length ? `, <span class="num">${formatDate(dates[0]!)}</span>${dates[0] !== dates[dates.length - 1] ? ` ${t('to')} <span class="num">${formatDate(dates[dates.length - 1]!)}</span>` : ''}` : ''}</div>
<table><thead><tr><th>${t('date')}</th><th>${t('service')}</th><th>${t('work')}</th><th class="end">${t('hours')}</th></tr></thead>
<tbody>${rows}<tr class="total"><td colspan="3">${t('total')}</td><td class="num end">${clock(total)}</td></tr></tbody></table>
<table class="sums"><tbody>${sums}</tbody></table>
<footer>${t('note')}</footer>
</body></html>`;
}

/** The data for some entries, before or after they are on a document. Every entry has one client. */
export async function timesheetFor(
  db: D1Database,
  env: Pick<Env, 'FILES'>,
  businessId: number,
  entries: EntryView[],
  opts: { brandId: number | null; documentLabel: string | null; bilingual: boolean },
): Promise<string> {
  const business = await fetchBusiness(db, businessId, opts.brandId, null, env.FILES);
  const one = entries[0];
  return timesheetHtml({
    business: { nameEn: business.nameEn, nameHe: business.nameHe, logoDataUri: business.logoDataUri },
    client: { nameEn: one?.clientNameEn ?? null, nameHe: one?.clientNameHe ?? null },
    documentLabel: opts.documentLabel,
    bilingual: opts.bilingual,
    entries,
  });
}

type TimesheetDoc = Pick<DocRow, 'id' | 'type' | 'number' | 'lang_variant' | 'brand_id'>;

/** The timesheet of a document, or null when no hours are on it. */
export async function documentTimesheet(db: D1Database, env: Pick<Env, 'FILES'>, businessId: number, doc: TimesheetDoc): Promise<string | null> {
  const rows = await all<EntryRow>(db, `${ENTRY_SQL} WHERE e.billed_document_id = ? AND e.business_id = ? ORDER BY e.work_date, e.started_at, e.id`, doc.id, businessId);
  if (rows.length === 0) return null;
  return timesheetFor(
    db,
    env,
    businessId,
    rows.map((r) => entryView(r, 'none')),
    { brandId: doc.brand_id ?? null, documentLabel: displayNumber(doc.type, doc.number), bilingual: doc.lang_variant === 'bilingual' },
  );
}

/** What a send attaches: the timesheet when the document has hours and the box was ticked. */
export async function timesheetAttachment(
  db: D1Database,
  env: Pick<Env, 'FILES'>,
  engine: PdfEngine,
  businessId: number,
  doc: TimesheetDoc,
): Promise<{ filename: string; content: Uint8Array; contentType: string } | null> {
  const row = await first<{ attach: number }>(db, 'SELECT attach FROM document_timesheets WHERE document_id = ?', doc.id);
  if (row?.attach !== 1) return null;
  const html = await documentTimesheet(db, env, businessId, doc);
  if (!html) return null;
  return { filename: timesheetFilename(doc), content: new Uint8Array(await engine.renderPdf(html)), contentType: 'application/pdf' };
}

export const timesheetFilename = (doc: Pick<DocRow, 'id' | 'type' | 'number'>) => `Timesheet-${displayNumber(doc.type, doc.number) ?? doc.id}.pdf`;
