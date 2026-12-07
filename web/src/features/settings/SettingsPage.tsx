import { useEffect, useRef, useState } from 'react';
import { type GuideId, GuideTip } from '../../components/GuideTip';
import { type Me, fetchMe } from '../../api/client';
import { useDemo, useDemoLocked } from '../../app/demo';
import type { MessageKey } from '../../i18n';
import { useT } from '../../i18n';
import { BusinessDocumentsPanel } from '../business-documents/BusinessDocumentsPanel';
import { ContractTemplatesTab } from '../contracts/ContractTemplatesTab';
import { proSettingsTabs } from '../../pro';
import { BackupsTab } from './BackupsTab';
import { BrandsTab } from './BrandsTab';
import { BusinessesTab } from './BusinessesTab';
import { BusinessTab } from './BusinessTab';
import { DashboardTab } from './DashboardTab';
import { ExpensesTab } from './ExpensesTab';
import { EmailTab } from './EmailTab';
import { IssuingTab } from './IssuingTab';
import { McpTab } from './McpTab';
import { NumberingTab } from './NumberingTab';
import { PaymentMethodsTab } from './PaymentMethodsTab';
import { RatesTab } from './RatesTab';
import { SETTINGS_INDEX, type SettingsSearchEntry } from './searchIndex';
import { SettingsSearch } from './SettingsSearch';
import { ServicesTab } from './ServicesTab';
import { SignatureTab } from './SignatureTab';
import { TaxTab } from './TaxTab';
import { UpdatesTab } from './UpdatesTab';

type BuiltInTab = 'business' | 'documents' | 'businesses' | 'brands' | 'issuing' | 'email' | 'mcp' | 'numbering' | 'tax' | 'rates' | 'paymentMethods' | 'services' | 'contracts' | 'signature' | 'expenses' | 'dashboard' | 'backups' | 'updates';
/** A built-in tab, or one a licensed build adds (web/src/pro). */
type Tab = BuiltInTab | (string & {});

/** The help section on the site for each tab that has one, behind the "?" on the panel's corner. */
const TAB_GUIDE: Partial<Record<BuiltInTab, GuideId>> = {
  business: 'business',
  brands: 'brands',
  issuing: 'issuing',
  email: 'email',
  mcp: 'mcp',
  numbering: 'numbering',
  paymentMethods: 'paymentMethods',
  signature: 'signature',
  expenses: 'expenses',
  backups: 'backups',
  updates: 'updates',
};

const TABS: [Tab, MessageKey][] = [
  ['business', 'settings.tabs.business'],
  ['documents', 'settings.tabs.documents'],
  ['businesses', 'settings.tabs.businesses'],
  ['brands', 'settings.tabs.brands'],
  ['issuing', 'settings.tabs.issuing'],
  ['email', 'settings.tabs.email'],
  // R34: owner only, hidden in the demo.
  ['mcp', 'settings.tabs.mcp'],
  ['numbering', 'settings.tabs.numbering'],
  ['tax', 'settings.tabs.tax'],
  ['rates', 'settings.tabs.rates'],
  ['paymentMethods', 'settings.tabs.paymentMethods'],
  ['services', 'settings.tabs.services'],
  ['contracts', 'settings.tabs.contracts'],
  ['signature', 'settings.tabs.signature'],
  ['expenses', 'settings.tabs.expenses'],
  ['dashboard', 'settings.tabs.dashboard'],
  ['backups', 'settings.tabs.backups'],
  ['updates', 'settings.tabs.updates'],
];

/**
 * runs/R14-ops.md: business details in both languages, logo, bank details, payment links,
 * series starting numbers, ceilings table, VAT rates table, signature mode, plus the backup and
 * integrity check history. One page with tabs, owner only (the backend enforces it on every call).
 */
/** `?tab=dashboard` opens a tab directly, for links such as the dashboard's "Customize". */
function initialTab(): Tab {
  const wanted = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('tab');
  return allTabs().some(([key]) => key === wanted) ? (wanted as Tab) : 'business';
}

/** R54: `&section=services` scrolls to a section of the tab, for links from the search box. */
function initialSection(): string | null {
  return typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('section');
}

/** R54: the search index, with an entry for each tab a licensed build adds, through the same hook. */
export function settingsIndex(): SettingsSearchEntry[] {
  return [...SETTINGS_INDEX, ...proSettingsTabs().map((p) => ({ tab: p.key, heading: p.label, keywords: [] }))];
}

/** Writes the open tab and section into the address, so a link to a setting works. */
function writeUrl(tab: string, section: string | null): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  params.set('tab', tab);
  if (section) params.set('section', section);
  else params.delete('section');
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params.toString()}${window.location.hash}`);
}

const HIGHLIGHT = ['ring-2', 'ring-brand', 'rounded-md'];

/** R51: the built-in tabs, with any tab a licensed build adds placed after the one it names. */
function allTabs(): [Tab, MessageKey][] {
  const out = [...TABS];
  for (const p of proSettingsTabs()) {
    const at = out.findIndex(([key]) => key === p.after);
    out.splice(at < 0 ? out.length : at + 1, 0, [p.key, p.label]);
  }
  return out;
}

export function SettingsPage() {
  const [tab, setTabState] = useState<Tab>(initialTab);
  const [section, setSection] = useState<string | null>(initialSection);
  // Bumped on each open from the search box, so opening the same section again scrolls again.
  const [pulse, setPulse] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const t = useT();
  const setTab = (key: Tab) => {
    setTabState(key);
    setSection(null);
    writeUrl(key, null);
  };
  const openEntry = (e: SettingsSearchEntry) => {
    setTabState(e.tab);
    setSection(e.section ?? null);
    setPulse((n) => n + 1);
    writeUrl(e.tab, e.section ?? null);
  };
  // R54: scroll to the section and highlight it for two seconds. The tab loads its data first,
  // so look for the heading for up to three seconds.
  useEffect(() => {
    if (!section) return;
    const entry = SETTINGS_INDEX.find((e) => e.tab === tab && e.section === section);
    if (!entry) return;
    const text = t(entry.heading).trim();
    let tries = 0;
    let clear: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(() => {
      tries += 1;
      const root = panel.current;
      const heading = root
        ? (root.querySelector<HTMLElement>(`[data-settings-section="${section}"]`) ??
          Array.from(root.querySelectorAll<HTMLElement>('h2, h3')).find((h) => (h.textContent ?? '').trim().startsWith(text)) ??
          null)
        : null;
      if (!heading && tries < 30) return;
      clearInterval(timer);
      if (!heading) return;
      const target = heading.matches('h2, h3') ? (heading.parentElement ?? heading) : heading;
      target.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      target.classList.add(...HIGHLIGHT);
      target.setAttribute('data-settings-highlight', section);
      clear = setTimeout(() => {
        target.classList.remove(...HIGHLIGHT);
        target.removeAttribute('data-settings-highlight');
      }, 2000);
    }, 100);
    return () => {
      clearInterval(timer);
      if (clear) clearTimeout(clear);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, section, pulse]);
  // R26, R29: on the public demo Settings are visible and every tab is read-only.
  const demoLocked = useDemoLocked();
  const locked = demoLocked;
  const demo = useDemo();
  const [isOwner, setIsOwner] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    fetchMe()
      .then((me) => {
        setIsOwner(me.role === 'owner');
        setMe(me);
      })
      .catch(() => setIsOwner(false));
  }, []);
  const showMcp = isOwner && !demo;
  // R52: a tab a licensed build adds can say when it shows (the Firm team: Ledger admins of a firm).
  const hidden = new Set(proSettingsTabs().filter((p) => p.visible && !(me && p.visible(me))).map((p) => p.key));
  const tabs = allTabs().filter(([key]) => (key !== 'mcp' || showMcp) && !hidden.has(key));

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-5xl">
      <h1 id="page-title" className="font-heading text-3xl text-ink">
        {t('settings.title')}
      </h1>

      <SettingsSearch entries={settingsIndex()} tabs={tabs.map(([key, label]) => ({ key, label: t(label) }))} onOpen={openEntry} />

      <div role="tablist" aria-label={t('settings.title')} className="mt-6 flex flex-wrap gap-2 border-b border-line">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`px-3 py-2 text-sm font-semibold ${tab === key ? 'border-b-2 border-brand text-brand' : 'text-muted'}`}
          >
            {t(label)}
          </button>
        ))}
      </div>

      {demoLocked && (
        <p role="note" data-testid="demo-settings-locked" className="mt-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-ink">
          {t('demo.settingsLocked')}
        </p>
      )}
      <div className="relative mt-6" ref={panel}>
        {TAB_GUIDE[tab as BuiltInTab] && <GuideTip id={TAB_GUIDE[tab as BuiltInTab]!} inline={false} />}
        <fieldset disabled={locked} className="min-w-0 rounded-card border border-line bg-canvas p-4 shadow-card disabled:opacity-90">
          {tab === 'business' && <BusinessTab />}
          {tab === 'documents' && <BusinessDocumentsPanel onUseDetails={() => setTab('business')} />}
          {tab === 'businesses' && <BusinessesTab startAdding={new URLSearchParams(window.location.search).get('add') === '1'} />}
          {tab === 'brands' && <BrandsTab />}
          {tab === 'issuing' && <IssuingTab />}
          {tab === 'email' && <EmailTab />}
          {tab === 'mcp' && showMcp && <McpTab />}
          {tab === 'numbering' && <NumberingTab />}
          {tab === 'tax' && <TaxTab />}
          {tab === 'rates' && <RatesTab />}
          {tab === 'paymentMethods' && <PaymentMethodsTab />}
          {tab === 'services' && <ServicesTab />}
          {tab === 'contracts' && <ContractTemplatesTab />}
          {tab === 'signature' && <SignatureTab />}
          {tab === 'expenses' && <ExpensesTab />}
          {tab === 'dashboard' && <DashboardTab />}
          {tab === 'backups' && <BackupsTab />}
          {tab === 'updates' && <UpdatesTab />}
          {proSettingsTabs().map(({ key, Component }) => tab === key && !hidden.has(key) && <Component key={key} />)}
        </fieldset>
      </div>
    </section>
  );
}
