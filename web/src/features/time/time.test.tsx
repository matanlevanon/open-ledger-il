import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import type { Entry, TimeOptions } from './api';
import { moneyByCurrency, parseHours, showClock, showHours } from './hours';
import { TimePage } from './TimePage';
import { TrackTimeCard } from './TrackTimeCard';

const entry = (over: Partial<Entry>): Entry => ({
  id: 1, clientId: 1, itemId: 10, date: '2026-12-24', minutes: 135, billMinutes: 135, note: 'Plan review', billable: true, startedAt: '2026-12-24T07:00:00.000Z', endedAt: '2026-12-24T09:15:00.000Z',
  clientNameEn: 'Cedar Labs', clientNameHe: null, serviceNameEn: 'Consulting', serviceNameHe: 'ייעוץ', currency: 'ILS', rateMinor: 40000, amountMinor: 90000, document: null, ...over,
});

const base: TimeOptions = {
  clients: [{ id: 1, nameEn: 'Cedar Labs', nameHe: null }, { id: 2, nameEn: 'Northwind Studio', nameHe: null }],
  services: [{ id: 10, nameEn: 'Consulting', nameHe: 'ייעוץ', rateMinor: 40000, currency: 'ILS', brandId: 1 }, { id: 11, nameEn: 'Design', nameHe: 'עיצוב', rateMinor: 35000, currency: 'ILS', brandId: 1 }],
  rates: [{ clientId: 1, itemId: 11, rateMinor: 32000 }],
  recent: [{ clientId: 1, itemId: 10 }, { clientId: 2, itemId: 11 }],
  timer: null, rounding: 'none', today: '2026-12-24',
};

let options: TimeOptions;
let entries: Entry[];
let role: string;
let calls: { method: string; path: string; body: any }[];

beforeEach(() => {
  options = structuredClone(base);
  entries = [entry({}), entry({ id: 2, minutes: 20, billMinutes: 20, billable: false, amountMinor: 0, note: null, startedAt: null, endedAt: null }), entry({ id: 3, minutes: 60, document: { id: 77, label: 'PR-0041' } })];
  role = 'owner';
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(/^\/api/, '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method !== 'GET') calls.push({ method, path, body });
    const send = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    if (path === '/me') return send({ user: { email: 'a@b.c', name: null, role, features: role === 'owner' ? [] : ['time'], theme: null, locale: null } });
    if (path === '/time/options') return send(options);
    if (path === '/time/timer' && method === 'POST') {
      options.timer = { ...body, clientNameEn: 'Cedar Labs', clientNameHe: null, serviceNameEn: 'Consulting', serviceNameHe: null, billable: true, startedAt: new Date(Date.now() - 62_000).toISOString() };
      return send({ timer: options.timer });
    }
    if (path === '/time/timer/stop') {
      options.timer = null;
      return send({ entryId: 9 });
    }
    if (path.startsWith('/time/day')) return send({ date: '2026-12-24', entries });
    if (path === '/time/unbilled') return send({ groups: [{ key: 'a', clientId: 1, clientNameEn: 'Cedar Labs', clientNameHe: null, brandId: 1, currency: 'ILS', minutes: 225, amountMinor: 138000, entries: [entry({}), entry({ id: 5, itemId: 11, serviceNameEn: 'Design', minutes: 90, billMinutes: 90, rateMinor: 32000, amountMinor: 48000 })] }] });
    if (path === '/time/bill') return send({ documentId: 88 });
    if (path === '/time/reminder') return send(method === 'PUT' ? body : { enabled: false, at: '18:00', days: [0, 1, 2, 3, 4] });
    if (path === '/businesses') return send({ businesses: [], brands: [], current: 1 });
    return send({ brands: [] });
  }));
});
afterEach(() => vi.unstubAllGlobals());

function Draft() {
  return <p>draft {useParams().id}</p>;
}
const show = (path = '/time') =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/time" element={<TimePage />} />
          <Route path="/income/documents/:id/edit" element={<Draft />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );

describe('hours as people type them', () => {
  it('reads 1:30 and 1.5 the same, and refuses what is not a time', () => {
    expect(['1:30', '1.5', '1,5', ':45', '0:45', '2', '.25', ' 24 '].map(parseHours)).toEqual([90, 90, 90, 45, 45, 120, 15, 1440]);
    expect(['', '0', '1:75', '25', '24:01', 'abc', '-1', '1:5'].map(parseHours)).toEqual(Array(8).fill(null));
    expect([showHours(90), showHours(5), showClock(2538), showClock(-3)]).toEqual(['1:30', '0:05', '00:42:18', '00:00:00']);
    expect(moneyByCurrency([{ currency: 'ILS', amountMinor: 100 }, { currency: 'USD', amountMinor: 200 }])).toBe('₪1.00 · $2.00');
  });
});

describe('the Timer tab', () => {
  it('starts for the last client, shows the clock, and says what Stop saved', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    await waitFor(() => expect(screen.getByRole('timer').textContent).toMatch(/^00:01:0\d$/));
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/time/timer', body: { clientId: 1, itemId: 10 } });
    expect(screen.getByRole('button', { name: 'Northwind Studio, Design' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(await screen.findByText('Saved to today: Cedar Labs, Consulting, 0:01.')).toHaveClass('text-success');
  });

  it("shows this client's own price, and locks a billed entry to its document", async () => {
    show();
    expect(await screen.findByRole('option', { name: 'Design, ₪320.00 an hour' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'PR-0041' })).toHaveAttribute('href', '/income/documents/77');
    expect(screen.getAllByRole('button', { name: /^Edit/ })).toHaveLength(2);
    expect(screen.getAllByText('09:00 - 11:15')).toHaveLength(2);
    expect(screen.getByText('By hand')).toBeInTheDocument();
    expect(screen.getByText(/3:35 logged, 3:15 billable/)).toBeInTheDocument();
  });

  it('with no hourly service, points to Services', async () => {
    options.services = [];
    options.recent = [];
    show();
    expect(await screen.findByRole('link', { name: 'Add one in Services' })).toHaveAttribute('href', '/services');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });
});

describe('the End of day tab', () => {
  it('lists the last clients and saves only the lines with hours', async () => {
    show('/time?tab=day');
    const [first] = await screen.findAllByLabelText('Hours');
    fireEvent.change(first!, { target: { value: '1.5' } });
    expect(screen.getByText(/^1:30 hours/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save the day' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ method: 'POST', path: '/time/entries', body: { date: '2026-12-24', entries: [{ clientId: 1, itemId: 10, minutes: 90, note: null, billable: true }] } });
  });

  it('marks a line it cannot read, and saves nothing', async () => {
    show('/time?tab=day');
    const [first] = await screen.findAllByLabelText('Hours');
    fireEvent.change(first!, { target: { value: 'two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save the day' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(first).toHaveAttribute('aria-invalid', 'true');
    expect(calls).toHaveLength(0);
  });

  it('keeps the reminder off until the person turns it on', async () => {
    show('/time?tab=day');
    const on = await screen.findByRole('checkbox', { name: 'Send me a reminder' });
    expect(on).not.toBeChecked();
    fireEvent.click(on);
    fireEvent.click(within(on.closest('form')!).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls[0]).toEqual({ method: 'PUT', path: '/time/reminder', body: { enabled: true, at: '18:00', days: [0, 1, 2, 3, 4] } }));
  });
});

describe('the Unbilled tab', () => {
  it('adds up the ticked hours per service and opens the draft', async () => {
    show('/time?tab=unbilled');
    expect(await screen.findByText('2.25 hours at ₪400.00')).toBeInTheDocument();
    expect(screen.getByText('1.5 hours at ₪320.00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Design on 24/12/2026' }));
    expect(screen.queryByText('1.5 hours at ₪320.00')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create payment request draft' }));
    expect(await screen.findByText('draft 88')).toBeInTheDocument();
    expect(calls[0]!.body).toEqual({ entryIds: [1], attachTimesheet: true });
  });

  it('is hidden from a person who cannot issue documents', async () => {
    role = 'assistant';
    show('/time?tab=unbilled');
    await screen.findByRole('tab', { name: 'End of day' });
    expect(screen.queryByRole('tab', { name: 'Unbilled' })).toBeNull();
  });
});

describe('Track time on Quick', () => {
  it('shows two buttons, then the running timer', async () => {
    render(<MemoryRouter><TrackTimeCard /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Log the day' })).toHaveAttribute('href', '/time?tab=day');
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByRole('timer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All hours' })).toHaveAttribute('href', '/time');
  });
});
