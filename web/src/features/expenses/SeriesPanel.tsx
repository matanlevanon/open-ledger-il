import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../../i18n';
import { btnSecondary } from '../documents/ui';
import { type SeriesView, deleteSeries, getSeries } from './api';

interface Props {
  seriesId: number;
  /** The month on screen. */
  currentId: number;
  onDeleted: (result: { deleted: number[]; kept: number[] }) => void;
  load?: typeof getSeries;
  remove?: typeof deleteSeries;
}

/**
 * R75 task 3b: the monthly series an expense belongs to. Each month opens on its own. Delete the
 * series asks first and lists the months that go: months changed on their own and filed months stay.
 */
export function SeriesPanel({ seriesId, currentId, onDeleted, load = getSeries, remove = deleteSeries }: Props) {
  const t = useT();
  const [series, setSeries] = useState<SeriesView | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load(seriesId)
      .then(setSeries)
      .catch(() => setSeries(null));
  }, [seriesId, load]);

  if (!series) return null;
  const going = series.months.filter((m) => !m.edited && (m.status === 'new' || m.status === 'duplicate'));

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      onDeleted(await remove(seriesId));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('expenses.series.error'));
      setBusy(false);
    }
  };

  return (
    <section data-testid="series-panel" className="mt-6 rounded-card border border-line bg-surface p-5 shadow-card">
      <h2 className="font-heading text-lg text-ink">{t('expenses.series.title')}</h2>
      <p className="text-sm text-muted" dir="auto">
        {t('expenses.series.intro', { supplier: series.supplierName, count: series.months.length })}
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {series.months.map((m) => (
          <li key={m.id}>
            <Link
              to={`/expenses/${m.id}`}
              aria-current={m.id === currentId ? 'page' : undefined}
              className={`ltr-nums inline-flex items-center gap-1 rounded-control border px-2 py-1 text-xs ${m.id === currentId ? 'border-brand text-brand' : 'border-line text-ink'}`}
            >
              {m.date}
              {m.checkNumber && <span className="text-muted">#{m.checkNumber}</span>}
              {m.edited && <span className="font-semibold text-accent-2">{t('expenses.series.edited')}</span>}
            </Link>
          </li>
        ))}
      </ul>
      {!asking ? (
        <button type="button" className={`${btnSecondary} mt-4`} onClick={() => setAsking(true)}>
          {t('expenses.series.delete')}
        </button>
      ) : (
        <div role="alert" data-testid="series-confirm" className="mt-4 flex flex-col gap-2 rounded-md border border-danger p-3">
          <p className="text-sm text-ink">{t('expenses.series.confirm')}</p>
          <ul className="ltr-nums text-sm text-ink">
            {going.map((m) => (
              <li key={m.id}>{m.date}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={confirm} className="rounded-control bg-danger px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60">
              {t('expenses.series.confirmButton')}
            </button>
            <button type="button" className={btnSecondary} onClick={() => setAsking(false)}>
              {t('expenses.series.cancel')}
            </button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </section>
  );
}
