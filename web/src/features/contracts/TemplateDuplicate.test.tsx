import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { ToastProvider } from '../../components/Toast';
import { resetBrandCache } from '../../components/brands';
import { ContractTemplatesTab } from './ContractTemplatesTab';

/** R57 task 2: Duplicate beside Edit makes "<name> (copy)" and opens it in the editor. */

const tpl = (id: number, name: string) => ({
  id,
  name,
  kind: 'contract',
  version: 1,
  active: true,
  bodyEn: 'Between us.',
  bodyHe: 'בינינו.',
  fields: [],
  fieldCount: 0,
  usedCount: 2,
  updatedAt: '2026-12-08T00:00:00Z',
  brandId: null,
});

let templates = [tpl(5, 'Retainer')];
const posts: string[] = [];

beforeEach(() => {
  posts.length = 0;
  templates = [tpl(5, 'Retainer')];
  resetBrandCache();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/contracts/templates/5/duplicate' && method === 'POST') {
        posts.push(url);
        const copy = { ...tpl(9, 'Retainer (copy)'), usedCount: 0 };
        templates = [...templates, copy];
        return json({ template: copy }, 201);
      }
      if (url === '/api/contracts/templates') return json({ templates });
      if (url.startsWith('/api/contracts/services')) return json({ services: [] });
      if (url === '/api/businesses/brands') return json({ brands: [] });
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe('R57 Duplicate a template', () => {
  it('Duplicate sits beside Edit, makes the copy and opens it in the editor', async () => {
    render(
      <MemoryRouter>
        <PreferencesProvider persist={() => undefined}>
          <ToastProvider>
            <ContractTemplatesTab />
          </ToastProvider>
        </PreferencesProvider>
      </MemoryRouter>,
    );
    const dup = await screen.findByRole('button', { name: 'Duplicate Retainer' });
    expect(dup.previousElementSibling).toHaveTextContent('Edit');
    fireEvent.click(dup);
    await waitFor(() => expect(posts).toEqual(['/api/contracts/templates/5/duplicate']));
    expect(await screen.findByDisplayValue('Retainer (copy)')).toBeInTheDocument();
  });
});
