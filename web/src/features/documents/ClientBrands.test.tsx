import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { resetBrandCache } from '../../components/brands';
import { ToastProvider } from '../../components/Toast';
import { ClientList } from './Clients';

/** R53 task 2: the Clients page splits by brand. A one-brand business sees no change. */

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
const client = (id: number, name: string, brandId: number | null) => ({
  id,
  name_en: name,
  name_he: null,
  country: 'IL',
  currency: 'ILS',
  client_copy_lang: 'en',
  active: 1,
  brand_id: brandId,
  balances: {},
  overdue: {},
});

let brands: ReturnType<typeof brand>[] = [];
const urls: string[] = [];

beforeEach(() => {
  urls.length = 0;
  resetBrandCache();
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url);
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url === '/api/me') return json({ user: { email: 'owner@example.com', name: null, role: 'owner', features: [], theme: null, locale: null, businessId: 1 } });
      if (url === '/api/businesses/brands') return json({ brands });
      if (url === '/api/clients/groups') return json({ groups: [] });
      if (url.startsWith('/api/clients')) {
        const all = [client(1, 'MTN client', null), client(2, 'OL client', 2)];
        const wanted = new URL(url, 'https://x.test').searchParams.get('brand');
        return json({ clients: wanted === '2' ? all.filter((c) => c.brand_id === 2) : all });
      }
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function wrap() {
  return render(
    <MemoryRouter>
      <PreferencesProvider persist={() => undefined}>
        <ToastProvider>
          <ClientList />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>,
  );
}

describe('R53 clients by brand', () => {
  it('a one-brand business sees no brand filter and no chips', async () => {
    brands = [brand(1, 'MTN', 1)];
    wrap();
    await screen.findByText('OL client');
    await waitFor(() => expect(urls).toContain('/api/businesses/brands'));
    expect(screen.queryByTestId('client-brand-filter')).toBeNull();
    expect(screen.queryByText('MTN')).toBeNull();
  });

  it('two brands: a filter at the top, a chip per client, and the choice is remembered', async () => {
    brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')];
    const view = wrap();
    const filter = await screen.findByTestId('client-brand-filter');
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(screen.getAllByText('Open Ledger IL').length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole('tab', { name: 'Open Ledger IL' }));
    await waitFor(() => expect(urls.some((u) => u.includes('brand=2'))).toBe(true));
    await waitFor(() => expect(screen.queryByText('MTN client')).toBeNull());
    expect(filter).toBeInTheDocument();
    view.unmount();

    // Opened again, the list starts on the brand picked last.
    resetBrandCache();
    urls.length = 0;
    wrap();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Open Ledger IL' })).toHaveAttribute('aria-selected', 'true'));
    await waitFor(() => expect(urls.some((u) => u.includes('brand=2'))).toBe(true));
  });
});
