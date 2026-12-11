import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import * as api from '../../api/reports';
import { ReportsPage } from './ReportsPage';

vi.mock('../documents/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../documents/api')>();
  return {
    ...actual,
    clientsApi: {
      ...actual.clientsApi,
      list: vi.fn().mockResolvedValue({
        clients: [
          { id: 7, name_en: 'Quiet Co', name_he: null },
          { id: 8, name_en: 'Busy Ltd', name_he: null },
        ],
      }),
    },
  };
});

vi.mock('../../api/reports', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/reports')>();
  return {
    ...actual,
    fetchClientLedgers: vi.fn((from: string, to: string, clientId?: string) =>
      Promise.resolve({
        from,
        to,
        clientId: clientId ? Number(clientId) : null,
        clients: clientId
          ? [{ clientId: 7, clientName: 'Quiet Co', openingIlsMinor: 30000, closingIlsMinor: 30000, noActivity: true, ledger: { opening: { ILS: 30000 }, entries: [] } }]
          : [],
      }),
    ),
  };
});

describe('R76 Client reports filter', () => {
  it('picking a client narrows the report and its exports, and a quiet client shows the opening balance', async () => {
    render(
      <MemoryRouter initialEntries={['/reports?report=client-statement&from=2026-11-01&to=2026-11-30']}>
        <ReportsPage today="2026-12-12" />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByTestId('client-picker'));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'quiet' } });
    expect(screen.queryByText('Busy Ltd')).toBeNull();
    fireEvent.click(screen.getByText('Quiet Co'));

    await waitFor(() => expect(api.fetchClientLedgers).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30', '7'));
    expect(await screen.findByText('No activity in this period')).toBeTruthy();
    expect(screen.getByTestId('opening-balance').textContent).toContain('300.00');
    expect(screen.getByText('Download CSV').getAttribute('href')).toBe('/api/reports/client-ledgers.csv?from=2026-11-01&to=2026-11-30&clientId=7');
  });
});
