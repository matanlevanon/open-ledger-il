import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/reports';
import { ReportsPage } from './ReportsPage';

const WITH_SLIPS = {
  employers: [
    { id: 1, name: 'North Example Ltd' },
    { id: 2, name: 'South Example Ltd' },
  ],
  employerIds: [],
  rows: [{ slipId: 9, month: '2026-03', employerId: 1, employerName: 'North Example Ltd', grossMinor: 1000000, incomeTaxMinor: 150000, nationalInsuranceHealthMinor: 80000, netMinor: 770000 }],
  totals: { grossMinor: 1000000, incomeTaxMinor: 150000, nationalInsuranceHealthMinor: 80000, netMinor: 770000 },
  leftOut: { otherMonths: 0, incomplete: 0 },
  businessIlsMinor: 500000,
  salaryIlsMinor: 1000000,
  combinedIlsMinor: 1500000,
  combinedBeforeVatIlsMinor: null,
};
/** R78: no slip in the period, two in other months and one with no month yet. */
const NO_SLIPS = {
  ...WITH_SLIPS,
  rows: [],
  totals: { grossMinor: 0, incomeTaxMinor: 0, nationalInsuranceHealthMinor: 0, netMinor: 0 },
  leftOut: { otherMonths: 2, incomplete: 1 },
  salaryIlsMinor: 0,
  combinedIlsMinor: 500000,
};
let salary: typeof WITH_SLIPS = WITH_SLIPS;

vi.mock('../../api/reports', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/reports')>();
  return {
    ...actual,
    fetchIncomeReport: vi.fn((from: string, to: string, payslips?: { include: boolean }) =>
      Promise.resolve({ from, to, rows: [], byMonth: [], byClient: [], byCurrency: [], totalIlsMinor: 500000, ...(payslips?.include ? { salary } : {}) }),
    ),
    fetchReport: vi.fn((id: string, from: string, to: string, _f: unknown, payslips?: { include: boolean }) =>
      Promise.resolve({
        report: id,
        title: 'Income by payment method',
        from,
        to,
        columns: [
          { key: 'name', header: 'Payment method', kind: 'text' },
          { key: 'ils', header: 'Amount ILS', kind: 'ils', total: true },
        ],
        rows: [{ key: 'm:bank_transfer', cells: { name: 'Bank transfer', ils: 500000 } }],
        totals: { ils: 500000 },
        ...(payslips?.include
          ? {
              salary: {
                employers: salary.employers,
                employerIds: [],
                rows: salary.rows.length ? [{ employerId: 1, employerName: 'North Example Ltd', slips: 1, ...salary.totals }] : [],
                totals: salary.totals,
                leftOut: salary.leftOut,
                businessIlsMinor: 500000,
                salaryIlsMinor: salary.totals.grossMinor,
                combinedIlsMinor: 500000 + salary.totals.grossMinor,
              },
            }
          : {}),
      }),
    ),
  };
});

function renderAt(report: string) {
  return render(
    <MemoryRouter initialEntries={[`/reports?report=${report}&from=2026-01-01&to=2026-12-31`]}>
      <ReportsPage today="2026-12-12" />
    </MemoryRouter>,
  );
}

describe('R76 Include payslips', () => {
  beforeEach(() => {
    localStorage.clear();
    salary = WITH_SLIPS;
  });

  it('the Income report hides payslips until the box is ticked, then shows the section, the combined total and the filter', async () => {
    renderAt('income');
    const box = (await screen.findByTestId('include-payslips')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.queryByTestId('salary-section')).toBeNull();
    fireEvent.click(box);
    expect(await screen.findByTestId('salary-section')).toBeTruthy();
    expect(screen.getByTestId('combined-total').textContent).toContain('15,000.00');
    // R79: the headline says it is business income, with or without payslips.
    expect(screen.getByText('Business income, documents dated in the period')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'South Example Ltd' }));
    await waitFor(() => expect(api.fetchIncomeReport).toHaveBeenLastCalledWith('2026-01-01', '2026-12-31', { include: true, employers: [2] }));
    expect(screen.getByText('Download CSV').getAttribute('href')).toBe('/api/reports/income.csv?from=2026-01-01&to=2026-12-31&includePayslips=true&employer=2');
    expect(JSON.parse(localStorage.getItem('mtn-ledger-payslips:income')!)).toEqual({ include: true, employers: [2] });
  });

  it('Income by payment method adds a salary row per employer apart from the business rows', async () => {
    renderAt('income-by-payment-method');
    fireEvent.click(await screen.findByTestId('include-payslips'));
    expect(await screen.findByText('Salary: North Example Ltd')).toBeTruthy();
    expect(screen.getByText('Bank transfer')).toBeTruthy();
    // R79: the row shows gross, with the net and what was withheld under it.
    expect(screen.getByText('Net received ₪7,700.00, income tax ₪1,500.00, national insurance and health ₪800.00')).toBeTruthy();
    expect(screen.getByTestId('combined-total').textContent).toBe('Total income, business and salary₪15,000.00');
  });

  it('R79: the Income report top area shows gross salary and the combined total', async () => {
    renderAt('income');
    fireEvent.click(await screen.findByTestId('include-payslips'));
    const top = await screen.findByTestId('top-salary-totals');
    expect(top.textContent).toBe('Salary, gross: ₪10,000.00 · Total income, business and salary: ₪15,000.00');
  });

  // R78: three lines, each with its own number, whatever the salary is.
  const line = (id: string) => screen.getByTestId(id).textContent ?? '';

  it('checked box shows business, salary and combined totals', async () => {
    renderAt('income');
    fireEvent.click(await screen.findByTestId('include-payslips'));
    await screen.findByTestId('salary-totals');
    expect(line('total-business')).toBe('Business income₪5,000.00');
    expect(line('total-salary')).toBe('Salary (payslips)₪10,000.00');
    expect(line('combined-total')).toBe('Total income, business and salary₪15,000.00');
    expect(screen.queryByTestId('salary-note')).toBeNull();
  });

  it('combined equals business plus salary', async () => {
    renderAt('income-by-payment-method');
    fireEvent.click(await screen.findByTestId('include-payslips'));
    await screen.findByTestId('salary-totals');
    const amount = (id: string) => Number(line(id).replace(/[^\d.]/g, ''));
    expect(amount('total-business')).toBe(5000);
    expect(amount('total-salary')).toBe(10000);
    expect(amount('combined-total')).toBe(amount('total-business') + amount('total-salary'));
  });

  it('zero salary still shows the three lines with a note', async () => {
    salary = NO_SLIPS;
    renderAt('income');
    fireEvent.click(await screen.findByTestId('include-payslips'));
    await screen.findByTestId('salary-totals');
    expect(line('total-business')).toBe('Business income₪5,000.00');
    expect(line('total-salary')).toBe('Salary (payslips)₪0.00');
    expect(line('combined-total')).toBe('Total income, business and salary₪5,000.00');
    expect(line('salary-note')).toBe(
      'No payslips in this period. Payslips in other months: 2. Payslips with no month or employer yet: 1. Complete them on the Salary slips page.',
    );
  });
});
