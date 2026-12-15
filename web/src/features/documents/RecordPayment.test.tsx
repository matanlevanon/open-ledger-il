import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import type { PaymentMethod } from './api';
import { convertBetween, crossRate, parseRate, rateIsFar } from './format';
import { RecordPayment } from './RecordPayment';

/** R81, R82: the Payments panel with money received in another currency. The rate decides what it settles. */

const usd = { id: 4, display_name: 'US account', type: 'other', currency: 'USD', details: {}, active: 1, sort_order: 1 } as unknown as PaymentMethod;

function show(props: Partial<Parameters<typeof RecordPayment>[0]> = {}) {
  const onSubmit = vi.fn();
  render(
    <PreferencesProvider persist={() => undefined}>
      <RecordPayment remaining={50000} currency="EUR" documentRate="3.556800" documentDate="2026-12-01" busy={false} methods={[]} onSubmit={onSubmit} {...props} />
    </PreferencesProvider>,
  );
  return onSubmit;
}
const options = () => Array.from((screen.getByLabelText('Currency received') as HTMLSelectElement).options).map((o) => o.value);
const pick = (c: string) => fireEvent.change(screen.getByLabelText('Currency received'), { target: { value: c } });
const type = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const rate = () => screen.getByLabelText('Rate');
const settles = () => screen.getByLabelText(/^Settles/);
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));

describe('R81 Record payment currency', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('₪1,746.60 on a €500 document at 3.5568 settles €491.06 and leaves €8.94 open', () => {
    const onSubmit = show();
    expect(options()).toEqual(['EUR', 'ILS']);
    pick('ILS');
    expect(rate()).toHaveValue('3.5568');
    type('Received (₪)', '1746.60');
    expect(settles()).toHaveValue('491.06');
    expect(settles()).toHaveAttribute('readonly');
    expect(screen.getByText('Still open after this payment: €8.94 (₪31.80)')).toBeInTheDocument();
    submit();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ amountMinor: 49106, paidCurrency: 'ILS', paidAmountMinor: 174660, rate: '3.5568', overrideRate: null, latestRate: false }),
    );
  });

  it('the fields read Received, Rate, Settles', () => {
    show();
    pick('ILS');
    const [a, b, c] = [screen.getByLabelText('Received (₪)'), rate(), settles()];
    expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(b.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('half the shekels settle half the euros, never the whole bill', () => {
    show();
    pick('ILS');
    type('Received (₪)', '889.20');
    expect(settles()).toHaveValue('250.00');
    expect(screen.getByText('Still open after this payment: €250.00 (₪889.20)')).toBeInTheDocument();
  });

  it('changing the rate recalculates Settles and the open line', () => {
    const onSubmit = show();
    pick('ILS');
    type('Received (₪)', '1746.60');
    type('Rate', '3.4932');
    expect(settles()).toHaveValue('500.00');
    expect(screen.getByText('This pays the document in full.')).toBeInTheDocument();
    type('Rate', '3.6');
    expect(settles()).toHaveValue('485.17');
    expect(screen.getByText('Still open after this payment: €14.83 (₪53.39)')).toBeInTheDocument();
    type('Rate', 'abc');
    expect(settles()).toHaveValue('');
    submit();
    expect(screen.getByText('Check the rate. Use a number from 0.0001 to 10000.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('a rate more than 10% from the document\'s rate warns and still records', () => {
    const onSubmit = show();
    pick('ILS');
    type('Received (₪)', '1000');
    expect(screen.queryByText(/far from/)).toBeNull();
    type('Rate', '4');
    expect(screen.getByText("This rate is far from the document's rate of 3.5568.")).toBeInTheDocument();
    submit();
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 25000, rate: '4.0000' }));
  });

  it('settles above the open balance is refused on the screen', () => {
    const onSubmit = show();
    pick('ILS');
    type('Received (₪)', '1800');
    expect(screen.getByText('This pays more than the open €500.00. Check the amount or the rate.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('button', { name: 'Record payment' }).closest('form')!);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('within one cent of the open balance counts as full payment', () => {
    const onSubmit = show();
    pick('ILS');
    // 499.99 and 500.01 at 3.5568.
    for (const ils of ['1778.36', '1778.44']) {
      type('Received (₪)', ils);
      expect(settles()).toHaveValue('500.00');
      expect(screen.getByText('This pays the document in full.')).toBeInTheDocument();
    }
    type('Received (₪)', '1778.33');
    expect(settles()).toHaveValue('499.98');
    type('Received (₪)', '1778.44');
    submit();
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 50000, paidAmountMinor: 177844 }));
  });

  it('a second payment starts from the document\'s rate and the remaining balance', () => {
    show({ remaining: 894 });
    pick('ILS');
    expect(rate()).toHaveValue('3.5568');
    type('Received (₪)', '31.80');
    expect(settles()).toHaveValue('8.94');
    expect(screen.getByText('This pays the document in full.')).toBeInTheDocument();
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

  it("the rate starts at the document's rate and the BOI checkbox replaces it, untick restores it", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ rate: { rate: '3.500000' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onSubmit = show({ prefill: { amountMinor: 50000, currency: 'EUR', paidOn: '2026-12-09' } });
    pick('ILS');
    type('Received (₪)', '1746.60');
    expect(rate()).toHaveValue('3.5568');
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(rate()).toHaveValue('3.5000'));
    expect(settles()).toHaveValue('499.03');
    expect(fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))).toEqual(['/api/fx/rate?currency=EUR&date=2026-12-09']);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(rate()).toHaveValue('3.5568');
    expect(settles()).toHaveValue('491.06');
    submit();
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 49106, paidAmountMinor: 174660, rate: '3.5568', latestRate: false }));
  });

  it('a document that stores no rate starts at the Bank of Israel rate of its own day', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ rate: { rate: '3.556800' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    show({ documentRate: null });
    pick('ILS');
    await waitFor(() => expect(rate()).toHaveValue('3.5568'));
    expect(fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))).toEqual(['/api/fx/rate?currency=EUR&date=2026-12-01']);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('a shekel document paid in dollars starts at the Bank of Israel rate, shekels for one dollar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ rate: { rate: '3.600000' } }), { status: 200 })));
    show({ currency: 'ILS', documentRate: null, remaining: 180000, methods: [usd] });
    pick('USD');
    type('Received ($)', '250');
    await waitFor(() => expect(settles()).toHaveValue('900.00'));
    expect(screen.getByText('1 USD = 3.6000 ILS')).toBeInTheDocument();
    expect(screen.getByText('Still open after this payment: ₪900.00 ($250.00)')).toBeInTheDocument();
  });

  it('an ILS document has no dropdown unless a payment method takes another currency', () => {
    show({ currency: 'ILS' });
    expect(screen.queryByLabelText('Currency received')).toBeNull();
    document.body.innerHTML = '';
    show({ currency: 'ILS', methods: [usd] });
    expect(options()).toEqual(['ILS', 'USD']);
  });

  it('rates and conversions round half up, with no floats', () => {
    expect(parseRate(' 3.556800 ')).toBe('3.5568');
    for (const bad of ['', '0', '0.00009', '10000.01', '-1', '3,5', '1e3', '3.1234567']) expect(parseRate(bad)).toBeNull();
    expect(parseRate('0.0001')).toBe('0.0001');
    expect(parseRate('10000')).toBe('10000.0000');
    expect(crossRate('4.12', '3.725')).toBe('1.10604');
    expect(rateIsFar('3.9124', '3.5568')).toBe(false);
    expect(rateIsFar('3.9125', '3.5568')).toBe(true);
    expect(rateIsFar('3.2', '3.5568')).toBe(true);
    expect(convertBetween(174660, '1', '3.493200')).toBe(50000);
    expect(convertBetween(55000, '3.725', '4.12')).toBe(49727);
  });
});
