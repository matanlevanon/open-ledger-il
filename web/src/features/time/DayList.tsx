import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePreferences } from '../../app/preferences';
import { DeleteButton } from '../../components/DeleteButton';
import { useT } from '../../i18n';
import { formatMoney } from '../../lib/money';
import { ErrorNote, btnPrimary, btnSecondary, errorText, input, label } from '../documents/ui';
import { type Entry, type TimeOptions, timeApi } from './api';
import { parseHours, pick, showHours, showTime } from './hours';
import { type Choice, PairPicker, complete, firstChoice } from './PairPicker';

/** Adds an entry by hand, or changes one. */
export function EntryForm({ options, date, entry, onDone, onCancel }: { options: TimeOptions; date: string; entry?: Entry; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [choice, setChoice] = useState<Choice>(() => (entry ? { clientId: entry.clientId, itemId: entry.itemId } : firstChoice(options)));
  const [day, setDay] = useState(date);
  const [hours, setHours] = useState(entry ? showHours(entry.minutes) : '');
  const [note, setNote] = useState(entry?.note ?? '');
  const [billable, setBillable] = useState(entry?.billable ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const minutes = parseHours(hours);
    if (!complete(choice)) return setError(t('time.pickBoth'));
    if (minutes === null) return setError(t('time.badHours'));
    setBusy(true);
    setError(null);
    try {
      const body = { clientId: choice.clientId, itemId: choice.itemId, minutes, note: note.trim() || null, billable };
      if (entry) await timeApi.update(entry.id, { ...body, date: day });
      else await timeApi.add(day, [body]);
      onDone();
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  }

  // An entry can sit on a client or a service that was switched off since. Keep them pickable here.
  const all: TimeOptions = entry
    ? {
        ...options,
        clients: options.clients.some((c) => c.id === entry.clientId) ? options.clients : [...options.clients, { id: entry.clientId, nameEn: entry.clientNameEn, nameHe: entry.clientNameHe }],
        services: options.services.some((s) => s.id === entry.itemId)
          ? options.services
          : [...options.services, { id: entry.itemId, nameEn: entry.serviceNameEn, nameHe: entry.serviceNameHe, rateMinor: entry.rateMinor, currency: entry.currency, brandId: null }],
      }
    : options;

  return (
    <form
      className="flex flex-col gap-3 rounded-md bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <PairPicker options={all} value={choice} onChange={setChoice} />
        <label className="block">
          <span className={label}>{t('time.date')}</span>
          <input type="date" dir="ltr" className={input} max={options.today} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        </label>
        <label className="block">
          <span className={label}>{t('time.hours')}</span>
          <input dir="ltr" className={input} placeholder="1:30" value={hours} onChange={(e) => setHours(e.target.value)} />
        </label>
        <label className="block sm:col-span-2 lg:col-span-4">
          <span className={label}>{t('time.note')}</span>
          <input dir="auto" className={input} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <label className="flex min-h-[2.75rem] items-center gap-2 text-sm md:min-h-0">
        <input type="checkbox" checked={billable} onChange={(e) => setBillable(e.target.checked)} />
        {t('time.billable')}
      </label>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btnPrimary} disabled={busy}>
          {t('time.save')}
        </button>
        <button type="button" className={btnSecondary} onClick={onCancel}>
          {t('time.cancel')}
        </button>
      </div>
    </form>
  );
}

/** One day's entries. A billed one is locked and links to its document. */
export function DayList({ options, date, entries, onChanged }: { options: TimeOptions; date: string; entries: Entry[]; onChanged: () => void }) {
  const t = useT();
  const { locale } = usePreferences();
  const [editing, setEditing] = useState<number | null>(null);
  if (entries.length === 0) return <p className="text-sm text-muted">{t('time.dayEmpty')}</p>;
  const edited = entries.find((e) => e.id === editing);
  return (
    <div className="flex flex-col gap-3">
      {/* A row on a desktop, a few short lines on a phone. */}
      <ul className="divide-y divide-line text-sm">
        {entries.map((e) => {
          const client = pick(e.clientNameEn, e.clientNameHe, locale);
          return (
            <li key={e.id} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1 py-3 md:grid-cols-[1.5fr_2fr_7rem_4rem_7rem_9rem]">
              <div className="min-w-0">
                <p className="font-semibold">
                  <bdi>{client}</bdi>
                </p>
                <p className="text-muted">
                  <bdi>{pick(e.serviceNameEn, e.serviceNameHe, locale)}</bdi>
                </p>
              </div>
              <p className="text-end text-base font-semibold md:order-4 md:text-sm">
                <span className="ltr-nums tabular-nums">{showHours(e.minutes)}</span>
              </p>
              <p className="col-span-2 min-w-0 [overflow-wrap:anywhere] empty:hidden md:order-2 md:col-span-1 md:empty:block">{e.note ? <bdi>{e.note}</bdi> : null}</p>
              <p className="text-muted md:order-3">
                {e.startedAt && e.endedAt ? (
                  <span className="ltr-nums">
                    {showTime(e.startedAt)} - {showTime(e.endedAt)}
                  </span>
                ) : (
                  t('time.byHand')
                )}
              </p>
              <p className="text-end md:order-5">
                {e.billable ? <span className="ltr-nums tabular-nums">{formatMoney(e.amountMinor, e.currency)}</span> : <span className="text-muted">{t('time.notBillable')}</span>}
              </p>
              <div className="col-span-2 flex items-center gap-5 md:order-6 md:col-span-1 md:justify-end">
                {e.document ? (
                  <Link to={`/income/documents/${e.document.id}`} className="inline-flex min-h-[2.75rem] items-center font-semibold text-brand hover:underline md:min-h-0">
                    {e.document.label ?? t('time.onDraft')}
                  </Link>
                ) : (
                  <>
                    <button type="button" className="min-h-[2.75rem] text-brand hover:underline md:min-h-0" onClick={() => setEditing(e.id)} aria-label={t('time.editLabel', { client })}>
                      {t('time.edit')}
                    </button>
                    <DeleteButton name={`${client}, ${showHours(e.minutes)}`} onDelete={() => timeApi.remove(e.id)} onDone={onChanged} />
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {edited && (
        <EntryForm
          key={edited.id}
          options={options}
          date={date}
          entry={edited}
          onCancel={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}
