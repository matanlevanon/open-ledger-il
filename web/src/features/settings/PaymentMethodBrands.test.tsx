import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { resetBrandCache } from '../../components/brands';
import { ToastProvider } from '../../components/Toast';
import { PaymentMethodsTab } from './PaymentMethodsTab';

/** R56 task 2: payment methods by brand in Settings, and the create choice. */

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
const method = (id: number, name: string, brandId: number) => ({
  id,
  display_name: name,
  type: 'cash',
  currency: null,
  details: {},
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
      const list = [method(1, 'MTN bank', 1), method(2, 'Open Ledger bank', 2)];
      if (url === '/api/me') return json({ user: { email: 'owner@example.com', name: null, role: 'owner', features: [], theme: null, locale: null, businessId: 1 } });
      if (url === '/api/businesses/brands') return json({ brands });
      if (url.startsWith('/api/payment-methods') && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)));
        return json({ paymentMethods: list }, 201);
      }
      if (url.startsWith('/api/payment-methods')) return json({ paymentMethods: list });
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function renderTab(brandId?: number) {
  return render(
    <MemoryRouter>
      <PreferencesProvider>
        <ToastProvider>
          <PaymentMethodsTab {...(brandId !== undefined ? { brandId } : {})} />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>,
  );
}

describe('R56 payment methods by brand', () => {
  it('a two-brand business filters by brand and asks where a new method goes', async () => {
    brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')];
    renderTab();
    await screen.findByTestId('payment-methods-brand-filter');
    // R81: no brand picked, so every brand shows under its own name.
    const group = (name: string) => within(screen.getByRole('region', { name }));
    expect(group('MTN').getByText('MTN bank')).toBeTruthy();
    expect(group('MTN').queryByText('Open Ledger bank')).toBeNull();
    expect(group('Open Ledger IL').getByText('Open Ledger bank')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'MTN' }));
    await waitFor(() => expect(screen.queryByText('Open Ledger bank')).toBeNull());
    fireEvent.click(screen.getByRole('tab', { name: 'Open Ledger IL' }));
    await screen.findByText('Open Ledger bank');
    expect(screen.queryByText('MTN bank')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByTestId('payment-method-create-choice');
    expect(posts).toHaveLength(0);
    expect((screen.getByLabelText('Brand') as HTMLSelectElement).value).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ displayName: 'Cash', brandIds: [2] });
  });

  it('opened on a brand, the list shows that brand with no filter', async () => {
    brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')];
    renderTab(2);
    await screen.findByText('Open Ledger bank');
    expect(screen.queryByText('MTN bank')).toBeNull();
    expect(screen.queryByTestId('payment-methods-brand-filter')).toBeNull();
  });

  it('a one-brand business sees no filter and no choice', async () => {
    brands = [brand(1, 'MTN', 1)];
    renderTab();
    await screen.findByText('Open Ledger bank');
    expect(screen.queryByTestId('payment-methods-brand-filter')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.queryByTestId('payment-method-create-choice')).toBeNull();
    expect(posts[0]).not.toHaveProperty('brandIds');
  });
});
