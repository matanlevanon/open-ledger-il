import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Category } from './api';
import { NewExpenseForm, depositDate } from './NewExpenseForm';
import { SeriesPanel } from './SeriesPanel';

/** R75 task 3b: Expenses > New expense, Repeats monthly, and the series panel. Fictional data. */

const CATS: Category[] = [
  { id: 1, key: 'office_rent', name_en: 'Office rent and upkeep', name_he: 'שכר דירה ואחזקת משרד', sort_order: 100, active: 1 },
  { id: 2, key: 'home_office', name_en: 'Home: rent, electricity, municipal tax, building fee, internet', name_he: 'בית: שכר דירה, חשמל, ארנונה, ועד, אינטרנט', sort_order: 120, active: 1 },
];

describe('R75: New expense', () => {
  it('saves one expense with no file', async () => {
    const save = vi.fn(async () => ({ expenses: [{} as never], seriesId: null }));
    const onSaved = vi.fn();
    render(<NewExpenseForm onSaved={onSaved} onCancel={() => undefined} loadCategories={async () => CATS} save={save} />);
    await screen.findByRole('option', { name: CATS[1]!.name_en });
    fireEvent.change(screen.getByLabelText(/Supplier/), { target: { value: 'Sample Landlord' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '4500' } });
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(1));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ supplierName: 'Sample Landlord', amount: '4500', categoryId: 2, repeat: null }), null);
  });

  it('Repeats monthly sends the day, months and start month, and shows the dates it will make', async () => {
    const save = vi.fn(async () => ({ expenses: Array(12).fill({}), seriesId: 7 }));
    render(<NewExpenseForm onSaved={() => undefined} onCancel={() => undefined} loadCategories={async () => CATS} save={save} />);
    fireEvent.change(screen.getByLabelText(/Supplier/), { target: { value: 'Sample Landlord' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '4500' } });
    fireEvent.change(screen.getByLabelText(/Check number/), { target: { value: '101' } });
    fireEvent.click(screen.getByLabelText('Repeats monthly'));
    fireEvent.change(screen.getByLabelText('Deposit day of the month'), { target: { value: '31' } });
    fireEvent.change(screen.getByLabelText('Start month'), { target: { value: '2027-01' } });
    expect(screen.getByTestId('repeat-preview')).toHaveTextContent('12 expenses, from 2027-01-31 to 2027-12-31.');
    expect(screen.getByText('One file for every month, for example the rent contract.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ date: '2027-01-31', checkNumber: '101', repeat: { day: 31, months: 12, startMonth: '2027-01' } }), null);
    expect(depositDate('2027-01', 1, 31)).toBe('2027-02-28');
  });

  it('office rent shows the hint to use the Home category', async () => {
    render(<NewExpenseForm onSaved={() => undefined} onCancel={() => undefined} loadCategories={async () => CATS} save={vi.fn()} />);
    await screen.findByRole('option', { name: CATS[0]!.name_en });
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: '1' } });
    expect(screen.getByText('For rent of the home you work in, use the Home category.')).toBeInTheDocument();
  });
});

describe('R75: series panel', () => {
  it('lists the months, marks the changed one, and asks before deleting the others', async () => {
    const months = [
      { id: 11, date: '2027-01-10', status: 'new' as const, edited: true, checkNumber: '101' },
      { id: 12, date: '2027-02-10', status: 'new' as const, edited: false, checkNumber: '102' },
      { id: 13, date: '2027-03-10', status: 'filed' as const, edited: false, checkNumber: '103' },
    ];
    const remove = vi.fn(async () => ({ deleted: [12], kept: [11, 13] }));
    const onDeleted = vi.fn();
    render(
      <MemoryRouter>
        <SeriesPanel seriesId={7} currentId={12} onDeleted={onDeleted} load={async () => ({ id: 7, supplierName: 'Sample Landlord', amountMinor: 450000, currency: 'ILS', day: 10, months })} remove={remove} />
      </MemoryRouter>,
    );
    await screen.findByTestId('series-panel');
    expect(screen.getByText('Changed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete the series' }));
    const confirm = screen.getByTestId('series-confirm');
    expect(confirm).toHaveTextContent('2027-02-10');
    expect(confirm).not.toHaveTextContent('2027-01-10');
    expect(confirm).not.toHaveTextContent('2027-03-10');
    fireEvent.click(screen.getByRole('button', { name: 'Delete these months' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith({ deleted: [12], kept: [11, 13] }));
  });
});
