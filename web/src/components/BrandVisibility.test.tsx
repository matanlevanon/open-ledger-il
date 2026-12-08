import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../app/preferences';
import { ClientList } from '../features/documents/Clients';
import { Sidebar } from '../layout/Sidebar';
import { resetBrandCache } from './brands';
import { ToastProvider } from './Toast';

/** R55 task 2: one brand filter for clients, shared by the sidebar and the Clients page. */

const KEY = 'mtn-ledger-client-brands-hidden:owner@example.com:1';

const brand = (id: number, name: string, isDefault = 0, active = 1) => ({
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
  active,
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
const ALL = [client(1, 'Mtn Co', null), client(2, 'Ledger Co', 2), client(3, 'Studio Co', 3)];

let brands: ReturnType<typeof brand>[] = [];
const urls: string[] = [];

beforeEach(() => {
  urls.length = 0;
  resetBrandCache();
  localStorage.clear();
  brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL'), brand(3, 'Side Studio')];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url);
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url === '/api/me') return json({ user: { email: 'owner@example.com', name: null, role: 'owner', features: [], theme: null, locale: null, businessId: 1 } });
      if (url === '/api/businesses/brands') return json({ brands });
      if (url === '/api/documents/types') return json({ types: [] });
      if (url.startsWith('/api/clients')) {
        const wanted = new URL(url, 'https://x.test').searchParams.get('brands');
        const ids = wanted ? wanted.split(',').map(Number) : null;
        return json({ clients: ids ? ALL.filter((c) => ids.includes(c.brand_id ?? 1)) : ALL });
      }
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function renderBoth() {
  return render(
    <MemoryRouter initialEntries={['/clients']}>
      <PreferencesProvider persist={() => undefined}>
        <ToastProvider>
          <Sidebar role="owner" features={['clients']} email="owner@example.com" />
          <ClientList />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>,
  );
}

const sidebar = () => screen.getByTestId('sidebar-brand-visibility');
const page = () => screen.getByTestId('client-brand-visibility');
const nav = () => screen.getByRole('navigation');
const main = () => screen.getByRole('region', { name: 'Clients' });

async function open(where: HTMLElement) {
  fireEvent.click(within(where).getAllByRole('button')[0]!);
  return within(where).findByRole('group');
}

async function ready() {
  renderBoth();
  await screen.findByTestId('sidebar-brand-visibility');
  await screen.findByTestId('client-brand-visibility');
  await waitFor(() => expect(within(nav()).getByRole('link', { name: 'Ledger Co' })).toBeInTheDocument());
  await waitFor(() => expect(within(main()).getByText('Ledger Co')).toBeInTheDocument());
}

describe('R55 brand filter', () => {
  it('untick in the sidebar hides the brand in both places, with a dot and the names on the button', async () => {
    await ready();
    expect(within(sidebar()).getByRole('button', { name: 'Brands shown: All brands' })).toBeInTheDocument();
    const pop = await open(sidebar());
    fireEvent.click(within(pop).getByRole('checkbox', { name: 'Open Ledger IL' }));
    await waitFor(() => expect(within(nav()).queryByRole('link', { name: 'Ledger Co' })).toBeNull());
    expect(within(nav()).getByText('Active (2)')).toBeInTheDocument();
    await waitFor(() => expect(within(main()).queryByText('Ledger Co')).toBeNull());
    expect(urls.some((u) => u.includes('brands=1%2C3') || u.includes('brands=1,3'))).toBe(true);
    expect(screen.getByTestId('sidebar-brand-visibility-dot')).toBeInTheDocument();
    expect(screen.getByTestId('client-brand-visibility-dot')).toBeInTheDocument();
    expect(within(page()).getByRole('button', { name: 'Brands shown: MTN, Side Studio' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([2]);
  });

  it('Only on the page shows one brand in both places, and Show all clears it in one click', async () => {
    await ready();
    const pop = await open(page());
    fireEvent.click(within(pop).getByRole('button', { name: 'Show only Side Studio' }));
    await waitFor(() => expect(within(nav()).queryByRole('link', { name: 'Mtn Co' })).toBeNull());
    expect(within(nav()).getByRole('link', { name: 'Studio Co' })).toBeInTheDocument();
    await waitFor(() => expect(within(main()).queryByText('Mtn Co')).toBeNull());

    fireEvent.click(within(pop).getByRole('button', { name: 'Show all' }));
    await waitFor(() => expect(within(nav()).getByRole('link', { name: 'Mtn Co' })).toBeInTheDocument());
    await waitFor(() => expect(within(main()).getByText('Ledger Co')).toBeInTheDocument());
    expect(screen.queryByTestId('sidebar-brand-visibility-dot')).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('the last ticked brand stays ticked, and three names that do not fit read "2 of 3 brands"', async () => {
    brands = [brand(1, 'MTN Consulting Group', 1), brand(2, 'Open Ledger IL'), brand(3, 'Side Studio')];
    await ready();
    const pop = await open(sidebar());
    fireEvent.click(within(pop).getByRole('checkbox', { name: 'Side Studio' }));
    expect(within(sidebar()).getByRole('button', { name: 'Brands shown: 2 of 3 brands' })).toBeInTheDocument();
    fireEvent.click(within(pop).getByRole('button', { name: 'Show only MTN Consulting Group' }));
    const last = within(pop).getByRole('checkbox', { name: 'MTN Consulting Group' });
    fireEvent.click(last);
    expect(last).toBeChecked();
    expect(JSON.parse(localStorage.getItem(KEY)!).sort()).toEqual([2, 3]);
  });

  it('a new brand shows by default, and a deleted or turned-off brand leaves the state', async () => {
    localStorage.setItem(KEY, JSON.stringify([2, 99]));
    brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL'), brand(3, 'Side Studio'), brand(4, 'New Brand')];
    renderBoth();
    await screen.findByTestId('sidebar-brand-visibility');
    await waitFor(() => expect(within(nav()).getByRole('link', { name: 'Studio Co' })).toBeInTheDocument());
    expect(within(nav()).queryByRole('link', { name: 'Ledger Co' })).toBeNull();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([2]));
  });

  it('a hidden brand turned off drops out, and with every other brand gone the filter clears', async () => {
    localStorage.setItem(KEY, JSON.stringify([2]));
    brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL', 0, 0), brand(3, 'Side Studio')];
    await ready();
    await waitFor(() => expect(localStorage.getItem(KEY)).toBeNull());
    expect(screen.queryByTestId('sidebar-brand-visibility-dot')).toBeNull();
  });

  it('keyboard: arrows move, Space ticks, Escape closes and returns focus', async () => {
    await ready();
    const button = within(sidebar()).getByRole('button', { name: 'Brands shown: All brands' });
    const pop = await open(sidebar());
    const first = within(pop).getByRole('checkbox', { name: 'MTN' });
    await waitFor(() => expect(first).toHaveFocus());
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(within(pop).getByRole('button', { name: 'Show only MTN' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    const ol = within(pop).getByRole('checkbox', { name: 'Open Ledger IL' });
    expect(ol).toHaveFocus();
    fireEvent.keyDown(ol, { key: ' ' });
    await waitFor(() => expect(ol).not.toBeChecked());
    fireEvent.keyDown(ol, { key: 'ArrowUp' });
    expect(within(pop).getByRole('button', { name: 'Show only MTN' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(within(sidebar()).queryByRole('group')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('a one-brand business sees no button in either place', async () => {
    brands = [brand(1, 'MTN', 1)];
    renderBoth();
    await waitFor(() => expect(urls).toContain('/api/businesses/brands'));
    await waitFor(() => expect(within(main()).getByText('Ledger Co')).toBeInTheDocument());
    expect(screen.queryByTestId('sidebar-brand-visibility')).toBeNull();
    expect(screen.queryByTestId('client-brand-visibility')).toBeNull();
  });
});
