import { useEffect, useRef, useState } from 'react';
import { usePreferences } from '../../app/preferences';
import { useT } from '../../i18n';
import { formatMinor } from '../../lib/money';
import { showDate } from '../../lib/dates';
import { btnDanger, btnSecondary, Card, ErrorNote, errorText, input, label } from '../documents/ui';
import { type Attachment, type AttachmentCandidate, contractsApi } from './api';

/**
 * R65: the Attachments section of a contract or work order. PDFs agreed earlier, printed after the
 * work order and the terms as Appendix A, B, C, so the signature covers them. A draft adds, renames,
 * reorders and deletes. A sent contract shows them locked.
 */
export function AttachmentsSection({
  contractId,
  ensureSaved,
  locked,
  reminder,
  attachments,
  onChange,
}: {
  contractId: number | null;
  /** Saves the draft first when it has no id yet. Null: the save failed and showed why. */
  ensureSaved?: () => Promise<number | null>;
  locked: boolean;
  reminder: string | null;
  attachments: Attachment[];
  onChange?: (list: Attachment[]) => void;
}) {
  const t = useT();
  const { locale } = usePreferences();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [candidates, setCandidates] = useState<AttachmentCandidate[] | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [titles, setTitles] = useState<Record<number, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => setTitles(Object.fromEntries(attachments.map((a) => [a.id, a.title]))), [attachments]);

  async function run(work: (id: number) => Promise<{ attachments: Attachment[] }>) {
    setError(null);
    setBusy(true);
    try {
      const id = contractId ?? (ensureSaved ? await ensureSaved() : null);
      if (id) onChange?.((await work(id)).attachments);
    } catch (e) {
      setError(errorText(e, t));
    }
    setBusy(false);
  }

  async function openPicker() {
    setError(null);
    setPicking(true);
    const id = contractId ?? (ensureSaved ? await ensureSaved() : null);
    if (!id) return setPicking(false);
    try {
      const { documents } = await contractsApi.attachmentCandidates(id);
      setCandidates(documents);
      setPick(documents.find((d) => d.ready)?.id ?? null);
    } catch (e) {
      setError(errorText(e, t));
    }
  }

  const nameOf = (a: Attachment) => (locale === 'he' ? a.nameHe : a.name);
  const move = (index: number, by: -1 | 1) => {
    const ids = attachments.map((a) => a.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + by, 0, moved!);
    void run((id) => contractsApi.reorderAttachments(id, ids));
  };

  return (
    <Card title={t('contracts.attachments.title')}>
      <div className="flex flex-col gap-3" data-testid="contract-attachments">
        <p className="text-sm text-muted">{t('contracts.attachments.note')}</p>
        {reminder && !locked && (
          <p className="rounded-md border border-line px-3 py-2 text-sm" dir="auto">
            {t('contracts.attachments.reminder', { text: reminder })}
          </p>
        )}
        {attachments.length === 0 ? (
          <p className="text-sm text-muted">{t('contracts.attachments.none')}</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {attachments.map((a, i) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-md border border-line p-2">
                <span className="w-24 shrink-0 text-sm font-semibold">{nameOf(a)}</span>
                {locked ? (
                  <span className="min-w-0 flex-1 basis-[calc(100%-7rem)] text-sm sm:basis-0" dir="auto">
                    {a.title}
                  </span>
                ) : (
                  <input
                    aria-label={t('contracts.attachments.titleOf', { name: nameOf(a) })}
                    className={`${input} min-w-0 flex-1 basis-[calc(100%-7rem)] sm:basis-0`}
                    dir="auto"
                    value={titles[a.id] ?? a.title}
                    onChange={(e) => setTitles({ ...titles, [a.id]: e.target.value })}
                    onBlur={() => {
                      const next = (titles[a.id] ?? '').trim();
                      if (next && next !== a.title) void run((id) => contractsApi.renameAttachment(id, a.id, next));
                    }}
                  />
                )}
                <span className="text-xs text-muted">{t('contracts.attachments.pages', { n: a.pageCount })}</span>
                {contractId && (
                  <a className="text-sm text-brand underline" href={contractsApi.attachmentUrl(contractId, a.id)} target="_blank" rel="noopener noreferrer">
                    {t('contracts.attachments.view')}
                  </a>
                )}
                {!locked && (
                  <span className="flex gap-1">
                    <button type="button" className={btnSecondary} disabled={busy || i === 0} aria-label={t('contracts.attachments.up', { name: nameOf(a) })} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button
                      type="button"
                      className={btnSecondary}
                      disabled={busy || i === attachments.length - 1}
                      aria-label={t('contracts.attachments.down', { name: nameOf(a) })}
                      onClick={() => move(i, 1)}
                    >
                      ↓
                    </button>
                    <button type="button" className={btnDanger} disabled={busy} onClick={() => void run((id) => contractsApi.removeAttachment(id, a.id))}>
                      {t('contracts.attachments.delete')}
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
        {locked ? (
          attachments.length > 0 && <p className="text-xs text-muted">{t('contracts.attachments.locked')}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => fileRef.current?.click()}>
                {t('contracts.attachments.upload')}
              </button>
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => void openPicker()}>
                {t('contracts.attachments.pick')}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                data-testid="attachment-file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void run((id) => contractsApi.uploadAttachment(id, file));
                }}
              />
            </div>
            <p className="text-xs text-muted">{t('contracts.attachments.uploadNote')}</p>
            {picking && (
              <div className="flex flex-col gap-2 rounded-md border border-line p-2">
                {candidates === null ? (
                  <p className="text-sm text-muted">…</p>
                ) : candidates.length === 0 ? (
                  <p className="text-sm text-muted">{t('contracts.attachments.noDocuments')}</p>
                ) : (
                  <label className="block">
                    <span className={label}>{t('contracts.attachments.pickLabel')}</span>
                    <select className={input} value={pick ?? ''} onChange={(e) => setPick(Number(e.target.value) || null)}>
                      {candidates.map((d) => (
                        <option key={d.id} value={d.id} disabled={!d.ready}>
                          {`${d.typeName}${d.number !== null ? ` ${d.number}` : ''} · ${showDate(d.date)} · ${`${d.currency} ${formatMinor(d.totalMinor)}`}${d.ready ? '' : ` · ${t('contracts.attachments.noPdf')}`}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={busy || !pick}
                    onClick={() =>
                      void run(async (id) => {
                        const res = await contractsApi.attachDocument(id, pick!);
                        setPicking(false);
                        return res;
                      })
                    }
                  >
                    {t('contracts.attachments.attach')}
                  </button>
                  <button type="button" className={btnSecondary} onClick={() => setPicking(false)}>
                    {t('contracts.attachments.cancel')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        <ErrorNote error={error} />
      </div>
    </Card>
  );
}
