import { apiGet } from '../../api/client';
import { apiSend } from '../documents/api';

export type StepId = 'type' | 'details' | 'ita' | 'branding' | 'payments' | 'bankDetails' | 'taxProfile' | 'bankConnection';

export interface StepState {
  id: StepId;
  required: boolean;
  complete: boolean;
  tab: string | null;
  path: string;
}

export interface OnboardingState {
  steps: StepState[];
  autoOpen: boolean;
  /** The required steps the Finish setup card lists. Empty: no card. */
  card: StepId[];
}

export const onboardingApi = {
  get: () => apiGet<OnboardingState>('/onboarding'),
  seen: () => apiSend<OnboardingState>('POST', '/onboarding/seen'),
  hideCard: () => apiSend<OnboardingState>('POST', '/onboarding/card/hide'),
};

export type OnboardingApi = typeof onboardingApi;
