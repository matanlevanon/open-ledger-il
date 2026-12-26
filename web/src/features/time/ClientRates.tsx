import { useState } from 'react';
import { fetchMe } from '../../api/client';
import { usePreferences } from '../../app/preferences';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { currencySymbol, formatMinor, formatMoney } from '../../lib/money';
import { Card, ErrorNote, btnSecondary, errorText, input, label, useLoad } from '../documents/ui';
import { type ClientRate, type HourlyService, type TimeOptions, timeApi } from './api';
import { pick } from './hours';
import { NoServices } from './TimerBox';

/** "320" or "320.50" to minor units. */
export function parseMoney(text: string): number | null {
  const s = text.trim().replace(/,/g, '');
  return /^\d{1,9}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}

function RateRow({ clientId, service, rate, onRates }: { clientId: number; service: HourlyService; rate: ClientRate | undefined; onRates: (r: ClientRate[]) => void }) {
  const t = useT();
  const toast = useToast();
  const { locale } = usePreferences();
  const [text, setText] = useState(rate ? formatMinor(rate.rateMinor) : '');
  const [error, setError] = useState<string | null>(null);
  const name = pick(service.nameEn, service.nameHe, locale);
  async function save(rateMinor: number | null) {
    setError(null);
    try {
      onRates((await timeApi.setRate({ clientId, itemId: service.id, rateMinor })).rates);
      if (rateMinor === null) setText('');
      toast.push(t('time.rates.saved'), 'success');
    } catch (e) {
      setError(errorText(e, t));
    }
  }
  return (
    <li className="py-3">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const v = parseMoney(text);
          if (v === null) setError(t('time.rates.bad'));
          else void save(v);
        }}
      >
        <div className="min-w-0 flex-1 basis-40 self-center">
          <p className="font-semibold" dir="auto">
            {name}
          </p>
          <p className="text-sm text-muted">{t('time.rates.servicePrice', { price: formatMoney(service.rateMinor, service.currency) })}</p>
        </div>
        <label className="block w-32">
          <span className={label}>{t('time.rates.clientRate', { symbol: currencySymbol(service.currency).trim() })}</span>
          <input dir="ltr" inputMode="decimal" className={input} aria-label={t('time.rates.rateFor', { service: name })} placeholder={formatMinor(service.rateMinor)} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <button type="submit" className={btnSecondary}>
          {t('time.save')}
        </button>
        {rate && (
          <button type="button" className="min-h-[2.75rem] text-sm text-danger hover:underline md:min-h-10" onClick={() => void save(null)}>
            {t('time.rates.remove')}
          </button>
        )}
      </form>
      <ErrorNote error={error} />
    </li>
  );
}

/** A client's own hourly prices. With no `clientId` a picker comes first. */
export function ClientRates({ clientId }: { clientId?: number }) {
  const t = useT();
  const { locale } = usePreferences();
  const { data, error, setData } = useLoad(() => timeApi.options(), []);
  const [picked, setPicked] = useState<number | null>(null);
  if (error) return <ErrorNote error={error} />;
  if (!data) return null;
  if (data.services.length === 0) return <NoServices />;
  const id = clientId ?? picked;
  const withRates = new Set(data.rates.map((r) => r.clientId));
  const onRates = (rates: ClientRate[]) => setData({ ...data, rates } satisfies TimeOptions);
  return (
    <div>
      {clientId === undefined && (
        <label className="block max-w-sm">
          <span className={label}>{t('time.client')}</span>
          <select className={input} value={picked ?? ''} onChange={(e) => setPicked(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t('time.pickClient')}</option>
            {data.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {pick(c.nameEn, c.nameHe, locale)}
                {withRates.has(c.id) ? ` (${t('time.rates.own')})` : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {id !== null && (
        <ul className="divide-y divide-line">
          {data.services.map((s) => (
            <RateRow key={`${id}:${s.id}`} clientId={id} service={s} rate={data.rates.find((r) => r.clientId === id && r.itemId === s.id)} onRates={onRates} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** On the client page, for an owner of a business that has hourly services. */
export function ClientRatesCard({ clientId }: { clientId: number }) {
  const t = useT();
  const { data } = useLoad(async () => {
    const me = await fetchMe();
    return me.role === 'owner' && (await timeApi.options()).services.length > 0;
  }, [clientId]);
  if (!data) return null;
  return (
    <Card title={t('time.rates.cardTitle')}>
      <ClientRates clientId={clientId} />
    </Card>
  );
}
