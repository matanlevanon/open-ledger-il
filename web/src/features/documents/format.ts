/** Money and quantity helpers for the web app. Integers only, no floats (runs/_common.md). */
import type { MessageKey } from '../../i18n';
import type { DocType } from './api';

const SYMBOLS: Record<string, string> = { ILS: '₪', USD: '$', EUR: '€', GBP: '£' };

/** "$ USD", "₪ ILS"; just the code for a currency without a known symbol. */
export function currencyTag(currency: string): string {
  const symbol = SYMBOLS[currency];
  return symbol ? `${symbol} ${currency}` : currency;
}

/**
 * Document types offered by "Create new" (sidebar) and "New document" (client page): enabled by
 * the current legal mode, minus 332 (its own separate advance-approval flow) and credit invoices
 * (created from the invoice they credit, never picked directly). Shared so both menus follow the
 * legal mode from the same list (R18 task 7, R19 task 7), in `document_types.sort_order`.
 */
const EXCLUDED_NEW_DOCUMENT_KINDS = new Set(['credit_invoice']);
export function offeredDocumentTypes(types: DocType[]): DocType[] {
  return types.filter((ty) => ty.enabled === 1 && ty.code !== '332' && !EXCLUDED_NEW_DOCUMENT_KINDS.has(ty.kind));
}

/**
 * Document types with their own dedicated "new" route (R18 task 7); everything else uses
 * /income/documents/new?type=<code>. 300 is the one proforma type now (merged with PF's
 * behaviour); PF is disabled for new documents so it never reaches this map in practice.
 */
const DEDICATED_NEW_PATH: Record<string, string> = {
  QT: '/income/quotes/new',
  PR: '/income/payment-requests/new',
  PF: '/income/proformas/new',
  '300': '/income/proformas/new',
};

/** The "Create new" / "New document" link for a type, optionally preselecting a client. */
export function newDocumentPath(code: string, clientId?: number): string {
  const base = DEDICATED_NEW_PATH[code] ?? `/income/documents/new?type=${code}`;
  return clientId === undefined ? base : `${base}${base.includes('?') ? '&' : '?'}client=${clientId}`;
}

export const CURRENCIES = ['ILS', 'USD', 'EUR', 'GBP'];

/** 123456 -> "1,234.56". */
export function formatMinor(minor: number): string {
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = (abs % 100).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

/** 123456, "USD" -> "$1,234.56". */
export function money(minor: number, currency: string): string {
  const text = formatMinor(minor);
  const symbol = SYMBOLS[currency];
  if (!symbol) return `${text} ${currency}`;
  return text.startsWith('-') ? `-${symbol}${text.slice(1)}` : `${symbol}${text}`;
}

/** "₪" for ILS. The code itself for a currency without a known symbol. */
export const currencySymbol = (currency: string): string => SYMBOLS[currency] ?? currency;

/** Integer division of positive amounts, half up, as the server rounds. */
const divRound = (n: bigint, d: bigint): bigint => (n + d / 2n) / d;

const microRate = (rate: string): bigint => {
  const [whole, fraction = ''] = rate.split('.');
  return BigInt(whole!) * 1_000_000n + BigInt(fraction.slice(0, 6).padEnd(6, '0'));
};

/** "3.556800" -> "3.5568". Keeps at least 4 decimals. */
const trimRate = (rate: string): string => {
  const [whole, fraction = ''] = rate.split('.');
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(4, '0')}`;
};

/** R82: a typed rate, trimmed. Null when it is not a number the server takes (0.0001 to 10000, up to 6 decimals). */
export function parseRate(text: string): string | null {
  const rate = text.trim();
  if (!/^\d{1,6}(\.\d{1,6})?$/.test(rate)) return null;
  const micro = microRate(rate);
  return micro >= 100n && micro <= 10_000_000_000n ? trimRate(rate) : null;
}

/** R82: one rate over another, to 6 decimals. Both are rates to the shekel. */
export function crossRate(over: string, under: string): string {
  const micro = divRound(microRate(over) * 1_000_000n, microRate(under));
  return trimRate(`${micro / 1_000_000n}.${(micro % 1_000_000n).toString().padStart(6, '0')}`);
}

/** R82: more than 10% away from the document's rate. */
export function rateIsFar(rate: string, from: string): boolean {
  const gap = microRate(rate) - microRate(from);
  return (gap < 0n ? -gap : gap) * 10n > microRate(from);
}

/** R81: money in one currency, in another, from each one's rate to the shekel. */
export function convertBetween(minor: number, fromRate: string, toRate: string): number {
  return Number(divRound(BigInt(minor) * microRate(fromRate), microRate(toRate)));
}

/** Parses "1,234.5" into minor units. Returns null when the text is not an amount. */
export function parseMinor(text: string): number | null {
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/,/g, ''));
  if (!match) return null;
  const value = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0') || '0');
  if (!Number.isSafeInteger(value)) return null;
  return match[1] ? -value : value;
}

/** Parses "1.5" into thousandths (1500). */
export function parseMilli(text: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0') || '0');
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function formatMilli(milli: number): string {
  const whole = Math.trunc(milli / 1000);
  const fraction = (milli % 1000).toString().padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** Same rounding as the Worker: quantity x price, half away from zero, minus discount. */
export function lineTotal(quantityMilli: number, unitPriceMinor: number, discountMinor = 0): number {
  const product = BigInt(quantityMilli) * BigInt(unitPriceMinor);
  const negative = product < 0n;
  const abs = negative ? -product : product;
  let q = abs / 1000n;
  if ((abs % 1000n) * 2n >= 1000n) q += 1n;
  return Number(negative ? -q : q) - discountMinor;
}

export function totalsText(totals: Record<string, number>, zeroCurrency?: string): string {
  const parts = Object.entries(totals)
    .filter(([, v]) => v !== 0)
    .map(([c, v]) => money(v, c));
  if (parts.length) return parts.join(' · ');
  // LED-06: a zero total names its currency when the caller gives one, for example "₪0.00".
  return zeroCurrency ? money(0, zeroCurrency) : '0.00';
}

/** True when any currency in the totals is above or below zero. */
export function hasAmount(totals: Record<string, number>): boolean {
  return Object.values(totals).some((v) => v !== 0);
}

/** Message-catalog keys, not display text (R16 task 16): render with `t(STATE_LABEL_KEYS[state])`. */
export const STATE_LABEL_KEYS: Record<string, MessageKey> = {
  draft: 'documents.state.draft',
  open: 'documents.state.open',
  partial: 'documents.state.partial',
  paid: 'documents.state.paid',
  converted: 'documents.state.converted',
  final: 'documents.state.final',
  partially_credited: 'documents.state.partiallyCredited',
  credited: 'documents.state.credited',
  cancelled: 'documents.state.cancelled',
  awaiting_allocation: 'documents.state.awaitingAllocation',
};

/** Message-catalog keys, not display text (R16 task 16): render with `t(METHOD_LABEL_KEYS[method])`. */
export const METHOD_LABEL_KEYS: Record<string, MessageKey> = {
  bank_transfer: 'documents.method.bankTransfer',
  card: 'documents.method.card',
  cheque: 'documents.method.cheque',
  cash: 'documents.method.cash',
  other: 'documents.method.other',
};

export function todayLocal(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

/**
 * R19: a client may have only one of name_en, name_he. English UI prefers name_en, Hebrew UI
 * prefers name_he, each falling back to the other. Never returns an empty string unless both
 * names are empty.
 */
export function clientName(c: { name_en: string | null; name_he: string | null }, locale: 'en' | 'he'): string {
  const en = (c.name_en ?? '').trim();
  const he = (c.name_he ?? '').trim();
  return locale === 'he' ? he || en : en || he;
}
