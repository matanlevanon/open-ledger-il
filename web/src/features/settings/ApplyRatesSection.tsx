import { useState } from 'react';
import { apiGet } from '../../api/client';
import { usePreferences } from '../../app/preferences';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { formatMoney } from '../../lib/money';
import { apiSend } from '../documents/api';

export interface PastPreview {
  count: number;
  byCategory: { categoryId: number | null; key: string | null; nameEn: string | null; nameHe: string | null; count: number }[];
  byYear: { year: string; recognizedBeforeMinor: number; recognizedAfterMinor: number; vatBeforeMinor: number; vatAfterMinor: number }[];
}

export const applyRatesApi = {
  preview: async () => (await apiGet<{ preview: PastPreview }>('/expenses/apply-rates')).preview,
  apply: async () => (await apiSend<{ applied: PastPreview }>('POST', '/expenses/apply-rates', { confirm: true })).applied,
};

/** R70 task 6: the new rates on past expenses. Nothing changes before the preview is confirmed. */
export function ApplyRatesSection({ patur, api = applyRatesApi }: { patur: boolean; api?: typeof applyRatesApi }) {
  const t = useT();
  const toast = useToast();
  const { locale } = usePreferences();
  const [preview, setPreview] = useState<PastPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('recognition.past.error'), 'danger');
    } finally {
      setBusy(false);
    }
  };
  const money = (minor: number) => formatMoney(minor, 'ILS');

  return (
    <section className="flex flex-col gap-2" data-testid="apply-rates">
      <h2 className="font-heading text-lg text-ink">{t('recognition.past.title')}</h2>
      <p className="text-xs text-muted">{t('recognition.past.hint')}</p>
      {!preview && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void act(async () => setPreview(await api.preview()))}
          className="self-start rounded-control border border-line px-4 py-1.5 text-sm hover:bg-surface disabled:opacity-50"
        >
          {t('recognition.past.preview')}
        </button>
      )}
      {preview && (
        <div className="flex flex-col gap-3" role="status">
          <p className="text-sm text-ink">{preview.count === 0 ? t('recognition.past.nothing') : t('recognition.past.count', { count: preview.count })}</p>
          {preview.count > 0 && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-muted">
                      <th className="py-1 pe-3 text-start">{t('recognition.past.colYear')}</th>
                      <th className="pe-3 text-start">{t('recognition.past.colTaxBefore')}</th>
                      <th className="pe-3 text-start">{t('recognition.past.colTaxAfter')}</th>
                      {!patur && <th className="pe-3 text-start">{t('recognition.past.colVatBefore')}</th>}
                      {!patur && <th className="text-start">{t('recognition.past.colVatAfter')}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.byYear.map((y) => (
                      <tr key={y.year} className="border-t border-line ltr-nums">
                        <td className="py-1 pe-3">{y.year}</td>
                        <td className="pe-3">{money(y.recognizedBeforeMinor)}</td>
                        <td className="pe-3">{money(y.recognizedAfterMinor)}</td>
                        {!patur && <td className="pe-3">{money(y.vatBeforeMinor)}</td>}
                        {!patur && <td>{money(y.vatAfterMinor)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full max-w-md text-sm">
                  <thead>
                    <tr className="text-xs text-muted">
                      <th className="py-1 pe-3 text-start">{t('recognition.past.colCategory')}</th>
                      <th className="text-start">{t('recognition.past.colCount')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.byCategory.map((c) => (
                      <tr key={c.categoryId ?? 'none'} className="border-t border-line">
                        <td className="py-1 pe-3">{(locale === 'he' ? c.nameHe : null) ?? c.nameEn ?? t('recognition.past.noCategory')}</td>
                        <td className="ltr-nums">{c.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="flex flex-wrap gap-3">
            {preview.count > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const applied = await api.apply();
                    setPreview(null);
                    toast.push(t('recognition.past.done', { count: applied.count }), 'success');
                  })
                }
                className="rounded-control bg-brand px-4 py-1.5 text-sm font-semibold text-brand-ink disabled:opacity-50"
              >
                {t('recognition.past.apply', { count: preview.count })}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => setPreview(null)} className="rounded-control border border-line px-4 py-1.5 text-sm">
              {t('recognition.past.cancel')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
