import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BackLink } from '../../components/BackLink';
import { DeleteButton } from '../../components/DeleteButton';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { formatMinor, formatMoney } from '../../lib/money';
import { AMOUNT_FIELDS, DEDUCTION_FIELDS, type DocKind, type Employer, FIELDS, type FieldKey, type SalaryApi, type SalaryDoc, fileUrl, salaryApi, typedMinor } from './api';
import { Annual106Difference } from './SalaryPage';

type Key = FieldKey | 'employerId' | 'period' | 'creditPoints' | 'notes';
type Form = Record<Key, string>;
const ALL_FIELDS = Object.keys(FIELDS) as FieldKey[];

function toForm(d: SalaryDoc): Form {
  const form = { employerId: d.employer_id ? String(d.employer_id) : '', period: d.period_month ?? (d.year ? String(d.year) : ''), creditPoints: d.credit_points ?? '', notes: d.notes ?? '' } as Form;
  for (const k of ALL_FIELDS) {
    const v = d[FIELDS[k]];
    form[k] = v === null || v === undefined ? '' : formatMinor(v);
  }
  return form;
}

const FIELD = 'mt-1 w-full rounded-md border p-2 text-sm text-ink';

/** R70 task 8b: one payslip or Form 106 beside its file. Fields the reader filled are marked until a person files it. */
export function SalaryReviewPage({ kind, api = salaryApi }: { kind: DocKind; api?: SalaryApi }) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const id = Number(useParams().id);
  const [doc, setDoc] = useState<SalaryDoc | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [employers, setEmployers] = useState<Employer[]>([]);
  const [newEmployer, setNewEmployer] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = (d: SalaryDoc) => {
    setDoc(d);
    setForm(toForm(d));
  };
  useEffect(() => {
    setDoc(null);
    api
      .get(kind, id)
      .then(show)
      .catch(() => setError(t('salary.review.notFound')));
    api
      .employers()
      .then(setEmployers)
      .catch(() => setEmployers([]));
    api
      .canEdit()
      .then(setCanEdit)
      .catch(() => setCanEdit(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, kind, id]);

  if (error) return <p role="alert" className="text-sm text-danger">{error}</p>;
  if (!doc || !form) return null;

  const start = toForm(doc);
  const ai = (key: Key) => doc.status === 'new' && doc.read_status === 'read' && form[key] !== '' && form[key] === start[key];
  const props = (key: Key) => ({
    className: `${FIELD} ${ai(key) ? 'border-dashed border-accent-ink bg-tile-green' : 'border-line bg-canvas'}`,
    'data-ai-filled': ai(key) || undefined,
    title: ai(key) ? t('expenses.review.aiFilledTitle') : undefined,
    value: form[key],
    disabled: !canEdit || saving,
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  const amount = (key: FieldKey) => (
    <label key={key} className="text-sm text-muted">
      {t(`salary.field.${key}`)}
      <input dir="ltr" inputMode="decimal" {...props(key)} />
    </label>
  );

  // The net check, live while typing. It warns, it never blocks.
  const minor = (key: FieldKey) => typedMinor(form[key]) ?? null;
  const [gross, net] = [minor('gross'), minor('net')];
  const expected = gross === null ? null : DEDUCTION_FIELDS.reduce((sum, k) => sum - (minor(k) ?? 0), gross);
  const netOff = kind === 'slips' && expected !== null && net !== null && Math.abs(expected - net) > 100;
  const amounts = kind === 'slips' ? AMOUNT_FIELDS : AMOUNT_FIELDS.filter((k) => !k.startsWith('ytd'));

  const save = async (status?: SalaryDoc['status']) => {
    const input: Record<string, unknown> = {
      employerId: form.employerId ? Number(form.employerId) : null,
      creditPoints: form.creditPoints.trim() || null,
      notes: form.notes.trim() || null,
      ...(kind === 'slips' ? { periodMonth: form.period || null } : { year: form.period ? Number(form.period) : null }),
      ...(status ? { status } : {}),
    };
    for (const k of [...amounts, ...DEDUCTION_FIELDS, 'net'] as FieldKey[]) {
      const value = typedMinor(form[k]);
      if (value === undefined) {
        toast.push(t('salary.review.badAmount'), 'danger');
        return;
      }
      input[k] = value;
    }
    setSaving(true);
    try {
      show(await api.save(kind, id, input));
      toast.push(t('salary.review.saved'), 'success');
      if (status === 'filed') navigate('/income/salary');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('salary.review.error'), 'danger');
    } finally {
      setSaving(false);
    }
  };

  const addEmployer = async () => {
    const name = newEmployer.trim();
    if (!name) return;
    try {
      const made = await api.addEmployer({ name });
      setEmployers([...employers, made]);
      setForm({ ...form, employerId: String(made.id) });
      setNewEmployer('');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('salary.employers.error'), 'danger');
    }
  };

  const title = t(kind === 'slips' ? 'salary.review.title' : 'salary.review.title106');
  const name = [title, form.period].filter(Boolean).join(' ');
  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-5xl">
      <BackLink to="/income/salary" />
      <h1 id="page-title" className="font-heading text-3xl text-ink">
        {title}
      </h1>
      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-card border border-line bg-canvas p-2">
          {doc.file_id ? (
            <iframe title={t('salary.review.file')} src={fileUrl(doc.file_id)} className="h-[340px] w-full rounded md:h-[600px]" />
          ) : (
            <p className="p-10 text-center text-sm text-muted">{t('salary.review.noFile')}</p>
          )}
        </div>
        <div className="flex flex-col gap-4 rounded-card border border-line bg-canvas p-6">
          {doc.status === 'new' && doc.read_status === 'read' && (
            <p data-testid="ai-legend" className="rounded-control border border-dashed border-accent-ink bg-tile-green px-3 py-2 text-sm text-ink">
              {t('salary.review.aiLegend')}
            </p>
          )}
          {doc.duplicate_of_id ? (
            <p role="status" className="rounded-md border border-line bg-band px-3 py-2 text-sm text-ink">
              {t('salary.review.duplicate', { id: doc.duplicate_of_id })}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm text-muted">
              {t('salary.review.employer')}
              <select {...props('employerId')}>
                <option value="">{t('salary.review.pick')}</option>
                {employers
                  .filter((e) => e.active || String(e.id) === form.employerId)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-sm text-muted">
              {t(kind === 'slips' ? 'salary.review.month' : 'salary.review.year')}
              <input dir="ltr" {...(kind === 'slips' ? { type: 'month' } : { inputMode: 'numeric' as const })} {...props('period')} />
            </label>
            {canEdit && (
              <div className="col-span-2 flex gap-2">
                <input
                  aria-label={t('salary.review.newEmployer')}
                  placeholder={t('salary.review.newEmployer')}
                  className="min-w-0 flex-1 rounded-md border border-line bg-canvas p-2 text-sm"
                  value={newEmployer}
                  onChange={(e) => setNewEmployer(e.target.value)}
                />
                <button type="button" onClick={() => void addEmployer()} className="rounded-control border border-line px-4 py-1.5 text-sm hover:bg-surface">
                  {t('salary.review.addEmployer')}
                </button>
              </div>
            )}
          </div>
          <fieldset>
            <legend className="text-sm font-semibold text-ink">{t('salary.review.amounts')}</legend>
            <div className="mt-2 grid grid-cols-2 gap-3">
              {amounts.map(amount)}
              <label className="text-sm text-muted">
                {t('salary.field.creditPoints')}
                <input dir="ltr" inputMode="decimal" {...props('creditPoints')} />
              </label>
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-semibold text-ink">{t('salary.review.deductions')}</legend>
            <div className="mt-2 grid grid-cols-2 gap-3">{DEDUCTION_FIELDS.map(amount)}</div>
          </fieldset>
          <div className="border-t border-line pt-3 font-semibold">{amount('net')}</div>
          {netOff && (
            <p role="status" data-testid="net-warning" className="rounded-md border border-line bg-band px-3 py-2 text-sm text-ink">
              {t('salary.review.netWarning', { expected: `⁦${formatMoney(expected, 'ILS')}⁩`, net: `⁦${formatMoney(net, 'ILS')}⁩` })}
            </p>
          )}
          {kind === 'annual' && <Annual106Difference row={doc} />}
          <label className="text-sm text-muted">
            {t('salary.review.notes')}
            <textarea rows={2} {...props('notes')} />
          </label>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-3">
              {doc.status !== 'filed' && (
                <button type="button" disabled={saving} onClick={() => void save('filed')} className="rounded-control bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:opacity-90 disabled:opacity-50">
                  {t('salary.review.file106')}
                </button>
              )}
              <button type="button" disabled={saving} onClick={() => void save()} className="rounded-control border border-line px-4 py-2 text-sm hover:bg-surface disabled:opacity-50">
                {t('salary.review.save')}
              </button>
              {doc.status !== 'new' && (
                <button type="button" disabled={saving} onClick={() => void save('new')} className="rounded-control border border-line px-4 py-2 text-sm hover:bg-surface disabled:opacity-50">
                  {t('salary.review.reopen')}
                </button>
              )}
              {doc.status === 'new' && (
                <button type="button" disabled={saving} onClick={() => void save('returned')} className="rounded-control border border-line px-4 py-2 text-sm hover:bg-surface disabled:opacity-50">
                  {t('salary.review.return')}
                </button>
              )}
              {doc.status !== 'filed' && <DeleteButton name={name} onDelete={() => api.remove(kind, id)} onDone={() => navigate('/income/salary')} />}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
