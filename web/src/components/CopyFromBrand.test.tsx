import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../app/preferences';
import { BrandProfileTab } from '../features/settings/BrandSettings';
import { CopyFromBrand } from './CopyFromBrand';
import { ToastProvider } from './Toast';
import { resetBrandCache } from './brands';

/** R57 task 1: Copy from another brand, the list dialog and the Profile fill. */

const brand = (id: number, name: string, isDefault = 0, extra: Record<string, unknown> = {}) => ({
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
  logo_r2_key: null,
  is_default: isDefault,
  active: 1,
  ...extra,
});

let brands: ReturnType<typeof brand>[] = [];
const sent: { method: string; url: string; body: any }[] = [];

beforeEach(() => {
  sent.length = 0;
  resetBrandCache();
  brands = [brand(1, 'MTN', 1, { tagline_en: 'Growth', phone: '03-1234567' }), brand(2, 'Open Ledger IL', 0, { phone: '050-0000000' })];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      sent.push({ method, url, body });
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/businesses/brands' && method === 'GET') return json({ brands });
      if (url.startsWith('/api/businesses/brands/2/copy-from?')) {
        return json({
          items: [
            { id: 11, name: 'MTN bank', alreadyHere: false },
            { id: 12, name: 'MTN bit', alreadyHere: true },
            { id: 13, name: 'MTN cash', alreadyHere: false },
          ],
        });
      }
      if (url === '/api/businesses/brands/2/copy-from' && method === 'POST') return json({ copied: { kind: body.kind, ids: body.ids.map((i: number) => i + 100) } }, 201);
      if (url === '/api/businesses/brands/2' && method === 'PATCH') return json({ brands });
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function wrap(node: React.ReactNode) {
  return render(
    <PreferencesProvider persist={() => undefined}>
      <ToastProvider>{node}</ToastProvider>
    </PreferencesProvider>,
  );
}

describe('R57 Copy from another brand, lists', () => {
  it('lists the other brand items, an item already here starts unticked, and Copy sends the ticked ones', async () => {
    const copied = vi.fn();
    wrap(<CopyFromBrand brandId={2} kind="paymentMethods" onCopied={copied} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy from another brand' }));
    const select = screen.getByLabelText('Copy from');
    expect(within(select).queryByRole('option', { name: 'Open Ledger IL' })).toBeNull();
    fireEvent.change(select, { target: { value: '1' } });

    const bank = await screen.findByRole('checkbox', { name: 'MTN bank' });
    const bit = screen.getByRole('checkbox', { name: /MTN bit/ });
    expect(bank).toBeChecked();
    expect(bit).not.toBeChecked();
    expect(screen.getByText('Already here')).toBeInTheDocument();
    expect(sent.some((s) => s.url === '/api/businesses/brands/2/copy-from?source=1&kind=paymentMethods')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(bank).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(bit).toBeChecked();
    fireEvent.click(bit);
    fireEvent.click(screen.getByRole('checkbox', { name: 'MTN cash' }));

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(copied).toHaveBeenCalled());
    const post = sent.find((s) => s.method === 'POST')!;
    expect(post.body).toEqual({ sourceBrandId: 1, kind: 'paymentMethods', ids: [11] });
    expect(await screen.findByText('Copied 1.')).toBeInTheDocument();
  });

  it('a one-brand business sees no button', async () => {
    brands = [brand(1, 'MTN', 1)];
    wrap(<CopyFromBrand brandId={1} kind="services" onCopied={() => undefined} />);
    await waitFor(() => expect(sent.some((s) => s.url === '/api/businesses/brands')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Copy from another brand' })).toBeNull();
  });
});

describe('R57 Copy from another brand, Profile', () => {
  it('fills the form from the other brand, keeps the name, and saves nothing until Save, which brings the images', async () => {
    wrap(<BrandProfileTab brandId={2} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy from another brand' }));
    fireEvent.change(screen.getByLabelText('Copy from'), { target: { value: '1' } });

    await waitFor(() => expect(screen.getByDisplayValue('Growth')).toBeInTheDocument());
    expect(screen.getByDisplayValue('03-1234567')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Open Ledger IL')).toBeInTheDocument();
    expect(screen.getByTestId('copy-fill-images')).toHaveTextContent('MTN');
    expect(sent.some((s) => s.method === 'PATCH')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Save brand' }));
    await waitFor(() => expect(sent.some((s) => s.method === 'PATCH')).toBe(true));
    const patch = sent.find((s) => s.method === 'PATCH')!;
    expect(patch.body).toMatchObject({ nameEn: 'Open Ledger IL', taglineEn: 'Growth', phone: '03-1234567', imagesFrom: 1 });
  });
});
