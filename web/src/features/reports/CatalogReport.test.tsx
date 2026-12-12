import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ReportResult } from '../../api/reports';
import { CatalogReport } from './CatalogReport';

/** R79: All documents shows a summary by meaning, greys cancelled rows and narrows by type. */
function allDocuments(): ReportResult {
  const doc = (id: number, type: string, kind: string, ils: number, extra: Record<string, unknown> = {}) => ({
    key: `doc:${id}`,
    cells: { date: '2026-03-01', type, number: String(id), client: 'Example Client', status: 'final', amount: { minor: ils, currency: 'ILS' }, ils, kind, ...extra },
    link: { kind: 'document' as const, id },
  });
  return {
    report: 'all-documents',
    title: 'All documents',
    from: '2026-01-01',
    to: '2026-12-31',
    columns: [
      { key: 'date', header: 'Date', kind: 'date' },
      { key: 'type', header: 'Type', kind: 'text' },
      { key: 'number', header: 'Number', kind: 'text' },
      { key: 'client', header: 'Client', kind: 'text' },
      { key: 'status', header: 'Status', kind: 'text' },
      { key: 'amount', header: 'Amount', kind: 'money' },
      { key: 'ils', header: 'Amount ILS', kind: 'ils' },
    ],
    rows: [
      doc(1, 'Payment request', 'demand', 100000),
      doc(2, 'Receipt', 'receipt', 100000),
      doc(3, 'Tax invoice receipt', 'invoice_receipt', 50000),
      doc(4, 'Credit receipt', 'credit', -20000, { refund: -20000 }),
      doc(5, 'Quote', 'quote', 70000),
      { ...doc(6, 'Receipt', 'receipt', 0, { status: 'cancelled', ils: null }), muted: true },
    ],
    totals: {},
    summary: [
      { key: 'requested', label: 'Requested', count: 1, ilsMinor: 100000 },
      { key: 'invoiced', label: 'Invoiced', count: 1, ilsMinor: 50000 },
      { key: 'received', label: 'Received', count: 2, ilsMinor: 130000 },
      { key: 'credited', label: 'Credited', count: 1, ilsMinor: -20000 },
    ],
    typeOptions: [
      { value: 'PR', en: 'Payment request', he: 'דרישת תשלום' },
      { value: '400', en: 'Receipt', he: 'קבלה' },
    ],
  };
}

function renderAll(onFilter = vi.fn()) {
  const load = vi.fn().mockResolvedValue(allDocuments());
  render(
    <MemoryRouter>
      <CatalogReport id="all-documents" from="2026-01-01" to="2026-12-31" filters={{}} compare={false} load={load} onFilter={onFilter} />
    </MemoryRouter>,
  );
  return onFilter;
}

describe('R79 All documents', () => {
  it('shows a summary by meaning with counts, and no Total row', async () => {
    renderAll();
    const line = async (key: string) => (await screen.findByTestId(`summary-${key}`)).textContent;
    expect(await line('requested')).toContain('1 documents');
    expect(await line('requested')).toContain('₪1,000.00');
    expect(await line('received')).toContain('₪1,300.00');
    expect(await line('credited')).toContain('₪-200.00');
    expect(screen.queryByText('Total')).toBeNull();
  });

  it('greys cancelled documents', async () => {
    renderAll();
    await screen.findByTestId('report-summary');
    expect(document.querySelectorAll('tr[data-muted="true"]')).toHaveLength(1);
  });

  it('narrows by one or more document types', async () => {
    const onFilter = renderAll();
    fireEvent.click(await screen.findByLabelText('Payment request'));
    expect(onFilter).toHaveBeenCalledWith('type', 'PR');
  });
});

/** R79: Open documents groups by how late, type or client. Groups fold. The headline keeps currencies apart. */
function openDocuments(): ReportResult {
  const row = (id: number, bucket: string, typeGroup: string, client: number, currency: string, minor: number, ils: number) => ({
    key: String(id),
    cells: { document: `Doc ${id}`, client: `Client ${client}`, date: '2026-01-01', due: '2026-01-10', daysLate: bucket === 'current' ? 0 : 40, bucket, open: { minor, currency }, openIls: ils, typeGroup, clientKey: `client:${client}` },
    link: { kind: 'document' as const, id },
  });
  return {
    report: 'open-documents',
    title: 'Open documents',
    from: '2026-01-01',
    to: '2026-12-31',
    columns: [
      { key: 'document', header: 'Document', kind: 'text' },
      { key: 'client', header: 'Client', kind: 'text' },
      { key: 'bucket', header: 'How late', kind: 'text' },
      { key: 'open', header: 'Open, original currency', kind: 'money' },
      { key: 'openIls', header: 'Open ILS', kind: 'ils', total: true },
    ],
    rows: [row(1, '31-60', 'invoice', 1, 'ILS', 100000, 100000), row(2, '31-60', 'payment-request', 2, 'USD', 10000, 37000), row(3, 'current', 'proforma', 1, 'ILS', 50000, 50000)],
    totals: { openIls: 187000 },
    groups: [
      { key: 'bucket', label: 'How late' },
      { key: 'typeGroup', label: 'Document type' },
      { key: 'clientKey', label: 'Client' },
    ],
    headline: { label: 'Open, not yet paid', column: 'openIls', byCurrency: 'open' },
    typeOptions: [
      { value: 'proforma', en: 'Pro formas and transaction invoices', he: 'פרופורמות וחשבונות עסקה' },
      { value: 'payment-request', en: 'Payment requests', he: 'דרישות תשלום' },
      { value: 'invoice', en: 'Tax invoices', he: 'חשבוניות מס' },
    ],
  };
}

function renderOpen(filters: Record<string, string> = {}, onFilter = vi.fn()) {
  render(
    <MemoryRouter>
      <CatalogReport id="open-documents" from="2026-01-01" to="2026-12-31" filters={filters} compare={false} load={vi.fn().mockResolvedValue(openDocuments())} onFilter={onFilter} />
    </MemoryRouter>,
  );
  return onFilter;
}

describe('R79 Open documents', () => {
  it('shows the open total in ILS with each currency beside it', async () => {
    renderOpen();
    expect((await screen.findByTestId('headline')).textContent).toContain('Open, not yet paid');
    expect(screen.getByTestId('headline-value').textContent).toBe('₪1,870.00');
    expect(screen.getByTestId('headline-currencies').textContent).toBe('₪1,500.00 · $100.00');
  });

  it('groups by how late by default, with count and open total, and folds a group', async () => {
    renderOpen();
    const headers = await screen.findAllByTestId('group-header');
    expect(headers.map((h) => h.textContent)).toEqual(['›31 to 60 days2 documents₪1,370.00', '›Coming due1 documents₪500.00']);
    expect(screen.getByText('Doc 1')).toBeTruthy();
    fireEvent.click(headers[0]!.querySelector('button')!);
    expect(screen.queryByText('Doc 1')).toBeNull();
    expect(screen.getByText('Doc 3')).toBeTruthy();
  });

  it('groups by client, the Debtors view, largest first', async () => {
    renderOpen({ group: 'clientKey' });
    const headers = await screen.findAllByTestId('group-header');
    expect(headers.map((h) => h.textContent)).toEqual(['›Client 12 documents₪1,500.00', '›Client 21 documents₪370.00']);
  });

  it('offers group by, type and late only', async () => {
    const onFilter = renderOpen();
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'typeGroup' } });
    expect(onFilter).toHaveBeenCalledWith('group', 'typeGroup');
    fireEvent.click(screen.getByTestId('late-only'));
    expect(onFilter).toHaveBeenCalledWith('late', '1');
  });
});

describe('R79 the top figure rule', () => {
  it('search narrows the table, and the headline and the Total row follow with a note', async () => {
    renderOpen();
    await screen.findByTestId('headline');
    expect(screen.queryByTestId('filtered-note')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Client 2' } });
    expect(screen.getByTestId('headline-value').textContent).toBe('₪370.00');
    expect(screen.getByTestId('filtered-note').textContent).toBe('Filtered: 1 of 3 rows');
    const totalRow = document.querySelector('tfoot tr')!;
    expect(totalRow.textContent).toContain('₪370.00');
  });

  it('a filter set on the Worker says how many rows it hides', async () => {
    const load = vi.fn().mockResolvedValue({ ...openDocuments(), allRowCount: 9 });
    render(
      <MemoryRouter>
        <CatalogReport id="open-documents" from="2026-01-01" to="2026-12-31" filters={{ late: '1' }} compare={false} load={load} onFilter={vi.fn()} />
      </MemoryRouter>,
    );
    expect((await screen.findByTestId('filtered-note')).textContent).toBe('Filtered: 3 of 9 rows');
  });
});
