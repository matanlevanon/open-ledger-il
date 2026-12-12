import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dashboardFixture } from '../../api/fixtures/dashboard';
import { PreferencesProvider } from '../../app/preferences';
import { DashboardPage } from '../dashboard/DashboardPage';
import { Sidebar } from '../../layout/Sidebar';
import { DocumentEditor } from './Editor';

/** R77: the dashboard Create document button opens the same type menu as the sidebar. Fictional data. */

const TYPES = [
  { code: '320', name_en: 'Invoice / Receipt', name_he: 'חשבונית מס קבלה', kind: 'invoice_receipt', enabled: 1 },
  { code: '305', name_en: 'Invoice', name_he: 'חשבונית מס', kind: 'invoice', enabled: 1 },
  { code: 'QT', name_en: 'Quote', name_he: 'הצעת מחיר', kind: 'quote', enabled: 1 },
  { code: 'PR', name_en: 'Payment Request', name_he: 'דרישת תשלום', kind: 'demand', enabled: 1 },
  { code: '300', name_en: 'Pro Forma Invoice', name_he: 'חשבון עסקה', kind: 'demand', enabled: 1 },
  { code: '400', name_en: 'Receipt', name_he: 'קבלה', kind: 'receipt', enabled: 1 },
  { code: '405', name_en: 'Credit', name_he: 'מסמך זיכוי', kind: 'credit', enabled: 1 },
  { code: '330', name_en: 'Credit Invoice', name_he: 'חשבונית מס זיכוי', kind: 'credit_invoice', enabled: 0 },
];

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost');
      if (url.pathname === '/api/documents/types') return new Response(JSON.stringify({ types: TYPES }), { status: 200 });
      if (url.pathname === '/api/clients') return new Response(JSON.stringify({ clients: [] }), { status: 200 });
      return new Response(JSON.stringify({ error: { code: 'not_found', message: 'No route' } }), { status: 404 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

const dashboard = () =>
  render(
    <MemoryRouter>
      <PreferencesProvider persist={() => undefined}>
        <DashboardPage loadDashboard={() => Promise.resolve(structuredClone(dashboardFixture))} today="2026-09-28" />
      </PreferencesProvider>
    </MemoryRouter>,
  );

const items = () => screen.getAllByRole('menuitem').map((el) => [el.textContent, el.getAttribute('href')]);

describe('R77: Create document menu', () => {
  it('dashboard create document opens the type menu', async () => {
    dashboard();
    const button = screen.getByRole('button', { name: 'Create document' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    await waitFor(() => expect(screen.getAllByRole('menuitem')).toHaveLength(7));
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: 'Invoice / receipt' })).toHaveAttribute('href', '/income/documents/new?type=320');
    expect(screen.getByRole('menuitem', { name: 'Quote' })).toHaveAttribute('href', '/income/quotes/new');
    expect(screen.queryByRole('link', { name: 'Create document' })).toBeNull();
  });

  it('sidebar and dashboard menus list the same types', async () => {
    const side = render(
      <MemoryRouter>
        <PreferencesProvider persist={() => undefined}>
          <Sidebar role="owner" features={['clients']} />
        </PreferencesProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    await waitFor(() => expect(screen.getAllByRole('menuitem')).toHaveLength(7));
    const fromSidebar = items();
    side.unmount();

    dashboard();
    fireEvent.click(screen.getByRole('button', { name: 'Create document' }));
    await waitFor(() => expect(screen.getAllByRole('menuitem')).toHaveLength(7));
    expect(items()).toEqual(fromSidebar);
  });

  it('new document with no type does not open a receipt', async () => {
    render(
      <MemoryRouter initialEntries={['/income/documents/new']}>
        <PreferencesProvider persist={() => undefined}>
          <Routes>
            <Route path="/income/documents/new" element={<DocumentEditor />} />
          </Routes>
        </PreferencesProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Choose a document type' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Receipt' })).toHaveAttribute('href', '/income/documents/new?type=400');
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('escape closes the menu', async () => {
    dashboard();
    const button = screen.getByRole('button', { name: 'Create document' });
    button.focus();
    // Enter or Space on a button clicks it with detail 0: focus moves to the first type.
    fireEvent.click(button, { detail: 0 });
    await waitFor(() => expect(screen.getAllByRole('menuitem')[0]).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(screen.getAllByRole('menuitem')[1]).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowUp' });
    expect(screen.getAllByRole('menuitem')[6]).toHaveFocus();
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('the accountant sees no Create document button', () => {
    render(
      <MemoryRouter>
        <PreferencesProvider persist={() => undefined}>
          <Sidebar role="accountant" features={[]} />
        </PreferencesProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Create new' })).toBeNull();
  });
});
