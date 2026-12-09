import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { usePreferences } from '../../app/preferences';
import { BackLink, contractParent } from '../../components/BackLink';
import { BrandSelect, useBrands } from '../../components/brands';
import { useT } from '../../i18n';
import { btnPrimary, btnSecondary, Card, ErrorNote, errorText, input, label, PageTitle, useLoad } from '../documents/ui';
import { contractsApi, DOC_KINDS, type DocKind } from './api';

/** The limits the server checks, checked here first so a large file is not sent for nothing. */
export const MAX_UPLOAD_MB = 10;

/**
 * R67: a new contract starts from a template, or from your own PDF. The PDF route uploads the file,
 * makes a draft and opens the field editor. Saved PDF templates start a draft with their fields.
 */
export function StartContract() {
  const t = useT();
  const { locale } = usePreferences();
  const navigate = useNavigate();
  const clientId = Number(new URLSearchParams(useLocation().search).get('clientId'));
  const brands = useBrands();
  const templates = useLoad(() => contractsApi.templates(), []);
  const pdfTemplates = (templates.data?.templates ?? []).filter((x) => x.format === 'pdf' && x.active);
  const [file, setFile] = useState<File | null>(null);
  const [docKind, setDocKind] = useState<DocKind>('contract');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<'en' | 'he'>(locale === 'he' ? 'he' : 'en');
  const [brandId, setBrandId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function pick(f: File | null) {
    setError(null);
    if (f && f.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(t('contracts.upload.tooBig', { mb: MAX_UPLOAD_MB }));
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setFile(f);
    if (f && !title.trim()) setTitle(f.name.replace(/\.pdf$/i, ''));
  }

  async function upload() {
    if (!file) return setError(t('contracts.upload.pickFile'));
    setBusy(true);
    setError(null);
    try {
      const { contract } = await contractsApi.startUpload({ clientId, brandId, docKind, title: title.trim() || file.name, language, file });
      navigate(`/contracts/${contract.id}/edit`);
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  }

  async function fromTemplate(templateId: number) {
    setBusy(true);
    setError(null);
    try {
      const { contract } = await contractsApi.fromPdfTemplate(clientId, templateId);
      navigate(`/contracts/${contract.id}/edit`);
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-4xl">
      {clientId > 0 && <BackLink to={contractParent(clientId)} />}
      <PageTitle subtitle={t('contracts.start.sub')}>{t('contracts.start.title')}</PageTitle>
      <ErrorNote error={error} />
      <div className="grid gap-4 md:grid-cols-2">
        <Card title={t('contracts.start.fromTemplate')}>
          <p className="text-sm text-muted">{t('contracts.start.fromTemplateNote')}</p>
          <Link to={`/contracts/new?clientId=${clientId}`} className={`${btnPrimary} mt-4`} data-testid="start-template">
            {t('contracts.start.fromTemplateGo')}
          </Link>
        </Card>
        <Card title={t('contracts.start.upload')}>
          <div className="flex flex-col gap-3" data-testid="start-upload">
            <p className="text-sm text-muted">{t('contracts.start.uploadNote', { mb: MAX_UPLOAD_MB, pages: 50 })}</p>
            <label className="block">
              <span className={label}>{t('contracts.upload.file')}</span>
              <input ref={fileRef} className={input} type="file" accept="application/pdf,.pdf" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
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
              <span className={label}>{t('contracts.editor.name')}</span>
              <input className={input} dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="block">
              <span className={label}>{t('contracts.upload.language')}</span>
              <select className={input} value={language} onChange={(e) => setLanguage(e.target.value as 'en' | 'he')}>
                <option value="en">{t('contracts.editor.lang.en')}</option>
                <option value="he">{t('contracts.editor.lang.he')}</option>
              </select>
            </label>
            <BrandSelect brands={brands} value={brandId} onChange={setBrandId} label={t('contracts.editor.brand')} labelClass={label} inputClass={input} />
            <button type="button" className={btnPrimary} disabled={busy || !file || clientId <= 0} onClick={() => void upload()}>
              {t('contracts.start.uploadGo')}
            </button>
          </div>
        </Card>
      </div>
      {pdfTemplates.length > 0 && (
        <div className="mt-4">
          <Card title={t('contracts.start.pdfTemplates')}>
            <ul className="flex flex-col divide-y divide-line" data-testid="pdf-templates">
              {pdfTemplates.map((tpl) => (
                <li key={tpl.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-sm">
                    <bdi>{tpl.name}</bdi>{' '}
                    <span className="rounded bg-tile-red px-1.5 py-0.5 text-[10px] font-bold uppercase text-danger">{t('contracts.upload.pdfBadge')}</span>{' '}
                    <span className="text-xs text-muted">
                      · {t('contracts.upload.pages', { n: tpl.pdf?.pageCount ?? 0 })} · {t('contracts.upload.fieldCount', { n: tpl.pdf?.fieldCount ?? 0 })}
                    </span>
                  </span>
                  <button type="button" className={btnSecondary} disabled={busy || clientId <= 0} onClick={() => void fromTemplate(tpl.id)}>
                    {t('contracts.start.useTemplate')}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </section>
  );
}
