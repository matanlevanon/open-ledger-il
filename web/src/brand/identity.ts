import { useDemo } from '../app/demo';

/**
 * R61: which product the app chrome shows. One setting, one stylesheet: both builds share the
 * Open Ledger design system and differ only here.
 * - 'open-ledger': the Open Ledger logo (symbol and wordmark). The public build and every
 *   licensed install, which build from ../ledger-public.
 * - 'mtn': the private MTN Ledger. The symbol with the name "MTN Ledger", and the business logo
 *   in the top bar, as before.
 * The demo always shows Open Ledger, whichever build serves it.
 */
export type Identity = 'open-ledger' | 'mtn';

// R61: the public build and licensed installs show Open Ledger. The private MTN Ledger repo sets 'mtn'.
export const IDENTITY: Identity = 'open-ledger';

export function useIdentity(): Identity {
  return useDemo() ? 'open-ledger' : IDENTITY;
}
