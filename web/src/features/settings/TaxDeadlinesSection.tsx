import { useEffect, useState } from 'react';
import { DeleteButton } from '../../components/DeleteButton';
import { SelectField, TextField } from '../../components/fields';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { showDate } from '../../lib/dates';
import { DEADLINE_KINDS, type DeadlineKind, type DeadlinesBody, type TaxDeadline, monthOf, vatReportApi } from '../vat-report/api';

type Api = Pick<typeof vatReportApi, 'deadlines' | 'addDeadline' | 'saveDeadline' | 'deleteDeadline'>;

interface Form {
  id: number | null;
  year: string;
  month: string;
  kind: DeadlineKind;
  dueDate: string;
  sourceUrl: string;
  publishedOn: string;
}

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

const formOf = (d: TaxDeadline): Form => ({
  id: d.id,
  year: d.period.slice(0, 4),
  month: d.period.slice(4),
  kind: d.kind,
  dueDate: d.due_date,
  sourceUrl: d.source_url ?? '',
  publishedOn: d.published_on ?? '',
});

/** R74: the dates the Tax Authority publishes each year. Everyone reads them, a Ledger admin edits them. */
export function TaxDeadlinesSection({ api = vatReportApi }: { api?: Api }) {
  const t = useT();
  const toast = useToast();
  const [body, setBody] = useState<DeadlinesBody | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  const load = (year?: number) =>
    api
      .deadlines(year)
      .then((b) => setBody(Array.isArray(b?.deadlines) ? b : null))
      .catch(() => setBody(null));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  if (!body) return null;
  const { canEdit } = body;
  const thisYear = new Date().getFullYear();
  const years = [...new Set([...body.years, body.year, thisYear, thisYear + 1])].sort((a, b) => b - a);

  const save = async (f: Form) => {
    setBusy(true);
    const input = { period: `${f.year}${f.month}`, kind: f.kind, dueDate: f.dueDate, sourceUrl: f.sourceUrl.trim() || null, publishedOn: f.publishedOn || null };
    try {
      setBody(await (f.id === null ? api.addDeadline(input) : api.saveDeadline(f.id, input)));
      setForm(null);
      toast.push(t('vat.card.saved'), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('vat.card.error'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-2" data-testid="tax-deadlines">
      <h2 className="font-heading text-lg text-ink">{t('vat.deadlines.title')}</h2>
      <p className="text-xs text-muted">
        {t('vat.deadlines.hint')} {!canEdit && t('vat.deadlines.readOnly')}
      </p>
      <label className="flex items-center gap-2 text-sm text-muted">
        {t('vat.deadlines.year')}
        <select className="rounded-md border border-line bg-canvas px-2 py-1 text-sm text-ink" value={body.year} onChange={(e) => void load(Number(e.target.value))}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </label>
      {body.deadlines.length === 0 ? (
        <p className="text-sm text-muted">{t('vat.deadlines.empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-muted">
                <th className="py-2 pe-3 text-start">{t('vat.deadlines.month')}</th>
                <th className="pe-3 text-start">{t('vat.deadlines.kind')}</th>
                <th className="pe-3 text-start">{t('vat.deadlines.date')}</th>
                <th className="pe-3 text-start">{t('vat.deadlines.sourceUrl')}</th>
                <th className="text-start">
                  <span className="sr-only">{t('vat.deadlines.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {body.deadlines.map((d) => {
                const name = `${t(`vat.kind.${d.kind}`)} ${monthOf(d.period)}`;
                return (
                  <tr key={d.id} className="border-t border-line">
                    <td className="ltr-nums py-2 pe-3">{monthOf(d.period)}</td>
                    <td className="pe-3">{t(`vat.kind.${d.kind}`)}</td>
                    <td className="ltr-nums pe-3">{showDate(d.due_date)}</td>
                    <td className="pe-3">
                      {d.source_url && (
                        <a href={d.source_url} target="_blank" rel="noreferrer" className="text-accent-2 hover:underline">
                          {t('vat.source')}
                        </a>
                      )}
                    </td>
                    <td>
                      {canEdit && (
                        <span className="flex gap-3">
                          <button type="button" className="text-sm text-accent-2 hover:underline" aria-label={t('vat.deadlines.editOne', { name })} onClick={() => setForm(formOf(d))}>
                            {t('vat.deadlines.edit')}
                          </button>
                          <DeleteButton name={name} onDelete={() => api.deleteDeadline(d.id)} onDone={() => void load(body.year)} />
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && !form && (
        <button
          type="button"
          className="self-start rounded-control border border-line px-3 py-1.5 text-xs hover:bg-surface"
          onClick={() => setForm({ id: null, year: String(body.year), month: '01', kind: 'vat_periodic', dueDate: '', sourceUrl: '', publishedOn: '' })}
        >
          {t('vat.deadlines.add')}
        </button>
      )}
      {canEdit && form && (
        <form
          className="flex flex-col gap-3 rounded-card border border-line p-4"
          data-testid="deadline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save(form);
          }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label={t('vat.deadlines.month')}
              hint={t('vat.deadlines.monthHint')}
              value={form.month}
              options={MONTHS.map((m) => ({ value: m, label: `${m}/${form.year}` }))}
              onChange={(e) => setForm({ ...form, month: e.target.value })}
            />
            <SelectField
              label={t('vat.deadlines.kind')}
              value={form.kind}
              options={DEADLINE_KINDS.map((k) => ({ value: k, label: t(`vat.kind.${k}`) }))}
              onChange={(e) => setForm({ ...form, kind: e.target.value as DeadlineKind })}
            />
            <TextField label={t('vat.deadlines.date')} type="date" required value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            <TextField label={t('vat.deadlines.published')} type="date" value={form.publishedOn} onChange={(e) => setForm({ ...form, publishedOn: e.target.value })} />
            <TextField label={t('vat.deadlines.sourceUrl')} type="url" dir="ltr" value={form.sourceUrl} onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-control bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:opacity-90 disabled:opacity-50">
              {t('vat.card.save')}
            </button>
            <button type="button" className="rounded-control border border-line px-4 py-2 text-sm hover:bg-surface" onClick={() => setForm(null)}>
              {t('vat.cancel')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
