import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { ToastProvider } from '../../components/Toast';
import type { ClientGroup } from '../documents/api';
import { ClientGroupsPanel } from './ClientGroupsPanel';

/** R55 task 1: the Settings, Brands panel for client groups no brand matched. */

const brand = (id: number, name: string, isDefault = 0) => ({
  id,
  business_id: 1,
  name_en: name,
  name_he: '',
  tagline_en: null,
  tagline_he: null,
  email: null,
  phone: null,
  website: null,
  address_en: null,
  address_he: null,
  is_default: isDefault,
  active: 1,
});

function fakeApi(start: ClientGroup[]) {
  let groups = [...start];
  const without = (name: string) => (groups = groups.filter((g) => g.name !== name));
  return {
    groups: vi.fn(async () => ({ groups })),
    moveGroup: vi.fn(async (name: string, _brandId: number) => ({ moved: 1, groups: without(name) })),
    groupToNewBrand: vi.fn(async (name: string) => ({ moved: 2, brandId: 9, groups: without(name) })),
    dropGroup: vi.fn(async (name: string) => ({ dropped: 1, groups: without(name) })),
  };
}

function renderPanel(api: ReturnType<typeof fakeApi>, onBrandCreated = vi.fn()) {
  render(
    <PreferencesProvider>
      <ToastProvider>
        <ClientGroupsPanel brands={[brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')]} onBrandCreated={onBrandCreated} api={api} />
      </ToastProvider>
    </PreferencesProvider>,
  );
  return onBrandCreated;
}

describe('R55 client groups with no brand', () => {
  it('lists each group with its count, each action settles one, and the panel goes when none is left', async () => {
    const api = fakeApi([
      { name: 'Side Studio', count: 2 },
      { name: 'Studio', count: 1 },
      { name: 'Old label', count: 1 },
    ]);
    const created = renderPanel(api);
    const panel = await screen.findByTestId('client-groups-panel');
    expect(within(panel).getByText('Client groups with no brand')).toBeTruthy();
    expect(within(screen.getByTestId('client-group-Side Studio')).getByText('2 clients')).toBeTruthy();

    fireEvent.click(within(screen.getByTestId('client-group-Side Studio')).getByRole('button', { name: 'Create a brand with this name' }));
    await waitFor(() => expect(screen.queryByTestId('client-group-Side Studio')).toBeNull());
    expect(api.groupToNewBrand).toHaveBeenCalledWith('Side Studio');
    expect(created).toHaveBeenCalled();

    const studio = screen.getByTestId('client-group-Studio');
    const move = within(studio).getByRole('button', { name: 'Move the clients' });
    expect(move).toBeDisabled();
    fireEvent.change(within(studio).getByLabelText('Brand for the clients of Studio'), { target: { value: '2' } });
    fireEvent.click(move);
    await waitFor(() => expect(screen.queryByTestId('client-group-Studio')).toBeNull());
    expect(api.moveGroup).toHaveBeenCalledWith('Studio', 2);

    fireEvent.click(within(screen.getByTestId('client-group-Old label')).getByRole('button', { name: 'Drop the group' }));
    await waitFor(() => expect(screen.queryByTestId('client-groups-panel')).toBeNull());
    expect(api.dropGroup).toHaveBeenCalledWith('Old label');
  });

  it('shows nothing when no group is left', async () => {
    const api = fakeApi([]);
    renderPanel(api);
    await waitFor(() => expect(api.groups).toHaveBeenCalled());
    expect(screen.queryByTestId('client-groups-panel')).toBeNull();
  });
});
