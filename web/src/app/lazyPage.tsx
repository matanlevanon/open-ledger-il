import { type ComponentType, lazy, useState } from 'react';
import { useT } from '../i18n';

/** Each screen is its own file, loaded when it is first needed. */

const RELOADED = 'mtn-ledger-reloaded-at';
const loaders: (() => Promise<unknown>)[] = [];

/** True once per 30 seconds, so a file that is really gone never causes a reload loop. */
function mayReload(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < 30_000) return false;
    sessionStorage.setItem(RELOADED, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

function Failed() {
  const t = useT();
  return (
    <p role="alert" className="text-sm text-danger">
      {t('app.pageNotLoaded')}
    </p>
  );
}

export function PageLoading() {
  const t = useT();
  return (
    <p role="status" className="text-sm text-muted">
      {t('documents.loading')}
    </p>
  );
}

export function lazyPage<P extends object>(get: () => Promise<ComponentType<P>>, reload: () => void = () => window.location.reload()): ComponentType<P> {
  let ready: ComponentType<P> | null = null;
  const load = async () => {
    ready ??= await get();
    return ready;
  };
  loaders.push(load);
  const Waiting = lazy(async () => {
    try {
      return { default: await load() };
    } catch {
      // A new version went live while this tab was open, so the old file is gone. A reload gets the new one.
      if (mayReload()) {
        reload();
        return new Promise<{ default: ComponentType<P> }>(() => undefined);
      }
      return { default: Failed as ComponentType<P> };
    }
  }) as unknown as ComponentType<P>;
  return function LazyPage(props: P) {
    // A file that is already here renders at once, with no loading line in between.
    const [Page] = useState<ComponentType<P>>(() => ready ?? Waiting);
    return <Page {...props} />;
  };
}

/** Loads every screen's file, one after the other, so the next click never waits for one. */
export async function loadAllPages(): Promise<void> {
  for (const load of loaders) await load().catch(() => undefined);
}
