import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportResult } from '../../api/reports';
import * as api from '../../api/reports';
import { ReportsPage } from './ReportsPage';

const TODAY = '2026-09-28';

function categoryReport(from: string, to: string, ils: number): ReportResult {
  return {
    report: 'expenses-by-category',
    title: 'Expenses by category',
    from,
    to,
    columns: [
      { key: 'name', header: 'Category', kind: 'text' },
      { key: 'count', header: 'Expenses', kind: 'int', total: true },
      { key: 'original', header: 'Amount, original currency', kind: 'moneyList' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils', total: true },
    ],
    rows: [
      {
        key: 'category:4',
        cells: { name: 'Software', count: 3, original: { USD: 12000 }, ils: ils },
        link: { kind: 'report', report: 'expense-items', params: { categoryId: '4', from, to } },
      },
    ],
    totals: { count: 3, ils },
  };
}

vi.mock('../../api/reports', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/reports')>();
  return {
    ...actual,
    fetchIncomeReport: vi.fn().mockResolvedValue({
      from: '2026-01-01',
      to: '2026-12-31',
      rows: [{ documentId: 1, date: '2026-10-01', type: '400', typeNameEn: 'Receipt', typeNameHe: 'קבלה', displayNumber: '400-0001', clientId: 1, clientName: 'Acme', currency: 'ILS', amountMinor: 10000, amountIlsMinor: 10000 }],
      byMonth: [],
      byClient: [],
      byCurrency: [],
      totalIlsMinor: 10000,
    }),
    fetchCeilingMeter: vi.fn().mockResolvedValue({
      meter: { year: 2026, currency: 'ILS', limitMinor: 12283300, turnoverMinor: 8598310, openRequestsMinor: 0, currentMinor: 8598310, legalMode: 'patur', percent: 70 },
    }),
    fetchAccountantPacks: vi.fn().mockResolvedValue({ packs: [] }),
    fetchReport: vi.fn((_id: string, from: string, to: string) => Promise.resolve(categoryReport(from, to, from.startsWith('2025') ? 40000 : 50000))),
  };
});

function renderPage(path = '/reports') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ReportsPage today={TODAY} />
    </MemoryRouter>,
  );
}

describe('ReportsPage', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.fetchReport).mockClear();
  });

  it('groups the reports list like SUMIT', () => {
    renderPage();
    const nav = screen.getByRole('navigation', { name: 'Reports list' });
    for (const group of ['Clients', 'Income', 'Expenses', 'Tax']) expect(within(nav).getByRole('heading', { name: group })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Open documents' })).toHaveAttribute('href', '/reports?report=open-documents');
    // R79: Debtors, Open pro formas, Open payment requests and Aged receivables are Open documents now.
    expect(within(nav).queryByRole('link', { name: 'Debtors and balances' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Aged receivables' })).toBeNull();
  });

  it('R79: an old report id opens Open documents, filtered or grouped the same way', async () => {
    renderPage('/reports?report=open-payment-requests');
    await screen.findByText('Software');
    expect(api.fetchReport).toHaveBeenCalledWith('open-documents', expect.any(String), expect.any(String), { type: 'payment-request' });
    vi.mocked(api.fetchReport).mockClear();
    renderPage('/reports?report=debtors');
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalledWith('open-documents', expect.any(String), expect.any(String), { group: 'clientKey' }));
  });

  it('opens the income report by default, with a link to each document', async () => {
    renderPage();
    expect(await screen.findByText('Acme')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '400-0001' })).toHaveAttribute('href', '/income/documents/1');
  });

  it('shows the document number under Number and the type name under Type', async () => {
    renderPage();
    await screen.findByText('Acme');
    expect(screen.getByRole('columnheader', { name: /Number/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Type/ })).toBeInTheDocument();
    expect(screen.getByText('Receipt')).toBeInTheDocument();
  });

  it('opens the ceiling and the monthly pack from the list', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('link', { name: 'Turnover ceiling' }));
    expect(await screen.findByRole('meter')).toHaveAttribute('aria-valuenow', '70');
    fireEvent.click(screen.getByRole('link', { name: 'Monthly pack for your accountant' }));
    expect(await screen.findByText('No pack yet')).toBeInTheDocument();
  });

  it('exports a catalog report as CSV and XLSX for the chosen period', async () => {
    renderPage('/reports?report=expenses-by-category');
    await screen.findByText('Software');
    expect(api.fetchReport).toHaveBeenCalledWith('expenses-by-category', '2026-01-01', '2026-12-31', {});
    expect(screen.getByRole('link', { name: 'Download CSV' })).toHaveAttribute('href', '/api/reports/r/expenses-by-category/csv?from=2026-01-01&to=2026-12-31');
    expect(screen.getByRole('link', { name: 'Download XLSX' })).toHaveAttribute('href', '/api/reports/r/expenses-by-category/xlsx?from=2026-01-01&to=2026-12-31');
  });

  it('drills down from a row to the expenses behind it', async () => {
    renderPage('/reports?report=expenses-by-category');
    const link = await screen.findByRole('link', { name: 'Software' });
    expect(link).toHaveAttribute('href', '/reports?report=expense-items&categoryId=4&from=2026-01-01&to=2026-12-31');
  });

  it('takes the period and filters from a drill-down URL and shows the filter', async () => {
    renderPage('/reports?report=open-documents&bucket=61-90');
    await screen.findByText('Software');
    expect(api.fetchReport).toHaveBeenCalledWith('open-documents', expect.any(String), expect.any(String), { bucket: '61-90' });
    expect(screen.getByRole('button', { name: 'Remove the Days late filter' })).toBeInTheDocument();
    expect(screen.getByText('Open items as of today.')).toBeInTheDocument();
  });

  it('compares with the previous period', async () => {
    renderPage('/reports?report=expenses-by-category');
    await screen.findByText('Software');
    fireEvent.click(screen.getByLabelText('Compare to previous period'));
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalledWith('expenses-by-category', '2025-01-01', '2025-12-31', {}));
    expect(await screen.findAllByText('+25%')).toHaveLength(2);
  });

  it('shows both income amounts and the paid invoice for a business that charges VAT (R72)', async () => {
    const row = { date: '2026-10-01', type: '305', typeNameEn: 'Tax invoice', typeNameHe: 'חשבונית מס', clientId: 1, clientName: 'Acme', currency: 'ILS', amountMinor: 11800, amountIlsMinor: 11800 };
    vi.mocked(api.fetchIncomeReport).mockResolvedValueOnce({
      from: '2026-01-01',
      to: '2026-12-31',
      rows: [
        { ...row, documentId: 1, displayNumber: '305-0001', incomeIlsMinor: 11800, beforeVatIlsMinor: 10000 },
        { ...row, documentId: 2, type: '400', typeNameEn: 'Receipt', displayNumber: '400-0001', incomeIlsMinor: 0, beforeVatIlsMinor: 0, paidInvoices: ['305-0001'] },
      ],
      byMonth: [],
      byClient: [],
      byCurrency: [],
      totalIlsMinor: 11800,
      totalBeforeVatIlsMinor: 10000,
      vatRegistered: true,
    });
    renderPage('/reports?report=income');
    expect(await screen.findByText('Business income including VAT, documents dated in the period')).toBeInTheDocument();
    expect(screen.getByTestId('headline-value').textContent).toBe('₪118.00');
    expect(screen.getByTestId('headline-before-vat').textContent).toContain('₪100.00');
    expect(screen.getByText(/Paid invoice/)).toBeInTheDocument();
    expect(screen.getAllByText('₪100.00').length).toBeGreaterThan(1);
  });
});
