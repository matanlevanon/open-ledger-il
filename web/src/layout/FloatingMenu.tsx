import { type FocusEvent, type ReactNode, useState } from 'react';
import { useT } from '../i18n';

/**
 * The floating side menu on wide screens. Not pinned, it is a slim strip of icons that opens over
 * the page on hover or keyboard focus. Pinned, it stays open and the page makes room for it.
 * Same look and behaviour as FloatingMenu in the MTN design kit.
 */

const PINNED_KEY = 'open-ledger-il-menu-pinned';

/** Kept per browser. Blocked storage only forgets the choice. Open is the default. */
function useMenuPinned() {
  const [pinned, setPinned] = useState(() => {
    try {
      return localStorage.getItem(PINNED_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const set = (v: boolean) => {
    setPinned(v);
    try {
      localStorage.setItem(PINNED_KEY, v ? '1' : '0');
    } catch {
      // The choice still holds for this tab.
    }
  };
  return [pinned, set] as const;
}

/** Keyboard focus opens the strip. A mouse click leaves focus behind too, and must not hold it open. */
function byKeyboard(e: FocusEvent): boolean {
  try {
    return e.target.matches(':focus-visible');
  } catch {
    return true;
  }
}

const icon = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export function FloatingMenu({ children }: { children: (open: boolean, pinButton: ReactNode) => ReactNode }) {
  const t = useT();
  const [pinned, setPinned] = useMenuPinned();
  const [peek, setPeek] = useState(false);
  const open = pinned || peek;
  const pinButton = (
    <button
      type="button"
      aria-label={t('sidebar.keepOpen')}
      aria-pressed={pinned}
      title={pinned ? t('sidebar.letClose') : t('sidebar.keepOpen')}
      className={`inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-control px-2 ${pinned ? 'bg-canvas text-brand' : 'text-ink hover:bg-canvas/60'}`}
      onClick={() => setPinned(!pinned)}
    >
      {/* The small pin says what a click does. Pinned, there is nothing left to pin. */}
      {!pinned && (
        <svg aria-hidden="true" width="13" height="13" {...icon}>
          <path d="M12 16v6M8 3h8M9 3v6l-3 4v3h12v-3l-3-4V3" />
        </svg>
      )}
      <svg aria-hidden="true" width="18" height="18" className="flip-rtl" {...icon}>
        <path d="M4 4h16v16H4zM9.5 4v16" />
      </svg>
    </button>
  );
  return (
    <div className={`hidden shrink-0 transition-[width] duration-150 motion-reduce:transition-none md:block ${pinned ? 'w-[calc(var(--sidebar-width)+1rem)]' : 'w-[4.5rem]'}`}>
      <aside
        data-testid="floating-menu"
        data-open={open}
        className={`fixed inset-y-2 start-2 z-30 overflow-hidden rounded-card border border-line bg-chrome shadow-card transition-[width] duration-150 motion-reduce:transition-none ${open ? 'w-[var(--sidebar-width)]' : 'w-[3.75rem]'}`}
        onMouseEnter={() => setPeek(true)}
        onMouseLeave={() => setPeek(false)}
        onFocus={(e) => byKeyboard(e) && setPeek(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setPeek(false)}
        onKeyDown={(e) => e.key === 'Escape' && setPeek(false)}
      >
        {children(open, pinButton)}
      </aside>
    </div>
  );
}
