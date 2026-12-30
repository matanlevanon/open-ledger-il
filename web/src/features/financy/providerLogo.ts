/**
 * The logo Financy lists for a bank or card company, through the Ledger's own server. A provider
 * with no logo answers 404, and the badge shows letters.
 */
export function providerLogo(provider: string | null): string | null {
  return provider ? `/api/financy/logos/${encodeURIComponent(provider)}` : null;
}
