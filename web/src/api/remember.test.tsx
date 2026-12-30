import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLoad } from '../features/documents/ui';
import { PreferencesProvider } from '../app/preferences';
import { apiGet } from './client';
import { recall, remember, stopWatching, watchWrites } from './remember';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('remembered answers', () => {
  const real = window.fetch;
  let answer: (url: string, method: string) => Response | Promise<Response>;
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    window.fetch = (async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${input}`);
      return answer(input, method);
    }) as typeof fetch;
    watchWrites();
  });
  afterEach(() => {
    stopWatching();
    window.fetch = real;
    vi.useRealTimers();
  });

  it('asks for the menu answers once a minute, and again after a save', async () => {
    let n = 0;
    answer = () => json({ n: ++n });
    expect(await apiGet('/businesses')).toEqual({ n: 1 });
    expect(await apiGet('/businesses')).toEqual({ n: 1 });
    await window.fetch('/api/ops/business', { method: 'PUT' });
    expect(await apiGet('/businesses')).toEqual({ n: 3 });
  });

  it('always asks for documents, and shares one request between two parts of a screen', async () => {
    answer = () => json({ rows: [1] });
    const [a, b] = await Promise.all([apiGet<{ rows: number[] }>('/documents'), apiGet<{ rows: number[] }>('/documents')]);
    expect(calls).toHaveLength(1);
    a.rows.push(2);
    expect(b.rows).toEqual([1]);
    await apiGet('/documents');
    expect(calls).toHaveLength(2);
  });

  it('forgets on a failed save, and when access is refused', async () => {
    answer = () => json({}, 500);
    remember('client:1', { name: 'A' });
    await window.fetch('/api/clients/1', { method: 'PATCH' });
    expect(recall('client:1')).toBeNull();
    remember('client:1', { name: 'A' });
    answer = () => json({}, 403);
    await window.fetch('/api/me');
    expect(recall('client:1')).toBeNull();
  });

  function Screen({ load, id }: { load: () => Promise<{ name: string }>; id: number }) {
    const { data } = useLoad(load, [id], `client:${id}`);
    return <p>{data ? data.name : 'Loading'}</p>;
  }
  const show = (load: () => Promise<{ name: string }>, id = 1) =>
    render(
      <PreferencesProvider>
        <Screen load={load} id={id} />
      </PreferencesProvider>,
    );

  it('shows the last answer at once when a screen opens again, then the new one', async () => {
    const first = show(async () => ({ name: 'Old' }));
    await screen.findByText('Old');
    first.unmount();
    let give!: (v: { name: string }) => void;
    show(() => new Promise((r) => (give = r)));
    expect(screen.getByText('Old')).toBeInTheDocument();
    await act(async () => give({ name: 'New' }));
    expect(screen.getByText('New')).toBeInTheDocument();
  });

  it("never shows one client's answer under another", async () => {
    const first = show(async () => ({ name: 'Client one' }));
    await screen.findByText('Client one');
    first.unmount();
    show(() => new Promise(() => undefined), 2);
    expect(screen.getByText('Loading')).toBeInTheDocument();
  });

  it('asks again when something was saved while the answer was on its way', async () => {
    answer = () => json({});
    const gives: ((v: { name: string }) => void)[] = [];
    show(() => new Promise((r) => gives.push(r)));
    await window.fetch('/api/clients/1', { method: 'PATCH' });
    await act(async () => gives[0]!({ name: 'Before the save' }));
    expect(screen.queryByText('Before the save')).toBeNull();
    await waitFor(() => expect(gives).toHaveLength(2));
    await act(async () => gives[1]!({ name: 'After the save' }));
    expect(screen.getByText('After the save')).toBeInTheDocument();
  });
});

describe('before the app starts watching', () => {
  it('keeps nothing', () => {
    remember('x', 1);
    expect(recall('x')).toBeNull();
  });
});
