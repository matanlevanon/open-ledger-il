import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../app/preferences';
import { PageErrorBoundary } from './ErrorBoundary';

/** R69: a page that fails to render shows a message, never a blank screen. */

function Broken(): never {
  throw new Error('boom');
}

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  localStorage.clear();
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const show = (children = <Route path="/bad" element={<Broken />} />, entries = ['/', '/bad']) =>
  render(
    <PreferencesProvider persist={() => undefined}>
      <MemoryRouter initialEntries={entries}>
        <nav>
          <Link to="/good">Sidebar link</Link>
        </nav>
        <PageErrorBoundary>
          <Routes>
            <Route path="/" element={<p>home</p>} />
            <Route path="/good" element={<p>good page</p>} />
            {children}
          </Routes>
        </PageErrorBoundary>
      </MemoryRouter>
    </PreferencesProvider>,
  );

describe('R69 page error boundary', () => {
  it('shows the message with Reload and Back, logs the error and keeps the sidebar', () => {
    show();
    expect(screen.getByRole('alert').textContent).toContain('This page hit an error');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(logged.mock.calls.some((c: unknown[]) => c[0] === 'This page failed to render' && (c[1] as Error).message === 'boom')).toBe(true);
    fireEvent.click(screen.getByText('Sidebar link'));
    expect(screen.getByText('good page')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Back leaves the broken page', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('home')).toBeTruthy();
  });

  it('speaks Hebrew', () => {
    document.documentElement.lang = 'he';
    localStorage.setItem('mtn-ledger:locale', 'he');
    show();
    expect(screen.getByRole('button', { name: 'טעינה מחדש' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'חזרה' })).toBeTruthy();
  });
});
