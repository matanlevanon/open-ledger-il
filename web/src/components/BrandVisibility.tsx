import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { Brand } from '../api/businesses';
import { fetchMe } from '../api/client';
import { useT } from '../i18n';
import { brandName, defaultBrand, manyBrands } from './brands';

/**
 * R55: one brand filter for clients, shared by the sidebar and the Clients page. The state is the
 * set of hidden brand ids, so a brand added later shows by default. It is kept in this browser per
 * user and business, and a change in one place updates the other at once.
 */

const CHANGED = 'mtn-ledger-client-brands-changed';

const storageKey = (email: string, businessId: number) => `mtn-ledger-client-brands-hidden:${email}:${businessId}`;

function readHidden(key: string | null): number[] {
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isSafeInteger(n)) : [];
  } catch {
    return [];
  }
}

function writeHidden(key: string | null, ids: number[]): void {
  if (!key) return;
  try {
    if (ids.length > 0) localStorage.setItem(key, JSON.stringify(ids));
    else localStorage.removeItem(key);
  } catch {
    // Not remembered, still works this session.
  }
}

export interface ClientBrandVisibility {
  /** Hidden brand ids, only active brands of this business. */
  hidden: number[];
  setHidden: (ids: number[]) => void;
  /** True when at least one brand is hidden. Always false for a one-brand business. */
  filtered: boolean;
  /** Ids of the brands shown, for the list API. Empty when nothing is hidden. */
  visibleIds: number[];
  /** True when a client of this brand shows. A client with no brand is the default brand's. */
  shows: (brandId: number | null | undefined) => boolean;
}

export function useClientBrandVisibility(brands: Brand[]): ClientBrandVisibility {
  const [key, setKey] = useState<string | null>(null);
  const [stored, setStored] = useState<number[]>([]);

  useEffect(() => {
    let live = true;
    void fetchMe()
      .catch(() => null)
      .then((me) => {
      if (!live) return;
      const k = storageKey(me?.email ?? 'anon', me?.businessId ?? 1);
      setKey(k);
      setStored(readHidden(k));
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!key) return;
    const reload = () => setStored(readHidden(key));
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) reload();
    };
    window.addEventListener(CHANGED, reload);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGED, reload);
      window.removeEventListener('storage', onStorage);
    };
  }, [key]);

  const active = brands.filter((b) => b.active === 1);
  const many = manyBrands(brands);
  // A hidden brand deleted or turned off drops out. Every brand hidden never happens: all show.
  const pruned = many ? stored.filter((id) => active.some((b) => b.id === id)) : [];
  const hidden = pruned.length >= active.length ? [] : pruned;
  const loaded = brands.length > 0;

  useEffect(() => {
    if (loaded && key && hidden.length !== stored.length) writeHidden(key, hidden);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, key, hidden.join(','), stored.join(',')]);

  const setHidden = useCallback(
    (ids: number[]) => {
      writeHidden(key, ids);
      setStored(ids);
      window.dispatchEvent(new Event(CHANGED));
    },
    [key],
  );

  const def = defaultBrand(brands)?.id ?? null;
  const filtered = hidden.length > 0;
  return {
    hidden,
    setHidden,
    filtered,
    visibleIds: filtered ? active.filter((b) => !hidden.includes(b.id)).map((b) => b.id) : [],
    shows: (brandId) => !filtered || !hidden.includes(brandId ?? def ?? -1),
  };
}

interface Props {
  brands: Brand[];
  state: ClientBrandVisibility;
  testId?: string;
}

/** The longest label that names the brands before it reads "2 of 3 brands". */
const MAX_LABEL = 28;

/**
 * R55: a small button with a filter icon. It opens checkboxes, one per active brand, to show or
 * hide any set, an Only link per brand and a Show all link. The last shown brand stays shown.
 * Renders nothing for a one-brand business.
 */
export function BrandVisibility({ brands, state, testId = 'brand-visibility' }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const popId = useId();

  useEffect(() => {
    if (!open) return;
    pop.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
    const away = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  if (!manyBrands(brands)) return null;
  const active = brands.filter((b) => b.active === 1);
  const name = (b: Brand) => brandName(b, t('brands.sameAsBusiness'));
  const shown = active.filter((b) => !state.hidden.includes(b.id));
  const names = shown.map(name).join(', ');
  const text = !state.filtered ? t('clients.brands.all') : names.length <= MAX_LABEL ? names : t('clients.brands.someOf', { shown: shown.length, total: active.length });

  const toggle = (b: Brand) => {
    const isShown = !state.hidden.includes(b.id);
    if (isShown && shown.length === 1) return;
    state.setHidden(isShown ? [...state.hidden, b.id] : state.hidden.filter((id) => id !== b.id));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
      return;
    }
    const target = e.target as HTMLElement;
    if (e.key === ' ' && target.dataset.brandId) {
      // Space ticks the focused brand. Handled here, so the browser's own toggle does not run twice.
      e.preventDefault();
      const b = active.find((x) => String(x.id) === target.dataset.brandId);
      if (b) toggle(b);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(pop.current?.querySelectorAll<HTMLElement>('[data-brand-nav]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div className="relative inline-block" data-testid={testId}>
      <button
        ref={button}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        aria-label={t('clients.brands.buttonLabel', { shown: text })}
        title={state.filtered ? names : undefined}
        onClick={() => setOpen(!open)}
        className={`relative inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${state.filtered ? 'border-brand text-brand' : 'border-line text-muted hover:text-ink'}`}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.75">
          <path d="M2 3h12l-4.5 5.5V13l-3-1.5V8.5z" strokeLinejoin="round" />
        </svg>
        <span className="max-w-[12rem] truncate">{text}</span>
        {state.filtered && <span aria-hidden="true" data-testid={`${testId}-dot`} className="absolute -end-1 -top-1 h-2 w-2 rounded-full bg-brand" />}
      </button>
      {open && (
        <div
          ref={pop}
          id={popId}
          role="group"
          aria-label={t('clients.brands.title')}
          onKeyDown={onKey}
          className="absolute start-0 z-30 mt-1 w-64 rounded-md border border-line bg-canvas p-2 text-sm shadow-card"
        >
          <button
            type="button"
            data-brand-nav
            className="mb-1 text-xs font-semibold text-brand hover:underline disabled:text-muted disabled:no-underline"
            disabled={!state.filtered}
            onClick={() => state.setHidden([])}
          >
            {t('clients.brands.showAll')}
          </button>
          <ul>
            {active.map((b) => {
              const isShown = !state.hidden.includes(b.id);
              const last = isShown && shown.length === 1;
              return (
                <li key={b.id} className="flex items-center justify-between gap-2 py-1">
                  <label className="flex min-w-0 items-center gap-2">
                    <input type="checkbox" data-brand-nav data-brand-id={b.id} checked={isShown} aria-disabled={last} onChange={() => toggle(b)} />
                    <span className="truncate">{name(b)}</span>
                  </label>
                  <button
                    type="button"
                    data-brand-nav
                    className="text-xs text-brand hover:underline"
                    aria-label={t('clients.brands.onlyLabel', { name: name(b) })}
                    onClick={() => state.setHidden(active.filter((x) => x.id !== b.id).map((x) => x.id))}
                  >
                    {t('clients.brands.only')}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
