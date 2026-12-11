import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { PreferencesProvider } from '../../app/preferences';
import { ToastProvider } from '../../components/Toast';
import { TaxDeadlinesSection } from '../settings/TaxDeadlinesSection';
import { VatReportingCards, typedDays } from '../settings/VatReportingCards';
import { type DeadlinesBody, type VatReport, type VatReportApi, type VatSettings, periodName, shekels, typedAgorot } from './api';
import { VatReportPanel } from './VatReportPanel';

const PERIOD = { key: '202610', from: '2026-09-01', to: '2026-10-31' };
const REPORT: VatReport = {
  period: { ...PERIOD, reporting: 'bimonthly', ended: true },
  corporateNumber: '123456782',
  figures: { reportType: 1, totalVat: 4500, signedTotal: 4500 },
  lines: [
    { field: 'income', en: 'Taxable sales, before VAT', he: 'עסקאות חייבות', value: 30000 },
    { field: 'incomeVat', en: 'VAT on sales', he: 'מס עסקאות', value: 5400 },
    { field: 'exemptIncome', en: 'Exempt and zero-rated sales', he: 'עסקאות פטורות או בשיעור אפס', value: 0 },
    { field: 'assetVat', en: 'Input VAT on equipment', he: 'תשומות ציוד', value: 0 },
    { field: 'expenseVat', en: 'Other input VAT', he: 'תשומות אחרות', value: 900 },
    { field: 'signedTotal', en: 'Total to pay', he: 'סכום לתשלום', value: 4500 },
  ],
  deadline: { date: '2026-11-16', estimated: false, sourceUrl: 'https://www.gov.il/he/pages/pa151025-2' },
  warnings: [{ code: 'new_expenses', en: '2 expenses are not filed yet.', he: '2 הוצאות עוד לא תויקו.' }],
  sales: [{ id: 4, type: '305', number: 1001, date: '2026-09-10', client: 'Client Ltd', currency: 'ILS', beforeVatMinor: 3000000, vatMinor: 540000, rateBp: 1800, noRate: false }],
  inputs: [{ id: 9, date: '2026-10-02', supplier: 'Supplier Ltd', number: '77', status: 'filed', vatMinor: 90000, asset: false, noRate: false }],
  filing: null,
  changes: [],
};
const FILED: VatReport = {
  ...REPORT,
  filing: { id: 3, period: PERIOD.key, from: PERIOD.from, to: PERIOD.to, filedOn: '2026-11-12', reference: '5551234', paymentMinor: 450000, filedBy: 'Owner', fileName: 'confirmation.pdf' },
};

const fakeApi = (report: VatReport = REPORT): VatReportApi => ({
  get: vi.fn(async () => ({ report, periods: [{ key: '202612', from: '2026-11-01', to: '2026-12-31', ended: false, filed: false }, { ...PERIOD, ended: true, filed: report.filing !== null }] })),
  file: vi.fn(async () => ({ report: FILED })),
  undo: vi.fn(async () => ({ deleted: true })),
});

function show(node: ReactNode, locale: 'en' | 'he' = 'en', at = '/reports?report=vat-report') {
  document.documentElement.lang = locale;
  return render(
    <MemoryRouter initialEntries={[at]}>
      <PreferencesProvider persist={() => undefined}>
        <ToastProvider>{node}</ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>,
  );
}
const panel = (api: VatReportApi, locale: 'en' | 'he' = 'en', owner = true, at?: string) => show(<VatReportPanel today="2026-11-12" api={api} isOwner={async () => owner} />, locale, at);

describe('R74 VAT report screen', () => {
  it('shows the figures in form order with the Hebrew name, and copies the bare number', async () => {
    const writeText = vi.fn(async (_s: string) => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    panel(fakeApi());
    const rows = within(await screen.findByTestId('vat-figures')).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(REPORT.lines.map((l) => `${l.en}${l.he}${shekels(l.value)}Copy`));
    fireEvent.click(screen.getByRole('button', { name: 'Copy VAT on sales' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('5400'));
    expect(screen.getByText('2 expenses are not filed yet.')).toBeInTheDocument();
    expect(screen.getByText('Due 16/11/2026')).toBeInTheDocument();
  });

  it('reads the period from the link and links each document behind the figures', async () => {
    const api = fakeApi();
    panel(api, 'en', true, '/reports?report=vat-report&period=202610');
    await screen.findByTestId('vat-report');
    expect(api.get).toHaveBeenCalledWith('202610');
    expect(screen.getByRole('link', { name: 'Tax invoice 1001', hidden: true })).toHaveAttribute('href', '/income/documents/4');
    expect(screen.getByRole('link', { name: 'Supplier Ltd 77', hidden: true })).toHaveAttribute('href', '/expenses/9');
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '202612' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('202612'));
  });

  it('the owner marks the period as filed, with the amount in agorot', async () => {
    const api = fakeApi();
    panel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as filed' }));
    fireEvent.change(screen.getByLabelText('Reference number'), { target: { value: ' 5551234 ' } });
    expect(screen.getByLabelText('Amount paid')).toHaveValue('4500');
    fireEvent.click(screen.getByRole('button', { name: 'Save as filed' }));
    await waitFor(() => expect(api.file).toHaveBeenCalledWith({ period: '202610', filedOn: '2026-11-12', reference: '5551234', paymentMinor: 450000, file: null }));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it('a filed period shows the reference and the owner undoes it', async () => {
    const api = fakeApi(FILED);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    panel(api);
    const box = await screen.findByTestId('vat-filed');
    expect(box).toHaveTextContent('Filed on 12/11/2026');
    expect(box).toHaveTextContent('5551234');
    expect(screen.queryByRole('button', { name: 'Mark as filed' })).not.toBeInTheDocument();
    fireEvent.click(await within(box).findByRole('button', { name: 'Undo: filing mark 09-10/2026' }));
    await waitFor(() => expect(api.undo).toHaveBeenCalledWith(3));
  });

  it('an accountant reads the report and marks nothing', async () => {
    panel(fakeApi(), 'en', false);
    await screen.findByTestId('vat-report');
    expect(screen.queryByRole('button', { name: 'Mark as filed' })).not.toBeInTheDocument();
  });

  it('figures changed after filing show the difference per figure', async () => {
    panel(fakeApi({ ...FILED, changes: [{ field: 'incomeVat', filed: 5400, now: 5580 }] }));
    const box = await screen.findByTestId('vat-changed');
    expect(box).toHaveTextContent('The figures changed after you filed');
    expect(box).toHaveTextContent('VAT on sales₪5,400₪5,580₪180');
  });

  it('a business that charges no VAT gets a plain line', async () => {
    const api = fakeApi();
    vi.mocked(api.get).mockRejectedValue(new ApiError(409, 'not_vat_registered', 'No.'));
    panel(api, 'he');
    expect(await screen.findByText('אין דוח מע"מ לעסק הזה')).toBeInTheDocument();
  });

  it('labels the JSON file for the accountant, in Hebrew too', async () => {
    panel(fakeApi(), 'he');
    expect(await screen.findByRole('link', { name: 'קובץ JSON לתוכנה של רואה החשבון' })).toHaveAttribute('href', '/api/vat-report/report.json?period=202610');
    expect(screen.getByRole('link', { name: 'הורדת PDF' })).toHaveAttribute('href', '/api/vat-report/report.pdf?period=202610&lang=he');
  });

  it('reads typed values', () => {
    expect([typedAgorot(''), typedAgorot('1,234'), typedAgorot('12.5'), typedAgorot('x')]).toEqual([null, 123400, 1250, NaN]);
    expect([shekels(-1200), shekels(0)]).toEqual(['-₪1,200', '₪0']);
    expect([periodName(PERIOD), periodName({ from: '2026-10-01', to: '2026-10-31' })]).toEqual(['09-10/2026', '10/2026']);
    expect([typedDays('7, 3'), typedDays('0'), typedDays('a'), typedDays('')]).toEqual([[7, 3], null, null, null]);
  });
});

const SETTINGS: VatSettings = {
  chargesVat: true,
  reporting: 'bimonthly',
  alerts: true,
  alertDays: [7, 3],
  detailedTrack: false,
  next: { period: PERIOD, deadline: REPORT.deadline },
  advance: { on: false, reporting: 'bimonthly', rate: null, next: { period: PERIOD, deadline: { date: '2027-01-18', estimated: true, sourceUrl: null }, baseMinor: 1000000, amount: null } },
};

describe('R74 settings', () => {
  const api = (s = SETTINGS) => ({ settings: vi.fn(async () => s), saveSettings: vi.fn(async () => s), saveReporting: vi.fn(async () => ({})) });

  it('saves the VAT reminders and the frequency', async () => {
    const a = api();
    show(<VatReportingCards api={a} />);
    const card = await screen.findByTestId('vat-reporting-card');
    expect(card).toHaveTextContent('Report for 09-10/2026: due 16/11/2026.');
    fireEvent.change(within(card).getByLabelText('Remind me, days before'), { target: { value: '10, 2' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(a.saveSettings).toHaveBeenCalledWith({ alerts: true, alertDays: [10, 2], detailedTrack: false }));
    expect(a.saveReporting).toHaveBeenCalledWith('bimonthly');
  });

  it('a פטור business sees income tax advances only, and needs a rate', async () => {
    const a = api({ ...SETTINGS, chargesVat: false, next: null });
    show(<VatReportingCards api={a} />);
    const card = await screen.findByTestId('advance-card');
    expect(screen.queryByTestId('vat-reporting-card')).not.toBeInTheDocument();
    fireEvent.click(within(card).getByLabelText('This business pays advances'));
    fireEvent.click(within(card).getByRole('button', { name: 'Save' }));
    expect(a.saveSettings).not.toHaveBeenCalled();
    fireEvent.change(within(card).getByLabelText('Rate, percent'), { target: { value: '6.5' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(a.saveSettings).toHaveBeenCalledWith({ advance: { on: true, reporting: 'bimonthly', rate: 6.5 } }));
  });

  it('a Ledger admin adds and deletes a tax deadline, others read', async () => {
    const body = (canEdit: boolean): DeadlinesBody => ({ year: 2026, years: [2026], canEdit, deadlines: [{ id: 5, period: '202610', kind: 'vat_periodic', due_date: '2026-11-16', source_url: null, published_on: null }] });
    const a = { deadlines: vi.fn(async () => body(true)), addDeadline: vi.fn(async () => body(true)), saveDeadline: vi.fn(async () => body(true)), deleteDeadline: vi.fn(async () => ({})) };
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const view = show(<TaxDeadlinesSection api={a} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a date' }));
    fireEvent.change(screen.getByLabelText('Due date*'), { target: { value: '2026-12-15' } });
    fireEvent.change(screen.getByLabelText('Month reported'), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(a.addDeadline).toHaveBeenCalledWith({ period: '202611', kind: 'vat_periodic', dueDate: '2026-12-15', sourceUrl: null, publishedOn: null }));
    fireEvent.click(screen.getByRole('button', { name: /Delete VAT, periodic 10\/2026/ }));
    await waitFor(() => expect(a.deleteDeadline).toHaveBeenCalledWith(5));
    view.unmount();
    show(<TaxDeadlinesSection api={{ ...a, deadlines: vi.fn(async () => body(false)) }} />);
    await screen.findByTestId('tax-deadlines');
    expect(screen.queryByRole('button', { name: 'Add a date' })).not.toBeInTheDocument();
  });
});
