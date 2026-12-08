import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData, DashboardQuery } from '../../api/dashboard';
import { dashboardFixture } from '../../api/fixtures/dashboard';
import { DashboardPage } from './DashboardPage';

const TODAY = '2026-09-28';
const data = (): DashboardData => structuredClone(dashboardFixture);

function renderPage(loadDashboard: (q: DashboardQuery) => Promise<DashboardData> = () => Promise.resolve(data())) {
  return render(
    <MemoryRouter>
      <DashboardPage loadDashboard={loadDashboard} today={TODAY} />
    </MemoryRouter>,
  );
}

const card = (id: string) => document.querySelector<HTMLElement>(`[data-card="${id}"]`)!;

describe('DashboardPage', () => {
  beforeEach(() => localStorage.clear());

  it('offers the four quick actions as one compact row, not a card', () => {
    renderPage();
    const row = screen.getByTestId('quick-actions');
    for (const label of ['New quote', 'New payment request', 'Record payment', 'Upload expense']) {
      const link = within(row).getByRole('link', { name: label });
      expect(link.className).toContain('h-8');
      expect(link.querySelector('svg')).not.toBeNull();
    }
    expect(row.className).toContain('overflow-x-auto');
    expect(document.querySelector('[data-card="quickActions"]')).toBeNull();
  });

  it('lists overdue requests and open pro formas with client, amount and age', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Overdue and open' });
    const overdue = card('overdue');
    expect(within(overdue).getByText('2 requests')).toBeInTheDocument();
    expect(within(overdue).getByRole('link', { name: 'Payment Request PR-0041' })).toHaveAttribute('href', '/income/documents/41');
    expect(within(overdue).getAllByText('Acme Ltd').length).toBeGreaterThan(0);
    expect(within(overdue).getByText('75 days late')).toBeInTheDocument();
    expect(within(overdue).getByText('Not due yet')).toBeInTheDocument();
  });

  it('shows an empty state when nothing is overdue or open', async () => {
    const d = data();
    d.cards.overdue = { items: [], overdueRequests: [], openProformas: [] };
    renderPage(() => Promise.resolve(d));
    expect(await screen.findByText('Nothing overdue')).toBeInTheDocument();
  });

  it('puts the numbers under each chart, with a total', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Income by month' });
    const income = card('incomeByMonth');
    expect(within(income).getByRole('table')).toBeInTheDocument();
    expect(within(income).getAllByText('₪92,100.00').length).toBeGreaterThan(0);
  });

  it('shows top clients with Other and marks an imported client', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Top clients' });
    const clients = card('topClients');
    expect(within(clients).getByText('Other')).toBeInTheDocument();
    expect(within(clients).getByText('Imported')).toBeInTheDocument();
    expect(within(clients).getByText('$6,040.00')).toBeInTheDocument();
  });

  it('compares the previous year, the same period last year and this year to date', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Year comparison' });
    const years = card('yearComparison');
    expect(within(years).getByText('2025 same period')).toBeInTheDocument();
    expect(within(years).getByText('2026 to date')).toBeInTheDocument();
    expect(within(years).getByText('+56%')).toBeInTheDocument();
  });

  it('links each aging bucket to the filtered report', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Receivables aging' });
    const link = within(card('aging')).getByRole('link', { name: /61 to 90 days/ });
    expect(link).toHaveAttribute('href', '/reports?report=aged-receivables&bucket=61-90');
  });

  it('gives each card a View report link carrying its period', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Cash flow' });
    const link = within(card('cashFlow')).getByRole('link', { name: 'View report' });
    expect(link).toHaveAttribute('href', '/reports?report=cash-flow&from=2025-10-01&to=2026-09-28');
  });

  it('עוסק פטור: the type pill, the ceiling meter and the ITA status, no VAT card', async () => {
    renderPage();
    expect(await screen.findByTestId('ceiling-percent')).toHaveTextContent('68%');
    expect(screen.getByTestId('business-type-pill')).toHaveTextContent('עוסק פטור');
    expect(card('vat')).toBeNull();
    expect(screen.queryByText(/owes no VAT/)).not.toBeInTheDocument();
    expect(screen.getByText('Not connected')).toBeInTheDocument();
  });

  it('a company: the VAT card with its period and report date, no ceiling card', async () => {
    const d = data();
    d.businessType = { entityType: 'company', showCeiling: false };
    d.ceiling = null;
    d.vatDue = {
      applicable: true,
      amountMinor: 816000,
      currency: 'ILS',
      period: { from: '2026-09-01', to: '2026-10-31', reportDue: '2026-11-15', reporting: 'bimonthly' },
      outputMinor: 900000,
      inputMinor: 84000,
    };
    renderPage(() => Promise.resolve(d));
    expect(await screen.findByTestId('vat-due')).toHaveTextContent('₪8,160.00');
    expect(screen.getByTestId('business-type-pill')).toHaveTextContent('חברה בע"מ');
    expect(within(card('vat')).getByText('Report by 2026-11-15')).toBeInTheDocument();
    expect(within(card('vat')).getByText('Period 2026-09-01 to 2026-10-31')).toBeInTheDocument();
    expect(card('ceiling')).toBeNull();
  });

  it('a מורשה in the year of its switch keeps the ceiling card next to the VAT card', async () => {
    const d = data();
    d.businessType = { entityType: 'osek_murshe', showCeiling: true };
    d.vatDue = { applicable: true, amountMinor: 0, currency: 'ILS', period: null, outputMinor: 0, inputMinor: 0 };
    renderPage(() => Promise.resolve(d));
    expect(await screen.findByTestId('ceiling-percent')).toBeInTheDocument();
    expect(screen.getByTestId('vat-due')).toBeInTheDocument();
    expect(screen.getByTestId('business-type-pill')).toHaveTextContent('עוסק מורשה');
  });

  it('shows only the visible cards, in the stored order', async () => {
    const d = data();
    d.layout = [
      { id: 'aging', visible: true },
      { id: 'cashFlow', visible: true },
      { id: 'overdue', visible: false },
      { id: 'quickActions', visible: false },
    ];
    renderPage(() => Promise.resolve(d));
    await screen.findByRole('heading', { name: 'Receivables aging' });
    const order = [...document.querySelectorAll('[data-card]')].map((el) => el.getAttribute('data-card'));
    expect(order).toEqual(['aging', 'cashFlow']);
    expect(screen.queryByText('Overdue and open')).not.toBeInTheDocument();
    expect(screen.queryByTestId('quick-actions')).not.toBeInTheDocument();
  });

  it('refetches only the card whose period changes', async () => {
    const load = vi.fn((q: DashboardQuery) => Promise.resolve(q.cards ? { ...data(), cards: { cashFlow: { ...data().cards.cashFlow!, from: '2024-10-01' } } } : data()));
    renderPage(load);
    await screen.findByRole('heading', { name: 'Cash flow' });
    fireEvent.change(screen.getByLabelText('Period: Cash flow'), { target: { value: 'last24' } });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(load.mock.calls[1]![0]).toEqual({ cards: ['cashFlow'], ranges: { cashFlow: { from: '2024-10-01', to: TODAY } } });
    expect(load.mock.calls[0]![0].ranges?.cashFlow).toEqual({ from: '2025-10-01', to: TODAY });
  });

  it('shows an error message when the load fails', async () => {
    renderPage(() => Promise.reject(new Error('boom')));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the dashboard.');
  });
});

describe('DashboardPage, R61 header, figures and attention', () => {
  beforeEach(() => localStorage.clear());

  it('names the business, writes the date and offers Create document', async () => {
    renderPage();
    expect(await screen.findByTestId('dashboard-business')).toHaveTextContent('Demo Studio');
    expect(screen.getByText('Monday, 28 September 2026')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^Good (morning|afternoon|evening)$/);
    expect(screen.getByRole('link', { name: 'Create document' })).toHaveAttribute('href', '/income/documents/new');
  });

  it('shows the four figures for this month', async () => {
    renderPage();
    const tiles = await screen.findByTestId('figure-tiles');
    expect(within(tiles).getByText('Revenue this month')).toBeInTheDocument();
    expect(within(tiles).getByText('Expenses this month')).toBeInTheDocument();
    expect(within(tiles).getByText('Net income')).toBeInTheDocument();
    expect(within(tiles).getByText('Due this month')).toBeInTheDocument();
    expect(screen.getByTestId('figure-net')).toHaveTextContent('14,330.00');
  });

  it('writes a second line under each figure', async () => {
    renderPage();
    await screen.findByTestId('figure-tiles');
    // 18,450 against 16,470 last month is 12% up.
    expect(screen.getByTestId('revenue-change')).toHaveTextContent('▲ 12%');
    expect(screen.getByTestId('revenue-change').className).toContain('text-success');
    expect(screen.getByTestId('figure-income')).toHaveTextContent('vs August');
    expect(screen.getByTestId('figure-expenses')).toHaveTextContent('9 expenses');
    expect(screen.getByTestId('figure-net')).toHaveTextContent('Before tax');
    expect(screen.getByTestId('figure-due')).toHaveTextContent('3 open documents');
  });

  it('shows a fall in red, no change line without last month, and nothing due', async () => {
    const d = data();
    d.figures = { ...d.figures!, lastMonthIncomeIlsMinor: 2_000_000, expensesCount: 1, dueThisMonthCount: 0, dueThisMonthIlsMinor: 0 };
    const { unmount } = renderPage(() => Promise.resolve(d));
    await screen.findByTestId('figure-tiles');
    expect(screen.getByTestId('revenue-change')).toHaveTextContent('▼ 8%');
    expect(screen.getByTestId('revenue-change').className).toContain('text-danger');
    expect(screen.getByTestId('figure-expenses')).toHaveTextContent('1 expense');
    expect(screen.getByTestId('figure-due')).toHaveTextContent('Nothing due this month');
    unmount();
    const e = data();
    e.figures = { ...e.figures!, lastMonthIncomeIlsMinor: 0 };
    renderPage(() => Promise.resolve(e));
    await screen.findByTestId('figure-tiles');
    expect(screen.queryByTestId('revenue-change')).not.toBeInTheDocument();
  });

  it('puts the teal bar on Due this month only', async () => {
    renderPage();
    await screen.findByTestId('figure-tiles');
    const bars = screen.getAllByTestId('figure-accent');
    expect(bars).toHaveLength(1);
    expect(within(screen.getByTestId('figure-due')).getByTestId('figure-accent').className).toContain('start-0');
  });

  it('gathers overdue documents, expenses to review and expiring documents in one card, each with a chip and a link', async () => {
    const d = data();
    d.expiringDocuments = [{ id: 9, type: 'withholding', typeLabel: { en: 'withholding certificate', he: 'אישור ניכוי' }, validUntil: '2026-10-05', daysLeft: 7 }];
    renderPage(() => Promise.resolve(d));
    const attention = await screen.findByTestId('attention-card');
    expect(within(attention).getByText('3 overdue documents')).toBeInTheDocument();
    expect(within(attention).getByText('2 expenses wait for review')).toBeInTheDocument();
    expect(within(attention).getByTestId('expiring-document')).toHaveTextContent('withholding certificate');
    expect(within(attention).getByRole('link', { name: 'Upload the new one' })).toHaveAttribute('href', '/settings?tab=documents');
    expect(within(attention).getAllByText('Open')).toHaveLength(2);
  });

  it('shrinks to one line with a check when nothing needs the user', async () => {
    const d = data();
    d.attention = { overdueDocuments: 0, expensesToReview: 0 };
    renderPage(() => Promise.resolve(d));
    expect(await screen.findByText('Nothing needs your attention')).toBeInTheDocument();
    const attention = screen.getByTestId('attention-card');
    expect(attention).toHaveAttribute('data-empty', 'true');
    expect(attention.className).toContain('py-2.5');
    expect(within(attention).queryByRole('heading')).not.toBeInTheDocument();
    expect(attention.querySelector('svg')).not.toBeNull();
  });

  it('writes one expense in the singular', async () => {
    const d = data();
    d.attention = { overdueDocuments: 0, expensesToReview: 1 };
    renderPage(() => Promise.resolve(d));
    expect(await screen.findByText('1 expense waits for review')).toBeInTheDocument();
  });
});
