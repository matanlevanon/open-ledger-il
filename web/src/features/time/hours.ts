import { formatMoney } from '../../lib/money';

/** "1:30", "1.5", "1,5" and ":45" to minutes. Null when it is not a time, zero, or past 24 hours. */
export function parseHours(text: string): number | null {
  const s = text.trim().replace(',', '.');
  let minutes: number;
  const clock = /^(\d{0,2}):(\d{2})$/.exec(s);
  if (clock) {
    if (Number(clock[2]) > 59) return null;
    minutes = Number(clock[1] || 0) * 60 + Number(clock[2]);
  } else if (/^(\d{1,2}(\.\d{1,3})?|\.\d{1,3})$/.test(s)) {
    minutes = Math.round(Number(s) * 60);
  } else {
    return null;
  }
  return minutes >= 1 && minutes <= 1440 ? minutes : null;
}

/** 90 is "1:30". */
export const showHours = (minutes: number): string => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;

/** 2538 seconds is "00:42:18". */
export function showClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

/** The Worker's own math (src/modules/time/service.ts): hours in thousandths, then the rate. */
export const hoursAmount = (minutes: number, rateMinor: number): number => Math.round((Math.round((minutes * 1000) / 60) * rateMinor) / 1000);

/** Amounts side by side, one per currency, never added together. */
export function moneyByCurrency(rows: { currency: string; amountMinor: number }[]): string {
  const sums = new Map<string, number>();
  for (const r of rows) if (r.amountMinor) sums.set(r.currency, (sums.get(r.currency) ?? 0) + r.amountMinor);
  return [...sums].map(([c, m]) => formatMoney(m, c)).join(' · ');
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const weekday = (date: string, locale: 'en' | 'he'): string =>
  new Intl.DateTimeFormat(locale === 'he' ? 'he-IL' : 'en-GB', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** The day's name by its number, Sunday is 0. */
export const dayName = (day: number, locale: 'en' | 'he'): string => weekday(addDays('2026-01-04', day), locale);

const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** 24-hour clock, Israel time. */
export const showTime = (iso: string): string => TIME.format(new Date(iso));

export const pick = (en: string | null, he: string | null, locale: 'en' | 'he'): string => (locale === 'he' ? he || en : en || he) ?? '';
