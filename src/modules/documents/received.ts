import { ValidationError } from '../../core/errors';
import { divRound, normalizeRate } from '../../core/money';

/**
 * R81: the rate of a payment received in another currency than its document. Shekels received over
 * the amount settled, to 4 decimals. The shekels themselves are kept as received, so the rounding
 * of the rate never changes them.
 */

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
