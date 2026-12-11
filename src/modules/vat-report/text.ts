import type { Field, VatFigures } from './figures';
import type { Deadline } from './deadlines';

/** R74: the report's words in both languages, shared by the screen, the exports and the alerts. */
export type Lang = 'en' | 'he';
export interface Text {
  en: string;
  he: string;
}

export interface Warning extends Text {
  code: string;
}

export const REPORT_TITLE: Text = { en: 'Periodic VAT report', he: 'דוח תקופתי למע"מ' };

export const FIELD_LABELS: Record<Exclude<Field, 'signedTotal'>, Text> = {
  income: { en: 'Taxable sales, before VAT', he: 'עסקאות חייבות' },
  incomeVat: { en: 'VAT on sales', he: 'מס עסקאות' },
  exemptIncome: { en: 'Exempt and zero-rated sales', he: 'עסקאות פטורות או בשיעור אפס' },
  assetVat: { en: 'Input VAT on equipment', he: 'תשומות ציוד' },
  expenseVat: { en: 'Other input VAT', he: 'תשומות אחרות' },
};

export const TOTAL_LABELS: Record<VatFigures['reportType'], Text> = {
  1: { en: 'Total to pay', he: 'סכום לתשלום' },
  2: { en: 'Total refund', he: 'סכום להחזר' },
  3: { en: 'Zero report', he: 'דוח אפס' },
};

/** '202604' and a two-month range read as 03-04/2026. */
export function periodName(p: { from: string; to: string }): string {
  const year = p.to.slice(0, 4);
  const [a, b] = [p.from.slice(5, 7), p.to.slice(5, 7)];
  return a === b ? `${b}/${year}` : `${a}-${b}/${year}`;
}

export const ils = (shekelsAmount: number): string => `₪${shekelsAmount.toLocaleString('en-US')}`;

export const ESTIMATED: Text = {
  en: 'Estimated. The Tax Authority has not published this date.',
  he: 'תאריך משוער. רשות המסים עוד לא פרסמה את המועד.',
};

export interface FigureLine {
  field: Field;
  en: string;
  he: string;
  /** Whole shekels. */
  value: number;
}

/** The figures in the order of the form. Two rates give two pairs of sales lines. */
export function figureLines(f: VatFigures): FigureLine[] {
  const many = f.incomeItems.length > 1;
  const label = (field: 'income' | 'incomeVat', rate: number): Text => {
    const t = FIELD_LABELS[field];
    return many ? { en: `${t.en} (${rate}%)`, he: `${t.he} (${rate}%)` } : t;
  };
  return [
    ...f.incomeItems.flatMap((i) => [
      { field: 'income' as const, ...label('income', i.vatRate), value: i.income },
      { field: 'incomeVat' as const, ...label('incomeVat', i.vatRate), value: i.incomeVat },
    ]),
    { field: 'exemptIncome', ...FIELD_LABELS.exemptIncome, value: f.exemptIncome },
    { field: 'assetVat', ...FIELD_LABELS.assetVat, value: f.assetVat },
    { field: 'expenseVat', ...FIELD_LABELS.expenseVat, value: f.expenseVat },
    { field: 'signedTotal', ...TOTAL_LABELS[f.reportType], value: f.totalVat },
  ];
}

export const WARN = {
  periodOpen: (to: string): Warning => ({ code: 'period_open', en: `The period ends on ${to}. The figures can still change.`, he: `התקופה מסתיימת ב-${to}. הסכומים עוד יכולים להשתנות.` }),
  waitingAllocation: (n: number): Warning => ({
    code: 'waiting_allocation',
    en: `${n} document${n === 1 ? '' : 's'} in this period ${n === 1 ? 'waits' : 'wait'} for an allocation number. ${n === 1 ? 'It is' : 'They are'} not in the figures.`,
    he: `${n} מסמכים בתקופה ממתינים למספר הקצאה. הם לא נכללים בסכומים.`,
  }),
  newExpenses: (n: number): Warning => ({
    code: 'new_expenses',
    en: `${n} expense${n === 1 ? '' : 's'} in this period ${n === 1 ? 'is' : 'are'} not filed yet. ${n === 1 ? 'It is' : 'They are'} in the figures. Review ${n === 1 ? 'it' : 'them'} first.`,
    he: `${n} הוצאות בתקופה עוד לא תויקו. הן נכללות בסכומים. כדאי לעבור עליהן קודם.`,
  }),
  noRate: (n: number): Warning => ({
    code: 'no_rate',
    en: `${n} item${n === 1 ? '' : 's'} in a foreign currency ${n === 1 ? 'has' : 'have'} no exchange rate and count${n === 1 ? 's' : ''} as 0.`,
    he: `${n} פריטים במטבע חוץ בלי שער חליפין נספרים כ-0.`,
  }),
  refund: (): Warning => ({
    code: 'refund_detail',
    en: 'The Tax Authority limits a refund without invoice detail. The Ledger does not know the limit. A large refund may need the detailed report (PCN874).',
    he: 'רשות המסים מגבילה החזר בלי פירוט חשבוניות. ה-Ledger לא יודע מה התקרה. החזר גדול עשוי לחייב דיווח מפורט (PCN874).',
  }),
  detailedTrack: (): Warning => ({
    code: 'detailed_track',
    en: 'This business files the detailed report (PCN874). It cannot file through the short form.',
    he: 'העסק מגיש דיווח מפורט (PCN874). אי אפשר לדווח בטופס המקוצר.',
  }),
  rounding: (rate: number, vat: number, expected: number): Warning => ({
    code: 'vat_rounding',
    en: `VAT on sales is ${ils(vat)}. Sales times ${rate}% is ${ils(expected)}. The gap is rounding.`,
    he: `מס העסקאות הוא ${ils(vat)}. העסקאות כפול ${rate}% הן ${ils(expected)}. ההפרש הוא עיגול.`,
  }),
  exemptBelowZero: (by: number): Warning => ({
    code: 'exempt_below_zero',
    en: `Exempt credits are ${ils(by)} more than exempt sales. The form takes no negative number, so it shows 0. Ask your accountant.`,
    he: `הזיכויים הפטורים גדולים מהעסקאות הפטורות ב-${ils(by)}. הטופס לא מקבל מספר שלילי ולכן מוצג 0. כדאי לשאול את רואה החשבון.`,
  }),
  noVatNumber: (): Warning => ({ code: 'no_vat_number', en: 'The business VAT number is missing. Add it in Settings > Business.', he: 'חסר מספר עוסק. אפשר להוסיף אותו בהגדרות > עסק.' }),
  fromSwitch: (from: string): Warning => ({ code: 'from_switch', en: `The business charges VAT from ${from}. Earlier documents are not in the figures.`, he: `העסק גובה מע"מ מ-${from}. מסמכים קודמים לא נכללים בסכומים.` }),
};

export interface AlertFacts {
  business: string;
  period: string;
  deadline: Deadline;
  /** Positive to pay, negative to receive, whole shekels. */
  signedTotal: number;
  daysLeft: number;
  link: string;
}

function due(facts: AlertFacts, lang: Lang): string {
  const n = Math.abs(facts.daysLeft);
  if (lang === 'he') return facts.daysLeft > 0 ? `בעוד ${n} ימים` : facts.daysLeft === 0 ? 'היום' : `באיחור של ${n} ימים`;
  return facts.daysLeft > 0 ? `in ${n} day${n === 1 ? '' : 's'}` : facts.daysLeft === 0 ? 'today' : `${n} day${n === 1 ? '' : 's'} late`;
}

function lines(facts: AlertFacts, lang: Lang, what: Text, amount: Text): { subject: string; text: string } {
  const he = lang === 'he';
  return {
    subject: `${what[lang]} ${facts.period}, ${due(facts, lang)}`,
    text: [
      he ? `עסק: ${facts.business}` : `Business: ${facts.business}`,
      `${what[lang]}: ${facts.period}`,
      `${he ? 'מועד אחרון' : 'Due'}: ${facts.deadline.date} (${due(facts, lang)})`,
      ...(facts.deadline.estimated ? [ESTIMATED[lang]] : []),
      amount[lang],
      facts.link,
    ].join('\n'),
  };
}

export function vatAlertText(facts: AlertFacts, lang: Lang): { subject: string; text: string } {
  const label = TOTAL_LABELS[facts.signedTotal > 0 ? 1 : facts.signedTotal < 0 ? 2 : 3];
  const n = ils(Math.abs(facts.signedTotal));
  return lines(facts, lang, REPORT_TITLE, { en: `${label.en}: ${n}`, he: `${label.he}: ${n}` });
}

export function advanceAlertText(facts: AlertFacts, base: string, rate: string, lang: Lang): { subject: string; text: string } {
  const n = ils(facts.signedTotal);
  return lines(facts, lang, { en: 'Income tax advance', he: 'מקדמת מס הכנסה' }, { en: `To pay: ${n} (${base} at ${rate}%)`, he: `לתשלום: ${n} (${base} לפי ${rate}%)` });
}
