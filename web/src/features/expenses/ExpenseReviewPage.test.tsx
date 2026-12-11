import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { ExpenseReviewPage } from './ExpenseReviewPage';

/** R39: the "Not read automatically" notice and Read again. */

const UNREAD = {
  id: 5,
  file_id: 9,
  supplier_id: null,
  category_id: null,
  status: 'new',
  status_reason: null,
  duplicate_of_id: null,
  document_number: null,
  document_date: '2026-10-20',
  document_type: null,
  currency: 'ILS',
  amount_minor: 0,
  vat_amount_minor: 0,
  amount_ils_minor: null,
  fx_rate: null,
  fx_source: null,
  notes: 'Not read automatically: Gemini is busy right now (HTTP 503). High demand.',
  read_status: 'failed',
  read_attempts: 1,
  read_error: 'Gemini is busy right now (HTTP 503). High demand.',
  created_at: '2026-10-20T08:00:00Z',
};

function stubFetch(readReply: () => Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (method === 'POST' && url.endsWith('/api/expenses/5/read')) return readReply();
    if (url.endsWith('/expenses/categories')) return ok({ categories: [] });
    if (url.endsWith('/expenses/suppliers')) return ok({ suppliers: [{ id: 3, name: 'Read Co' }] });
    if (url.endsWith('/expenses/5')) return ok({ expense: UNREAD });
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPage() {
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/expenses/5']}>
        <Routes>
          <Route path="/expenses/:id" element={<ExpenseReviewPage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe('ExpenseReviewPage: an expense not read automatically', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the reason and a Read again button', async () => {
    stubFetch(async () => new Response('{}'));
    renderPage();
    const notice = await screen.findByTestId('not-read-notice');
    expect(within(notice).getByText('Not read automatically: Gemini is busy right now (HTTP 503). High demand.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read again' })).toBeEnabled();
  });

  it('reads, fills the fields and says to check them', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    stubFetch(async () => {
      await gate;
      const read = { ...UNREAD, supplier_id: 3, amount_minor: 23600, vat_amount_minor: 3600, document_number: 'RR-1', notes: null, read_status: 'read', read_error: null, read_attempts: 2 };
      return new Response(JSON.stringify({ expense: read, read: true, message: null }), { status: 200 });
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Read again' }));
    const busy = await screen.findByRole('button', { name: 'Reading…' });
    expect(busy).toBeDisabled();
    release();
    expect(await screen.findByText('Read. Check the fields.')).toBeInTheDocument();
    expect(screen.getByDisplayValue('236.00')).toBeInTheDocument();
    expect(screen.getByDisplayValue('RR-1')).toBeInTheDocument();
    expect(screen.queryByTestId('not-read-notice')).not.toBeInTheDocument();
  });

  it('a failed read shows the new reason and keeps the button', async () => {
    stubFetch(async () => {
      const failed = { ...UNREAD, read_attempts: 2, read_error: 'Anthropic is busy right now (HTTP 529). Overloaded', notes: 'Not read automatically: Anthropic is busy right now (HTTP 529). Overloaded' };
      return new Response(JSON.stringify({ expense: failed, read: false, message: failed.read_error }), { status: 200 });
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Read again' }));
    const notice = screen.getByTestId('not-read-notice');
    expect(await within(notice).findByText('Not read automatically: Anthropic is busy right now (HTTP 529). Overloaded')).toBeInTheDocument();
    expect(screen.getByLabelText('Notes')).toHaveValue('Not read automatically: Anthropic is busy right now (HTTP 529). Overloaded');
    expect(screen.getByRole('button', { name: 'Read again' })).toBeEnabled();
  });

  it('shows the server reason when reading is refused', async () => {
    stubFetch(async () => new Response(JSON.stringify({ error: { code: 'no_reader', message: 'No AI key is set. Add one in Settings, or type the fields.' } }), { status: 409 }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Read again' }));
    expect(await screen.findByText('No AI key is set. Add one in Settings, or type the fields.')).toBeInTheDocument();
  });
});

describe('ExpenseReviewPage: R61 fields the AI read', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('marks the fields the reader filled until the user changes one', async () => {
    const read = { ...UNREAD, document_number: 'RR-1', amount_minor: 23600, vat_amount_minor: 3600, notes: null, read_status: 'read', read_error: null };
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/expenses/categories')) return ok({ categories: [] });
        if (url.endsWith('/expenses/suppliers')) return ok({ suppliers: [] });
        if (url.endsWith('/expenses/5')) return ok({ expense: read });
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );
    renderPage();
    expect(await screen.findByTestId('ai-legend')).toBeInTheDocument();
    const number = screen.getByDisplayValue('RR-1');
    expect(number).toHaveAttribute('data-ai-filled', 'true');
    expect(number).toHaveAttribute('title', 'Read by AI. Check it.');
    expect(screen.getByDisplayValue('236.00')).toHaveAttribute('data-ai-filled', 'true');
    fireEvent.change(number, { target: { value: 'RR-2' } });
    expect(screen.getByDisplayValue('RR-2')).not.toHaveAttribute('data-ai-filled');
    expect(screen.getByDisplayValue('236.00')).toHaveAttribute('data-ai-filled', 'true');
  });

  it('marks nothing on an expense the reader did not fill', async () => {
    stubFetch(async () => new Response('{}'));
    renderPage();
    await screen.findByTestId('not-read-notice');
    expect(screen.queryByTestId('ai-legend')).not.toBeInTheDocument();
    expect(document.querySelector('[data-ai-filled]')).toBeNull();
  });
});

describe('R70: recognition on the expense screen', () => {
  afterEach(() => vi.unstubAllGlobals());

  const PREVIEW = {
    source: 'category',
    entityType: 'osek_murshe',
    incomeTaxBp: 4500,
    vatBp: 2500,
    recognizedItMinor: 51750,
    vatDeductibleMinor: 4500,
    vatNondeductibleMinor: 13500,
    warnings: [{ code: 'vehicle_not_set' }],
    incomeTaxRule: 'profile_vehicle',
    noteEn: 'Vehicle regulations 1995: 45% of car costs.',
    noteHe: null,
    fixedAsset: null,
  };

  function stub(preview: Record<string, unknown>) {
    const asked: URLSearchParams[] = [];
    const saved: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
        if (url.includes('/expenses/5/recognition')) {
          asked.push(new URL(url, 'http://x').searchParams);
          return ok({ recognition: { ...PREVIEW, ...preview } });
        }
        if (url.endsWith('/expenses/categories')) return ok({ categories: [{ id: 1, key: 'car_running', name_en: 'Car', sort_order: 1, active: 1 }] });
        if (url.endsWith('/expenses/suppliers')) return ok({ suppliers: [] });
        if (init?.method === 'PATCH') saved.push(JSON.parse(String(init.body)));
        if (url.includes('/expenses/next')) return ok({ expense: null });
        return ok({ expense: { ...UNREAD, read_status: 'read', amount_minor: 118000, vat_amount_minor: 18000 } });
      }),
    );
    return { asked, saved };
  }

  it('fills the percents, the hint, the result and the warnings', async () => {
    stub({});
    renderPage();
    expect(await screen.findByLabelText('% recognized for income tax')).toHaveValue('45');
    expect(screen.getByLabelText('% recognized for VAT')).toHaveValue('25');
    expect(screen.getByText(/Vehicle regulations 1995/)).toBeInTheDocument();
    expect(screen.getByText('₪517.50')).toBeInTheDocument();
    expect(screen.getByText('₪135.00')).toBeInTheDocument();
    expect(screen.getByText(/Pick your vehicle/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
  });

  it('sends a typed percent, and Reset takes it back', async () => {
    const { asked, saved } = stub({});
    renderPage();
    fireEvent.change(await screen.findByLabelText('% recognized for income tax'), { target: { value: '60' } });
    await waitFor(() => expect(asked.at(-1)?.get('incomeTaxPercent')).toBe('60'));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(asked.at(-1)?.get('incomeTaxPercent')).toBe(''));
    fireEvent.change(screen.getByLabelText('% recognized for income tax'), { target: { value: '70' } });
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
    await waitFor(() => expect(saved[0]).toMatchObject({ incomeTaxPercent: 70, vatPercent: null }));
  });

  it('a new category drops the typed percent', async () => {
    const { asked } = stub({});
    renderPage();
    fireEvent.change(await screen.findByLabelText('% recognized for income tax'), { target: { value: '60' } });
    await waitFor(() => expect(asked.at(-1)?.get('incomeTaxPercent')).toBe('60'));
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '1' } });
    await waitFor(() => expect(asked.at(-1)?.get('categoryId')).toBe('1'));
    expect(asked.at(-1)?.has('incomeTaxPercent')).toBe(false);
  });

  it('asks for the recipient of a gift, the nights of a trip, and the asset fields', async () => {
    stub({ incomeTaxRule: 'gift' });
    renderPage();
    expect(await screen.findByLabelText('Gift recipient')).toBeInTheDocument();
    expect(screen.getByLabelText('Given abroad')).not.toBeChecked();
  });

  it('shows the fixed asset fields and no VAT for an osek patur', async () => {
    stub({ entityType: 'osek_patur', vatBp: 0, incomeTaxRule: 'fixed', fixedAsset: { depreciationBp: 3300, inServiceDate: '2026-10-20' } });
    renderPage();
    expect(await screen.findByLabelText('Depreciation a year, %')).toHaveValue('33');
    expect(screen.getByLabelText('In service from')).toHaveValue('2026-10-20');
    expect(screen.queryByLabelText('% recognized for VAT')).toBeNull();
    expect(screen.queryByText('VAT deductible')).toBeNull();
  });
});
