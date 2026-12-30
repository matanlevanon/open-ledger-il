import { type ReactNode, useEffect, useRef, useState } from 'react';
import { DemoBanner, DemoOutboxPreview, DemoProvider } from '../app/demo';
import { IssuingProvider } from '../app/issuing';
import { RoleProvider } from '../app/role';
import { useLocation } from 'react-router-dom';
import { MOCK_MODE, type Me, fetchMe } from '../api/client';
import { SetupScreen } from '../features/settings/SetupScreen';
import { usePreferences } from '../app/preferences';
import { useT } from '../i18n';
import { BottomNav } from './BottomNav';
import { FloatingMenu } from './FloatingMenu';
import { Sidebar } from './Sidebar';
import { useStackTables } from './stackTables';
import { TopBar } from './TopBar';
import { proSlot } from '../pro';
import { OnboardingProvider } from '../features/onboarding/context';

const FOOTER_EMAIL = 'hello@open-ledger.dev';

interface AppShellProps {
  children: ReactNode;
  /** Injected in tests. Defaults to GET /api/me. */
  loadMe?: () => Promise<Me>;
}

export function AppShell({ children, loadMe = fetchMe }: AppShellProps) {
  const t = useT();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [issuing, setIssuing] = useState(true);
  const { syncFromServer } = usePreferences();
  const mainRef = useRef<HTMLElement>(null);
  useStackTables(mainRef);

  useEffect(() => {
    let live = true;
    loadMe()
      .then((user) => live && setMe(user))
      .catch(() => live && setError('Not signed in'));
    return () => {
      live = false;
    };
  }, [loadMe]);

  // The signed-in user's saved theme/locale (a different device's choice, for example) wins
  // once it loads, over whatever local storage or the system preference guessed (R16 tasks 15/16).
  useEffect(() => {
    if (me) syncFromServer(me.theme, me.locale);
    if (me) setIssuing(me.issuing !== false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  // First-run setup (R22): the owner fills in Settings > Business before anything else. A failed
  // check (offline, mock mode, tests) never blocks the app; the Worker enforces the rule anyway.
  const [missing, setMissing] = useState<string[]>([]);
  const location = useLocation();
  const checkSetup = () => {
    if (MOCK_MODE || me?.role !== 'owner') return;
    fetch('/api/ops/business/setup', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? (res.json() as Promise<{ missing: string[] }>) : { missing: [] }))
      .then((body) => setMissing(Array.isArray(body.missing) ? body.missing : []))
      .catch(() => setMissing([]));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(checkSetup, [me]);
  const showSetup = missing.length > 0 && !/^\/(settings|about)(\/|$)/.test(location.pathname);

  const sidebar = (slim: boolean, pin: ReactNode, footer?: ReactNode) => (
    <Sidebar role={me?.role} features={me?.features ?? []} email={me?.email} issuing={issuing} slim={slim} pin={pin} footer={footer} onNavigate={() => setDrawerOpen(false)} />
  );

  return (
    <DemoProvider value={me?.demo ?? null}>
    <IssuingProvider value={{ issuing, setIssuing }}>
    <RoleProvider value={me?.role}>
    {/* The page itself scrolls. The menu floats and stays in view on wide screens, a drawer on phones. */}
    <div className="flex min-h-full min-w-0">
      <FloatingMenu>{(open, pin) => sidebar(!open, open ? pin : null)}</FloatingMenu>
      {drawerOpen && (
        <div className="fixed inset-0 z-30 md:hidden">
          <button type="button" aria-label={t('sidebar.closeMenu')} className="absolute inset-0 bg-ink/30" onClick={() => setDrawerOpen(false)} />
          <aside className="relative h-full w-[var(--sidebar-width)] max-w-[85vw] border-e border-line bg-chrome">{sidebar(
            false,
            null,
            // The top bar has no room for it on phones. Same logout path as TopBar.
            <a href="/cdn-cgi/access/logout" className="flex min-h-11 items-center border-t border-line px-[11px] text-sm text-ink hover:bg-canvas">
              {t('topbar.signOut')}
            </a>,
          )}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <DemoBanner />
        {/* R52: banners a licensed build adds. None in Open Ledger. */}
        {proSlot('app.banner').map((Banner, i) => (
          <Banner key={i} />
        ))}
        <TopBar me={me} error={error} onMenu={() => setDrawerOpen(true)} />
        <main ref={mainRef} className="content-zoom flex-1 px-4 pb-6 pt-5 md:px-8 md:py-6">
          {/* The walkthrough opens for an owner with required steps left, never in the demo. */}
          <OnboardingProvider enabled={!!me && !me.demo && (me.features ?? []).includes('settings')}>
            {showSetup ? <SetupScreen missing={missing} onSaved={checkSetup} /> : children}
          </OnboardingProvider>
        </main>
        {/* Bottom padding on phones keeps the footer clear of the tab bar. */}
        <footer className="border-t border-line px-4 pb-28 pt-4 text-center text-xs text-muted md:px-8 md:pb-4">
          {t('app.footer.builtBy')} (
          <a href={`mailto:${FOOTER_EMAIL}`} className="ltr-nums text-ink underline-offset-2 hover:underline">
            {FOOTER_EMAIL}
          </a>
          )
        </footer>
      </div>
      <BottomNav role={me?.role} features={me?.features ?? []} onMore={() => setDrawerOpen(true)} />
    </div>
    <DemoOutboxPreview />
    </RoleProvider>
    </IssuingProvider>
    </DemoProvider>
  );
}
