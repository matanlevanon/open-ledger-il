import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { SalaryYear } from '../../api/dashboard';
import { PreferencesProvider } from '../../app/preferences';
import { ToastProvider } from '../../components/Toast';
import { canSee } from '../../layout/nav';
import { SalaryCard, YearIncomeLine } from '../dashboard/SalaryCard';
import { type SalaryApi, type SalaryDoc, typedMinor } from './api';
import { SalaryPage } from './SalaryPage';
import { SalaryReviewPage } from './SalaryReviewPage';

/** Fictional employers only. */
const SLIP: SalaryDoc = {
  id: 7, employer_id: 1, employer_name: 'Orchid Example Ltd', file_id: 3, status: 'new', credit_points: '2.25', read_status: 'read', notes: null, period_month: '2026-10', duplicate_of_id: null,
  gross_minor: 1000000, taxable_minor: 1040000, income_tax_minor: 80000, national_insurance_minor: 40000, health_tax_minor: 35000, pension_employee_minor: 60000, study_fund_employee_minor: 25000, other_deductions_minor: 0, net_minor: 760000, usage_values_minor: 40000, ytd_taxable_minor: null, ytd_income_tax_minor: null,
};
const FORM: SalaryDoc = { ...SLIP, id: 9, period_month: undefined, year: 2026, slips: { count: 2 }, difference: { grossMinor: 0, taxableMinor: 5000, incomeTaxMinor: -100 } };
const EMPLOYER = { id: 1, name: 'Orchid Example Ltd', tax_file_number: '900000001', company_id: null, active: 1 };

const fakeApi = (over: Partial<SalaryApi> = {}): SalaryApi => ({
  slips: vi.fn(async () => [SLIP]),
  annual: vi.fn(async () => [FORM]),
  get: vi.fn(async (kind) => (kind === 'slips' ? SLIP : FORM)),
  save: vi.fn(async (_k, _id, input) => ({ ...SLIP, ...(input.status ? { status: input.status as SalaryDoc['status'] } : {}) })),
  remove: vi.fn(async () => null),
  uploadSlip: vi.fn(async () => SLIP),
  uploadAnnual: vi.fn(async () => ({ annual: FORM, duplicateOf: null })),
  employers: vi.fn(async () => [EMPLOYER]),
  addEmployer: vi.fn(async () => ({ ...EMPLOYER, id: 2, name: 'Cedar Sample School' })),
  saveEmployer: vi.fn(async () => null),
  removeEmployer: vi.fn(async () => null),
  canEdit: async () => true,
  ...over,
});

function show(node: ReactNode, locale: 'en' | 'he' = 'en', at = '/income/salary') {
  document.documentElement.lang = locale;
  return render(
    <MemoryRouter initialEntries={[at]}>
      <PreferencesProvider persist={() => undefined}>
        <ToastProvider>
          <Routes>
            <Route path="/income/salary/:id" element={<SalaryReviewPage kind="slips" api={api} />} />
            <Route path="*" element={node} />
          </Routes>
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>,
  );
}
let api = fakeApi();

describe('salary slips page', () => {
  it('lists the year, the Form 106 and its difference, in English and Hebrew', async () => {
    api = fakeApi();
    const { unmount } = show(<SalaryPage api={api} thisYear={2026} />);
    expect(await screen.findByRole('link', { name: '2026-10' })).toHaveAttribute('href', '/income/salary/7');
    expect(screen.getByText('₪7,600.00')).toBeInTheDocument();
    expect(screen.getByTestId('difference-106').textContent).toContain('2 payslips');
    expect(screen.getByText(/No report or accountant pack/)).toBeInTheDocument();
    unmount();
    show(<SalaryPage api={api} thisYear={2026} />, 'he');
    expect(await screen.findByRole('heading', { name: 'תלושי שכר' })).toBeInTheDocument();
    expect(screen.getByText('מעסיקים')).toBeInTheDocument();
  });

  it('uploads a dropped payslip and opens its review', async () => {
    api = fakeApi();
    show(<SalaryPage api={api} thisYear={2026} />);
    const file = new File(['x'], 'october.pdf', { type: 'application/pdf' });
    fireEvent.drop(await screen.findByTestId('salary-drop'), { dataTransfer: { files: [file] } });
    expect(await screen.findByTestId('ai-legend')).toBeInTheDocument();
    expect(api.uploadSlip).toHaveBeenCalledWith(file);
  });

  it('offers the phone camera, and changes the year', async () => {
    api = fakeApi();
    show(<SalaryPage api={api} thisYear={2026} />);
    const camera = (await screen.findByText('Take a photo')).querySelector('input')!;
    expect(camera.getAttribute('capture')).toBe('environment');
    fireEvent.change(screen.getByLabelText('Tax year'), { target: { value: '2025' } });
    await waitFor(() => expect(api.slips).toHaveBeenLastCalledWith(2025));
  });

  it('an accountant reads and changes nothing', async () => {
    api = fakeApi({ canEdit: async () => false });
    show(<SalaryPage api={api} thisYear={2026} />);
    await screen.findByRole('link', { name: '2026-10' });
    expect(screen.queryByTestId('salary-drop')).toBeNull();
    expect(screen.queryByText('Add employer')).toBeNull();
  });

  it('the menu hides it from an assistant', () => {
    const item = { path: '/income/salary', feature: 'income_documents', noAssistant: true };
    expect(canSee(item, 'assistant', ['income_documents'])).toBe(false);
    expect(canSee(item, 'accountant', ['income_documents'])).toBe(true);
    expect(canSee(item, 'owner', [])).toBe(true);
  });
});

describe('payslip review', () => {
  it('marks what AI read, and drops the mark on a typed field', async () => {
    api = fakeApi();
    show(null, 'en', '/income/salary/7');
    const gross = await screen.findByLabelText('Gross');
    expect(gross).toHaveAttribute('data-ai-filled', 'true');
    expect(screen.getByLabelText('Taxable, year to date')).not.toHaveAttribute('data-ai-filled');
    fireEvent.change(gross, { target: { value: '9,000.00' } });
    expect(gross).not.toHaveAttribute('data-ai-filled');
  });

  it('warns on a net that does not add up, and still files', async () => {
    api = fakeApi();
    show(null, 'en', '/income/salary/7');
    const net = await screen.findByLabelText('Net');
    await waitFor(() => expect(net).not.toBeDisabled());
    expect(screen.queryByTestId('net-warning')).toBeNull();
    fireEvent.change(net, { target: { value: '7601.00' } });
    expect(screen.queryByTestId('net-warning')).toBeNull();
    fireEvent.change(net, { target: { value: '7601.01' } });
    expect(screen.getByTestId('net-warning').textContent).toContain('₪7,600.00');
    fireEvent.click(screen.getByRole('button', { name: 'Save and file' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('slips', 7, expect.objectContaining({ net: 760101, gross: 1000000, periodMonth: '2026-10', status: 'filed' })));
  });

  it('refuses a value that is not an amount', async () => {
    api = fakeApi();
    show(null, 'en', '/income/salary/7');
    const net = await screen.findByLabelText('Net');
    await waitFor(() => expect(net).not.toBeDisabled());
    fireEvent.change(net, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Type an amount/)).toBeInTheDocument();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('shows in Hebrew', async () => {
    api = fakeApi();
    show(null, 'he', '/income/salary/7');
    expect(await screen.findByLabelText('ביטוח לאומי')).toBeInTheDocument();
    expect(screen.getByText('ניכויים')).toBeInTheDocument();
  });

  it('reads an amount without floats', () => {
    expect(typedMinor('1,234.5')).toBe(123450);
    expect(typedMinor('₪10')).toBe(1000);
    expect(typedMinor('-3.07')).toBe(-307);
    expect(typedMinor('')).toBeNull();
    expect(typedMinor('1.234')).toBeUndefined();
  });
});

const YEAR: SalaryYear = {
  year: 2026, grossMinor: 1200000, taxableMinor: 1240000, incomeTaxMinor: 110000, nationalInsuranceMinor: 75000, netMinor: 910000, overlapMonths: ['2026-10'],
  employers: [
    { employerId: 1, name: 'Orchid Example Ltd', slips: 1, from106: false, grossMinor: 1000000, taxableMinor: 1040000, incomeTaxMinor: 80000, nationalInsuranceMinor: 75000, netMinor: 760000 },
    { employerId: 2, name: 'Cedar Sample School', slips: 1, from106: true, grossMinor: 200000, taxableMinor: 200000, incomeTaxMinor: 30000, nationalInsuranceMinor: 0, netMinor: 150000 },
  ],
};

describe('the dashboard salary card', () => {
  it('shows the totals, the split by employer, and the coordination hint', () => {
    show(<SalaryCard data={YEAR} />);
    expect(screen.getByTestId('salary-grossMinor')).toHaveTextContent('₪12,000.00');
    expect(screen.getByTestId('salary-taxableMinor')).toHaveTextContent('₪12,400.00');
    expect(screen.getByTestId('salary-incomeTaxMinor')).toHaveTextContent('₪1,100.00');
    expect(screen.getByTestId('salary-nationalInsuranceMinor')).toHaveTextContent('₪750.00');
    expect(screen.getByTestId('salary-netMinor')).toHaveTextContent('₪9,100.00');
    expect(within(screen.getByRole('table')).getByText('Cedar Sample School')).toBeInTheDocument();
    expect(screen.getByTestId('tax-coordination')).toHaveTextContent('Tax coordination');
  });

  it('gives no hint for one employer, and reads in Hebrew', () => {
    show(<SalaryCard data={{ ...YEAR, employers: YEAR.employers.slice(0, 1), overlapMonths: [] }} />, 'he');
    expect(screen.queryByTestId('tax-coordination')).toBeNull();
    expect(screen.getAllByText('מס הכנסה שנוכה').length).toBeGreaterThan(0);
  });

  it('adds business income and taxable salary, and calls it an overview', () => {
    show(<YearIncomeLine income={{ year: 2026, businessIlsMinor: 5000000, salaryIlsMinor: 1240000, totalIlsMinor: 6240000 }} />);
    const line = screen.getByTestId('year-income');
    expect(line).toHaveTextContent('Total income this year');
    expect(line).toHaveTextContent('₪62,400.00');
    expect(line).toHaveTextContent('overview');
  });
});
