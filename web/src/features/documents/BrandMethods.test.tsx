import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../../api/client';
import { App } from '../../App';
import { resetBrandCache } from '../../components/brands';
import { ToastProvider } from '../../components/Toast';

/** R81 task 3: a document or client lists the payment methods of its own brand only. */

const owner: Me = { email: 'owner@example.com', name: 'Owner', role: 'owner', features: [], theme: null, locale: null };
const brand = (id: number, name: string, isDefault = 0) => ({ id, business_id: 1, name_en: name, name_he: '', is_default: isDefault, active: 1 });
const method = (id: number, name: string, brandId: number) => ({ id, display_name: name, type: 'bank_transfer', currency: null, details: {}, active: 1, sort_order: id, brand_id: brandId });
// The bank account of brand 1 was copied to brand 2 under the same name.
const METHODS = [method(1, 'Main bank', 1), method(2, 'Bit', 1), method(6, 'Main bank', 2)];
const doc = (brandId: number | null, over: Record<string, unknown> = {}) => ({
  id: 7, type: 'PR', type_name_en: 'Payment request', kind: 'demand', number: 12, display_number: 'PR-0012', status: 'final', state: 'open', date: '2026-10-06', due_date: null,
  client_id: 3, client_name_en: 'Acme Ltd', currency: 'ILS', total_minor: 1000, total_ils_minor: 1000, fx_rate: null, fx_rate_date: null, fx_source: null, remaining_minor: 1000, paid_minor: 0,
  overdue: false, notes: null, lang_variant: 'en', cancel_reason: null, hash: 'ab', brand_id: brandId, ...over,
});
const view = (document: unknown) => ({ document, lines: [], payments: [], meta: null, source: null, links: { outgoing: [], incoming: [] }, events: [] });

let routes: Record<string, () => unknown>;
beforeEach(() => {
  resetBrandCache();
  routes = {
    '/api/businesses/brands': () => ({ brands: [brand(1, 'Alpha', 1), brand(2, 'Beta')] }),
    '/api/payment-methods': () => ({ paymentMethods: METHODS }),
    '/api/clients': () => ({ clients: [] }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const handler = routes[new URL(input, 'http://localhost').pathname];
      return handler ? new Response(JSON.stringify(handler()), { status: 200 }) : new Response(JSON.stringify({ error: { code: 'not_found', message: 'No route' } }), { status: 404 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetBrandCache();
});

const renderAt = (path: string) =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <App loadMe={() => Promise.resolve(owner)} />
      </MemoryRouter>
    </ToastProvider>,
  );
const choices = (select: HTMLElement) => Array.from((select as HTMLSelectElement).options).filter((o) => !o.disabled).map((o) => o.value);

describe('R81 payment methods of one brand', () => {
  it('document of brand 1 lists brand 1 methods only', async () => {
    routes['/api/documents/7'] = () => view(doc(1));
    renderAt('/income/documents/7');
    await waitFor(() => expect(choices(screen.getByLabelText('Payment method'))).toEqual(['1', '2']));
  });

  it('a copied method shows once per brand', async () => {
    routes['/api/documents/7'] = () => view(doc(null));
    renderAt('/income/documents/7');
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'Main bank' })).toHaveLength(1));
    document.body.innerHTML = '';
    routes['/api/documents/7'] = () => view(doc(2));
    renderAt('/income/documents/7');
    await waitFor(() => expect(choices(screen.getByLabelText('Payment method'))).toEqual(['6']));
  });

  it('the client form lists the methods of the brand picked there', async () => {
    renderAt('/clients/new');
    const list = await screen.findByTestId('default-payment-methods');
    await waitFor(() => expect(within(list).getAllByRole('checkbox')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Home brand'), { target: { value: '2' } });
    await waitFor(() => expect(within(screen.getByTestId('default-payment-methods')).getAllByRole('checkbox')).toHaveLength(1));
  });

  it('a new receipt lists its brand, and a brand change moves the payment to that brand', async () => {
    renderAt('/income/documents/new?type=400');
    const select = () => screen.getByLabelText('Method 1');
    await waitFor(() => expect(choices(select())).toEqual(['1', '2']));
    fireEvent.change(screen.getByLabelText('Brand'), { target: { value: '2' } });
    await waitFor(() => expect(choices(select())).toEqual(['6']));
    expect(select()).toHaveValue('6');
  });
});
