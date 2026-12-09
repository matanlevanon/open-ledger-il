import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchMe } from '../../api/client';
import { announceDemoSend, openDemoSigningPage, useDemoLocked } from '../../app/demo';
import { usePreferences } from '../../app/preferences';
import { BackLink, contractParent } from '../../components/BackLink';
import { BrandSelect, useBrands } from '../../components/brands';
import { DeleteButton } from '../../components/DeleteButton';
import { useT } from '../../i18n';
import { showDate } from '../../lib/dates';
import { btnDanger, btnPrimary, btnSecondary, Card, ErrorNote, errorText, input, label, PageTitle, useLoad } from '../documents/ui';
import { AttachmentsSection } from './Attachments';
import {
  type Attachment,
  type ContractDetail,
  contractsApi,
  DOC_KINDS,
  type DocKind,
  type SendResult,
  type UploadDraftInput,
  type UploadField,
  type UploadFieldKind,
  UPLOAD_FIELD_KINDS,
} from './api';
import { openPdf, type PdfDoc } from './pdfjs';
import { MAX_UPLOAD_MB } from './uploadLimits';

/** The size a new field starts at, as fractions of the page. */
const START_SIZE: Record<UploadFieldKind, { w: number; h: number }> = {
  client_signature: { w: 0.28, h: 0.06 },
  my_signature: { w: 0.28, h: 0.06 },
  client_initials: { w: 0.1, h: 0.045 },
  client_name: { w: 0.3, h: 0.035 },
  date_signed: { w: 0.18, h: 0.035 },
  text: { w: 0.3, h: 0.035 },
};
const MIN_SIZE = 0.02;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 10000) / 10000;

/** Keeps a field inside its page. */
export function fitField(f: UploadField): UploadField {
  const w = clamp(f.w, MIN_SIZE, 1);
  const h = clamp(f.h, MIN_SIZE, 1);
  return { ...f, w: round(w), h: round(h), x: round(clamp(f.x, 0, 1 - w)), y: round(clamp(f.y, 0, 1 - h)) };
}

/** A field of `kind` centered on a point of the page, inside its edges. */
export function newField(kind: UploadFieldKind, page: number, cx: number, cy: number): UploadField {
  const { w, h } = START_SIZE[kind];
  return fitField({ id: Math.random().toString(36).slice(2, 12) || 'f1', kind, page, x: cx - w / 2, y: cy - h / 2, w, h, label: kind === 'text' ? '' : null, required: kind === 'text' });
}

/** Fields in reading order: page, then top to bottom, then left to right. */
const inOrder = (fields: UploadField[]) => [...fields].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);

const BOX_COLOR: Record<UploadFieldKind, string> = {
  client_signature: 'border-blue-600 bg-blue-600/10 text-blue-800',
  client_initials: 'border-blue-600 bg-blue-600/10 text-blue-800',
  client_name: 'border-emerald-600 bg-emerald-600/10 text-emerald-800',
  date_signed: 'border-emerald-600 bg-emerald-600/10 text-emerald-800',
  text: 'border-amber-600 bg-amber-500/10 text-amber-800',
  my_signature: 'border-violet-600 bg-violet-600/10 text-violet-800',
};

type Drag = { id: string; mode: 'move' | 'resize'; startX: number; startY: number; orig: UploadField; rect: DOMRect };

/** One page of the PDF with its fields. */
function PageView({
  doc,
  index,
  size,
  fields,
  selected,
  armed,
  onPlace,
  onSelect,
  onDragStart,
  onRemove,
  pageRef,
}: {
  doc: PdfDoc | null;
  index: number;
  size: { w: number; h: number };
  fields: UploadField[];
  selected: string | null;
  armed: UploadFieldKind | null;
  onPlace: (kind: UploadFieldKind | null, cx: number, cy: number) => void;
  onSelect: (id: string | null) => void;
  onDragStart: (e: ReactPointerEvent, f: UploadField, mode: 'move' | 'resize', rect: DOMRect) => void;
  onRemove: (id: string) => void;
  pageRef: (el: HTMLDivElement | null) => void;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!doc || !canvas.current) return;
    let live = true;
    doc
      .page(index + 1)
      .then((p) => {
        if (!live || !canvas.current) return;
        const width = box.current?.clientWidth || 800;
        return p.render(canvas.current, (width / p.width) * Math.min(window.devicePixelRatio || 1, 2));
      })
      // A page still drawing when its document closes fails, and that is fine.
      .catch((e: unknown) => {
        if (live) console.error('PDF page failed to draw', e);
      });
    return () => {
      live = false;
    };
  }, [doc, index]);

  const point = (clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect();
    // No layout (a test, or a page not shown yet): the middle of the page.
    if (!r || r.width === 0 || r.height === 0) return { cx: 0.5, cy: 0.5 };
    return { cx: (clientX - r.left) / r.width, cy: (clientY - r.top) / r.height };
  };

  return (
    <div
      ref={(el) => {
        box.current = el;
        pageRef(el);
      }}
      dir="ltr"
      data-testid={`page-${index + 1}`}
      aria-label={t('contracts.upload.pageLabel', { n: index + 1 })}
      className={`relative w-full bg-white shadow ${armed ? 'cursor-crosshair' : ''}`}
      style={{ aspectRatio: `${size.w} / ${size.h}` }}
      onClick={(e) => {
        if (e.target !== e.currentTarget && !(e.target instanceof HTMLCanvasElement)) return;
        if (!armed) return onSelect(null);
        const { cx, cy } = point(e.clientX, e.clientY);
        onPlace(armed, cx, cy);
      }}
      onDragOver={(e: DragEvent) => e.preventDefault()}
      onDrop={(e: DragEvent) => {
        e.preventDefault();
        const kind = e.dataTransfer.getData('text/x-field-kind') as UploadFieldKind;
        if (!UPLOAD_FIELD_KINDS.includes(kind)) return;
        const { cx, cy } = point(e.clientX, e.clientY);
        onPlace(kind, cx, cy);
      }}
    >
      <canvas ref={canvas} className="pointer-events-auto block h-full w-full" />
      {fields.map((f) => (
        <div
          key={f.id}
          role="button"
          tabIndex={0}
          data-testid={`field-${f.id}`}
          data-field-kind={f.kind}
          aria-label={t(`contracts.upload.field.${f.kind}`)}
          aria-pressed={selected === f.id}
          className={`absolute flex select-none items-center justify-center overflow-hidden rounded border-2 text-[11px] font-semibold ${BOX_COLOR[f.kind]} ${selected === f.id ? 'ring-2 ring-offset-1' : ''} cursor-move touch-none`}
          style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(f.id);
          }}
          onPointerDown={(e) => {
            const r = box.current?.getBoundingClientRect();
            if (r) onDragStart(e, f, 'move', r);
          }}
        >
          <span className="truncate px-1">{f.kind === 'text' && f.label ? f.label : t(`contracts.upload.field.${f.kind}`)}</span>
          {selected === f.id && (
            <>
              <button
                type="button"
                aria-label={t('contracts.upload.removeField')}
                className="absolute end-0 top-0 rounded-bl bg-danger px-1 text-[10px] leading-4 text-white"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(f.id);
                }}
              >
                ×
              </button>
              <span
                aria-hidden
                data-testid={`resize-${f.id}`}
                className="absolute bottom-0 right-0 h-3 w-3 cursor-se-resize bg-current"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const r = box.current?.getBoundingClientRect();
                  if (r) onDragStart(e, f, 'resize', r);
                }}
              />
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * R67: the editor of a contract made from your own PDF. The pages on the left, fields placed on
 * them by click or drag, moved and resized by pointer or arrow keys. On the right the settings, the
 * list of fields and the buttons. Desktop only: a phone gets a note to use a computer.
 */
export function UploadEditor({ data }: { data: { contract: ContractDetail; emailReady: boolean; ownerSignature: boolean } }) {
  const t = useT();
  const { locale } = usePreferences();
  const demoLocked = useDemoLocked();
  const me = useLoad(() => fetchMe(), []);
  const brands = useBrands();
  const navigate = useNavigate();
  const c = data.contract;
  const id = c.id;
  const [upload, setUpload] = useState(c.upload!);
  const [fields, setFields] = useState<UploadField[]>(c.upload?.fields ?? []);
  const [title, setTitle] = useState(c.title);
  const [docKind, setDocKind] = useState<DocKind>(c.upload?.docKind ?? 'contract');
  const [language, setLanguage] = useState<'en' | 'he'>(c.language === 'he' ? 'he' : 'en');
  const [signer, setSigner] = useState({ name: c.signer.name ?? '', email: c.signer.email ?? '', phone: c.signer.phone ?? '' });
  const [linkDays, setLinkDays] = useState<7 | 14 | 30>(c.linkDays as 7 | 14 | 30);
  const [brandId, setBrandId] = useState<number | null>(c.brandId ?? null);
  const [attachments, setAttachments] = useState<Attachment[]>(c.attachments ?? []);
  const [selected, setSelected] = useState<string | null>(null);
  const [armed, setArmed] = useState<UploadFieldKind | null>(null);
  const [addKind, setAddKind] = useState<UploadFieldKind>('client_signature');
  // The open document with the SHA of its file, so the pages of a new PDF never draw from the old one.
  const [opened, setOpened] = useState<{ sha: string; doc: PdfDoc } | null>(null);
  const [viewError, setViewError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [replaceMsg, setReplaceMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sent, setSent] = useState<SendResult | null>(null);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const pages = useRef<(HTMLDivElement | null)[]>([]);
  const replaceRef = useRef<HTMLInputElement>(null);
  const isOwner = me.data?.role === 'owner';
  const hasClientSignature = fields.some((f) => f.kind === 'client_signature');
  const kinds = UPLOAD_FIELD_KINDS.filter((k) => k !== 'my_signature' || data.ownerSignature);

  const doc = opened?.sha === upload.sha256 ? opened.doc : null;
  const loadingPages = replacing || (!doc && !viewError);

  // The PDF, through pdf.js. The SHA in the address makes a replaced PDF load fresh.
  useEffect(() => {
    let live = true;
    let mine: PdfDoc | null = null;
    setOpened(null);
    setViewError(false);
    openPdf(`${contractsApi.uploadFileUrl(id)}?v=${upload.sha256.slice(0, 12)}`)
      .then((d) => {
        if (!live) return d.destroy();
        mine = d;
        setOpened({ sha: upload.sha256, doc: d });
      })
      .catch(() => live && setViewError(true));
    return () => {
      live = false;
      mine?.destroy();
    };
  }, [id, upload.sha256]);

  // Pointer moves and resizes, measured against the page the drag began on.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || d.rect.width === 0) return;
      const dx = (e.clientX - d.startX) / d.rect.width;
      const dy = (e.clientY - d.startY) / d.rect.height;
      const next = d.mode === 'move' ? { ...d.orig, x: d.orig.x + dx, y: d.orig.y + dy } : { ...d.orig, w: d.orig.w + dx, h: d.orig.h + dy };
      setFields((prev) => prev.map((f) => (f.id === d.id ? fitField(next) : f)));
    };
    const up = () => {
      drag.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  const place = (page: number) => (kind: UploadFieldKind | null, cx: number, cy: number) => {
    if (!kind) return;
    const f = newField(kind, page, cx, cy);
    setFields((prev) => [...prev, f]);
    setSelected(f.id);
    setArmed(null);
  };
  const remove = (fid: string) => {
    setFields((prev) => prev.filter((f) => f.id !== fid));
    setSelected((s) => (s === fid ? null : s));
  };
  const patch = (fid: string, p: Partial<UploadField>) => setFields((prev) => prev.map((f) => (f.id === fid ? fitField({ ...f, ...p }) : f)));

  // Arrow keys move the chosen field, Shift for larger steps. Delete removes it.
  function onKey(e: KeyboardEvent) {
    const f = fields.find((x) => x.id === selected);
    if (!f || (e.target as HTMLElement).closest('input, textarea, select')) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, Partial<UploadField>> = {
      ArrowLeft: { x: f.x - step },
      ArrowRight: { x: f.x + step },
      ArrowUp: { y: f.y - step },
      ArrowDown: { y: f.y + step },
    };
    if (moves[e.key]) {
      e.preventDefault();
      patch(f.id, moves[e.key]!);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove(f.id);
    } else if (e.key === 'Escape') {
      setSelected(null);
      setArmed(null);
    }
  }

  const body = (): UploadDraftInput => ({ title: title.trim(), docKind, language, signer, linkDays, brandId, fields });

  async function save(): Promise<boolean> {
    setError(null);
    try {
      const res = await contractsApi.saveUpload(id, body());
      if (res.contract.upload) setUpload(res.contract.upload);
      return true;
    } catch (e) {
      setError(errorText(e, t));
      return false;
    }
  }

  async function onSave() {
    setBusy(true);
    setNote(null);
    if (await save()) setNote(t('contracts.editor.saved'));
    setBusy(false);
  }

  async function onSend() {
    setBusy(true);
    setNote(null);
    if (await save()) {
      if (demoLocked) {
        openDemoSigningPage(id, locale);
      } else {
        try {
          setSent(await contractsApi.send(id, data.emailReady ? 'email' : 'link'));
          announceDemoSend();
        } catch (e) {
          setError(errorText(e, t));
        }
      }
    }
    setBusy(false);
  }

  async function onReplace(file: File | null) {
    if (!file) return;
    setError(null);
    setNote(null);
    setReplaceMsg(null);
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setReplaceMsg({ ok: false, text: t('contracts.upload.tooBig', { mb: MAX_UPLOAD_MB }) });
      if (replaceRef.current) replaceRef.current.value = '';
      return;
    }
    setBusy(true);
    setReplacing(true);
    setArmed(null);
    drag.current = null;
    try {
      // The layout on screen is saved first, so the server clears from what you see.
      if (await save()) {
        const res = await contractsApi.replacePdf(id, file);
        if (res.contract.upload) {
          setUpload(res.contract.upload);
          setFields(res.contract.upload.fields);
        }
        setSelected(null);
        setReplaceMsg({ ok: true, text: res.cleared > 0 ? t('contracts.upload.replacedCleared', { n: res.cleared }) : t('contracts.upload.replaced') });
      }
    } catch (e) {
      // Refused: the old PDF and its fields stay, with the reason by the button.
      setReplaceMsg({ ok: false, text: errorText(e, t) });
    }
    setReplacing(false);
    if (replaceRef.current) replaceRef.current.value = '';
    setBusy(false);
  }

  async function onSaveTemplate() {
    const name = (templateName ?? '').trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      if (await save()) {
        await contractsApi.saveAsTemplate(id, name);
        setNote(t('contracts.upload.templateSaved', { name }));
        setTemplateName(null);
      }
    } catch (e) {
      setError(errorText(e, t));
    }
    setBusy(false);
  }

  if (sent) {
    return (
      <section aria-labelledby="page-title" className="mx-auto max-w-3xl">
        <BackLink to={contractParent(c.clientId)} />
        <PageTitle>{t('contracts.sent.title')}</PageTitle>
        <Card>
          {sent.emailed && <p className="text-sm">{t('contracts.sent.emailed', { email: signer.email })}</p>}
          <p className="mt-2 break-all text-sm text-muted ltr-nums">{sent.url}</p>
          <p className="mt-1 text-sm text-muted">{t('contracts.detail.expires', { date: showDate(sent.expiresAt) })}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={btnSecondary} onClick={() => void navigator.clipboard?.writeText(sent.url).then(() => setNote(t('contracts.sent.copied')))}>
              {t('contracts.sent.copy')}
            </button>
            <a className={btnSecondary} href={sent.whatsappUrl} target="_blank" rel="noreferrer">
              {t('contracts.sent.whatsapp')}
            </a>
            <Link className={btnPrimary} to={`/contracts/${id}`}>
              {t('contracts.open')}
            </Link>
          </div>
          {note && (
            <p role="status" className="mt-2 text-sm text-muted">
              {note}
            </p>
          )}
        </Card>
      </section>
    );
  }

  const ordered = inOrder(fields);
  // While a replace runs nothing on the old PDF takes a click or a key. React 18 has no typed `inert`.
  const off = (replacing ? { inert: '' } : {}) as Record<string, string>;

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-7xl">
      <BackLink to={contractParent(c.clientId)} />
      <PageTitle subtitle={t('contracts.upload.sub', { file: upload.fileName, n: upload.pageCount })}>{t('contracts.upload.title')}</PageTitle>
      {/* A draft from an uploaded PDF deletes like any draft, on the phone too. */}
      <div className="mb-4 flex justify-end" {...off}>
        <DeleteButton name={c.title} className={btnDanger} onDelete={() => contractsApi.remove(c.id)} onDone={() => navigate(contractParent(c.clientId))} />
      </div>
      <p className="rounded-md border border-line bg-surface p-4 text-sm lg:hidden" data-testid="phone-note">
        {t('contracts.upload.useComputer')}
      </p>
      <div className="hidden lg:block" data-testid="upload-editor" aria-busy={replacing} onKeyDown={onKey} {...off}>
        <ErrorNote error={error} />
        <div className="grid grid-cols-[minmax(0,1fr)_22rem] gap-4">
          <div className="flex flex-col gap-3">
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-md border border-line bg-canvas p-2" data-testid="field-palette">
              <span className={label}>{t('contracts.upload.addField')}</span>
              <select aria-label={t('contracts.upload.fieldKind')} className={`${input} w-auto`} value={addKind} onChange={(e) => setAddKind(e.target.value as UploadFieldKind)}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {t(`contracts.upload.field.${k}`)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                draggable
                className={armed ? btnPrimary : btnSecondary}
                aria-pressed={armed !== null}
                onClick={() => setArmed(armed ? null : addKind)}
                onDragStart={(e) => e.dataTransfer.setData('text/x-field-kind', addKind)}
              >
                {t('contracts.upload.addFieldGo')}
              </button>
              <span className="text-xs text-muted">{armed ? t('contracts.upload.clickToPlace') : t('contracts.upload.placeHint')}</span>
            </div>
            <div className="flex flex-col gap-4 rounded-md bg-surface p-4">
              {viewError && (
                <p className="text-sm text-danger">
                  {t('contracts.upload.viewFailed')}{' '}
                  <a className="underline" href={contractsApi.uploadFileUrl(id)} target="_blank" rel="noreferrer">
                    {t('contracts.upload.openPdf')}
                  </a>
                </p>
              )}
              {loadingPages && (
                <p role="status" className="sticky top-16 z-10 self-center rounded-md border border-line bg-canvas px-4 py-2 text-sm" data-testid="pages-loading">
                  {t(replacing ? 'contracts.upload.replacing' : 'contracts.upload.loadingPages')}
                </p>
              )}
              {upload.pages.map((size, i) => (
                <PageView
                  key={`${upload.sha256}-${i}`}
                  doc={doc}
                  index={i}
                  size={size}
                  fields={fields.filter((f) => f.page === i)}
                  selected={selected}
                  armed={armed}
                  onPlace={place(i)}
                  onSelect={setSelected}
                  onRemove={remove}
                  onDragStart={(e, f, mode, rect) => {
                    e.preventDefault();
                    setSelected(f.id);
                    drag.current = { id: f.id, mode, startX: e.clientX, startY: e.clientY, orig: f, rect };
                  }}
                  pageRef={(el) => {
                    pages.current[i] = el;
                  }}
                />
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-4">
            <Card title={t('contracts.upload.fields')}>
              {ordered.length === 0 ? (
                <p className="text-sm text-muted">{t('contracts.upload.noFields')}</p>
              ) : (
                <ul className="flex flex-col gap-2" data-testid="field-list">
                  {ordered.map((f) => (
                    <li key={f.id} className={`rounded-md border p-2 ${selected === f.id ? 'border-accent-2' : 'border-line'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          className="text-start text-sm underline-offset-2 hover:underline"
                          onClick={() => {
                            setSelected(f.id);
                            pages.current[f.page]?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
                          }}
                        >
                          {t('contracts.upload.fieldOnPage', { field: t(`contracts.upload.field.${f.kind}`), n: f.page + 1 })}
                        </button>
                        <button type="button" className="text-xs text-danger underline" aria-label={t('contracts.upload.removeFieldOf', { field: t(`contracts.upload.field.${f.kind}`), n: f.page + 1 })} onClick={() => remove(f.id)}>
                          {t('contracts.upload.removeField')}
                        </button>
                      </div>
                      {f.kind === 'text' && (
                        <div className="mt-2 flex flex-col gap-1.5">
                          <input
                            aria-label={t('contracts.upload.textLabel')}
                            placeholder={t('contracts.upload.textLabel')}
                            className={input}
                            dir="auto"
                            maxLength={80}
                            value={f.label ?? ''}
                            onChange={(e) => setFields((prev) => prev.map((x) => (x.id === f.id ? { ...x, label: e.target.value } : x)))}
                          />
                          <label className="flex items-center gap-2 text-xs">
                            <input type="checkbox" checked={f.required} onChange={(e) => setFields((prev) => prev.map((x) => (x.id === f.id ? { ...x, required: e.target.checked } : x)))} />
                            {t('contracts.templates.required')}
                          </label>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-muted">{t('contracts.upload.keysHint')}</p>
            </Card>
            <Card>
              <div className="flex flex-col gap-3">
                <label className="block">
                  <span className={label}>{t('contracts.editor.name')}</span>
                  <input className={input} dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} />
                </label>
                <label className="block">
                  <span className={label}>{t('contracts.upload.kind')}</span>
                  <select className={input} value={docKind} onChange={(e) => setDocKind(e.target.value as DocKind)}>
                    {DOC_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(`contracts.upload.kind.${k}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={label}>{t('contracts.upload.language')}</span>
                  <select className={input} value={language} onChange={(e) => setLanguage(e.target.value as 'en' | 'he')}>
                    <option value="en">{t('contracts.editor.lang.en')}</option>
                    <option value="he">{t('contracts.editor.lang.he')}</option>
                  </select>
                </label>
                <BrandSelect brands={brands} value={brandId} onChange={setBrandId} label={t('contracts.editor.brand')} labelClass={label} inputClass={input} />
                <fieldset className="flex flex-col gap-2">
                  <legend className={label}>{t('contracts.editor.signer')}</legend>
                  <input aria-label={t('contracts.editor.signerName')} placeholder={t('contracts.editor.signerName')} className={input} dir="auto" value={signer.name} onChange={(e) => setSigner({ ...signer, name: e.target.value })} />
                  <input aria-label={t('contracts.editor.signerEmail')} placeholder={t('contracts.editor.signerEmail')} className={input} type="email" value={signer.email} onChange={(e) => setSigner({ ...signer, email: e.target.value })} />
                  <input aria-label={t('contracts.editor.signerPhone')} placeholder={t('contracts.editor.signerPhone')} className={input} type="tel" value={signer.phone} onChange={(e) => setSigner({ ...signer, phone: e.target.value })} />
                </fieldset>
                <label className="block">
                  <span className={label}>{t('contracts.editor.linkDays')}</span>
                  <select className={input} value={linkDays} onChange={(e) => setLinkDays(Number(e.target.value) as 7 | 14 | 30)}>
                    {[7, 14, 30].map((n) => (
                      <option key={n} value={n}>
                        {t('contracts.editor.days', { n })}
                      </option>
                    ))}
                  </select>
                </label>
                {!data.ownerSignature && <p className="text-xs text-muted">{t('contracts.upload.noMySignature')}</p>}
                <div className="flex flex-wrap gap-2">
                  <label className={`${btnSecondary} ${busy ? 'cursor-default opacity-50' : 'cursor-pointer'}`} aria-busy={replacing}>
                    {t(replacing ? 'contracts.upload.replacing' : 'contracts.upload.replace')}
                    <input ref={replaceRef} type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy} onChange={(e) => void onReplace(e.target.files?.[0] ?? null)} />
                  </label>
                  {isOwner && templateName === null && (
                    <button type="button" className={btnSecondary} disabled={busy} onClick={() => setTemplateName(title)}>
                      {t('contracts.upload.saveTemplate')}
                    </button>
                  )}
                </div>
                {replaceMsg && (
                  <p role={replaceMsg.ok ? 'status' : 'alert'} className={`text-sm ${replaceMsg.ok ? 'text-muted' : 'text-danger'}`} data-testid="replace-message">
                    {replaceMsg.text}
                  </p>
                )}
                {isOwner && templateName !== null && (
                  <div className="flex flex-col gap-2 rounded-md border border-line p-2">
                    <label className="block">
                      <span className={label}>{t('contracts.upload.templateName')}</span>
                      <input className={input} dir="auto" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
                    </label>
                    <div className="flex gap-2">
                      <button type="button" className={btnPrimary} disabled={busy || !templateName.trim()} onClick={() => void onSaveTemplate()}>
                        {t('contracts.upload.saveTemplateGo')}
                      </button>
                      <button type="button" className={btnSecondary} onClick={() => setTemplateName(null)}>
                        {t('contracts.templates.cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
        <div className="mt-4">
          <AttachmentsSection contractId={id} locked={false} reminder={c.attachmentReminder ?? null} attachments={attachments} onChange={setAttachments} />
        </div>
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-muted" data-testid="send-hint">
            {hasClientSignature ? (demoLocked ? t('demo.signingNote') : t(data.emailReady ? 'contracts.editor.sendNote' : 'contracts.editor.sendNoteNoEmail', { n: linkDays })) : t('contracts.upload.needSignature')}
          </span>
          <div className="flex gap-2">
            {note && (
              <span role="status" className="self-center text-sm text-muted">
                {note}
              </span>
            )}
            {selected && (
              <button type="button" className={btnDanger} onClick={() => remove(selected)}>
                {t('contracts.upload.removeSelected')}
              </button>
            )}
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => void onSave()}>
              {t('contracts.editor.saveDraft')}
            </button>
            <button type="button" className={btnPrimary} disabled={busy || !hasClientSignature} onClick={() => void onSend()}>
              {demoLocked ? t('demo.signingPreview') : data.emailReady ? t('contracts.editor.send') : t('contracts.editor.makeLink')}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
