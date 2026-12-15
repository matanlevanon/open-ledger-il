import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import type { PaymentMethod } from './api';
import { convertBetween, rateBetween } from './format';
import { RecordPayment } from './RecordPayment';

/** R81 task 1: the Payments panel with money received in another currency. */

const usd = { id: 4, display_name: 'US account', type: 'other', currency: 'USD', details: {}, active: 1, sort_order: 1 } as unknown as PaymentMethod;

function show(props: Partial<Parameters<typeof RecordPayment>[0]> = {}) {
  const onSubmit = vi.fn();
  render(
    <PreferencesProvider persist={() => undefined}>
      <RecordPayment remaining={50000} currency="EUR" busy={false} methods={[]} onSubmit={onSubmit} {...props} />
    </PreferencesProvider>,
  );
  return onSubmit;
}
const options = () => Array.from((screen.getByLabelText('Currency received') as HTMLSelectElement).options).map((o) => o.value);
const pick = (c: string) => fireEvent.change(screen.getByLabelText('Currency received'), { target: { value: c } });
const type = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));

describe('R81 Record payment currency', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ILS on a EUR document: Received, Settles and a read-only rate', () => {
    const onSubmit = show();
    expect(options()).toEqual(['EUR', 'ILS']);
    pick('ILS');
    expect(screen.getByLabelText('Settles (€)')).toHaveValue('500.00');
    type('Received (₪)', '1746.60');
    expect(screen.getByTestId('implied-rate')).toHaveTextContent('1 EUR = 3.4932 ILS');
    submit();
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 50000, paidCurrency: 'ILS', paidAmountMinor: 174660, overrideRate: null, latestRate: false }));
  });

  it('Settles above the open balance is refused in plain words', () => {
    const onSubmit = show();
    pick('ILS');
    type('Received (₪)', '1800');
    type('Settles (€)', '500.01');
    submit();
    expect(screen.getByText('This pays more than the open €500.00.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('document-currency payment unchanged', () => {
    const onSubmit = show();
    expect(screen.getByLabelText('Amount in EUR')).toHaveValue('500.00');
    type('Rate to ILS for EUR (optional)', '3.6');
    submit();
    const sent = onSubmit.mock.calls[0]![0];
    expect(sent).toMatchObject({ amountMinor: 50000, overrideRate: '3.6', latestRate: false });
    expect(sent).not.toHaveProperty('paidCurrency');
  });

  it('BOI checkbox fills the settled amount, and it stays editable', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ rate: { rate: '3.500000' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onSubmit = show({ prefill: { amountMinor: 50000, currency: 'EUR', paidOn: '2026-12-09' } });
    pick('ILS');
    type('Received (₪)', '1746.60');
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(screen.getByLabelText('Settles (€)')).toHaveValue('499.03'));
    expect(fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))).toEqual(['/api/fx/rate?currency=EUR&date=2026-12-09']);
    type('Settles (€)', '500');
    submit();
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 50000, paidAmountMinor: 174660, latestRate: false }));
  });

  it('an ILS document has no dropdown unless a payment method takes another currency', () => {
    show({ currency: 'ILS' });
    expect(screen.queryByLabelText('Currency received')).toBeNull();
    document.body.innerHTML = '';
    show({ currency: 'ILS', methods: [usd] });
    expect(options()).toEqual(['ILS', 'USD']);
  });

  it('rates and conversions round half up, with no floats', () => {
    expect(rateBetween(174660, 50000)).toBe('3.4932');
    expect(rateBetween(10000001, 3000000)).toBe('3.3333');
    expect(rateBetween(0, 100)).toBeNull();
    expect(convertBetween(174660, '1', '3.493200')).toBe(50000);
    expect(convertBetween(55000, '3.725', '4.12')).toBe(49727);
  });
});
