import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, fetchMe } from '../../api/client';
import { usePreferences } from '../../app/preferences';
import { DeleteButton } from '../../components/DeleteButton';
import { EmptyState } from '../../components/EmptyState';
import { SelectField, TextField } from '../../components/fields';
import { StatusChip } from '../../components/StatusChip';
import { useToast } from '../../components/Toast';
import { type MessageKey, useT } from '../../i18n';
import { showDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { ErrorNote, Loading, btnPrimary, btnSecondary } from '../documents/ui';
import { type VatField, type VatReport, type VatReportApi, type VatReportBody, periodName, shekels, typedAgorot, vatReportApi } from './api';

const th = 'px-2 py-2 text-start text-xs font-semibold uppercase text-muted';
const thEnd = 'px-2 py-2 text-end text-xs font-semibold uppercase text-muted';
const link = 'text-accent-2 hover:underline';
const SALE_TYPES = ['305', '320', '330'];

const ownerSignedIn = async () => (await fetchMe()).role === 'owner';

interface Props {
  today: string;
  api?: VatReportApi;
  isOwner?: () => Promise<boolean>;
}

/**
 * R74: the periodic VAT report. The figures stand in the order of the Tax Authority's form, each
 * with the form's Hebrew name and a copy button. `?period=YYYYMM` picks the period.
 */
export function VatReportPanel({ today, api = vatReportApi, isOwner = ownerSignedIn }: Props) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const period = params.get('period');
  const [body, setBody] = useState<VatReportBody | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notRegistered, setNotRegistered] = useState(false);
  const [owner, setOwner] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setNotRegistered(false);
    try {
      setBody(await api.get(period));
    } catch (err) {
      setBody(null);
      if (err instanceof ApiError && err.code === 'not_vat_registered') setNotRegistered(true);
      else setError(err instanceof Error ? err.message : t('vat.error'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, period]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    isOwner()
      .then(setOwner)
      .catch(() => setOwner(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (notRegistered) return <EmptyState title={t('vat.notRegistered')} description={t('vat.notRegisteredHint')} />;
  if (error) return <ErrorNote error={error} />;
  if (!body) return <Loading />;
  const { report, periods } = body;

  const pick = (key: string) => {
    const next = new URLSearchParams(params);
    next.set('period', key);
    setParams(next);
  };
  const options = periods.map((p) => ({ value: p.key, label: `${periodName(p)}${p.filed ? ` · ${t('vat.filedShort')}` : p.ended ? '' : ` · ${t('vat.runsNow')}`}` }));
  if (!options.some((o) => o.value === report.period.key)) options.push({ value: report.period.key, label: periodName(report.period) });

  return (
    <div className="space-y-6" data-testid="vat-report">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SelectField label={t('vat.period')} value={report.period.key} onChange={(e) => pick(e.target.value)} options={options} />
        <DueLine report={report} today={today} />
      </div>
      <Changes report={report} />
      <Warnings report={report} />
      <Figures report={report} />
      <FilingBox key={`${report.period.key}-${report.filing?.id ?? 0}`} report={report} today={today} owner={owner} api={api} reload={load} />
      <Exports report={report} />
      <Behind report={report} />
    </div>
  );
}

function DueLine({ report, today }: { report: VatReport; today: string }) {
  const t = useT();
  const { deadline, filing, period } = report;
  const late = !filing && period.ended && deadline.date < today;
  return (
    <div className="text-sm text-ink">
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip tone={filing ? 'success' : late ? 'danger' : 'neutral'}>{t(filing ? 'vat.filedShort' : late ? 'vat.late' : 'vat.notFiled')}</StatusChip>
        <span>{t('vat.dueOn', { date: showDate(deadline.date) })}</span>
        {deadline.sourceUrl && (
          <a href={deadline.sourceUrl} target="_blank" rel="noreferrer" className={link}>
            {t('vat.source')}
          </a>
        )}
      </div>
      {deadline.estimated && <p className="mt-1 text-xs text-muted">{t('vat.estimated')}</p>}
    </div>
  );
}

function Warnings({ report }: { report: VatReport }) {
  const t = useT();
  const { locale } = usePreferences();
  if (report.warnings.length === 0) return null;
  return (
    <section className="rounded-card border border-line bg-surface p-4" data-testid="vat-warnings">
      <h3 className="text-sm font-semibold text-ink">{t('vat.checks')}</h3>
      <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-ink">
        {report.warnings.map((w, i) => (
          <li key={`${w.code}-${i}`}>{locale === 'he' ? w.he : w.en}</li>
        ))}
      </ul>
    </section>
  );
}

const FIELD_KEYS: Record<VatField, MessageKey> = {
  income: 'vat.field.income',
  incomeVat: 'vat.field.incomeVat',
  exemptIncome: 'vat.field.exemptIncome',
  assetVat: 'vat.field.assetVat',
  expenseVat: 'vat.field.expenseVat',
  signedTotal: 'vat.field.signedTotal',
};

function Changes({ report }: { report: VatReport }) {
  const t = useT();
  if (report.changes.length === 0) return null;
  return (
    <section role="alert" className="rounded-card border border-danger p-4" data-testid="vat-changed">
      <h3 className="text-sm font-semibold text-danger">{t('vat.changed')}</h3>
      <p className="mt-1 text-sm text-ink">{t('vat.changedHint')}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className={th}>{t('vat.colFigure')}</th>
              <th className={thEnd}>{t('vat.colFiled')}</th>
              <th className={thEnd}>{t('vat.colNow')}</th>
              <th className={thEnd}>{t('vat.colDifference')}</th>
            </tr>
          </thead>
          <tbody>
            {report.changes.map((c) => (
              <tr key={c.field} className="border-t border-line">
                <td className="px-2 py-2">{t(FIELD_KEYS[c.field])}</td>
                <td className="ltr-nums px-2 py-2 text-end">{shekels(c.filed)}</td>
                <td className="ltr-nums px-2 py-2 text-end">{shekels(c.now)}</td>
                <td className="ltr-nums px-2 py-2 text-end">{shekels(c.now - c.filed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Figures({ report }: { report: VatReport }) {
  const t = useT();
  const toast = useToast();
  const { locale } = usePreferences();
  const copy = async (value: number) => {
    try {
      await navigator.clipboard.writeText(String(value));
      toast.push(t('vat.copied', { value: String(value) }), 'success');
    } catch {
      toast.push(t('vat.copyError'), 'danger');
    }
  };
  return (
    <section>
      <p className="text-xs text-muted">{t('vat.figuresHint')}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm" data-testid="vat-figures">
          <thead>
            <tr>
              <th className={th}>{t('vat.colFigure')}</th>
              <th className={thEnd}>{t('vat.colAmount')}</th>
              <th className={th}>
                <span className="sr-only">{t('vat.copy')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {report.lines.map((l, i) => (
              <tr key={`${l.field}-${i}`} className={`border-t border-line ${l.field === 'signedTotal' ? 'bg-surface font-semibold' : ''}`}>
                <td className="px-2 py-2.5">
                  {locale === 'he' ? l.he : l.en}
                  {locale !== 'he' && (
                    <span className="ms-2 text-xs font-normal text-muted">
                      <bdi lang="he">{l.he}</bdi>
                    </span>
                  )}
                </td>
                <td className="ltr-nums px-2 py-2.5 text-end text-ink">{shekels(l.value)}</td>
                <td className="px-2 py-1 text-end">
                  <button
                    type="button"
                    className={`${link} min-h-[2.75rem] px-2 text-xs font-normal md:min-h-0`}
                    aria-label={t('vat.copyOne', { name: locale === 'he' ? l.he : l.en })}
                    onClick={() => void copy(l.value)}
                  >
                    {t('vat.copy')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.corporateNumber && (
        <p className="mt-2 text-xs text-muted">
          {t('vat.number')} <span className="ltr-nums">{report.corporateNumber}</span>
        </p>
      )}
    </section>
  );
}

interface FilingProps {
  report: VatReport;
  today: string;
  owner: boolean;
  api: VatReportApi;
  reload: () => Promise<void>;
}

function FilingBox({ report, today, owner, api, reload }: FilingProps) {
  const t = useT();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filedOn, setFiledOn] = useState(today);
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState(report.figures.reportType === 1 ? String(report.figures.totalVat) : '');
  const [file, setFile] = useState<File | null>(null);
  const { filing, period } = report;

  if (filing) {
    return (
      <section className="rounded-card border border-line p-4" data-testid="vat-filed">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold text-ink">{t('vat.filedOn', { date: showDate(filing.filedOn) })}</p>
          {owner && <DeleteButton label={t('vat.undo')} name={t('vat.filingName', { period: periodName(period) })} onDelete={() => api.undo(filing.id)} onDone={() => void reload()} testId="vat-undo" />}
        </div>
        <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <Fact label={t('vat.reference')} value={filing.reference} ltr />
          <Fact label={t('vat.paid')} value={filing.paymentMinor === null ? null : formatMoney(filing.paymentMinor, 'ILS')} ltr />
          <Fact label={t('vat.filedBy')} value={filing.filedBy} />
        </dl>
        {filing.fileName && (
          <a href={`/api/vat-report/filings/${filing.id}/file`} target="_blank" rel="noreferrer" className={`mt-2 inline-block text-sm ${link}`}>
            {filing.fileName}
          </a>
        )}
      </section>
    );
  }
  if (!owner || !period.ended) return null;
  if (!open) {
    return (
      <button type="button" className={btnPrimary} onClick={() => setOpen(true)}>
        {t('vat.markFiled')}
      </button>
    );
  }

  const save = async () => {
    const paymentMinor = typedAgorot(amount);
    if (Number.isNaN(paymentMinor)) {
      toast.push(t('vat.badAmount'), 'danger');
      return;
    }
    setSaving(true);
    try {
      await api.file({ period: period.key, filedOn, reference: reference.trim(), paymentMinor, file });
      toast.push(t('vat.marked'), 'success');
      await reload();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('vat.error'), 'danger');
      setSaving(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4 rounded-card border border-line p-4"
      data-testid="vat-file-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className="text-sm text-muted">{t('vat.markHint')}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label={t('vat.dateFiled')} type="date" required max={today} value={filedOn} onChange={(e) => setFiledOn(e.target.value)} />
        <TextField label={t('vat.reference')} dir="ltr" maxLength={60} value={reference} onChange={(e) => setReference(e.target.value)} />
        <TextField label={t('vat.paid')} hint={t('vat.paidHint')} dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <TextField label={t('vat.file')} hint={t('vat.fileHint')} type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className={btnPrimary}>
          {t('vat.save')}
        </button>
        <button type="button" className={btnSecondary} onClick={() => setOpen(false)}>
          {t('vat.cancel')}
        </button>
      </div>
    </form>
  );
}

function Fact({ label, value, ltr = false }: { label: string; value: string | null; ltr?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className={ltr ? 'ltr-nums text-ink' : 'text-ink'}>{value}</dd>
    </div>
  );
}

function Exports({ report }: { report: VatReport }) {
  const t = useT();
  const { locale } = usePreferences();
  const base = '/api/vat-report/report';
  const query = `?period=${report.period.key}`;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      {(['pdf', 'xlsx', 'csv'] as const).map((ext) => (
        <a key={ext} href={`${base}.${ext}${query}&lang=${locale}`} className={`font-semibold ${link}`}>
          {t(`vat.download.${ext}`)}
        </a>
      ))}
      <a href={`${base}.json${query}`} className={link}>
        {t('vat.download.json')}
      </a>
    </div>
  );
}

/** The documents and expenses behind the figures. */
function Behind({ report }: { report: VatReport }) {
  const t = useT();
  const { sales, inputs, period } = report;
  const type = (code: string) => (SALE_TYPES.includes(code) ? t(`vat.type.${code}` as MessageKey) : code);
  return (
    <>
      <details className="rounded-card border border-line p-4" data-testid="vat-sales">
        <summary className="cursor-pointer text-sm font-semibold text-ink">{t('vat.salesBehind', { count: String(sales.length) })}</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>{t('vat.colDate')}</th>
                <th className={th}>{t('vat.colDocument')}</th>
                <th className={th}>{t('vat.colClient')}</th>
                <th className={thEnd}>{t('vat.colBeforeVat')}</th>
                <th className={thEnd}>{t('vat.colVat')}</th>
              </tr>
            </thead>
            <tbody>
              {sales.map((s) => (
                <tr key={s.id} className="border-t border-line">
                  <td className="ltr-nums px-2 py-2">{showDate(s.date)}</td>
                  <td className="px-2 py-2">
                    <Link to={`/income/documents/${s.id}`} className={link}>
                      {`${type(s.type)} ${s.number ?? ''}`.trim()}
                    </Link>
                  </td>
                  <td className="px-2 py-2">{s.client}</td>
                  <td className="ltr-nums px-2 py-2 text-end">{s.noRate ? t('vat.noRate') : formatMoney(s.beforeVatMinor, 'ILS')}</td>
                  <td className="ltr-nums px-2 py-2 text-end">{formatMoney(s.vatMinor, 'ILS')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Link to={`/reports?report=income&from=${period.from}&to=${period.to}`} className={`mt-3 inline-block text-sm ${link}`}>
          {t('vat.openIncome')}
        </Link>
      </details>
      <details className="rounded-card border border-line p-4" data-testid="vat-inputs">
        <summary className="cursor-pointer text-sm font-semibold text-ink">{t('vat.inputsBehind', { count: String(inputs.length) })}</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>{t('vat.colDate')}</th>
                <th className={th}>{t('vat.colSupplier')}</th>
                <th className={th}>{t('vat.colKind')}</th>
                <th className={thEnd}>{t('vat.colVatDeducted')}</th>
              </tr>
            </thead>
            <tbody>
              {inputs.map((i) => (
                <tr key={i.id} className="border-t border-line">
                  <td className="ltr-nums px-2 py-2">{showDate(i.date)}</td>
                  <td className="px-2 py-2">
                    <Link to={`/expenses/${i.id}`} className={link}>
                      {[i.supplier, i.number].filter(Boolean).join(' ') || t('vat.expense')}
                    </Link>
                  </td>
                  <td className="px-2 py-2">{t(i.asset ? 'vat.kindAsset' : 'vat.kindOther')}</td>
                  <td className="ltr-nums px-2 py-2 text-end">{i.noRate ? t('vat.noRate') : formatMoney(i.vatMinor, 'ILS')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Link to={`/reports?report=input-vat&from=${period.from}&to=${period.to}`} className={`mt-3 inline-block text-sm ${link}`}>
          {t('vat.openInputVat')}
        </Link>
      </details>
    </>
  );
}
