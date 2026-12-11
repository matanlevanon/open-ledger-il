import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react';
import { type OnboardingApi, type OnboardingState, type StepId, onboardingApi } from './api';
import { Walkthrough } from './Walkthrough';

interface OnboardingContextValue {
  state: OnboardingState | null;
  /** Opens the walkthrough on every step, at `at` when given. */
  open: (at?: StepId) => void;
  refresh: () => Promise<void>;
  hideCard: () => Promise<void>;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

/** Null outside the provider: a screen without it shows no button and no card. */
export const useOnboarding = () => useContext(OnboardingContext);

interface Props {
  children: ReactNode;
  /** False for a user without the settings feature, and in the demo: nothing loads or opens. */
  enabled: boolean;
  api?: OnboardingApi;
  /** Injected in tests: what each step shows. */
  renderStep?: (id: StepId, refresh: () => Promise<void>) => ReactNode;
}

/**
 * R75: loads the onboarding state for the current business, opens the walkthrough by itself once
 * when the server says so, and lets the dashboard card and Settings open it.
 */
export function OnboardingProvider({ children, enabled, api = onboardingApi, renderStep }: Props) {
  const [state, setState] = useState<OnboardingState | null>(null);
  const [openAt, setOpenAt] = useState<StepId | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    try {
      setState(await api.get());
    } catch {
      // No state: no card and no walkthrough. The gates still answer on their own.
    }
  }, [api]);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api
      .get()
      .then(async (s) => {
        if (!live) return;
        setState(s);
        if (s.autoOpen) {
          setOpenAt(null);
          setState(await api.seen());
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled, api]);

  const open = useCallback(
    (at?: StepId) => {
      setOpenAt(at ?? null);
      void refresh();
    },
    [refresh],
  );

  const hideCard = useCallback(async () => {
    setState(await api.hideCard());
  }, [api]);

  return (
    <OnboardingContext.Provider value={enabled ? { state, open, refresh, hideCard } : null}>
      {children}
      {enabled && openAt !== undefined && state && (
        <Walkthrough
          steps={state.steps}
          startAt={openAt ?? undefined}
          refresh={refresh}
          renderStep={renderStep}
          onClose={() => {
            setOpenAt(undefined);
            void refresh();
          }}
        />
      )}
    </OnboardingContext.Provider>
  );
}
