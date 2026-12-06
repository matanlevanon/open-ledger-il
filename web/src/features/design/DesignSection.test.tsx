import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { PreferencesProvider } from '../../app/preferences';
import { ToastProvider } from '../../components/Toast';
import { type DesignState, blankSpec, designApi } from './api';
import { DESIGN_CONTACT_URL, DesignSection } from './DesignSection';

const one = (id: number, name: string) => ({ id, name, spec: blankSpec(), createdAt: '', updatedAt: '', archivedAt: null });
const STATE: DesignState = { designs: [one(1, 'Studio')], defaultId: 1, groups: { quotes: null, requests: null, tax: null, contracts: null }, addon: { on: true } };

function fakeApi(overrides: Partial<typeof designApi> = {}): typeof designApi {
  return {
    ...designApi,
    state: vi.fn(async () => STATE),
    fonts: vi.fn(async () => ({
      library: [{ id: 'hanken-grotesk', name: 'Hanken Grotesk', category: 'sans', weights: ['regular', 'bold'], hebrew: false, latin: true, hebrewPair: 'noto-sans-hebrew', licence: 'OFL-1.1' }],
      custom: [],
    })),
    assign: vi.fn(async (input) => ({ ...STATE, groups: { ...STATE.groups, ...input.groups } })),
    update: vi.fn(async () => STATE),
    preview: vi.fn(async () => '<html><body>preview</body></html>'),
    ...overrides,
  } as typeof designApi;
}

const show = (api: typeof designApi) =>
  render(
    <PreferencesProvider persist={() => undefined}>
      <ToastProvider>
        <DesignSection api={api} />
      </ToastProvider>
    </PreferencesProvider>,
  );

describe('R50 Settings > Document design', () => {
  it('lists designs and sets a group design', async () => {
    const api = fakeApi();
    show(api);
    expect((await screen.findAllByText('Studio')).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole('combobox', { name: 'Quotes' }), { target: { value: '1' } });
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith({ groups: { quotes: 1 } }));
  });

  it('edits a design with a live preview and saves it', async () => {
    const api = fakeApi();
    show(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(api.preview).toHaveBeenCalled(), { timeout: 2000 });
    fireEvent.change(screen.getByRole('combobox', { name: 'Table style' }), { target: { value: 'striped' } });
    await waitFor(() => expect((api.preview as any).mock.calls.at(-1)[0].spec.table).toBe('striped'), { timeout: 2000 });
    fireEvent.click(screen.getByRole('button', { name: 'עברית' }));
    await waitFor(() => expect((api.preview as any).mock.calls.at(-1)[0].lang).toBe('he'), { timeout: 2000 });
    fireEvent.click(screen.getByRole('button', { name: 'Save design' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(1, { name: 'Studio', spec: expect.objectContaining({ table: 'striped' }) }));
  });

  it('shows the locked state when the add-on is off, with the contact link and no editor', async () => {
    show(fakeApi({ state: vi.fn(async () => ({ ...STATE, addon: { on: false } })) }));
    expect(await screen.findByTestId('design-locked')).toBeTruthy();
    expect(screen.getByText('Ask MTN to turn on Document design.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Contact MTN' }).getAttribute('href')).toBe(DESIGN_CONTACT_URL);
    expect(screen.getByText(/Your designs are kept/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New design' })).toBeNull();
  });

  it('turns to the locked state on a 402 answer', async () => {
    show(fakeApi({ fonts: vi.fn(async () => Promise.reject(new ApiError(402, 'addon_required', 'Document design is not on.'))) }));
    expect(await screen.findByTestId('design-locked')).toBeTruthy();
  });
});
