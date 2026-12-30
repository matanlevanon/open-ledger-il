import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import type { Role } from '../api/client';
import { type Locale, usePreferences } from '../app/preferences';
import { BrandVisibility, useClientBrandVisibility } from '../components/BrandVisibility';
import { useBrands } from '../components/brands';
import { CLIENTS_CHANGED, type Client, clientsApi } from '../features/documents/api';
import { CreateDocumentMenu } from '../features/documents/CreateDocumentMenu';
import { clientName } from '../features/documents/format';
import { ProductMark } from '../brand/ProductMark';
import { useT } from '../i18n';
import { useActiveNavPath } from './activeNav';
import { NAV, type NavItem, canSee } from './nav';
import { NavIcon } from './NavIcon';

interface SidebarProps {
  role: Role | undefined;
  features: string[];
  /** Scopes the remembered Active/Not active expand state to this user (R18 task 5). */
  email?: string;
  /** False when issuing is off: the Create new menu is hidden. */
  issuing?: boolean;
  onNavigate?: () => void;
  /** The strip of icons. Labels stay for screen readers, and every row keeps its height. */
  slim?: boolean;
  /** The button that keeps the floating menu open. */
  pin?: ReactNode;
  /** Under the pages: Sign out in the phone drawer. */
  footer?: ReactNode;
}

const SlimContext = createContext(false);

function NavLabel({ path, children }: { path: string; children: ReactNode }) {
  const slim = useContext(SlimContext);
  return (
    <>
      <NavIcon path={path} />
      <span className={slim ? 'sr-only' : 'min-w-0'}>{children}</span>
    </>
  );
}

const itemClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-9 items-center gap-3 rounded-control px-[11px] py-2 text-sm ${isActive ? 'bg-canvas font-semibold text-brand shadow-[inset_3px_0_0_rgb(var(--color-accent))] rtl:shadow-[inset_-3px_0_0_rgb(var(--color-accent))]' : 'text-ink hover:bg-canvas/60'}`;

function groupStorageKey(email: string | undefined, group: 'active' | 'notActive'): string {
  return `open-ledger-il-sidebar-clients-${group}-open:${email ?? 'anon'}`;
}

/** Local, per-browser memory of whether a client group is expanded (R18 task 5). Never throws in private browsing. */
function readGroupOpen(email: string | undefined, group: 'active' | 'notActive', fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(groupStorageKey(email, group));
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

function writeGroupOpen(email: string | undefined, group: 'active' | 'notActive', open: boolean): void {
  try {
    localStorage.setItem(groupStorageKey(email, group), open ? '1' : '0');
  } catch {
    // Private browsing or storage disabled: the toggle still works this session, just not remembered.
  }
}

interface ClientGroupProps {
  title: string;
  clients: Client[];
  open: boolean;
  onToggle: () => void;
  locale: Locale;
  onNavigate?: () => void;
}

function ClientGroup({ title, clients, open, onToggle, locale, onNavigate }: ClientGroupProps) {
  const t = useT();
  return (
    <div>
      <button
        type="button"
        className="flex w-full items-center justify-between rounded-md px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted hover:bg-canvas/60"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span>
          {title} ({clients.length})
        </span>
        <span aria-hidden="true">{open ? '▾' : locale === 'he' ? '◂' : '▸'}</span>
      </button>
      {open && (
        <ul className="flex flex-col gap-0.5 ps-2">
          {clients.length === 0 && <li className="px-3 py-1 text-xs text-muted">{t('sidebar.clients.noMatches')}</li>}
          {clients.map((c) => (
            <li key={c.id}>
              <NavLink to={`/clients/${c.id}`} className={itemClass} onClick={onNavigate}>
                <span className="min-w-0 truncate text-sm">{clientName(c, locale)}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Per-browser memory of whether a menu section (Income) is open. Never throws in private browsing.
 * Not keyed by user: the email arrives after the first render, so a per-user key read the wrong entry.
 */
function sectionStorageKey(path: string): string {
  return `open-ledger-il-sidebar-section${path}-open`;
}

interface NavSectionProps {
  section: (typeof NAV)[number];
  role: Role | undefined;
  features: string[];
  onNavigate?: () => void;
}

/** A menu section with sub items (Income). The header opens and closes it, and the choice is remembered. */
function NavSection({ section, role, features, onNavigate }: NavSectionProps) {
  const t = useT();
  const slim = useContext(SlimContext);
  const { locale } = usePreferences();
  const location = useLocation();
  const children = (section.children ?? []).filter((c) => canSee(c, role, features));
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem(sectionStorageKey(section.path));
      return v === null ? true : v === '1';
    } catch {
      return true;
    }
  });
  const toggle = () => {
    setOpen((was) => {
      try {
        localStorage.setItem(sectionStorageKey(section.path), was ? '0' : '1');
      } catch {
        // Storage disabled: the toggle still works this session.
      }
      return !was;
    });
  };
  // A page such as a document can name its own menu item (LED-03). Otherwise the path decides.
  const override = useActiveNavPath();
  const ownsOverride = override !== null && children.some((c) => c.path === override);
  const isCurrent = (c: NavItem) => (override !== null ? c.path === override : location.pathname === c.path || location.pathname.startsWith(`${c.path}/`));
  // A closed section still shows which page inside it is open.
  const current = open ? undefined : children.find(isCurrent);
  return (
    <>
      <button
        type="button"
        className="flex h-9 w-full items-end justify-between rounded-md px-3 pb-1.5 text-xs font-semibold uppercase tracking-wide text-muted hover:bg-canvas/60"
        aria-expanded={open}
        onClick={toggle}
      >
        <span className={slim ? 'sr-only' : undefined}>{t(section.label)}</span>
        {slim ? <span aria-hidden="true" className="w-full border-t border-line" /> : <span aria-hidden="true">{open ? '▾' : locale === 'he' ? '◂' : '▸'}</span>}
      </button>
      {(open || current) && (
        <ul className={`flex flex-col gap-1 ${slim ? '' : 'ms-3 border-s border-line ps-2'}`}>
          {(open ? children : [current!]).map((child) => (
            <li key={child.path}>
              {override !== null ? (
                <Link
                  to={child.path}
                  className={itemClass({ isActive: ownsOverride && child.path === override })}
                  aria-current={ownsOverride && child.path === override ? 'page' : undefined}
                  onClick={onNavigate}
                >
                  <NavLabel path={child.path}>{t(child.label)}</NavLabel>
                </Link>
              ) : (
                <NavLink to={child.path} className={itemClass} onClick={onNavigate}>
                  <NavLabel path={child.path}>{t(child.label)}</NavLabel>
                </NavLink>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface ClientsNavItemProps {
  onNavigate?: () => void;
  email?: string;
}

/** The expandable Clients menu item (R18 task 5): opens the list page and, in place, two collapsible groups. */
function ClientsNavItem({ onNavigate, email }: ClientsNavItemProps) {
  const t = useT();
  const slim = useContext(SlimContext);
  const location = useLocation();
  const { locale } = usePreferences();
  const expanded = location.pathname === '/clients' || location.pathname.startsWith('/clients/');
  const [clients, setClients] = useState<Client[] | null>(null);
  // R55: the brands shown, the same state as the Clients page.
  const brands = useBrands();
  const visibility = useClientBrandVisibility(brands);
  const [activeOpen, setActiveOpen] = useState(() => readGroupOpen(email, 'active', true));
  const [notActiveOpen, setNotActiveOpen] = useState(() => readGroupOpen(email, 'notActive', false));

  useEffect(() => {
    if (!expanded || clients !== null) return;
    let live = true;
    clientsApi
      .list({ active: 'all' })
      .then((res) => live && setClients(res.clients))
      .catch(() => live && setClients([]));
    return () => {
      live = false;
    };
  }, [expanded, clients]);

  // A client saved, activated or deactivated anywhere moves to its group without a page refresh.
  useEffect(() => {
    let live = true;
    const reload = () => {
      clientsApi
        .list({ active: 'all' })
        .then((res) => live && setClients(res.clients))
        .catch(() => undefined);
    };
    window.addEventListener(CLIENTS_CHANGED, reload);
    return () => {
      live = false;
      window.removeEventListener(CLIENTS_CHANGED, reload);
    };
  }, []);

  const { shows } = visibility;
  const { active, notActive } = useMemo(() => {
    const all = (clients ?? []).filter((c) => shows(c.brand_id));
    const sorted = (list: Client[]) => [...list].sort((a, b) => clientName(a, locale).localeCompare(clientName(b, locale), locale));
    return {
      active: sorted(all.filter((c) => c.active === 1)),
      notActive: sorted(all.filter((c) => c.active !== 1)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients, visibility.hidden.join(','), locale]);

  return (
    <li>
      <div className="flex items-center gap-1">
        <NavLink to="/clients" end className={(s) => `${itemClass(s)} flex-1`} onClick={onNavigate}>
          <NavLabel path="/clients">{t('nav.clients')}</NavLabel>
        </NavLink>
        {!slim && <BrandVisibility brands={brands} state={visibility} testId="sidebar-brand-visibility" />}
      </div>
      {expanded && !slim && (
        <div className="mt-1 space-y-2 ps-2">
          <ClientGroup
            title={t('sidebar.clients.active')}
            clients={active}
            open={activeOpen}
            onToggle={() => {
              const next = !activeOpen;
              setActiveOpen(next);
              writeGroupOpen(email, 'active', next);
            }}
            locale={locale}
            onNavigate={onNavigate}
          />
          <ClientGroup
            title={t('sidebar.clients.notActive')}
            clients={notActive}
            open={notActiveOpen}
            onToggle={() => {
              const next = !notActiveOpen;
              setNotActiveOpen(next);
              writeGroupOpen(email, 'notActive', next);
            }}
            locale={locale}
            onNavigate={onNavigate}
          />
        </div>
      )}
    </li>
  );
}

export function Sidebar({ role, features, email, onNavigate, issuing = true, slim = false, pin, footer }: SidebarProps) {
  const t = useT();

  return (
    <SlimContext.Provider value={slim}>
    <nav aria-label="Main" className={`flex h-full flex-col gap-4 overflow-y-auto overflow-x-hidden p-2 ${slim ? '[scrollbar-width:none]' : ''}`}>
      <div className="flex min-h-9 items-center justify-between gap-2">
        <Link to="/" className={slim ? 'mx-auto' : 'min-w-0 px-[11px] py-1'} onClick={onNavigate}>
          <ProductMark slim={slim} />
        </Link>
        {pin}
      </div>

      <CreateDocumentMenu
        role={role}
        issuing={issuing}
        label={t('nav.createNew')}
        slim={slim}
        buttonClassName={`w-full rounded-control bg-brand py-3 text-sm font-semibold text-brand-ink hover:opacity-90 md:min-h-9 md:py-2 ${slim ? 'px-0' : 'px-4'}`}
        onNavigate={onNavigate}
      />

      <ul className="flex flex-col gap-1">
        {NAV.filter((section) => canSee(section, role, features) || section.children?.some((c) => canSee(c, role, features))).map((section) =>
          section.path === '/clients' ? (
            <ClientsNavItem key={section.path} onNavigate={onNavigate} email={email} />
          ) : (
            <li key={section.path}>
              {section.children ? (
                <NavSection section={section} role={role} features={features} onNavigate={onNavigate} />
              ) : (
                <NavLink to={section.path} end={section.path === '/'} className={itemClass} onClick={onNavigate}>
                  <NavLabel path={section.path}>{t(section.label)}</NavLabel>
                </NavLink>
              )}
            </li>
          ),
        )}
      </ul>
      {footer}
    </nav>
    </SlimContext.Provider>
  );
}
