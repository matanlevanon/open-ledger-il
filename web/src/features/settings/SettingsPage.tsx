import { useEffect, useRef, useState } from 'react';
import { type GuideId, GuideTip } from '../../components/GuideTip';
import { type Me, fetchMe } from '../../api/client';
import { type Brand, fetchBrands } from '../../api/businesses';
import { resetBrandCache } from '../../components/brands';
import { en } from '../../i18n/messages/en';
import { he } from '../../i18n/messages/he';
import { useDemo, useDemoLocked } from '../../app/demo';
import type { MessageKey } from '../../i18n';
import { useT } from '../../i18n';
import { BusinessDocumentsPanel } from '../business-documents/BusinessDocumentsPanel';
import { ContractTemplatesTab } from '../contracts/ContractTemplatesTab';
import { proSettingsTabs } from '../../pro';
import { BackupsTab } from './BackupsTab';
import { BrandEmailTab, BrandPaymentTab, BrandProfileTab, BrandTextsTab } from './BrandSettings';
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
import { TimeTab } from './TimeTab';
import { UpdatesTab } from './UpdatesTab';

type BuiltInTab =
  | 'business'
  | 'documents'
  | 'businesses'
  | 'brands'
  | 'issuing'
  | 'email'
  | 'mcp'
  | 'numbering'
  | 'tax'
  | 'rates'
  | 'paymentMethods'
  | 'services'
  | 'time'
  | 'contracts'
  | 'signature'
  | 'expenses'
  | 'dashboard'
  | 'backups'
  | 'updates'
  | 'profile'
  | 'texts';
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
  time: 'time',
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
  ['time', 'settings.tabs.time'],
  ['contracts', 'settings.tabs.contracts'],
  ['signature', 'settings.tabs.signature'],
  ['expenses', 'settings.tabs.expenses'],
  ['dashboard', 'settings.tabs.dashboard'],
  ['backups', 'settings.tabs.backups'],
  ['updates', 'settings.tabs.updates'],
];

/**
 * R56: with more than one active brand, Settings opens on a level. "Business entity" holds what is
 * one per business. Each brand holds what a client sees. One brand: the tabs read as before.
 */
const BRAND_TABS: [Tab, MessageKey][] = [
  ['profile', 'settings.tabs.profile'],
  ['email', 'settings.tabs.email'],
  ['texts', 'settings.tabs.texts'],
  ['paymentMethods', 'settings.tabs.paymentMethods'],
  ['services', 'settings.tabs.services'],
  ['contracts', 'settings.tabs.contracts'],
];
const BRAND_KEYS = new Set<string>(BRAND_TABS.map(([k]) => k));

/** Words that find a brand's tab in the search box, besides the brand name and the tab label. */
const BRAND_KEYWORDS: Record<string, string[]> = {
  profile: ['logo', 'signature', 'tagline', 'address', 'לוגו', 'חתימה', 'סלוגן', 'כתובת'],
  email: ['sender', 'from', 'reply', 'bcc', 'שולח', 'מענה', 'עותק'],
  texts: ['message', 'whatsapp', 'reminder', 'הודעה', 'וואטסאפ', 'תזכורת'],
  paymentMethods: ['bank', 'payment', 'paypal', 'stripe', 'בנק', 'תשלום'],
  services: ['service', 'item', 'שירות', 'פריט'],
  contracts: ['contract', 'template', 'work order', 'חוזה', 'תבנית', 'הזמנת עבודה'],
};

/** R56: the brand `?brand=` names. */
function initialScope(): 'entity' | number {
  const v = typeof window === 'undefined' ? NaN : Number(new URLSearchParams(window.location.search).get('brand'));
  return Number.isSafeInteger(v) && v > 0 ? v : 'entity';
}

/**
 * runs/R14-ops.md: business details in both languages, logo, bank details, payment links,
 * series starting numbers, ceilings table, VAT rates table, signature mode, plus the backup and
 * integrity check history. One page with tabs, owner only (the backend enforces it on every call).
 */
/** `?tab=dashboard` opens a tab directly, for links such as the dashboard's "Customize". */
function initialTab(): Tab {
  const wanted = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('tab');
  return allTabs().some(([key]) => key === wanted) || BRAND_KEYS.has(wanted ?? '') || proSettingsTabs().some((p) => p.key === wanted) ? (wanted as Tab) : 'business';
}

/** R54: `&section=services` scrolls to a section of the tab, for links from the search box. */
function initialSection(): string | null {
  return typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('section');
}

/** R54: the search index, with an entry for each tab a licensed build adds, through the same hook. */
export function settingsIndex(): SettingsSearchEntry[] {
  return [...SETTINGS_INDEX, ...proSettingsTabs().map((p) => ({ tab: p.key, heading: p.label, keywords: [] }))];
}

/** Writes the open tab, section and brand into the address, so a link to a setting works. */
function writeUrl(tab: string, section: string | null, scope: 'entity' | number = 'entity'): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  params.set('tab', tab);
  if (scope === 'entity') params.delete('brand');
  else params.set('brand', String(scope));
  if (section) params.set('section', section);
  else params.delete('section');
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params.toString()}${window.location.hash}`);
}

const HIGHLIGHT = ['ring-2', 'ring-brand', 'rounded-md'];

/** R56: the keys of the tabs a licensed build adds at the brand level. */
function proBrandKeys(): Set<string> {
  return new Set(proSettingsTabs().filter((p) => p.level === 'brand').map((p) => p.key));
}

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
  // R56: the level Settings is open on, and the brands that decide whether there is a choice.
  const [scope, setScopeState] = useState<'entity' | number>(initialScope);
  const [brands, setBrands] = useState<Brand[]>([]);
  useEffect(() => {
    fetchBrands()
      .then((b) => setBrands(b.brands))
      .catch(() => setBrands([]));
  }, []);
  const activeBrands = brands.filter((b) => b.active === 1);
  const many = activeBrands.length > 1;
  const defaultBrandId = brands.find((b) => b.is_default === 1)?.id ?? null;
  // One brand, or a brand that is gone or off: the entity level, which is today's Settings.
  const brandScope = many && scope !== 'entity' && activeBrands.some((b) => b.id === scope) ? scope : null;
  const brandLabel = (b: Brand) => b.name_en || b.name_he || t('brands.sameAsBusiness');

  const setTab = (key: Tab) => {
    setTabState(key);
    setSection(null);
    writeUrl(key, null, brandScope ?? 'entity');
  };
  const openScope = (next: 'entity' | number, nextTab?: Tab) => {
    setScopeState(next);
    const keep = nextTab ?? (next === 'entity' ? (BRAND_KEYS.has(tab) ? 'business' : tab) : BRAND_KEYS.has(tab) || proBrandKeys().has(tab) ? tab : 'profile');
    setTabState(keep);
    setSection(null);
    writeUrl(keep, null, next);
  };
  const openEntry = (e: SettingsSearchEntry) => {
    // R56: a brand entry opens its brand. A brand-level tab with no brand opens the brand open now, else the default.
    const target: 'entity' | number =
      e.brand ?? (many && (BRAND_KEYS.has(e.tab) || proBrandKeys().has(e.tab)) ? (brandScope ?? defaultBrandId ?? 'entity') : many ? 'entity' : scope);
    setScopeState(target);
    setTabState(e.tab);
    setSection(e.brand ? null : (e.section ?? null));
    setPulse((n) => n + 1);
    writeUrl(e.tab, e.brand ? null : (e.section ?? null), target);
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
  const everyTab = allTabs().filter(([key]) => (key !== 'mcp' || showMcp) && !hidden.has(key));
  // R56: the entity's tabs drop the brand-level ones. A brand's tabs are the brand set and paid brand tabs.
  const proBrand: [Tab, MessageKey][] = proSettingsTabs()
    .filter((p) => p.level === 'brand' && !hidden.has(p.key))
    .map((p) => [p.key, p.label]);
  const entityTabs = many ? everyTab.filter(([key]) => !BRAND_KEYS.has(key) && !proBrandKeys().has(key)) : everyTab;
  const brandTabs = [...BRAND_TABS, ...proBrand];
  const tabs = brandScope !== null ? brandTabs : entityTabs;
  const shownTab: Tab = tabs.some(([key]) => key === tab) ? tab : (tabs[0]?.[0] ?? 'business');
  // R56: the search finds the entity's settings and, per brand, "Open Ledger IL, Email".
  const searchEntries: SettingsSearchEntry[] = many
    ? [
        ...settingsIndex().filter((e) => !BRAND_KEYS.has(e.tab) && !proBrandKeys().has(e.tab)),
        ...activeBrands.flatMap((b) =>
          brandTabs.map(([key, labelKey]) => ({
            tab: key,
            section: `brand-${b.id}`,
            heading: labelKey,
            titleEn: `${brandLabel(b)}, ${en[labelKey]}`,
            titleHe: `${b.name_he || brandLabel(b)}, ${he[labelKey]}`,
            keywords: [...(BRAND_KEYWORDS[key] ?? []), b.name_en, b.name_he].filter(Boolean),
            brand: b.id,
          })),
        ),
      ]
    : settingsIndex();
  const searchTabs = many ? [...entityTabs, ...brandTabs] : tabs;

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-5xl">
      <h1 id="page-title" className="font-heading text-3xl text-ink">
        {t('settings.title')}
      </h1>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <SettingsSearch entries={searchEntries} tabs={searchTabs.map(([key, label]) => ({ key, label: t(label) }))} onOpen={openEntry} />
        </div>
        {many && (
          <label className="block">
            <span className="block text-xs font-semibold text-muted">{t('settings.scope.label')}</span>
            <select
              aria-label={t('settings.scope.label')}
              data-testid="settings-scope"
              className="mt-1 rounded-md border border-line bg-surface px-3 py-2 text-sm"
              value={brandScope === null ? 'entity' : String(brandScope)}
              onChange={(e) => openScope(e.target.value === 'entity' ? 'entity' : Number(e.target.value))}
            >
              <option value="entity">{t('settings.scope.entity')}</option>
              {activeBrands.map((b) => (
                <option key={b.id} value={b.id}>
                  {brandLabel(b)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div role="tablist" aria-label={t('settings.title')} className="mt-6 flex flex-wrap gap-2 border-b border-line">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={shownTab === key}
            onClick={() => setTab(key)}
            className={`px-3 py-2 text-sm font-semibold ${shownTab === key ? 'border-b-2 border-brand text-brand' : 'text-muted'}`}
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
        {brandScope === null && TAB_GUIDE[shownTab as BuiltInTab] && <GuideTip id={TAB_GUIDE[shownTab as BuiltInTab]!} inline={false} />}
        {brandScope !== null ? (
          <fieldset
            key={`brand-${brandScope}`}
            disabled={locked}
            data-testid="settings-brand-panel"
            className="min-w-0 rounded-card border border-line bg-canvas p-4 shadow-card disabled:opacity-90"
          >
            {shownTab === 'profile' && <BrandProfileTab brandId={brandScope} />}
            {shownTab === 'email' && (
              <div className="flex flex-col gap-6">
                <BrandEmailTab brandId={brandScope} />
                <EmailTab remindersOnly />
              </div>
            )}
            {shownTab === 'texts' && <BrandTextsTab brandId={brandScope} />}
            {shownTab === 'paymentMethods' && <BrandPaymentTab brandId={brandScope} />}
            {shownTab === 'services' && <ServicesTab brandId={brandScope} />}
            {shownTab === 'contracts' && <ContractTemplatesTab brandId={brandScope} />}
            {proSettingsTabs().map(
              ({ key, Component, level }) => shownTab === key && level === 'brand' && !hidden.has(key) && <Component key={key} brandId={brandScope} />,
            )}
          </fieldset>
        ) : (
          <fieldset disabled={locked} className="min-w-0 rounded-card border border-line bg-canvas p-4 shadow-card disabled:opacity-90">
            {shownTab === 'business' && <BusinessTab legalOnly={many} />}
            {shownTab === 'documents' && <BusinessDocumentsPanel onUseDetails={() => setTab('business')} />}
            {shownTab === 'businesses' && <BusinessesTab startAdding={new URLSearchParams(window.location.search).get('add') === '1'} />}
            {shownTab === 'brands' && (
              <BrandsTab
                onOpen={(id) => openScope(id, 'profile')}
                onChanged={(next) => {
                  resetBrandCache();
                  setBrands(next);
                }}
              />
            )}
            {shownTab === 'issuing' && <IssuingTab />}
            {shownTab === 'email' && <EmailTab />}
            {shownTab === 'mcp' && showMcp && <McpTab />}
            {shownTab === 'numbering' && <NumberingTab />}
            {shownTab === 'tax' && <TaxTab />}
            {shownTab === 'rates' && <RatesTab />}
            {shownTab === 'paymentMethods' && <PaymentMethodsTab />}
            {shownTab === 'services' && <ServicesTab />}
            {shownTab === 'time' && <TimeTab />}
            {shownTab === 'contracts' && <ContractTemplatesTab />}
            {shownTab === 'signature' && <SignatureTab certifyingOnly={many} />}
            {shownTab === 'expenses' && <ExpensesTab />}
            {shownTab === 'dashboard' && <DashboardTab />}
            {shownTab === 'backups' && <BackupsTab />}
            {shownTab === 'updates' && <UpdatesTab />}
            {proSettingsTabs().map(({ key, Component }) => shownTab === key && !hidden.has(key) && <Component key={key} />)}
          </fieldset>
        )}
      </div>
    </section>
  );
}
