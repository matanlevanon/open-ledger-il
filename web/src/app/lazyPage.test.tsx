import { render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageLoading, lazyPage, loadAllPages } from './lazyPage';
import { PreferencesProvider } from './preferences';

const show = (Page: React.ComponentType) =>
  render(
    <PreferencesProvider>
      <Suspense fallback={<PageLoading />}>
        <Page />
      </Suspense>
    </PreferencesProvider>,
  );

describe('lazyPage', () => {
  afterEach(() => sessionStorage.clear());

  it('loads the file, then shows the page', async () => {
    show(lazyPage(async () => () => <p>Clients</p>));
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(await screen.findByText('Clients')).toBeInTheDocument();
  });

  it('shows a page whose file is already here at once', async () => {
    const Page = lazyPage(async () => () => <p>Expenses</p>);
    await loadAllPages();
    show(Page);
    expect(screen.getByText('Expenses')).toBeInTheDocument();
  });

  it('reloads once when a new version replaced the file, then says so', async () => {
    const reload = vi.fn();
    const gone = () => Promise.reject(new Error('gone'));
    const first = show(lazyPage(gone, reload));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    first.unmount();
    show(lazyPage(gone, reload));
    expect(await screen.findByRole('alert')).toHaveTextContent('This page did not load.');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
