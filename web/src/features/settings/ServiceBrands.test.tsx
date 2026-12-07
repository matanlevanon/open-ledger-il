import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { ofBrand, resetBrandCache } from '../../components/brands';
import { ToastProvider } from '../../components/Toast';
import { ServicesTab } from './ServicesTab';

/** R54 task 1: services by brand in Settings, and the line dropdown's brand filter. */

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
const service = (id: number, name: string, brandId: number) => ({
  id,
  name_en: name,
  name_he: null,
  description_en: null,
  description_he: null,
  unit_price_minor: 1000,
  currency: 'ILS',
  default_quantity_milli: 1000,
  unit: 'item',
  vat_treatment: 'standard',
  active: 1,
  sort_order: id,
  brand_id: brandId,
});

let brands: ReturnType<typeof brand>[] = [];
const posts: unknown[] = [];

beforeEach(() => {
  posts.length = 0;
  resetBrandCache();
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      const list = [service(1, 'MTN audit', 1), service(2, 'Ledger setup', 2)];
      if (url === '/api/me') return json({ user: { email: 'owner@example.com', name: null, role: 'owner', features: [], theme: null, locale: null, businessId: 1 } });
      if (url === '/api/businesses/brands') return json({ brands });
      if (url.startsWith('/api/services') && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)));
        return json({ services: list }, 201);
      }
      if (url.startsWith('/api/services')) return json({ services: list });
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function renderTab() {
  return render(
    <MemoryRouter>
      <PreferencesProvider>
        <ToastProvider>
          <ServicesTab />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>,
  );
}

describe('R54 services by brand', () => {
  it('a two-brand business filters by brand and asks where a new service goes', async () => {
    brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')];
    renderTab();
    await screen.findByTestId('services-brand-filter');
    await waitFor(() => expect(screen.queryByText('Ledger setup')).toBeNull());
    expect(screen.getByText('MTN audit')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Open Ledger IL' }));
    await screen.findByText('Ledger setup');
    expect(screen.queryByText('MTN audit')).toBeNull();
    expect(localStorage.getItem('mtn-ledger-services-brand:owner@example.com:1')).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    fireEvent.change(screen.getByLabelText('Name (English)'), { target: { value: 'Install' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByTestId('service-create-choice');
    expect(posts).toHaveLength(0);
    // The picker starts on the brand the list is filtered to.
    expect((screen.getByLabelText('Brand') as HTMLSelectElement).value).toBe('2');
    fireEvent.click(screen.getByLabelText('Create in all brands'));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ nameEn: 'Install', allBrands: true });
  });

  it('a one-brand business sees no filter, no choice and no picker', async () => {
    brands = [brand(1, 'MTN', 1)];
    renderTab();
    await screen.findByText('Ledger setup');
    expect(screen.queryByTestId('services-brand-filter')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    fireEvent.change(screen.getByLabelText('Name (English)'), { target: { value: 'Install' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.queryByTestId('service-create-choice')).toBeNull();
    expect(posts[0]).not.toHaveProperty('allBrands');
    expect(posts[0]).not.toHaveProperty('brandIds');
  });

  it("the line dropdown of a brand B document lists only B's services", () => {
    const all = [service(1, 'MTN audit', 1), service(2, 'Ledger setup', 2), { ...service(3, 'Old', 1), brand_id: null }];
    expect(ofBrand(all, 2, 1).map((s) => s.name_en)).toEqual(['Ledger setup']);
    expect(ofBrand(all, 1, 1).map((s) => s.name_en)).toEqual(['MTN audit', 'Old']);
    expect(ofBrand(all, null, 1)).toHaveLength(3);
  });
});
