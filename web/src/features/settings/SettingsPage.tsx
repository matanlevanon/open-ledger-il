import { useEffect, useState } from 'react';
import { type GuideId, GuideTip } from '../../components/GuideTip';
import { fetchMe } from '../../api/client';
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
import { FirmTeamTab } from './FirmTeamTab';
import { EmailTab } from './EmailTab';
import { IssuingTab } from './IssuingTab';
import { McpTab } from './McpTab';
import { NumberingTab } from './NumberingTab';
import { PaymentMethodsTab } from './PaymentMethodsTab';
import { RatesTab } from './RatesTab';
import { ServicesTab } from './ServicesTab';
import { SignatureTab } from './SignatureTab';
import { TaxTab } from './TaxTab';
import { UpdatesTab } from './UpdatesTab';

type BuiltInTab = 'business' | 'documents' | 'businesses' | 'brands' | 'issuing' | 'email' | 'mcp' | 'numbering' | 'tax' | 'rates' | 'paymentMethods' | 'services' | 'contracts' | 'signature' | 'expenses' | 'dashboard' | 'backups' | 'updates' | 'firmTeam';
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
  // R48: firm edition, Ledger admins only.
  ['firmTeam', 'settings.tabs.firmTeam'],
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
  const [tab, setTab] = useState<Tab>(initialTab);
  const t = useT();
  // R26, R29: on the public demo Settings are visible and every tab is read-only.
  const demoLocked = useDemoLocked();
  const locked = demoLocked;
  const demo = useDemo();
  const [isOwner, setIsOwner] = useState(false);
  const [firmAdmin, setFirmAdmin] = useState(false);
  useEffect(() => {
    fetchMe()
      .then((me) => {
        setIsOwner(me.role === 'owner');
        setFirmAdmin(me.edition === 'firm' && me.ledgerAdmin === true);
      })
      .catch(() => setIsOwner(false));
  }, []);
  const showMcp = isOwner && !demo;
  const tabs = allTabs().filter(([key]) => (key !== 'mcp' || showMcp) && (key !== 'firmTeam' || firmAdmin));

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-5xl">
      <h1 id="page-title" className="font-heading text-3xl text-ink">
        {t('settings.title')}
      </h1>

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
      <div className="relative mt-6">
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
          {tab === 'firmTeam' && firmAdmin && <FirmTeamTab />}
          {proSettingsTabs().map(({ key, Component }) => tab === key && <Component key={key} />)}
        </fieldset>
      </div>
    </section>
  );
}
