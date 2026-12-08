import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { PreferencesProvider } from '../app/preferences';
import { DeleteButton } from './DeleteButton';
import { ToastProvider } from './Toast';

/** R57 task 3: the confirm names the item, and a 409 in_use offers Switch off. */

const mount = (props: Parameters<typeof DeleteButton>[0]) =>
  render(
    <PreferencesProvider>
      <ToastProvider>
        <DeleteButton {...props} />
      </ToastProvider>
    </PreferencesProvider>,
  );

afterEach(() => vi.restoreAllMocks());

describe('DeleteButton', () => {
  it('names the item in the confirm and deletes on yes', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onDelete = vi.fn().mockResolvedValue({});
    const onDone = vi.fn();
    mount({ name: 'Logo design', onDelete, onDone });
    fireEvent.click(screen.getByRole('button'));
    expect(confirm.mock.calls[0]![0]).toContain('Logo design');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('does nothing on no', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const onDelete = vi.fn();
    mount({ name: 'Logo design', onDelete });
    fireEvent.click(screen.getByRole('button'));
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('shows the reason and Switch off when the item is in use', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onDelete = vi.fn().mockRejectedValue(new ApiError(409, 'in_use', 'Used on 3 work orders. Switch off instead.'));
    const onSwitchOff = vi.fn().mockResolvedValue({});
    const onDone = vi.fn();
    mount({ name: 'Logo design', onDelete, onDone, onSwitchOff });
    fireEvent.click(screen.getByRole('button'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Used on 3 work orders');
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button')[1]!);
    await waitFor(() => expect(onSwitchOff).toHaveBeenCalled());
  });
});
