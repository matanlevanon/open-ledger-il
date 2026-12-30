import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { recall, remember, writeCount } from '../../api/remember';
import { useT } from '../../i18n';
import { StatusChip as Chip, type ChipTone } from '../../components/StatusChip';
import { STATE_LABEL_KEYS } from './format';

/** R61 (BRAND.md): 8px radius, 40px high, never a pill. Phones keep a 44px touch target. */
export const btn = 'inline-flex min-h-[2.75rem] items-center justify-center gap-2 rounded-control px-4 py-2 text-sm font-semibold disabled:opacity-50 md:h-10 md:min-h-0 md:py-0';
export const btnPrimary = `${btn} bg-brand text-brand-ink hover:bg-brand-hover`;
export const btnSecondary = `${btn} border border-line bg-canvas text-ink hover:bg-surface`;
export const btnDanger = `${btn} border border-danger bg-canvas text-danger hover:bg-tile-red`;
/** 40px and up, a 1px border, the primary focus ring (index.css draws the ring on :focus-visible). */
export const input = 'w-full min-h-[2.75rem] rounded-control border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-accent-2 md:min-h-10';
export const label = 'block text-xs font-medium text-muted';

/** Document state to chip tone. Overdue is not a state: the list passes it on top. */
const TONE: Record<string, ChipTone> = {
  draft: 'neutral',
  open: 'brand',
  partial: 'warning',
  paid: 'success',
  converted: 'neutral',
  final: 'success',
  partially_credited: 'warning',
  credited: 'neutral',
  cancelled: 'neutral',
  awaiting_allocation: 'warning',
  overdue: 'danger',
};

export function StatusChip({ state, overdue = false }: { state: string; overdue?: boolean }) {
  const t = useT();
  const key = overdue ? 'overdue' : state;
  const stateKey = STATE_LABEL_KEYS[state];
  const text = overdue ? t('documents.state.overdue') : stateKey ? t(stateKey) : state;
  return <Chip tone={TONE[key] ?? 'neutral'}>{text}</Chip>;
}

export function Card({ title, children, actions }: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-canvas p-5 md:p-6">
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-semibold text-ink">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** `subtitle` sits directly under the title, e.g. a client's Hebrew name under the English one. */
export function PageTitle({ children, actions, subtitle }: { children: ReactNode; actions?: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 id="page-title" className="break-words font-heading text-2xl text-ink md:text-3xl">
          {children}
        </h1>
        {subtitle && <p className="mt-1 text-base text-muted md:text-lg">{subtitle}</p>}
      </div>
      {actions && <div className="flex w-full flex-wrap gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">{actions}</div>}
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="my-3 rounded-md border border-danger px-3 py-2 text-sm text-danger">
      {error}
    </p>
  );
}

export function Loading() {
  const t = useT();
  return <p className="text-sm text-muted">{t('documents.loading')}</p>;
}

/**
 * Loads data on mount and whenever `deps` change. `reload` fetches again.
 *
 * With `keep`, a name for exactly this data, a screen that opens again shows the last answer at once
 * and asks for a new one in the background. Leave it out where a form starts from the data: a late
 * answer would replace what someone types.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], keep?: string) {
  const t = useT();
  const [data, setData] = useState<T | null>(() => (keep ? recall<T>(keep) : null));
  const shown = useRef(keep);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    if (keep && shown.current !== keep) {
      shown.current = keep;
      const known = recall<T>(keep);
      if (known) setData(known);
    }
    const before = writeCount();
    load()
      .then((d) => {
        if (!live) return;
        if (keep) {
          // Something was saved while this was on its way, so it may be old. Ask again.
          if (writeCount() !== before) return setTick((n) => n + 1);
          remember(keep, d);
        }
        setData(d);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : t('documents.error.generic')));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload, setData };
}

/** Turns a caught error into display text. `t` comes from the caller's own `useT()` (this is a
 * plain function, not a hook, so it cannot call `useT()` itself). */
export function errorText(e: unknown, t: ReturnType<typeof useT>): string {
  return e instanceof Error ? e.message : t('documents.error.generic');
}
