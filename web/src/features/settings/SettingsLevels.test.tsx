import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetBrandCache } from '../../components/brands';
import { ToastProvider } from '../../components/Toast';
import { SettingsPage } from './SettingsPage';

/** R56 task 3: Settings by level. The business entity, then one brand at a time. */

const brand = (id: number, nameEn: string, isDefault = 0, extra: Record<string, unknown> = {}) => ({
  id,
  business_id: 1,
  name_en: nameEn,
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
  ...extra,
});

let brands: ReturnType<typeof brand>[] = [];

beforeEach(() => {
  resetBrandCache();
  localStorage.clear();
  window.history.replaceState(null, '', '/settings');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/me') return json({ user: { email: 'owner@example.com', name: null, role: 'owner', features: [], theme: null, locale: null, businessId: 1 } });
      if (url === '/api/businesses/brands') return json({ brands });
      if (/\/api\/businesses\/brands\/\d+\/identity/.test(url)) {
        return json({
          brandId: 2,
          isDefault: false,
          defaultName: 'MTN',
          own: { senderName: null, senderEmail: null, replyTo: null, bccEmails: null },
          fallback: { senderName: 'MTN', senderEmail: 'mtn@mtn.example', replyTo: null, bccEmails: null },
          senderDomains: ['mtn.example'],
        });
      }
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

const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent);

describe('R56 Settings by level', () => {
  it('one brand: no level switcher, and the tabs read as before', async () => {
    brands = [brand(1, 'MTN', 1)];
    renderPage();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/businesses/brands', expect.anything()));
    expect(screen.queryByTestId('settings-scope')).toBeNull();
    expect(tabNames()).toContain('Email');
    expect(tabNames()).toContain('Services');
    expect(tabNames()).not.toContain('Profile');
  });

  it('two brands: the entity shows its own tabs, a brand shows the brand tabs with the default greyed', async () => {
    brands = [brand(1, 'MTN', 1, { tagline_en: 'Growth' }), brand(2, 'Open Ledger IL')];
    renderPage();
    const scope = await screen.findByTestId('settings-scope');
    expect((scope as HTMLSelectElement).value).toBe('entity');
    expect(tabNames()).not.toContain('Profile');
    expect(tabNames()).not.toContain('Message texts');
    expect(tabNames()).not.toContain('Services');

    fireEvent.change(scope, { target: { value: '2' } });
    expect(tabNames()).toEqual(expect.arrayContaining(['Profile', 'Email', 'Message texts', 'Payment methods', 'Services', 'Contract templates']));
    expect(screen.getByTestId('settings-brand-panel')).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get('brand')).toBe('2');
    expect(await screen.findByTestId('brand-taglineEn-fallback')).toHaveTextContent("Using MTN's value. Set your own.");
  });

  it('searching "Open Ledger email" finds that brand\'s Email and opens it', async () => {
    brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')];
    renderPage();
    await screen.findByTestId('settings-scope');
    const search = screen.getByRole('combobox', { name: 'Search settings' });
    fireEvent.change(search, { target: { value: 'Open Ledger email' } });
    const hit = await screen.findByRole('button', { name: /Open Ledger IL, Email/ });
    fireEvent.click(hit);
    expect((screen.getByTestId('settings-scope') as HTMLSelectElement).value).toBe('2');
    expect(screen.getByRole('tab', { name: 'Email' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('brand-senderEmail-fallback')).toBeInTheDocument();
  });
});
