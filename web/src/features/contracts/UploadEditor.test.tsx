import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { resetBrandCache } from '../../components/brands';
import { ToastProvider } from '../../components/Toast';
import type { ContractDetail, UploadField } from './api';
import { StartContract } from './StartContract';
import { openPdf } from './pdfjs';
import { fitField, UploadEditor } from './UploadEditor';

/**
 * R67: the start choice, the field editor of your own PDF and the PDF badge. Fields added, moved
 * and deleted, Send only with a client signature field, Save as template, the phone note.
 */

vi.mock('./pdfjs', () => ({
  PDFJS_BASE: '/vendor/pdfjs/',
  openPdf: vi.fn(async () => ({
    numPages: 2,
    page: async () => ({ width: 612, height: 792, render: async () => undefined }),
    destroy: () => undefined,
  })),
}));

const sig = (id: string, page: number): UploadField => ({ id, kind: 'client_signature', page, x: 0.1, y: 0.8, w: 0.28, h: 0.06, required: false });

function contract(fields: UploadField[]): ContractDetail {
  return {
    id: 9,
    title: 'Agreement',
    kind: 'contract',
    templateName: 'Your own PDF',
    status: 'draft',
    sentAt: null,
    viewedAt: null,
    signedAt: null,
    expiresAt: null,
    signerEmail: null,
    clientId: 4,
    clientName: 'Acme',
    templateId: 1,
    templateVersion: 1,
    includedTemplate: null,
    language: 'en',
    values: {},
    signerValues: null,
    fields: [],
    signer: { name: 'Dana', email: 'dana@acme.example', phone: null },
    linkDays: 14,
    ownerSign: false,
    declineReason: null,
    sentSha256: null,
    signedSha256: null,
    identityMethod: null,
    linkedDocumentId: null,
    events: [],
    attachments: [],
    source: 'upload',
    upload: { docKind: 'contract', fileName: 'agreement.pdf', sizeBytes: 1000, pageCount: 2, sha256: 'ab'.repeat(32), pages: [{ w: 612, h: 792 }, { w: 612, h: 792 }], fields },
  };
}

const calls: { method: string; url: string; body?: any }[] = [];
let role = 'owner';
let replaceReply: () => Promise<{ status: number; body: unknown }>;

beforeEach(() => {
  calls.length = 0;
  role = 'owner';
  resetBrandCache();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : 'file'])) : undefined;
      calls.push({ method, url, body });
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/me') return json({ user: { email: 'owner@example.com', name: 'Owner', role } });
      if (url === '/api/contracts/9/upload' && method === 'PUT') return json({ contract: contract(body.fields) });
      if (url === '/api/contracts/9/upload/pdf') {
        const r = await replaceReply();
        return json(r.body, r.status);
      }
      if (url === '/api/contracts/9/send') return json({ url: 'https://ledger.test/sending/public/c/abc', whatsappUrl: 'https://wa.me/?text=x', expiresAt: '2026-12-23', emailed: true, sha256: 'cd'.repeat(32) });
      if (url === '/api/contracts/9/save-template') return json({ template: { id: 30, name: body.name, format: 'pdf' } }, 201);
      if (url === '/api/contracts/templates')
        return json({
          templates: [
            { id: 30, name: 'Our NDA', kind: 'contract', version: 1, active: true, bodyEn: '', bodyHe: '', fields: [], fieldCount: 0, usedCount: 0, updatedAt: '', format: 'pdf', pdf: { fileName: 'nda.pdf', pageCount: 3, sha256: 'ef'.repeat(32), docKind: 'contract', fieldCount: 4 } },
          ],
        });
      if (url === '/api/contracts/upload') return json({ contract: contract([]) }, 201);
      if (url === '/api/contracts/from-pdf-template') return json({ contract: contract([sig('s1', 0)]) }, 201);
      return new Response('{"error":{"code":"not_found","message":"Not found."}}', { status: 404, headers: { 'content-type': 'application/json' } });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function renderEditor(fields: UploadField[], ownerSignature = true) {
  return render(
    <PreferencesProvider persist={() => undefined}>
      <MemoryRouter>
        <ToastProvider>
          <UploadEditor data={{ contract: contract(fields), emailReady: true, ownerSignature }} />
        </ToastProvider>
      </MemoryRouter>
    </PreferencesProvider>,
  );
}

const editor = () => screen.getByTestId('upload-editor');
const sendButton = () => within(editor()).getByRole('button', { name: 'Send for signing' });

describe('R67 field editor', () => {
  it('Send stays off until a client signature field is placed, and placing one by click turns it on', async () => {
    renderEditor([]);
    await waitFor(() => expect(screen.getByTestId('page-2')).toBeTruthy());
    expect(sendButton()).toHaveProperty('disabled', true);
    expect(screen.getByTestId('send-hint').textContent).toBe('Place at least one client signature field before you send.');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    fireEvent.click(screen.getByTestId('page-2'));
    const placed = screen.getByTestId('page-2').querySelector('[data-field-kind="client_signature"]');
    expect(placed).toBeTruthy();
    expect(screen.getByText('Client signature, page 2')).toBeTruthy();
    expect(sendButton()).toHaveProperty('disabled', false);
  });

  it('adds a text box with a label, moves a field with the arrow keys, deletes it, and saves the layout', async () => {
    renderEditor([sig('s1', 0)]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Field kind' }), { target: { value: 'text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    fireEvent.click(screen.getByTestId('page-1'));
    fireEvent.change(screen.getByRole('textbox', { name: 'What the client types here' }), { target: { value: 'Company number' } });
    // Move the signature: choose it, then arrow right twice and up once.
    const box = screen.getByTestId('field-s1');
    fireEvent.click(box);
    fireEvent.keyDown(box, { key: 'ArrowRight' });
    fireEvent.keyDown(box, { key: 'ArrowRight' });
    fireEvent.keyDown(box, { key: 'ArrowUp', shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/contracts/9/upload')).toBe(true));
    const saved = calls.find((c) => c.url === '/api/contracts/9/upload')!.body;
    expect(saved.fields.find((f: UploadField) => f.id === 's1')).toMatchObject({ x: 0.12, y: 0.75 });
    expect(saved.fields.find((f: UploadField) => f.kind === 'text')).toMatchObject({ label: 'Company number', required: true, page: 0 });

    fireEvent.click(screen.getByRole('button', { name: 'Delete Client signature, page 1' }));
    expect(screen.queryByTestId('field-s1')).toBeNull();
    expect(sendButton()).toHaveProperty('disabled', true);
  });

  it('a field never leaves its page', () => {
    expect(fitField({ ...sig('a', 0), x: 0.9, y: -0.2 })).toMatchObject({ x: 0.72, y: 0 });
    expect(fitField({ ...sig('a', 0), w: 0.001 })).toMatchObject({ w: 0.02 });
  });

  it('sends after saving, and the owner saves the PDF and its fields as a template', async () => {
    renderEditor([sig('s1', 1)]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save as template' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Save as template' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Template name' }), { target: { value: 'Our NDA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }));
    await waitFor(() => expect(screen.getByText('Saved as the template Our NDA.')).toBeTruthy());
    expect(calls.find((c) => c.url === '/api/contracts/9/save-template')!.body).toEqual({ name: 'Our NDA' });

    fireEvent.click(sendButton());
    await waitFor(() => expect(screen.getByText('https://ledger.test/sending/public/c/abc')).toBeTruthy());
    const order = calls.filter((c) => c.method !== 'GET').map((c) => c.url);
    expect(order.slice(-2)).toEqual(['/api/contracts/9/upload', '/api/contracts/9/send']);
  });

  it('an assistant cannot save a template, and My signature needs a saved signature', async () => {
    role = 'assistant';
    renderEditor([sig('s1', 1)], false);
    await waitFor(() => expect(calls.some((c) => c.url === '/api/me')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Save as template' })).toBeNull();
    const kinds = within(screen.getByRole('combobox', { name: 'Field kind' })).getAllByRole('option').map((o) => o.textContent);
    expect(kinds).not.toContain('My signature');
    expect(screen.getByText('Save your signature in Settings to add a My signature field.')).toBeTruthy();
  });

  it('shows a phone the note to use a computer', () => {
    renderEditor([]);
    expect(screen.getByTestId('phone-note').textContent).toContain('Place fields on a computer.');
    expect(screen.getByTestId('phone-note').className).toContain('lg:hidden');
    expect(editor().className).toContain('hidden lg:block');
  });
});

describe('R69 replace PDF', () => {
  /** The draft after a replace: this many pages, another file unless `sha` says otherwise. */
  const replaced = (pageCount: number, fields: UploadField[], sha = 'cd'.repeat(32)) => {
    const c = contract(fields);
    return { ...c, upload: { ...c.upload!, fileName: 'new.pdf', sha256: sha, pageCount, pages: Array.from({ length: pageCount }, () => ({ w: 612, h: 792 })) } };
  };
  const ok = (cleared: number, c: ContractDetail) => async () => ({ status: 200, body: { cleared, contract: c } });
  const pick = (size = 10) => {
    const file = new File(['%PDF-1.7'], 'new.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: size });
    fireEvent.change(screen.getByLabelText('Replace PDF'), { target: { files: [file] } });
  };
  const message = () => screen.findByTestId('replace-message');
  const pages = () => screen.queryAllByTestId(/^page-\d+$/).length;

  it('takes a PDF with more pages, keeps the fields and never asks the old document for a new page', async () => {
    const opens: { url: string; asked: number[]; closed: boolean }[] = [];
    vi.mocked(openPdf).mockImplementation(async (url) => {
      const o = { url, asked: [] as number[], closed: false };
      opens.push(o);
      return { numPages: 2, page: async (n) => (o.asked.push(n), { width: 612, height: 792, render: async () => undefined }), destroy: () => void (o.closed = true) };
    });
    renderEditor([sig('s1', 0)]);
    await waitFor(() => expect(opens[0]?.asked).toEqual([1, 2]));
    replaceReply = ok(0, replaced(4, [sig('s1', 0)]));
    pick();
    expect((await message()).textContent).toBe('The PDF is replaced. Your fields stay in place.');
    expect(pages()).toBe(4);
    expect(screen.getByTestId('field-s1')).toBeTruthy();
    await waitFor(() => expect(opens[1]?.asked).toEqual([1, 2, 3, 4]));
    expect(opens[0]).toMatchObject({ asked: [1, 2], closed: true });
  });

  it('takes a PDF with fewer pages, clears the fields it has no page for and says how many', async () => {
    renderEditor([sig('s1', 0), sig('s2', 1)]);
    replaceReply = ok(1, replaced(1, [sig('s1', 0)]));
    pick();
    expect((await message()).textContent).toContain('1 fields sat on pages');
    expect(pages()).toBe(1);
    expect(screen.queryByTestId('field-s2')).toBeNull();
  });

  it('takes the same file again', async () => {
    renderEditor([sig('s1', 1)]);
    replaceReply = ok(0, replaced(2, [sig('s1', 1)], 'ab'.repeat(32)));
    pick();
    expect((await message()).textContent).toBe('The PDF is replaced. Your fields stay in place.');
    expect(pages()).toBe(2);
    await waitFor(() => expect(screen.queryByTestId('pages-loading')).toBeNull());
  });

  it('shows busy and takes no clicks while a replace runs', async () => {
    let go!: () => void;
    const gate = new Promise<void>((z) => (go = z));
    replaceReply = async () => {
      await gate;
      return { status: 200, body: { cleared: 0, contract: replaced(2, [sig('s1', 0)]) } };
    };
    renderEditor([sig('s1', 0)]);
    pick();
    expect(screen.getByTestId('pages-loading').textContent).toBe('Replacing the PDF');
    expect(editor().hasAttribute('inert')).toBe(true);
    expect(sendButton()).toHaveProperty('disabled', true);
    go();
    await message();
    expect(editor().hasAttribute('inert')).toBe(false);
  });

  it('a refused file keeps the old PDF and its fields and shows the reason', async () => {
    renderEditor([sig('s1', 1)]);
    replaceReply = async () => ({ status: 400, body: { error: { code: 'validation', message: 'Upload a PDF file.' } } });
    pick();
    expect((await message()).textContent).toBe('Upload a PDF file.');
    expect(pages()).toBe(2);
    expect(screen.getByTestId('field-s1')).toBeTruthy();
    expect(screen.getByText(/agreement\.pdf/)).toBeTruthy();
  });

  it('refuses a file over 10 MB before sending it', async () => {
    renderEditor([sig('s1', 1)]);
    pick(11 * 1024 * 1024);
    expect((await message()).textContent).toBe('This file is larger than 10 MB. Upload a smaller PDF.');
    expect(calls.some((c) => c.method !== 'GET')).toBe(false);
  });
});

describe('R67 start choice', () => {
  function renderStart() {
    return render(
      <PreferencesProvider persist={() => undefined}>
        <MemoryRouter initialEntries={['/contracts/start?clientId=4']}>
          <Routes>
            <Route path="/contracts/start" element={<StartContract />} />
            <Route path="/contracts/:id/edit" element={<p>editor open</p>} />
            <Route path="/contracts/new" element={<p>template editor</p>} />
          </Routes>
        </MemoryRouter>
      </PreferencesProvider>,
    );
  }

  it('offers a template or your own PDF, refuses a file over 10 MB, uploads one and opens the editor', async () => {
    renderStart();
    expect(screen.getByTestId('start-template').getAttribute('href')).toBe('/contracts/new?clientId=4');
    const file = screen.getByLabelText('PDF file');
    const big = new File(['x'], 'big.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    fireEvent.change(file, { target: { files: [big] } });
    expect(screen.getByText('This file is larger than 10 MB. Upload a smaller PDF.')).toBeTruthy();
    fireEvent.change(file, { target: { files: [new File(['%PDF-1.7'], 'Agreement 2027.pdf', { type: 'application/pdf' })] } });
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Agreement 2027');
    fireEvent.change(screen.getByRole('combobox', { name: 'What it is' }), { target: { value: 'work_order' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload and place fields' }));
    await waitFor(() => expect(screen.getByText('editor open')).toBeTruthy());
    expect(calls.find((c) => c.url === '/api/contracts/upload')!.body).toMatchObject({ clientId: '4', docKind: 'work_order', title: 'Agreement 2027', file: 'file' });
  });

  it('lists saved PDF templates with their badge and starts a draft from one', async () => {
    renderStart();
    await waitFor(() => expect(screen.getByTestId('pdf-templates')).toBeTruthy());
    expect(within(screen.getByTestId('pdf-templates')).getByText('PDF')).toBeTruthy();
    expect(screen.getByText(/3 pages · 4 fields/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use' }));
    await waitFor(() => expect(screen.getByText('editor open')).toBeTruthy());
    expect(calls.find((c) => c.url === '/api/contracts/from-pdf-template')!.body).toEqual({ clientId: 4, templateId: 30 });
  });
});
