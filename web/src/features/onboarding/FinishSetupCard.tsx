import { type MessageKey, useT } from '../../i18n';
import { useOnboarding } from './context';

/**
 * R75: the dashboard's Finish setup card. It lists the required steps still open, each one opens
 * its own window. Hide puts it away until a new required step opens.
 */
export function FinishSetupCard() {
  const t = useT();
  const onboarding = useOnboarding();
  const open = onboarding?.state?.card ?? [];
  if (!onboarding || open.length === 0) return null;
  return (
    <section data-testid="finish-setup" className="mb-4 rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg text-ink">{t('onboarding.card.title')}</h2>
          <p className="text-sm text-muted">{t('onboarding.card.intro')}</p>
        </div>
        <button type="button" className="text-sm text-muted hover:underline" onClick={() => void onboarding.hideCard()}>
          {t('onboarding.card.hide')}
        </button>
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {open.map((id) => (
          <li key={id}>
            <button type="button" className="rounded-control border border-line px-3 py-1.5 text-sm text-ink hover:bg-canvas" onClick={() => onboarding.open(id)}>
              {t(`onboarding.${id}.title` as MessageKey)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** R75: Settings > Business, top of the page. Opens the walkthrough on every step. */
export function RunWalkthroughButton() {
  const t = useT();
  const onboarding = useOnboarding();
  if (!onboarding) return null;
  return (
    <button type="button" data-testid="run-walkthrough" className="w-fit rounded-control border border-line px-3 py-1.5 text-sm font-semibold text-ink hover:bg-canvas" onClick={() => onboarding.open()}>
      {t('onboarding.run')}
    </button>
  );
}
