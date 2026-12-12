import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { OnboardingApi, OnboardingState, StepId, StepState } from './api';
import { OnboardingProvider } from './context';
import { FinishSetupCard, RunWalkthroughButton } from './FinishSetupCard';
import { BusinessTab } from '../settings/BusinessTab';
import { ToastProvider } from '../../components/Toast';

vi.mock('../settings/api', async (orig) => ({
  ...(await orig<typeof import('../settings/api')>()),
  fetchBusinessTypeStatus: vi.fn(async () => ({ entityType: 'osek_patur' })),
  fetchBusiness: vi.fn(async () => ({ business: { name_en: 'Sample Studio', name_he: 'סטודיו לדוגמה' } })),
}));

/** R75 task 3: the walkthrough, Skip, the automatic opening and the Finish setup card. Fictional data. */

const ALL: StepId[] = ['type', 'details', 'ita', 'branding', 'payments', 'bankDetails', 'taxProfile', 'bankConnection'];
const OPTIONAL = new Set<StepId>(['branding', 'bankConnection']);

function stateWith(done: StepId[], extra: Partial<OnboardingState> = {}): OnboardingState {
  const steps: StepState[] = ALL.map((id) => ({ id, required: !OPTIONAL.has(id), complete: done.includes(id), tab: 'business', path: '/settings?tab=business' }));
  return { steps, autoOpen: false, card: steps.filter((s) => s.required && !s.complete).map((s) => s.id), ...extra };
}

function fakeApi(state: OnboardingState) {
  let current = state;
  const api = {
    get: vi.fn(async () => current),
    seen: vi.fn(async () => (current = { ...current, autoOpen: false })),
    hideCard: vi.fn(async () => (current = { ...current, card: [] })),
  };
  return api as typeof api & OnboardingApi;
}

const renderStep = (id: StepId) => <p data-testid={`content-${id}`}>Saved values of {id}</p>;

function mount(api: OnboardingApi, enabled = true) {
  return render(
    <MemoryRouter>
      <OnboardingProvider enabled={enabled} api={api} renderStep={renderStep}>
        <FinishSetupCard />
        <RunWalkthroughButton />
      </OnboardingProvider>
    </MemoryRouter>,
  );
}

const title = () => screen.getByTestId('walkthrough-step').textContent;

describe('R75: onboarding walkthrough', () => {
  it('opens by itself once when the server says so, and marks it seen', async () => {
    const api = fakeApi(stateWith(['type'], { autoOpen: true }));
    mount(api);
    await screen.findByTestId('walkthrough');
    expect(api.seen).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Step 1 of 8')).toBeInTheDocument();
  });

  it('done step opens filled', async () => {
    mount(fakeApi(stateWith(['type', 'details'], { autoOpen: true })));
    await screen.findByTestId('walkthrough');
    expect(title()).toContain('Business type and tax status');
    expect(screen.getByTestId('step-done')).toHaveTextContent('Done');
    expect(screen.getByTestId('content-type')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(title()).toContain('Business details');
    expect(screen.getByTestId('step-done')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(title()).toContain('Connect the Tax Authority');
    expect(screen.queryByTestId('step-done')).toBeNull();
  });

  it('skip required step shows the warning then where to find it', async () => {
    mount(fakeApi(stateWith(['type', 'details', 'ita', 'branding'], { autoOpen: true })));
    await screen.findByTestId('walkthrough');
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(title()).toContain('Incoming payments');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByTestId('skip-warning')).toHaveTextContent('Without this, payment requests and invoices will not show clients how to pay you.');
    fireEvent.click(screen.getByRole('button', { name: 'Fill it now' }));
    expect(screen.getByTestId('content-payments')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip anyway' }));
    expect(screen.getByTestId('skip-where')).toHaveTextContent('You can come back to it in Settings, the Payment methods tab.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(title()).toContain('Bank details on documents');
  });

  it('optional step skips with no warning', async () => {
    mount(fakeApi(stateWith(['type', 'details', 'ita'], { autoOpen: true })));
    await screen.findByTestId('walkthrough');
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(title()).toContain('Logo and signature');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByTestId('skip-warning')).toBeNull();
    expect(title()).toContain('Incoming payments');
  });

  it('Enter is Next, Escape closes without skipping', async () => {
    mount(fakeApi(stateWith([], { autoOpen: true })));
    const dialog = await screen.findByTestId('walkthrough');
    fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(title()).toContain('Business details');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByTestId('walkthrough')).toBeNull();
  });

  it('no automatic walkthrough when nothing is missing', async () => {
    const api = fakeApi(stateWith(ALL));
    mount(api);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId('walkthrough')).toBeNull();
    expect(screen.queryByTestId('finish-setup')).toBeNull();
    expect(api.seen).not.toHaveBeenCalled();
  });

  it('finish setup card lists only incomplete required steps, each opens its own window, and hides', async () => {
    const api = fakeApi(stateWith(['type', 'details', 'ita', 'payments', 'bankDetails']));
    mount(api);
    const card = await screen.findByTestId('finish-setup');
    expect(within(card).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Tax profile']);
    fireEvent.click(within(card).getByRole('button', { name: 'Tax profile' }));
    await screen.findByTestId('walkthrough');
    expect(title()).toContain('Tax profile');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(within(screen.getByTestId('finish-setup')).getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(screen.queryByTestId('finish-setup')).toBeNull());
    expect(api.hideCard).toHaveBeenCalled();
  });

  it('run the setup walkthrough opens all steps', async () => {
    const api = fakeApi(stateWith(ALL));
    mount(api);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('run-walkthrough'));
    await screen.findByTestId('walkthrough');
    expect(screen.getByText('Step 1 of 8')).toBeInTheDocument();
    for (let i = 0; i < 7; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(title()).toContain('Bank and card connection');
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.queryByTestId('walkthrough')).toBeNull();
  });

  it('demo never opens it', async () => {
    const api = fakeApi(stateWith([], { autoOpen: true }));
    mount(api, false);
    await new Promise((r) => setTimeout(r, 20));
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByTestId('walkthrough')).toBeNull();
    expect(screen.queryByTestId('run-walkthrough')).toBeNull();
  });

  // Fix 6cda5ae: with several brands the Business tab shows only the legal fields (legalOnly),
  // and Run the setup walkthrough stays on it.
  it('walkthrough button shows on the Business tab with several brands', async () => {
    const api = fakeApi(stateWith(ALL));
    render(
      <MemoryRouter>
        <OnboardingProvider enabled api={api} renderStep={renderStep}>
          <ToastProvider>
            <BusinessTab legalOnly />
          </ToastProvider>
        </OnboardingProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('run-walkthrough')).toHaveTextContent('Run the setup walkthrough');
  });
});
