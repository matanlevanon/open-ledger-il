import { apiGet } from '../../api/client';
import { apiSend } from '../documents/api';

export interface Named {
  id: number;
  nameEn: string | null;
  nameHe: string | null;
}
export interface HourlyService extends Named {
  rateMinor: number;
  currency: string;
  brandId: number | null;
}
export interface Pair {
  clientId: number;
  itemId: number;
}
export interface ClientRate extends Pair {
  rateMinor: number;
}
export interface Timer extends Pair {
  clientNameEn: string | null;
  clientNameHe: string | null;
  serviceNameEn: string;
  serviceNameHe: string | null;
  note: string | null;
  billable: boolean;
  startedAt: string;
}
export type Rounding = 'none' | '15' | '30';
export interface TimeOptions {
  clients: Named[];
  services: HourlyService[];
  rates: ClientRate[];
  recent: Pair[];
  timer: Timer | null;
  rounding: Rounding;
  today: string;
}
export interface Entry extends Pair {
  id: number;
  date: string;
  minutes: number;
  billMinutes: number;
  note: string | null;
  billable: boolean;
  startedAt: string | null;
  endedAt: string | null;
  clientNameEn: string | null;
  clientNameHe: string | null;
  serviceNameEn: string;
  serviceNameHe: string | null;
  currency: string;
  rateMinor: number;
  amountMinor: number;
  document: { id: number; label: string | null } | null;
  person?: string;
}
export interface UnbilledGroup {
  key: string;
  clientId: number;
  clientNameEn: string | null;
  clientNameHe: string | null;
  brandId: number | null;
  currency: string;
  minutes: number;
  amountMinor: number;
  entries: Entry[];
}
export interface Reminder {
  enabled: boolean;
  at: string;
  days: number[];
}
export interface EntryInput extends Pair {
  minutes: number;
  note?: string | null;
  billable: boolean;
}

export const timeApi = {
  options: () => apiGet<TimeOptions>('/time/options'),
  start: (input: Pair & { note?: string | null }) => apiSend<{ timer: Timer }>('POST', '/time/timer', input),
  note: (note: string) => apiSend<{ timer: Timer }>('PATCH', '/time/timer', { note }),
  stop: () => apiSend<{ entryId: number }>('POST', '/time/timer/stop'),
  day: (date: string) => apiGet<{ date: string; entries: Entry[] }>(`/time/day?date=${date}`),
  add: (date: string, entries: EntryInput[]) => apiSend<{ entries: Entry[] }>('POST', '/time/entries', { date, entries }),
  update: (id: number, patch: Partial<EntryInput> & { date?: string }) => apiSend<{ ok: true }>('PATCH', `/time/entries/${id}`, patch),
  remove: (id: number) => apiSend<{ ok: true }>('DELETE', `/time/entries/${id}`),
  unbilled: () => apiGet<{ groups: UnbilledGroup[] }>('/time/unbilled'),
  bill: (entryIds: number[], attachTimesheet: boolean) => apiSend<{ documentId: number }>('POST', '/time/bill', { entryIds, attachTimesheet }),
  ofDocument: (id: number) => apiGet<{ entries: number; minutes: number; attach: boolean }>(`/time/documents/${id}`),
  reminder: () => apiGet<Reminder>('/time/reminder'),
  setReminder: (r: Reminder) => apiSend<Reminder>('PUT', '/time/reminder', r),
  setRounding: (rounding: Rounding) => apiSend<{ rounding: Rounding }>('PUT', '/time/settings', { rounding }),
  setRate: (input: Pair & { rateMinor: number | null }) => apiSend<{ rates: ClientRate[] }>('PUT', '/time/rates', input),
};

/** The hourly price for a client: their own rate, else the service's. */
export function rateFor(o: Pick<TimeOptions, 'services' | 'rates'>, clientId: number, itemId: number): { rateMinor: number; currency: string } | null {
  const s = o.services.find((x) => x.id === itemId);
  if (!s) return null;
  return { rateMinor: o.rates.find((r) => r.clientId === clientId && r.itemId === itemId)?.rateMinor ?? s.rateMinor, currency: s.currency };
}
