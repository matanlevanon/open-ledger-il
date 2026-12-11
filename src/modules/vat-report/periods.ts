import type { VatReporting } from '../legal-mode/business-type';

/**
 * R74: reporting periods. A key is YYYYMM. A bimonthly reporter reports the even month: March and
 * April are 202604. Monthly: the month itself.
 */
export interface Period {
  key: string;
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function periodOf(year: number, month: number, reporting: VatReporting): Period {
  const end = reporting === 'bimonthly' ? month + (month % 2) : month;
  const start = reporting === 'bimonthly' ? end - 1 : end;
  const lastDay = new Date(Date.UTC(year, end, 0)).getUTCDate();
  return { key: `${year}${pad(end)}`, from: `${year}-${pad(start)}-01`, to: `${year}-${pad(end)}-${pad(lastDay)}` };
}

/** The period that holds a date. */
export const periodOn = (date: string, reporting: VatReporting): Period => periodOf(Number(date.slice(0, 4)), Number(date.slice(5, 7)), reporting);

/** 'YYYYMM' to its period, or null. An odd month of a bimonthly reporter reads as its even month. */
export function periodFromKey(key: string, reporting: VatReporting): Period | null {
  if (!/^\d{4}(0[1-9]|1[0-2])$/.test(key)) return null;
  return periodOf(Number(key.slice(0, 4)), Number(key.slice(4)), reporting);
}

export function periodBefore(p: Period, reporting: VatReporting): Period {
  const d = new Date(`${p.from}T00:00:00Z`);
  d.setUTCDate(0);
  return periodOf(d.getUTCFullYear(), d.getUTCMonth() + 1, reporting);
}

export function periodAfter(p: Period, reporting: VatReporting): Period {
  const d = new Date(`${p.to}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return periodOf(d.getUTCFullYear(), d.getUTCMonth() + 1, reporting);
}

/** The last period that ended before `today`. */
export const lastEnded = (today: string, reporting: VatReporting): Period => periodBefore(periodOn(today, reporting), reporting);

/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
