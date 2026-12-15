import { ValidationError } from '../../core/errors';
import { divRound, normalizeRate, parseRate } from '../../core/money';

/**
 * R81, R82: a payment received in another currency than its document. The amount received and the
 * rate decide what it settles. The amount received is kept as it arrived, so no rounding changes it.
 */

const RATE_SCALE = 1_000_000n;
const MIN_RATE = 100n;
const MAX_RATE = 10_000n * RATE_SCALE;

/** The rate in its 6-decimal form. Refuses one outside 0.0001 to 10000. */
export function paymentRate(rate: string): string {
  const micro = parseRate(rate);
  if (micro < MIN_RATE || micro > MAX_RATE) throw new ValidationError('The rate must be between 0.0001 and 10000.');
  return normalizeRate(rate);
}

/**
 * What an amount settles, in the document's currency, rounded half up to the cent. On a foreign
 * document that is received ÷ rate. On a shekel document the rate is shekels for one unit of what
 * arrived, so it is received × rate. Within one cent of the open balance it is the open balance,
 * so a rounding never leaves a cent open. The screen (RecordPayment.tsx) follows the same rule.
 */
export function settledAmount(receivedMinor: number, rate: string, shekelDocument: boolean, openMinor: number | null): number {
  const micro = parseRate(rate);
  const received = BigInt(receivedMinor);
  const exact = Number(shekelDocument ? divRound(received * micro, RATE_SCALE) : divRound(received * RATE_SCALE, micro));
  if (!Number.isSafeInteger(exact)) throw new ValidationError('The amount is too large.');
  if (exact <= 0) throw new ValidationError('This payment settles nothing. Check the amount or the rate.');
  return openMinor !== null && openMinor > 0 && Math.abs(exact - openMinor) <= 1 ? openMinor : exact;
}

/** The shekel rate of a payment that arrived in neither shekels nor the document's currency, to 4 decimals. */

/** 0.0001 to 10000, in ten-thousandths. */
const MIN = 1n;
const MAX = 100_000_000n;

export function receivedRate(receivedMinor: number, settledMinor: number): string {
  if (!Number.isSafeInteger(receivedMinor) || !Number.isSafeInteger(settledMinor) || receivedMinor <= 0 || settledMinor <= 0) {
    throw new ValidationError('Both amounts must be above zero.');
  }
  const scaled = divRound(BigInt(receivedMinor) * 10_000n, BigInt(settledMinor));
  if (scaled < MIN || scaled > MAX) throw new ValidationError('The rate must be between 0.0001 and 10000. Check both amounts.');
  return normalizeRate(`${scaled / 10_000n}.${(scaled % 10_000n).toString().padStart(4, '0')}`);
}
