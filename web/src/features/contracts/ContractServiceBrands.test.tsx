import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { resetBrandCache } from '../../components/brands';
import { ToastProvider } from '../../components/Toast';
import type { FieldDef, Service } from './api';
import { ContractEditor } from './ContractEditor';

/** R54 task 2: the scope picker follows the work order's brand. A brand change clears old ticks. */

const f = (over: Partial<FieldDef> & Pick<FieldDef, 'key' | 'kind'>): FieldDef => ({ labelEn: over.key, labelHe: '', required: false, options: [], multiple: false, allowOther: false, ...over });
const FIELDS: FieldDef[] = [
  f({ key: 'client_name', kind: 'client', source: 'name', labelEn: 'Client name' }),
  f({ key: 'scope', kind: 'choice', binding: 'services', multiple: true, labelEn: 'Services' }),
  f({ key: 'notes', kind: 'owner_input', inputType: 'text', labelEn: 'Notes' }),
];
const svc = (id: number, name: string, brandId: number): Service => ({
  id,
  nameEn: name,
  nameHe: '',
  model: 'fixed_fee',
  modelLabelEn: 'Fixed fee',
  modelLabelHe: '',
  descriptionEn: '',
  descriptionHe: '',
  sortOrder: id,
  active: true,
  brandId,
  items: [{ id: id * 10, labelEn: `${name} item`, labelHe: '', active: true }],
});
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

let brands = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')];
const posts: any[] = [];

beforeEach(() => {
  posts.length = 0;
  resetBrandCache();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      const method = init?.method ?? 'GET';
      if (url === '/api/me') return json({ user: { email: 'owner@example.com', name: 'Owner', role: 'owner', features: [], theme: null, locale: null } });
      if (url === '/api/businesses/brands') return json({ brands });
      if (url === '/api/contracts/templates')
        return json({ templates: [{ id: 5, name: 'Work order', kind: 'work_order', version: 1, active: true, bodyEn: 'x', bodyHe: '', fields: FIELDS, fieldCount: 3, usedCount: 0, updatedAt: '' }] });
      if (url === '/api/contracts/services') return json({ services: [svc(11, 'MTN audit', 1), svc(12, 'Ledger install', 2)] });
      if (url.startsWith('/api/contracts/new'))
        return json({ templateId: 5, templateVersion: 1, kind: 'work_order', title: 'Work order, Acme', fields: FIELDS, values: { client_name: 'Acme' }, signer: { name: '', email: '', phone: '' }, linkDays: [14], ownerSignature: false, emailReady: false, brandId: null });
      if (method === 'POST' && url === '/api/contracts/preview') {
        posts.push(JSON.parse(String(init?.body)));
        return new Response('<p>preview</p>', { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function renderEditor() {
  return render(
    <MemoryRouter initialEntries={['/contracts/new?clientId=7']}>
      <PreferencesProvider persist={() => undefined}>
        <ToastProvider>
          <Routes>
            <Route path="/contracts/new" element={<ContractEditor />} />
          </Routes>
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>,
  );
}

describe('R54 the scope picker by brand', () => {
  it("lists the work order brand's services, and a brand change clears the old ticks and keeps the rest", async () => {
    renderEditor();
    fireEvent.click(await screen.findByRole('checkbox', { name: /MTN audit/ }));
    expect(screen.queryByRole('checkbox', { name: /Ledger install/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('MTN audit: Other'), { target: { value: 'Remote kickoff' } });
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Keep me' } });

    fireEvent.change(screen.getByLabelText('Brand'), { target: { value: '2' } });
    expect(await screen.findByRole('checkbox', { name: /Ledger install/ })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /MTN audit/ })).toBeNull();
    const note = screen.getByTestId('brand-scope-note');
    expect(note).toHaveTextContent('1 ticked services of the old brand are cleared');
    expect(note).toHaveTextContent('Remote kickoff');
    expect(screen.getByLabelText('Notes')).toHaveValue('Keep me');

    await waitFor(() => expect(posts.some((p) => p.brandId === 2)).toBe(true), { timeout: 3000 });
    const last = posts.filter((p) => p.brandId === 2).pop();
    expect(last.values.scope).toEqual({ services: [] });
    expect(last.values.notes).toBe('Keep me');
  });

  it('a one-brand business sees every service and no brand picker', async () => {
    brands = [brand(1, 'MTN', 1)];
    renderEditor();
    expect(await screen.findByRole('checkbox', { name: /MTN audit/ })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Ledger install/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('Brand')).toBeNull();
  });
});
