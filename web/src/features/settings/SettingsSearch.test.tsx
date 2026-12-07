import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { proSettingsTabs, startPro } from '../../pro';
import { SettingsPage, settingsIndex } from './SettingsPage';

/** R54 task 3: the search box above the Settings tabs. */

let role = 'owner';

beforeEach(() => {
  role = 'owner';
  window.history.replaceState(null, '', '/settings');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/me') return json({ user: { email: 'owner@example.com', name: null, role, features: [], theme: null, locale: null } });
      return json({ error: { code: 'not_found', message: url } }, 404);
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function renderPage() {
  return render(
    <ToastProvider>
      <SettingsPage />
    </ToastProvider>,
  );
}

const search = () => screen.getByRole('combobox', { name: 'Search settings' });
const options = () => within(screen.getByRole('listbox', { name: 'Matching settings' })).getAllByRole('option').map((o) => o.textContent ?? '');

describe('R54 the Settings search box', () => {
  it('"services" lists both service lists with where they live, and a click opens the section', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'MCP and API' })).toBeInTheDocument());
    fireEvent.change(search(), { target: { value: 'services' } });
    const found = options();
    expect(found.some((o) => o.startsWith('Services'))).toBe(true);
    expect(found).toContain('Work order servicesContract templates, then Work order services');

    fireEvent.click(screen.getByRole('button', { name: /Contract templates, then Work order services/ }));
    expect(screen.getByRole('tab', { name: 'Contract templates' })).toHaveAttribute('aria-selected', 'true');
    const params = new URLSearchParams(window.location.search);
    expect(params.get('tab')).toBe('contracts');
    expect(params.get('section')).toBe('services');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('Enter opens the first match, "שירותים" finds the same lists', async () => {
    renderPage();
    fireEvent.change(search(), { target: { value: 'שירותים' } });
    expect(options().some((o) => o.includes('Contract templates, then Work order services'))).toBe(true);
    fireEvent.change(search(), { target: { value: 'VAT' } });
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(screen.getByRole('tab', { name: 'Tax' })).toHaveAttribute('aria-selected', 'true');
  });

  it('no match says so and lists the tabs', async () => {
    renderPage();
    fireEvent.change(search(), { target: { value: 'zzzz' } });
    const empty = screen.getByTestId('settings-search-empty');
    expect(empty).toHaveTextContent('Nothing found.');
    fireEvent.click(within(empty).getByRole('button', { name: 'Brands' }));
    expect(screen.getByRole('tab', { name: 'Brands' })).toHaveAttribute('aria-selected', 'true');
  });

  it('a tab this person cannot open never shows', async () => {
    role = 'assistant';
    renderPage();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/me', expect.anything()));
    fireEvent.change(search(), { target: { value: 'mcp' } });
    expect(screen.getByTestId('settings-search-empty')).toBeInTheDocument();
  });

  it('a link with tab and section opens that tab', async () => {
    window.history.replaceState(null, '', '/settings?tab=contracts&section=services');
    renderPage();
    expect(screen.getByRole('tab', { name: 'Contract templates' })).toHaveAttribute('aria-selected', 'true');
  });

  it('the public build lists no paid setting, a paid tab registers its entry through the same hook', () => {
    // Before startPro() the hook holds no paid tab, as in the public build.
    const paid = ['design', 'firmTeam'];
    if (proSettingsTabs().length === 0) expect(settingsIndex().some((e) => paid.includes(e.tab))).toBe(false);
    startPro();
    for (const p of proSettingsTabs()) expect(settingsIndex().some((e) => e.tab === p.key && e.heading === p.label)).toBe(true);
  });
});
