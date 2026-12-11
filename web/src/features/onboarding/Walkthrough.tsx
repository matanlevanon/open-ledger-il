import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type MessageKey, useT } from '../../i18n';
import { btnPrimary, btnSecondary } from '../documents/ui';
import type { StepId, StepState } from './api';
import { StepContent } from './steps';

interface Props {
  steps: StepState[];
  /** The step it opens on. Default: the first. */
  startAt?: StepId;
  refresh: () => Promise<void>;
  onClose: () => void;
  /** Injected in tests: what each step shows. Default: the real Settings cards. */
  renderStep?: (id: StepId, refresh: () => Promise<void>) => ReactNode;
}

type Notice = 'warn' | 'where' | null;

/**
 * R75: the onboarding walkthrough. One window per step, a progress bar, Back, Next and Skip. A done
 * step opens filled and marked Done. Skip on an open required step warns what stops working, then
 * says where to find it. Skipping never blocks. Enter is Next. Escape closes.
 */
export function Walkthrough({ steps, startAt, refresh, onClose, renderStep }: Props) {
  const t = useT();
  const first = Math.max(0, steps.findIndex((s) => s.id === startAt));
  const [index, setIndex] = useState(first);
  const [notice, setNotice] = useState<Notice>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const step = steps[index];

  useEffect(() => {
    dialog.current?.focus();
  }, []);

  if (!step) return null;
  const last = index === steps.length - 1;
  const key = (suffix: string) => `onboarding.${step.id}.${suffix}` as MessageKey;

  const go = (to: number) => {
    setNotice(null);
    if (to >= steps.length) onClose();
    else setIndex(Math.max(0, to));
  };
  const next = () => {
    void refresh();
    go(index + 1);
  };
  const skip = () => {
    if (step.required && !step.complete) setNotice('warn');
    else go(index + 1);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'Enter') return;
    const tag = (e.target as HTMLElement).tagName;
    // Enter keeps its own meaning in a text area and on a button or link.
    if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A' || tag === 'SELECT') return;
    e.preventDefault();
    if (notice === 'where') go(index + 1);
    else if (!notice) next();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        tabIndex={-1}
        onKeyDown={onKey}
        data-testid="walkthrough"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-card bg-surface shadow-card outline-none"
      >
        <header className="border-b border-line p-5">
          <div className="flex items-center justify-between gap-3">
            <p id="onboarding-title" className="text-sm text-muted">
              {t('onboarding.title')} · <span className="ltr-nums">{t('onboarding.progress', { n: index + 1, total: steps.length })}</span>
            </p>
            <button type="button" className="text-sm text-muted hover:underline" onClick={onClose}>
              {t('onboarding.close')}
            </button>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded bg-canvas" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1}>
            <div className="h-full bg-brand" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
          </div>
          <h2 className="mt-4 flex items-center gap-2 font-heading text-2xl text-ink" data-testid="walkthrough-step">
            {t(key('title'))}
            {step.complete && (
              <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-accent-2" data-testid="step-done">
                {t('onboarding.done')}
              </span>
            )}
          </h2>
          <p className="mt-1 text-sm text-muted">{t(key('intro'))}</p>
        </header>

        <div className="flex-1 overflow-y-auto p-5">
          {notice === 'warn' ? (
            <div role="alert" data-testid="skip-warning" className="flex flex-col gap-3">
              <p className="text-ink">{t('onboarding.without', { stops: t(key('stops')) })}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnPrimary} onClick={() => setNotice(null)}>
                  {t('onboarding.fillNow')}
                </button>
                <button type="button" className={btnSecondary} onClick={() => setNotice('where')}>
                  {t('onboarding.skipAnyway')}
                </button>
              </div>
            </div>
          ) : notice === 'where' ? (
            <div role="status" data-testid="skip-where" className="flex flex-col gap-3">
              <p className="text-ink">{t('onboarding.comeBack', { where: t(key('where')) })}</p>
              <button type="button" className={`${btnPrimary} w-fit`} onClick={() => go(index + 1)}>
                {t('onboarding.continue')}
              </button>
            </div>
          ) : (
            (renderStep ?? ((id, r) => <StepContent id={id} refresh={r} onLeave={onClose} />))(step.id, refresh)
          )}
        </div>

        {!notice && (
          <footer className="flex items-center justify-between gap-2 border-t border-line p-4">
            <button type="button" className={btnSecondary} disabled={index === 0} onClick={() => go(index - 1)}>
              {t('onboarding.back')}
            </button>
            <div className="flex gap-2">
              <button type="button" className={btnSecondary} onClick={skip}>
                {t('onboarding.skip')}
              </button>
              <button type="button" className={btnPrimary} onClick={next}>
                {last ? t('onboarding.finish') : t('onboarding.next')}
              </button>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
