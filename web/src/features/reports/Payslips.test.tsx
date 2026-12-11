import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/reports';
import { ReportsPage } from './ReportsPage';

const salary = {
  employers: [
    { id: 1, name: 'North Example Ltd' },
    { id: 2, name: 'South Example Ltd' },
  ],
  employerIds: [],
  rows: [{ slipId: 9, month: '2026-03', employerId: 1, employerName: 'North Example Ltd', grossMinor: 1000000, incomeTaxMinor: 150000, nationalInsuranceHealthMinor: 80000, netMinor: 770000 }],
  totals: { grossMinor: 1000000, incomeTaxMinor: 150000, nationalInsuranceHealthMinor: 80000, netMinor: 770000 },
  combinedIlsMinor: 1500000,
  combinedBeforeVatIlsMinor: null,
};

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
          ? { salary: { employers: salary.employers, employerIds: [], rows: [{ employerId: 1, employerName: 'North Example Ltd', slips: 1, ...salary.totals }], totals: salary.totals, combinedIlsMinor: 1270000 } }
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
  beforeEach(() => localStorage.clear());

  it('the Income report hides payslips until the box is ticked, then shows the section, the combined total and the filter', async () => {
    renderAt('income');
    const box = (await screen.findByTestId('include-payslips')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.queryByTestId('salary-section')).toBeNull();
    fireEvent.click(box);
    expect(await screen.findByTestId('salary-section')).toBeTruthy();
    expect(screen.getByTestId('combined-total').textContent).toContain('15,000.00');
    expect(screen.getByText('Business income:')).toBeTruthy();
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
    expect(screen.getByTestId('combined-total').textContent).toContain('12,700.00');
  });
});
