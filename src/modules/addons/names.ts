/** The paid add-ons a Ledger knows. Unknown names in a grant are ignored. */
export const ADDONS = ['design'] as const;
export type Addon = (typeof ADDONS)[number];

export const onlyKnown = (names: readonly unknown[]): Addon[] => ADDONS.filter((a) => names.includes(a));
