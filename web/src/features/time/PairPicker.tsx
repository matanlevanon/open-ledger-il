import { usePreferences } from '../../app/preferences';
import { useT } from '../../i18n';
import { formatMoney } from '../../lib/money';
import { input, label } from '../documents/ui';
import { type Pair, type TimeOptions, rateFor } from './api';
import { pick } from './hours';

export interface Choice {
  clientId: number | null;
  itemId: number | null;
}

/** The last pair logged, else the only client and the first service. */
export function firstChoice(o: TimeOptions): Choice {
  return o.recent[0] ?? { clientId: o.clients.length === 1 ? o.clients[0]!.id : null, itemId: o.services[0]?.id ?? null };
}

export const complete = (c: Choice): c is Pair => c.clientId !== null && c.itemId !== null;

/** Client and hourly service. The service shows the price this client pays. */
export function PairPicker({ options, value, onChange }: { options: TimeOptions; value: Choice; onChange: (c: Choice) => void }) {
  const t = useT();
  const { locale } = usePreferences();
  const num = (v: string) => (v ? Number(v) : null);
  return (
    <>
      <label className="block min-w-0">
        <span className={label}>{t('time.client')}</span>
        <select className={input} value={value.clientId ?? ''} onChange={(e) => onChange({ ...value, clientId: num(e.target.value) })}>
          <option value="">{t('time.pickClient')}</option>
          {options.clients.map((c) => (
            <option key={c.id} value={c.id}>
              {pick(c.nameEn, c.nameHe, locale)}
            </option>
          ))}
        </select>
      </label>
      <label className="block min-w-0">
        <span className={label}>{t('time.service')}</span>
        <select className={input} value={value.itemId ?? ''} onChange={(e) => onChange({ ...value, itemId: num(e.target.value) })}>
          <option value="">{t('time.pickService')}</option>
          {options.services.map((s) => {
            const rate = rateFor(options, value.clientId ?? 0, s.id)!;
            return (
              <option key={s.id} value={s.id}>
                {t('time.serviceAtRate', { service: pick(s.nameEn, s.nameHe, locale), rate: formatMoney(rate.rateMinor, rate.currency) })}
              </option>
            );
          })}
        </select>
      </label>
    </>
  );
}
