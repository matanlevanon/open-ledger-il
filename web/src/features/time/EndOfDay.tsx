import { useRef, useState } from 'react';
import { usePreferences } from '../../app/preferences';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { ErrorNote, btnPrimary, btnSecondary, errorText, input, label } from '../documents/ui';
import { type TimeOptions, rateFor, timeApi } from './api';
import { hoursAmount, moneyByCurrency, parseHours, pick, showHours } from './hours';
import { type Choice, PairPicker, complete } from './PairPicker';

interface Row extends Choice {
  key: number;
  hours: string;
  note: string;
  billable: boolean;
  /** Came from the last clients, so its client and service show as text. */
  fixed: boolean;
}

/** The whole day on one form: the clients worked on lately, hours, a note, one Save. Empty lines are skipped. */
export function EndOfDay({ options, date, onSaved }: { options: TimeOptions; date: string; onSaved: () => void }) {
  const t = useT();
  const toast = useToast();
  const { locale } = usePreferences();
  const next = useRef(1);
  const row = (c: Choice, fixed: boolean): Row => ({ ...c, key: next.current++, hours: '', note: '', billable: true, fixed });
  const start = () => {
    const recent = options.recent.slice(0, 4).map((p) => row(p, true));
    return recent.length > 0 ? recent : [row({ clientId: null, itemId: options.services[0]?.id ?? null }, false)];
  };
  const [rows, setRows] = useState<Row[]>(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<number[]>([]);
  const set = (key: number, patch: Partial<Row>) => {
    setBad((b) => b.filter((k) => k !== key));
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const filled = rows.filter((r) => r.hours.trim() !== '');
  const priced = filled.map((r) => {
    const minutes = parseHours(r.hours) ?? 0;
    const rate = complete(r) ? rateFor(options, r.clientId, r.itemId) : null;
    return { minutes, currency: rate?.currency ?? 'ILS', amountMinor: rate && r.billable ? hoursAmount(minutes, rate.rateMinor) : 0 };
  });
  const total = priced.reduce((s, p) => s + p.minutes, 0);
  const money = moneyByCurrency(priced);

  async function save() {
    const wrong = filled.filter((r) => !complete(r) || parseHours(r.hours) === null).map((r) => r.key);
    setBad(wrong);
    if (wrong.length > 0) return setError(t('time.fixLines'));
    if (filled.length === 0) return setError(t('time.nothingTyped'));
    setBusy(true);
    setError(null);
    try {
      await timeApi.add(date, filled.map((r) => ({ clientId: r.clientId!, itemId: r.itemId!, minutes: parseHours(r.hours)!, note: r.note.trim() || null, billable: r.billable })));
      toast.push(t('time.daySaved'), 'success');
      setRows(start());
      onSaved();
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className="text-sm text-muted">{t('time.dayHint')}</p>
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const client = options.clients.find((c) => c.id === r.clientId);
          const service = options.services.find((s) => s.id === r.itemId);
          const isBad = bad.includes(r.key);
          return (
            <li key={r.key} className="grid items-end gap-3 py-3 sm:grid-cols-[1.4fr_7rem_1.6fr_auto]">
              {r.fixed ? (
                <div className="min-w-0 self-center">
                  <p className="truncate font-semibold" dir="auto">
                    {pick(client?.nameEn ?? null, client?.nameHe ?? null, locale)}
                  </p>
                  <p className="truncate text-sm text-muted" dir="auto">
                    {pick(service?.nameEn ?? null, service?.nameHe ?? null, locale)}
                  </p>
                </div>
              ) : (
                <div className="grid min-w-0 gap-2">
                  <PairPicker options={options} value={r} onChange={(c) => set(r.key, c)} />
                </div>
              )}
              <label className="block">
                <span className={label}>{t('time.hours')}</span>
                <input dir="ltr" placeholder="1:30" className={`${input} ${isBad ? '!border-danger' : ''}`} aria-invalid={isBad} value={r.hours} onChange={(e) => set(r.key, { hours: e.target.value })} />
              </label>
              <label className="block">
                <span className={label}>{t('time.note')}</span>
                <input dir="auto" className={input} maxLength={500} value={r.note} onChange={(e) => set(r.key, { note: e.target.value })} />
              </label>
              <div className="flex min-h-[2.75rem] items-center gap-4">
                <label className="flex items-center gap-2 whitespace-nowrap text-sm">
                  <input type="checkbox" checked={r.billable} onChange={(e) => set(r.key, { billable: e.target.checked })} />
                  {t('time.billable')}
                </label>
                <button type="button" className="text-sm text-danger hover:underline" onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}>
                  {t('time.removeLine')}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div>
        <button type="button" className={btnSecondary} onClick={() => setRows((list) => [...list, row({ clientId: null, itemId: options.services[0]?.id ?? null }, false)])}>
          {t('time.addClient')}
        </button>
      </div>
      <ErrorNote error={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="font-semibold text-ink">
          {t('time.dayTotal', { hours: showHours(total) })}
          {money && (
            <>
              , <bdi className="ltr-nums">{money}</bdi>
            </>
          )}
        </p>
        <button type="submit" className={btnPrimary} disabled={busy}>
          {t('time.saveDay')}
        </button>
      </div>
    </form>
  );
}
