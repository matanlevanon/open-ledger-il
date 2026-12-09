import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { AttachmentsSection } from './Attachments';
import type { Attachment } from './api';

/** R65 task 1: the Attachments section. Upload and pick, rename, reorder, Delete in a draft, locked once sent. */

const att = (id: number, i: number, title: string): Attachment => ({
  id,
  position: i + 1,
  name: `Appendix ${String.fromCharCode(65 + i)}`,
  nameHe: `נספח ${['א', 'ב', 'ג'][i]}`,
  title,
  source: 'upload',
  documentId: null,
  fileName: `${title}.pdf`,
  sizeBytes: 1000,
  pageCount: 2,
  sha256: 'ab'.repeat(32),
});

const calls: { method: string; url: string; body?: unknown }[] = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body instanceof FormData ? 'form' : undefined;
      calls.push({ method, url, body });
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/contracts/7/attachments/candidates')
        return json({ documents: [{ id: 31, type: '300', typeName: 'Pro forma', number: 12, date: '2026-12-01', totalMinor: 500000, currency: 'ILS', ready: true }] });
      if (url === '/api/contracts/7/attachments/order') return json({ attachments: [att(2, 0, 'Scope'), att(1, 1, 'Quote')] });
      if (url === '/api/contracts/7/attachments/1' && method === 'DELETE') return json({ attachments: [att(2, 0, 'Scope')] });
      if (url === '/api/contracts/7/attachments' && method === 'POST') return json({ attachments: [att(1, 0, 'Quote'), att(2, 1, 'Scope'), att(3, 2, 'Pro forma 12')] }, 201);
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function Harness({ locked = false, initial }: { locked?: boolean; initial: Attachment[] }) {
  const [list, setList] = useState(initial);
  return (
    <PreferencesProvider persist={() => undefined}>
      <AttachmentsSection contractId={7} locked={locked} reminder="Attach the accepted quote" attachments={list} onChange={setList} />
    </PreferencesProvider>
  );
}

describe('R65 Attachments section', () => {
  it('lists the appendices with the template reminder, reorders and deletes in a draft', async () => {
    render(<Harness initial={[att(1, 0, 'Quote'), att(2, 1, 'Scope')]} />);
    expect(screen.getByText('Reminder from the template: Attach the accepted quote')).toBeTruthy();
    expect(screen.getByText('Appendix A')).toBeTruthy();
    expect((screen.getByLabelText('Title of Appendix B') as HTMLInputElement).value).toBe('Scope');
    fireEvent.click(screen.getByLabelText('Move Appendix B up'));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/order'))?.body).toEqual({ ids: [2, 1] }));
    await waitFor(() => expect((screen.getByLabelText('Title of Appendix A') as HTMLInputElement).value).toBe('Scope'));
    fireEvent.click(screen.getAllByText('Delete')[1]!);
    await waitFor(() => expect(screen.queryByText('Appendix B')).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/contracts/7/attachments/1')).toBe(true);
  });

  it('picks a final document of the client', async () => {
    render(<Harness initial={[att(1, 0, 'Quote'), att(2, 1, 'Scope')]} />);
    fireEvent.click(screen.getByText('Pick a document'));
    await waitFor(() => expect(screen.getByText(/Pro forma 12/)).toBeTruthy());
    fireEvent.click(screen.getByText('Attach'));
    await waitFor(() => expect(screen.getByText('Appendix C')).toBeTruthy());
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ documentId: 31 });
  });

  it('uploads a PDF from the computer', async () => {
    render(<Harness initial={[]} />);
    expect(screen.getByText('No attachments.')).toBeTruthy();
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'scope.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByTestId('attachment-file'), { target: { files: [file] } });
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toBe('form'));
  });

  it('once sent: no Delete, no Add, no reorder, and the locked note', () => {
    render(<Harness locked initial={[att(1, 0, 'Quote')]} />);
    expect(screen.queryByText('Delete')).toBeNull();
    expect(screen.queryByText('Upload a PDF')).toBeNull();
    expect(screen.queryByLabelText('Move Appendix A up')).toBeNull();
    expect(screen.getByText('Sent: the attachments are locked with the contract.')).toBeTruthy();
  });
});
