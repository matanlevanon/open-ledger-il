import { useEffect, useState } from 'react';
import { usePreferences } from '../../app/preferences';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { ErrorNote, btnPrimary, errorText, input, label, useLoad } from '../documents/ui';
import { type Reminder, timeApi } from './api';
import { dayName } from './hours';

const QUARTERS = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

/** Each person's own end of day email. Off until they turn it on. */
export function ReminderCard() {
  const t = useT();
  const toast = useToast();
  const { locale } = usePreferences();
  const { data, error } = useLoad(() => timeApi.reminder(), []);
  const [form, setForm] = useState<Reminder | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => setForm(data), [data]);

  async function save(next: Reminder) {
    setBusy(true);
    setFailed(null);
    try {
      setForm(await timeApi.setReminder(next));
      toast.push(t(next.enabled ? 'time.reminder.savedOn' : 'time.reminder.savedOff'), 'success');
    } catch (e) {
      setFailed(errorText(e, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-settings-section="reminder">
      <h2 className="text-lg font-semibold text-ink">{t('time.reminder.title')}</h2>
      <p className="mb-3 text-sm text-muted">{t('time.reminder.hint')}</p>
      <ErrorNote error={error ?? failed} />
      {form && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save(form);
          }}
        >
          <label className="flex min-h-[2.75rem] items-center gap-2 text-sm md:min-h-0">
            <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
            {t('time.reminder.on')}
          </label>
          {form.enabled && (
            <>
              <label className="block w-32">
                <span className={label}>{t('time.time')}</span>
                <select dir="ltr" className={input} value={form.at} onChange={(e) => setForm({ ...form, at: e.target.value })}>
                  {QUARTERS.map((q) => (
                    <option key={q}>{q}</option>
                  ))}
                </select>
              </label>
              <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
                <legend className={`${label} mb-1`}>{t('time.reminder.days')}</legend>
                {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                  <label key={d} className="flex min-h-[2.75rem] items-center gap-2 text-sm md:min-h-0">
                    <input type="checkbox" checked={form.days.includes(d)} onChange={(e) => setForm({ ...form, days: e.target.checked ? [...form.days, d].sort() : form.days.filter((x) => x !== d) })} />
                    {dayName(d, locale)}
                  </label>
                ))}
              </fieldset>
            </>
          )}
          <div>
            <button type="submit" className={btnPrimary} disabled={busy}>
              {t('time.save')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
