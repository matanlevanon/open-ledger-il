import { useEffect, useState } from 'react';
import { SelectField, TextField } from '../../components/fields';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { showDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { type Deadline, type VatReporting, type VatSettings, periodName, vatReportApi } from '../vat-report/api';

type Api = Pick<typeof vatReportApi, 'settings' | 'saveSettings' | 'saveReporting'>;

/** '7, 3' to [7, 3]. Null when a part is not a number of days from 1 to 30. */
export function typedDays(text: string): number[] | null {
  const days = text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
  if (days.length === 0 || days.length > 5 || days.some((d) => !Number.isInteger(d) || d < 1 || d > 30)) return null;
  return days;
}

function NextDate({ period, deadline }: { period: { from: string; to: string }; deadline: Deadline }) {
  const t = useT();
  return (
    <div className="text-sm text-ink">
      <p>
        {t('vat.card.next', { period: periodName(period), date: showDate(deadline.date) })}{' '}
        {deadline.sourceUrl && (
          <a href={deadline.sourceUrl} target="_blank" rel="noreferrer" className="text-accent-2 hover:underline">
            {t('vat.source')}
          </a>
        )}
      </p>
      {deadline.estimated && <p className="text-xs text-muted">{t('vat.estimated')}</p>}
    </div>
  );
}

const button = 'self-start rounded-control bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:opacity-90 disabled:opacity-50';
const box = 'flex flex-col gap-3 rounded-card border border-line p-4';

/** R74: Settings > Business. VAT reporting for a business that charges VAT, income tax advances for every business. */
export function VatReportingCards({ api = vatReportApi }: { api?: Api }) {
  const t = useT();
  const toast = useToast();
  const [data, setData] = useState<VatSettings | null>(null);
  const [days, setDays] = useState('');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);

  const show = (s: VatSettings) => {
    if (!s?.advance) return setData(null);
    setData(s);
    setDays(s.alertDays.join(', '));
    setRate(s.advance.rate === null ? '' : String(s.advance.rate));
  };
  useEffect(() => {
    api
      .settings()
      .then(show)
      .catch(() => setData(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  if (!data) return null;
  const { advance } = data;
  const next = advance.next;

  const run = async (save: () => Promise<VatSettings>) => {
    setBusy(true);
    try {
      show(await save());
      toast.push(t('vat.card.saved'), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('vat.card.error'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const reportingOptions = [
    { value: 'bimonthly', label: t('settings.businessType.bimonthly') },
    { value: 'monthly', label: t('settings.businessType.monthly') },
  ];

  const saveVat = () => {
    const alertDays = typedDays(days);
    if (!alertDays) {
      toast.push(t('vat.card.badDays'), 'danger');
      return;
    }
    void run(async () => {
      await api.saveReporting(data.reporting);
      return api.saveSettings({ alerts: data.alerts, alertDays, detailedTrack: data.detailedTrack });
    });
  };

  const saveAdvance = () => {
    const n = rate.trim() === '' ? null : Number(rate);
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 100)) {
      toast.push(t('recognition.rates.badPercent'), 'danger');
      return;
    }
    if (advance.on && n === null) {
      toast.push(t('vat.advance.needRate'), 'danger');
      return;
    }
    void run(() => api.saveSettings({ advance: { on: advance.on, reporting: advance.reporting, rate: n } }));
  };

  return (
    <>
      {data.chargesVat && (
        <section className={box} data-testid="vat-reporting-card">
          <div>
            <h2 className="font-heading text-lg text-ink">{t('vat.card.title')}</h2>
            <p className="text-xs text-muted">{t('vat.card.hint')}</p>
          </div>
          {data.next && <NextDate period={data.next.period} deadline={data.next.deadline} />}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label={t('settings.businessType.reportingLabel')}
              value={data.reporting}
              options={reportingOptions}
              onChange={(e) => setData({ ...data, reporting: e.target.value as VatReporting })}
            />
            <TextField label={t('vat.card.days')} hint={t('vat.card.daysHint')} dir="ltr" value={days} onChange={(e) => setDays(e.target.value)} />
          </div>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={data.alerts} onChange={(e) => setData({ ...data, alerts: e.target.checked })} />
            <span>
              {t('vat.card.alerts')}
              <span className="block text-xs text-muted">{t('vat.card.alertsHint')}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={data.detailedTrack} onChange={(e) => setData({ ...data, detailedTrack: e.target.checked })} />
            <span>
              {t('vat.card.detailed')}
              <span className="block text-xs text-muted">{t('vat.card.detailedHint')}</span>
            </span>
          </label>
          <button type="button" disabled={busy} onClick={saveVat} className={button}>
            {t('vat.card.save')}
          </button>
        </section>
      )}
      <section className={box} data-testid="advance-card">
        <div>
          <h2 className="font-heading text-lg text-ink">{t('vat.advance.title')}</h2>
          <p className="text-xs text-muted">{t('vat.advance.hint')}</p>
        </div>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" className="mt-1" checked={advance.on} onChange={(e) => setData({ ...data, advance: { ...advance, on: e.target.checked } })} />
          {t('vat.advance.on')}
        </label>
        {advance.on && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label={t('vat.advance.reporting')}
              value={advance.reporting}
              options={reportingOptions}
              onChange={(e) => setData({ ...data, advance: { ...advance, reporting: e.target.value as VatReporting } })}
            />
            <TextField label={t('vat.advance.rate')} hint={t('vat.advance.rateHint')} dir="ltr" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
          </div>
        )}
        {advance.on && next.amount !== null && (
          <div>
            <NextDate period={next.period} deadline={next.deadline} />
            <p className="text-sm text-muted">{t('vat.advance.figure', { base: formatMoney(next.baseMinor, 'ILS'), rate: String(advance.rate), amount: formatMoney(next.amount * 100, 'ILS') })}</p>
          </div>
        )}
        <button type="button" disabled={busy} onClick={saveAdvance} className={button}>
          {t('vat.card.save')}
        </button>
      </section>
    </>
  );
}
