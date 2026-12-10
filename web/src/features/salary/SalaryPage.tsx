import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DeleteButton } from '../../components/DeleteButton';
import { StatusChip, type ChipTone } from '../../components/StatusChip';
import { useToast } from '../../components/Toast';
import { TextField } from '../../components/fields';
import { useT } from '../../i18n';
import { formatMoney } from '../../lib/money';
import { type Employer, type SalaryApi, type SalaryDoc, type SalaryStatus, salaryApi } from './api';

const TONE: Record<SalaryStatus, ChipTone> = { new: 'brand', filed: 'success', returned: 'warning' };
const ACCEPT = 'application/pdf,image/*';

function UploadButton({ label, primary, multiple, camera, disabled, onFiles }: { label: string; primary?: boolean; multiple?: boolean; camera?: boolean; disabled: boolean; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <label className={`cursor-pointer rounded-control px-4 py-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-accent-2 ${primary ? 'bg-brand text-brand-ink hover:opacity-90' : 'border border-brand text-brand hover:bg-band'}`}>
      {label}
      <input
        ref={input}
        type="file"
        className="sr-only"
        multiple={multiple}
        disabled={disabled}
        accept={camera ? 'image/*' : ACCEPT}
        {...(camera ? { capture: 'environment' as const } : {})}
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          if (input.current) input.current.value = '';
        }}
      />
    </label>
  );
}

/** R70 task 8b: the payslips of one tax year, the Form 106 of each employer, and the employers. */
export function SalaryPage({ api = salaryApi, thisYear = new Date().getFullYear() }: { api?: SalaryApi; thisYear?: number }) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const [year, setYear] = useState(thisYear);
  const [slips, setSlips] = useState<SalaryDoc[]>([]);
  const [annual, setAnnual] = useState<SalaryDoc[]>([]);
  const [employers, setEmployers] = useState<Employer[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, a, e] = await Promise.all([api.slips(year), api.annual(year), api.employers()]);
      setSlips(s);
      setAnnual(a);
      setEmployers(e);
      setError(null);
    } catch {
      setError(t('salary.loadError'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, year]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    api
      .canEdit()
      .then(setCanEdit)
      .catch(() => setCanEdit(false));
  }, [api]);

  const upload = async (files: File[], kind: 'slips' | 'annual') => {
    if (!files.length) return;
    setBusy(true);
    const done: SalaryDoc[] = [];
    try {
      for (const file of files) {
        if (kind === 'slips') done.push(await api.uploadSlip(file));
        else {
          const { annual: row, duplicateOf } = await api.uploadAnnual(file);
          if (duplicateOf !== null) toast.push(t('salary.annual.duplicate'), 'danger');
          done.push(row);
        }
      }
      if (done.some((d) => d.read_status === 'failed')) toast.push(t('salary.unread'), 'danger');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('salary.uploadError'), 'danger');
    } finally {
      setBusy(false);
    }
    // One file opens at once for review. More than one stays on the list.
    if (done.length === 1 && files.length === 1) navigate(kind === 'slips' ? `/income/salary/${done[0]!.id}` : `/income/salary/106/${done[0]!.id}`);
    else await load();
  };

  const money = (minor: number | null | undefined): ReactNode => (minor === null || minor === undefined ? '-' : <span dir="ltr">{formatMoney(minor, 'ILS')}</span>);

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="page-title" className="font-heading text-3xl text-ink">
          {t('salary.title')}
        </h1>
        <label className="flex items-center gap-2 text-sm text-muted">
          {t('salary.year')}
          <select className="rounded-md border border-line bg-canvas px-2 py-1 text-sm text-ink" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((back) => (
              <option key={back} value={thisYear - back}>
                {thisYear - back}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-muted">{t('salary.intro')}</p>
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}

      {canEdit && (
        <div
          data-testid="salary-drop"
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (!busy) void upload(Array.from(e.dataTransfer.files), 'slips');
          }}
          className={`mt-6 flex flex-wrap items-center gap-3 rounded-card border border-dashed p-5 ${over ? 'border-brand bg-band' : 'border-line bg-surface'}`}
        >
          <p className="min-w-0 flex-1 text-sm text-muted">{busy ? t('salary.uploading') : t('salary.drop')}</p>
          <UploadButton primary multiple disabled={busy} label={t('salary.uploadSlip')} onFiles={(f) => void upload(f, 'slips')} />
          <UploadButton camera disabled={busy} label={t('salary.camera')} onFiles={(f) => void upload(f, 'slips')} />
        </div>
      )}

      <h2 className="mt-8 font-heading text-lg text-ink">{t('salary.slips')}</h2>
      {slips.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t('salary.noSlips')}</p>
      ) : (
        <div className="mt-2 overflow-x-auto rounded-card border border-line">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted">
                {(['month', 'employer', 'gross', 'net', 'status'] as const).map((c) => (
                  <th key={c} className="px-4 py-2 text-start">
                    {t(`salary.col.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slips.map((s) => (
                <tr key={s.id} className="border-t border-line">
                  <td className="px-4 py-2">
                    <Link to={`/income/salary/${s.id}`} className="font-medium text-brand hover:underline">
                      <span className="ltr-nums">{s.period_month ?? t('salary.noMonth')}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-ink">{s.employer_name ?? t('salary.noEmployer')}</td>
                  <td className="px-4 py-2 ltr-nums">{money(s.gross_minor)}</td>
                  <td className="px-4 py-2 ltr-nums">{money(s.net_minor)}</td>
                  <td className="px-4 py-2">
                    <StatusChip tone={s.duplicate_of_id ? 'warning' : TONE[s.status]}>{s.duplicate_of_id ? t('salary.duplicate') : t(`salary.status.${s.status}`)}</StatusChip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg text-ink">{t('salary.annual.title')}</h2>
          <p className="text-xs text-muted">{t('salary.annual.hint')}</p>
        </div>
        {canEdit && <UploadButton disabled={busy} label={t('salary.upload106')} onFiles={(f) => void upload(f.slice(0, 1), 'annual')} />}
      </div>
      {annual.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t('salary.annual.none')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line rounded-card border border-line">
          {annual.map((a) => (
            <li key={a.id} className="px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <Link to={`/income/salary/106/${a.id}`} className="font-medium text-brand hover:underline">
                  <span className="ltr-nums">{a.year ?? t('salary.noMonth')}</span> · {a.employer_name ?? t('salary.noEmployer')}
                </Link>
                <span className="ms-auto ltr-nums">{money(a.gross_minor)}</span>
                <StatusChip tone={TONE[a.status]}>{t(`salary.status.${a.status}`)}</StatusChip>
              </div>
              <Annual106Difference row={a} />
            </li>
          ))}
        </ul>
      )}

      <EmployersSection employers={employers} canEdit={canEdit} api={api} onChange={load} />
    </section>
  );
}

/** The form against the payslips it replaces. */
export function Annual106Difference({ row }: { row: SalaryDoc }) {
  const t = useT();
  if (!row.slips?.count || !row.difference) return null;
  const money = (minor: number | null) => (minor === null ? '-' : `⁦${formatMoney(minor, 'ILS')}⁩`);
  return (
    <p className="mt-1 text-xs text-muted" data-testid="difference-106">
      {t('salary.annual.compare', { count: row.slips.count, taxable: money(row.difference.taxableMinor), tax: money(row.difference.incomeTaxMinor) })}
    </p>
  );
}

const EMPTY = { name: '', taxFileNumber: '', companyId: '' };

function EmployersSection({ employers, canEdit, api, onChange }: { employers: Employer[]; canEdit: boolean; api: SalaryApi; onChange: () => Promise<void> }) {
  const t = useT();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setForm(EMPTY);
      setEditing(null);
      await onChange();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('salary.employers.error'), 'danger');
    }
  };
  const save = () => {
    const name = form.name.trim();
    if (!name) return;
    const input = { name, taxFileNumber: form.taxFileNumber.trim() || null, companyId: form.companyId.trim() || null };
    void act(() => (editing === null ? api.addEmployer(input) : api.saveEmployer(editing, input)));
  };

  return (
    <>
      <h2 className="mt-8 font-heading text-lg text-ink">{t('salary.employers.title')}</h2>
      <p className="text-xs text-muted">{t('salary.employers.hint')}</p>
      {employers.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-card border border-line">
          {employers.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <span className={e.active ? 'text-ink' : 'text-muted'}>{e.name}</span>
              {e.tax_file_number && <span className="text-xs text-muted ltr-nums">{e.tax_file_number}</span>}
              {!e.active && <StatusChip tone="neutral">{t('salary.employers.off')}</StatusChip>}
              {canEdit && (
                <span className="ms-auto flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className="text-sm text-accent-2 hover:underline"
                    onClick={() => {
                      setEditing(e.id);
                      setForm({ name: e.name, taxFileNumber: e.tax_file_number ?? '', companyId: e.company_id ?? '' });
                    }}
                  >
                    {t('salary.employers.edit')}
                  </button>
                  <button type="button" className="text-sm text-accent-2 hover:underline" onClick={() => void act(() => api.saveEmployer(e.id, { active: !e.active }))}>
                    {e.active ? t('salary.employers.switchOff') : t('salary.employers.switchOn')}
                  </button>
                  <DeleteButton
                    name={e.name}
                    onDelete={() => api.removeEmployer(e.id)}
                    onDone={() => void onChange()}
                    onSwitchOff={async () => {
                      await api.saveEmployer(e.id, { active: false });
                      await onChange();
                    }}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="mt-3 grid grid-cols-1 items-end gap-3 sm:grid-cols-4">
          <TextField label={t('salary.employers.name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextField label={t('salary.employers.taxFile')} dir="ltr" value={form.taxFileNumber} onChange={(e) => setForm({ ...form, taxFileNumber: e.target.value })} />
          <TextField label={t('salary.employers.companyId')} dir="ltr" value={form.companyId} onChange={(e) => setForm({ ...form, companyId: e.target.value })} />
          <div className="flex gap-2">
            <button type="button" onClick={save} className="rounded-control border border-brand px-4 py-2 text-sm font-semibold text-brand hover:bg-band">
              {editing === null ? t('salary.employers.add') : t('salary.employers.save')}
            </button>
            {editing !== null && (
              <button
                type="button"
                className="rounded-control border border-line px-4 py-2 text-sm"
                onClick={() => {
                  setEditing(null);
                  setForm(EMPTY);
                }}
              >
                {t('salary.employers.cancel')}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
