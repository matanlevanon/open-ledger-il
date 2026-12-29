import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../app/preferences';
import { FloatingMenu } from './FloatingMenu';
import { Sidebar } from './Sidebar';

const show = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <PreferencesProvider persist={() => undefined}>
        <FloatingMenu>{(open, pin) => <Sidebar role="owner" features={[]} slim={!open} pin={open ? pin : null} />}</FloatingMenu>
      </PreferencesProvider>
    </MemoryRouter>,
  );
const panel = () => screen.getByTestId('floating-menu');
const pin = () => screen.getByRole('button', { name: 'Keep the menu open' });

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  document.documentElement.lang = 'en';
});

describe('FloatingMenu', () => {
  it('is pinned open by default, the button lets it close, and the browser remembers', () => {
    const first = show();
    expect(pin()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseEnter(panel());
    fireEvent.click(pin());
    // Still under the mouse, so it stays until the mouse leaves.
    expect(panel().dataset.open).toBe('true');
    fireEvent.mouseLeave(panel());
    expect(panel().dataset.open).toBe('false');
    first.unmount();
    show();
    expect(panel().dataset.open).toBe('false');
    fireEvent.mouseEnter(panel());
    fireEvent.click(pin());
    fireEvent.mouseLeave(panel());
    expect(panel().dataset.open).toBe('true');
  });

  it('slim, every page is still a named link and Create new still has its name', () => {
    const open = show();
    const names = () => within(panel()).getAllByRole('link').map((l) => l.textContent);
    const all = names();
    open.unmount();
    localStorage.setItem('open-ledger-il-menu-pinned', '0');
    show();
    expect(names()).toEqual(all);
    expect(all).toContain('Invoices and receipts');
    expect(screen.getByRole('button', { name: 'Create new' })).toBeInTheDocument();
  });

  it('the list of new documents closes with the menu', () => {
    localStorage.setItem('open-ledger-il-menu-pinned', '0');
    show();
    fireEvent.mouseEnter(panel());
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.mouseLeave(panel());
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.mouseEnter(panel());
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
