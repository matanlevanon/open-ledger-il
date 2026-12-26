import type { MessageKey } from '../../i18n';
import { en } from '../../i18n/messages/en';
import { he } from '../../i18n/messages/he';

/**
 * R54 task 3: the Settings search index. One entry per tab and per titled section inside a tab.
 * Titles come from the message catalogs, so they match the screen in both languages. Keywords add
 * the words a person types for a setting that sits under another name. `searchIndex.test.ts`
 * fails when a tab or a titled section has no entry. Paid tabs from pro/ get an entry from the
 * same hook that adds the tab (`proSettingsTabs`), so the public build lists none.
 */

export interface SettingsSearchEntry {
  /** The tab key, as in `?tab=`. */
  tab: string;
  /** The section id, as in `&section=`. Missing: the tab itself. */
  section?: string;
  /** The heading the screen shows, the tab label for a tab entry. */
  heading: MessageKey;
  /** A clearer title than the heading, when the heading alone is too short. */
  titleEn?: string;
  titleHe?: string;
  /** Words in English and Hebrew that find this entry. */
  keywords: string[];
  /** R56: the brand the entry opens Settings on. Missing: the entity, or the brand open now. */
  brand?: number;
}

const tab = (key: string, heading: MessageKey, keywords: string[]): SettingsSearchEntry => ({ tab: key, heading, keywords });
const section = (key: string, id: string, heading: MessageKey, keywords: string[], title?: { en: string; he: string }): SettingsSearchEntry => ({
  tab: key,
  section: id,
  heading,
  keywords,
  ...(title ? { titleEn: title.en, titleHe: title.he } : {}),
});

export const SETTINGS_INDEX: SettingsSearchEntry[] = [
  tab('business', 'settings.tabs.business', ['logo', 'name', 'address', 'bank', 'payment link', 'tax id', 'לוגו', 'שם', 'כתובת', 'בנק', 'קישור תשלום', 'מספר עוסק']),
  section('business', 'logo', 'settings.business.logoTitle', ['logo', 'image', 'לוגו', 'תמונה']),
  section('business', 'tax-profile', 'recognition.profile.title', ['car', 'vehicle', 'phone', 'home office', 'vat', 'רכב', 'טלפון', 'משרד בבית', 'מע"מ']),
  tab('documents', 'settings.tabs.documents', ['certificate', 'files', 'upload', 'share', 'אישור', 'קבצים', 'העלאה', 'שיתוף']),
  section('documents', 'list', 'bdocs.listTitle', ['certificate', 'files', 'אישור', 'קבצים'], { en: 'Business documents', he: 'מסמכי העסק' }),
  section('documents', 'links', 'bdocs.linksTitle', ['share', 'link', 'שיתוף', 'קישור']),
  section('documents', 'upload', 'bdocs.uploadTitle', ['upload', 'file', 'העלאה', 'קובץ']),
  tab('businesses', 'settings.tabs.businesses', ['business', 'company', 'firm', 'עסק', 'חברה']),
  section('businesses', 'list', 'businesses.title', ['business', 'switch', 'עסק', 'מעבר']),
  section('businesses', 'add', 'businesses.addTitle', ['new business', 'add', 'עסק חדש', 'הוספה']),
  section('businesses', 'export', 'businesses.export.title', ['export', 'backup', 'move', 'ייצוא', 'גיבוי', 'העברה']),
  section('businesses', 'import', 'businesses.move.importTitle', ['import', 'move', 'ייבוא', 'העברה']),
  section('businesses', 'moved-out', 'businesses.move.markTitle', ['moved', 'move out', 'עבר', 'העברה']),
  tab('brands', 'settings.tabs.brands', ['brand', 'logo', 'tagline', 'trade name', 'מותג', 'לוגו', 'סלוגן', 'שם מסחרי']),
  section('brands', 'client-groups', 'brands.groups.title', ['group', 'client group', 'קבוצה', 'קבוצת לקוחות']),
  tab('issuing', 'settings.tabs.issuing', ['invoice', 'receipt', 'issue', 'documents', 'חשבונית', 'קבלה', 'הפקה', 'מסמכים']),
  section('issuing', 'issuing', 'settings.issuing.title', ['issue', 'invoice', 'הפקה', 'חשבונית']),
  tab('email', 'settings.tabs.email', ['email', 'mail', 'copy', 'reminder', 'אימייל', 'מייל', 'עותק', 'תזכורת']),
  section('email', 'copies', 'settings.email.title', ['copy', 'bcc', 'email', 'עותק', 'אימייל']),
  section('email', 'reminders', 'settings.reminders.title', ['reminder', 'overdue', 'unpaid', 'תזכורת', 'חוב', 'לא שולם']),
  tab('mcp', 'settings.tabs.mcp', ['mcp', 'api', 'claude', 'ai', 'token', 'key', 'טוקן', 'מפתח']),
  section('mcp', 'mcp', 'settings.mcp.title', ['mcp', 'claude', 'ai', 'token', 'טוקן']),
  section('mcp', 'api', 'settings.api.title', ['api', 'key', 'rest', 'מפתח']),
  tab('numbering', 'settings.tabs.numbering', ['number', 'series', 'start', 'מספר', 'סדרה', 'התחלה']),
  section('numbering', 'continue', 'settings.numbering.continueTitle', ['continue', 'number', 'move', 'המשך', 'מספר', 'העברה']),
  tab('tax', 'settings.tabs.tax', ['vat', 'tax', 'ceiling', 'exempt', 'osek', 'מע"מ', 'מס', 'תקרה', 'פטור', 'עוסק']),
  section('tax', 'business-type', 'settings.businessType.title', ['business type', 'osek', 'company', 'סוג עסק', 'עוסק', 'חברה']),
  section('tax', 'ceilings', 'settings.tax.ceilingsTitle', ['ceiling', 'exempt', 'osek patur', 'תקרה', 'פטור']),
  section('tax', 'vat-rates', 'settings.tax.vatRatesTitle', ['vat', 'rate', 'מע"מ', 'שיעור']),
  section('tax', 'annual-caps', 'recognition.caps.title', ['cap', 'gift', 'per diem', 'lodging', 'mobile', 'תקרה', 'מתנה', 'אש"ל', 'לינה', 'נייד']),
  section('tax', 'deadlines', 'vat.deadlines.title', ['deadline', 'due date', 'calendar', 'vat', 'מועד', 'תאריך', 'לוח']),
  // After the Tax entries, so "VAT" still opens Tax first.
  section('business', 'vat-reporting', 'vat.card.title', ['vat', 'report', 'reminder', 'alert', 'מע"מ', 'דוח', 'תזכורת']),
  section('business', 'advances', 'vat.advance.title', ['advance', 'income tax', 'מקדמות', 'מס הכנסה']),
  tab('rates', 'settings.tabs.rates', ['exchange', 'currency', 'fx', 'boi', 'dollar', 'euro', 'מטבע', 'שער', 'דולר', 'יורו']),
  section('rates', 'rates', 'settings.rates.title', ['exchange', 'currency', 'מטבע', 'שער']),
  tab('paymentMethods', 'settings.tabs.paymentMethods', ['payment', 'bank', 'bit', 'paybox', 'paypal', 'card', 'תשלום', 'בנק', 'ביט', 'כרטיס']),
  tab('services', 'settings.tabs.services', ['services', 'items', 'price', 'catalog', 'line', 'שירותים', 'פריטים', 'מחיר', 'קטלוג', 'שורה']),
  tab('time', 'settings.tabs.time', ['time', 'hours', 'timer', 'hourly', 'timesheet', 'שעות', 'טיימר', 'שעתי', 'דוח שעות']),
  section('time', 'rounding', 'time.rounding.title', ['round', 'minutes', 'עיגול', 'דקות']),
  section('time', 'rates', 'time.rates.title', ['rate', 'hourly', 'price', 'מחיר', 'תעריף', 'לשעה']),
  section('time', 'reminder', 'time.reminder.title', ['reminder', 'email', 'end of day', 'תזכורת', 'סוף היום']),
  tab('contracts', 'settings.tabs.contracts', ['contract', 'template', 'work order', 'terms', 'הסכם', 'תבנית', 'הזמנת עבודה', 'תנאים']),
  section('contracts', 'services', 'contracts.services.title', ['services', 'work order', 'scope', 'שירותים', 'הזמנת עבודה', 'היקף'], {
    en: 'Work order services',
    he: 'שירותי הזמנת עבודה',
  }),
  tab('signature', 'settings.tabs.signature', ['signature', 'sign', 'certificate', 'חתימה', 'אישור']),
  section('signature', 'digital', 'settings.signing.title', ['digital signature', 'certificate', 'pades', 'חתימה דיגיטלית', 'תעודה']),
  section('signature', 'image', 'settings.signature.imageTitle', ['signature image', 'image', 'תמונת חתימה', 'תמונה']),
  tab('expenses', 'settings.tabs.expenses', ['expense', 'receipt', 'drive', 'הוצאה', 'קבלה', 'דרייב']),
  section('expenses', 'categories', 'settings.expenses.categoriesTitle', ['category', 'קטגוריה']),
  section('expenses', 'apply-rates', 'recognition.past.title', ['rates', 'recognized', 'vat', 'income tax', 'שיעורים', 'מוכר', 'מע"מ', 'מס הכנסה']),
  section('expenses', 'reader', 'settings.expenses.readerTitle', ['ai', 'read', 'ocr', 'קריאה']),
  section('expenses', 'folder', 'settings.expenses.folderTitle', ['drive', 'folder', 'google', 'דרייב', 'תיקייה']),
  section('expenses', 'index-sheet', 'settings.expenses.titleTitle', ['index', 'sheet', 'spreadsheet', 'title', 'אינדקס', 'גיליון', 'כותרת'], {
    en: 'Index sheet',
    he: 'גיליון אינדקס',
  }),
  section('expenses', 'sync','settings.expenses.syncTitle', ['sync', 'daily', 'סנכרון', 'יומי']),
  section('expenses', 'inbox', 'settings.inbox.title', ['email', 'inbox', 'forward', 'אימייל', 'תיבה', 'העברה']),
  section('expenses', 'financy', 'settings.financy.title', ['financy', 'bank', 'card', 'בנק', 'כרטיס']),
  section('expenses', 'transactions', 'settings.expenses.financyTitle', ['transactions', 'bank', 'card', 'תנועות', 'בנק', 'כרטיס']),
  section('expenses', 'wise', 'settings.wise.title', ['wise', 'bank', 'transfer', 'בנק', 'העברה']),
  tab('dashboard', 'settings.tabs.dashboard', ['dashboard', 'cards', 'home', 'לוח', 'כרטיסים', 'בית']),
  tab('backups', 'settings.tabs.backups', ['backup', 'integrity', 'check', 'restore', 'גיבוי', 'תקינות', 'בדיקה', 'שחזור']),
  section('backups', 'integrity', 'settings.backups.checkTitle', ['integrity', 'check', 'hash', 'תקינות', 'בדיקה']),
  section('backups', 'backups', 'settings.backups.backupsTitle', ['backup', 'restore', 'גיבוי', 'שחזור']),
  tab('updates', 'settings.tabs.updates', ['update', 'version', 'release', 'עדכון', 'גרסה']),
  section('updates', 'updates', 'settings.updates.title', ['update', 'version', 'עדכון', 'גרסה']),
];

/** Hebrew niqqud and cantillation marks, ignored when matching. */
const MARKS = /[֑-ׇ]/g;

/** Lower case, no niqqud, quotes and punctuation become spaces. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(MARKS, '')
    .replace(/["'׳״`.,;:!?()[\]{}\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function entryTitle(e: SettingsSearchEntry, locale: 'en' | 'he'): string {
  if (locale === 'he') return e.titleHe ?? he[e.heading];
  return e.titleEn ?? en[e.heading];
}

function haystack(e: SettingsSearchEntry): string[] {
  const text = [e.titleEn ?? '', e.titleHe ?? '', en[e.heading], he[e.heading], ...e.keywords].join(' ');
  return normalize(text).split(' ').filter(Boolean);
}

/**
 * The entries a query finds. Every word of the query must start a word of the entry, in any
 * order. Case, niqqud and punctuation are ignored. `available` limits the result to tabs the
 * person can open.
 */
export function searchSettings(query: string, entries: SettingsSearchEntry[], available: ReadonlySet<string>, limit = 8): SettingsSearchEntry[] {
  const words = normalize(query).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const out: { e: SettingsSearchEntry; score: number }[] = [];
  for (const e of entries) {
    if (!available.has(e.tab)) continue;
    const hay = haystack(e);
    if (!words.every((w) => hay.some((h) => h.startsWith(w)))) continue;
    // Whole-word title hits first, then tab entries before sections.
    const title = normalize(`${entryTitle(e, 'en')} ${entryTitle(e, 'he')}`).split(' ');
    const score = words.filter((w) => title.includes(w)).length * 2 + (e.section ? 0 : 1);
    out.push({ e, score });
  }
  return out
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.e);
}
