import { FONT_STACK, fontFaceCss } from '../pdf/fonts';
import { toCsv } from '../reports/csv';
import { type XlsxSheet, buildXlsx } from '../reports/xlsx';
import type { VatReport } from './service';
import { ESTIMATED, type Lang, REPORT_TITLE, ils, periodName } from './text';

/** R74: the report as a PDF, CSV, XLSX, and the JSON an accountant's software reads. */

const WORDS = {
  en: { period: 'Period', number: 'VAT number', due: 'Due', field: 'Field', amount: 'Amount, ILS', filed: 'Filed on', reference: 'Reference', notes: 'Notes', rate: 'VAT rate' },
  he: { period: 'תקופה', number: 'מספר עוסק', due: 'מועד אחרון', field: 'שדה', amount: 'סכום בש"ח', filed: 'הוגש בתאריך', reference: 'אסמכתה', notes: 'הערות', rate: 'שיעור מע"מ' },
} as const;

function head(r: VatReport, lang: Lang): [string, string][] {
  const w = WORDS[lang];
  return [
    [w.period, periodName(r.period)],
    [w.number, r.corporateNumber ?? ''],
    [w.rate, r.figures.incomeItems.map((i) => `${i.vatRate}%`).join(', ')],
    [w.due, r.deadline.date + (r.deadline.estimated ? ` (${ESTIMATED[lang]})` : '')],
    ...(r.filing ? ([[w.filed, r.filing.filedOn], [w.reference, r.filing.reference ?? '']] as [string, string][]) : []),
  ];
}

const table = (r: VatReport, lang: Lang): (string | number)[][] => r.lines.map((l) => [l[lang], l.value]);

export function vatReportCsv(r: VatReport, lang: Lang): string {
  const w = WORDS[lang];
  // The mark at the start tells Excel the file is UTF-8, so Hebrew reads right.
  return `\uFEFF${toCsv([w.field, w.amount], [...head(r, lang), ...table(r, lang)])}`;
}

/** One sheet, also a sheet of the accountant pack. */
export function vatReportSheet(r: VatReport, lang: Lang): XlsxSheet {
  const w = WORDS[lang];
  return {
    name: lang === 'he' ? 'דוח תקופתי' : 'VAT report',
    rows: [[REPORT_TITLE[lang], ''], ...head(r, lang), ['', ''], [w.field, w.amount], ...table(r, lang), ['', ''], ...r.warnings.map((x) => [x[lang], ''])],
  };
}

export const vatReportXlsx = (r: VatReport, lang: Lang): Uint8Array => buildXlsx([vatReportSheet(r, lang)]);

/**
 * The input of the Tax Authority's VatReportV3Api, field for field. The Ledger does not send it:
 * only a registered representative can. It is for the accountant's software.
 */
export function vatReportApiInput(r: VatReport): Record<string, unknown> {
  return {
    BookkeepingCorporateNumber: 0,
    CorporateNumber: Number(r.corporateNumber ?? 0),
    ReportPeriod: Number(r.period.key),
    ReportType: r.figures.reportType,
    TotalVAT: r.figures.totalVat,
    ExemptIncome: r.figures.exemptIncome,
    AssetVAT: r.figures.assetVat,
    ExpenseVAT: r.figures.expenseVat,
    PaymentMethod: 0,
    NumberOfPayments: 0,
    IncomeItems: r.figures.incomeItems.map((i) => ({ Income: i.income, VATRate: i.vatRate, IncomeVAT: i.incomeVat })),
  };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function vatReportHtml(r: VatReport, business: string, lang: Lang): string {
  const w = WORDS[lang];
  const rtl = lang === 'he';
  const rows = r.lines
    .map((l) => `<tr${l.field === 'signedTotal' ? ' class="total"' : ''}><td>${esc(l[lang])}</td><td class="n"><bdi>${esc(ils(l.value))}</bdi></td></tr>`)
    .join('');
  return `<!doctype html><html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${fontFaceCss()}
@page { size: A4; margin: 18mm; }
body { font-family: ${FONT_STACK}; font-size: 11pt; color: #1a1a1a; margin: 0; }
h1 { font-size: 18pt; margin: 0 0 2mm; } h2 { font-size: 11pt; margin: 8mm 0 2mm; }
table { width: 100%; border-collapse: collapse; margin-top: 6mm; }
td, th { padding: 2.5mm 2mm; border-bottom: .3mm solid #ddd; text-align: start; }
.n { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; } .total td { font-weight: 700; border-top: .5mm solid #1a1a1a; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 1mm 6mm; margin: 4mm 0 0; } dt { color: #666; } dd { margin: 0; } li { margin-bottom: 1.5mm; }
</style></head><body><h1>${esc(REPORT_TITLE[lang])}</h1><div>${esc(business)}</div>
<dl>${head(r, lang)
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd><bdi>${esc(v)}</bdi></dd>`)
    .join('')}</dl>
<table><thead><tr><th>${esc(w.field)}</th><th class="n">${esc(w.amount)}</th></tr></thead><tbody>${rows}</tbody></table>
${r.warnings.length > 0 ? `<h2>${esc(w.notes)}</h2><ul>${r.warnings.map((x) => `<li>${esc(x[lang])}</li>`).join('')}</ul>` : ''}
</body></html>`;
}
