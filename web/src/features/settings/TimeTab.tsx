import { useEffect, useState } from 'react';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { ErrorNote, errorText, useLoad } from '../documents/ui';
import { type Rounding, timeApi } from '../time/api';
import { ClientRates } from '../time/ClientRates';
import { ReminderCard } from '../time/ReminderCard';

const RULES: { value: Rounding; label: 'time.rounding.none' | 'time.rounding.15' | 'time.rounding.30' }[] = [
  { value: 'none', label: 'time.rounding.none' },
  { value: '15', label: 'time.rounding.15' },
  { value: '30', label: 'time.rounding.30' },
];

/** R84: Settings > Time tracking. */
export function TimeTab() {
  const t = useT();
  const toast = useToast();
  const { data, error } = useLoad(() => timeApi.options(), []);
  const [rule, setRule] = useState<Rounding | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => setRule(data?.rounding ?? null), [data]);

  async function pick(next: Rounding) {
    const before = rule;
    setRule(next);
    setFailed(null);
    try {
      await timeApi.setRounding(next);
      toast.push(t('time.rounding.saved'), 'success');
    } catch (e) {
      setRule(before);
      setFailed(errorText(e, t));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">{t('time.rounding.title')}</h2>
        <p className="mb-3 text-sm text-muted">{t('time.rounding.hint')}</p>
        <ErrorNote error={error ?? failed} />
        <div role="radiogroup" aria-label={t('time.rounding.title')} className="flex flex-col gap-1">
          {RULES.map((r) => (
            <label key={r.value} className="flex min-h-[2.75rem] items-center gap-2 text-sm md:min-h-8">
              <input type="radio" name="time-rounding" checked={rule === r.value} disabled={rule === null} onChange={() => void pick(r.value)} />
              {t(r.label)}
            </label>
          ))}
        </div>
      </div>
      <div className="border-t border-line pt-6">
        <h2 className="text-lg font-semibold text-ink">{t('time.rates.title')}</h2>
        <p className="mb-3 text-sm text-muted">{t('time.rates.hint')}</p>
        <ClientRates />
      </div>
      <div className="border-t border-line pt-6">
        <ReminderCard />
      </div>
    </div>
  );
}
