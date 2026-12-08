import { useSyncExternalStore } from 'react';

/**
 * A page can name the menu item it belongs to when its own path does not say so. Every document
 * opens at /income/documents/:id, so the document page names the list of its type, for example
 * /income/proformas for a pro forma. The page clears it when it closes.
 */
let current: string | null = null;
const listeners = new Set<() => void>();

export function setActiveNavPath(path: string | null): void {
  if (current === path) return;
  current = path;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useActiveNavPath(): string | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

/** The menu list a document type lives in. */
export function documentListPath(type: string): string {
  if (type === 'QT') return '/income/quotes';
  if (type === 'PR') return '/income/payment-requests';
  if (type === '300' || type === 'PF') return '/income/proformas';
  return '/income/documents';
}
