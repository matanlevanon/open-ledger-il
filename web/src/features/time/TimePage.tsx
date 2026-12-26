import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchMe } from '../../api/client';
import { usePreferences } from '../../app/preferences';
import { useT } from '../../i18n';
import { showDate } from '../../lib/dates';
import { Card, ErrorNote, Loading, PageTitle, btnSecondary, input, useLoad } from '../documents/ui';
import { type Entry, type TimeOptions, timeApi } from './api';
import { DayList, EntryForm } from './DayList';
import { EndOfDay } from './EndOfDay';
import { addDays, moneyByCurrency, showHours, weekday } from './hours';
import { ReminderCard } from './ReminderCard';
import { NoServices, TimerBox } from './TimerBox';
import { Unbilled } from './Unbilled';

type Tab = 'timer' | 'day' | 'unbilled';

function DayNav({ date, today, onDate }: { date: string; today: string; onDate: (d: string) => void }) {
  const t = useT();
  const arrow = `${btnSecondary} w-11 !px-0`;
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={arrow} aria-label={t('time.prevDay')} onClick={() => onDate(addDays(date, -1))}>
        <span aria-hidden className="rtl:rotate-180">‹</span>
      </button>
      <input type="date" dir="ltr" aria-label={t('time.date')} className={`${input} !w-40`} max={today} value={date} onChange={(e) => e.target.value && onDate(e.target.value)} />
      <button type="button" className={arrow} aria-label={t('time.nextDay')} disabled={date >= today} onClick={() => onDate(addDays(date, 1))}>
        <span aria-hidden className="rtl:rotate-180">›</span>
      </button>
    </div>
  );
}

function DayCard({ options, date, onDate, version, addable }: { options: TimeOptions; date: string; onDate: (d: string) => void; version: number; addable: boolean }) {
  const t = useT();
  const { locale } = usePreferences();
  const { data, error, reload } = useLoad(() => timeApi.day(date), [date, version]);
  const [adding, setAdding] = useState(false);
  const entries: Entry[] = data?.date === date ? data.entries : [];
  const sum = (list: Entry[]) => list.reduce((s, e) => s + e.minutes, 0);
  const billable = entries.filter((e) => e.billable);
  const money = moneyByCurrency(billable);
  return (
    <Card
      title={`${weekday(date, locale)}, ${showDate(date)}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {addable && <DayNav date={date} today={options.today} onDate={onDate} />}
          {addable && (
            <button type="button" className={btnSecondary} aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
              {t('time.addByHand')}
            </button>
          )}
        </div>
      }
    >
      {entries.length > 0 && (
        <p className="mb-3 text-sm text-muted">
          {t('time.daySummary', { logged: showHours(sum(entries)), billable: showHours(sum(billable)) })}
          {money && (
            <>
              , <bdi className="ltr-nums">{money}</bdi>
            </>
          )}
        </p>
      )}
      {adding && (
        <div className="mb-4">
          <EntryForm
            key={date}
            options={options}
            date={date}
            onCancel={() => setAdding(false)}
            onDone={() => {
              setAdding(false);
              reload();
            }}
          />
        </div>
      )}
      <ErrorNote error={error} />
      {!data && !error ? <Loading /> : <DayList options={options} date={date} entries={entries} onChanged={reload} />}
    </Card>
  );
}

/** Time: the live timer, the whole day at once, and the hours no document holds yet. */
export function TimePage() {
  const t = useT();
  const { locale } = usePreferences();
  const [params, setParams] = useSearchParams();
  const { data: options, error, reload } = useLoad(() => timeApi.options(), []);
  const { data: me } = useLoad(() => fetchMe(), []);
  const [date, setDate] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const canBill = me?.role === 'owner' || (me?.features.includes('issue_documents') ?? false);
  const wanted = params.get('tab');
  const tab: Tab = wanted === 'day' ? 'day' : wanted === 'unbilled' && canBill ? 'unbilled' : 'timer';
  const day = date ?? options?.today ?? '';
  const changed = () => {
    setVersion((v) => v + 1);
    reload();
  };
  // Another device can start or stop the timer. Look again when the person comes back to this one.
  useEffect(() => {
    const onShow = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [reload]);

  const tabs: { key: Tab; label: string }[] = [
    { key: 'timer', label: t('time.tab.timer') },
    { key: 'day', label: t('time.tab.day') },
    ...(canBill ? [{ key: 'unbilled' as const, label: t('time.tab.unbilled') }] : []),
  ];

  return (
    <section aria-labelledby="page-title" className="mx-auto flex max-w-6xl flex-col gap-4">
      <PageTitle>{t('time.title')}</PageTitle>
      <div role="tablist" aria-label={t('time.title')} className="-mt-2 flex gap-2 border-b border-line">
        {tabs.map((x) => (
          <button
            key={x.key}
            role="tab"
            type="button"
            aria-selected={tab === x.key}
            className={`min-h-[2.75rem] px-3 py-2 text-sm font-semibold ${tab === x.key ? 'border-b-2 border-brand text-brand' : 'text-muted'}`}
            onClick={() => setParams(x.key === 'timer' ? {} : { tab: x.key }, { replace: true })}
          >
            {x.label}
          </button>
        ))}
      </div>
      <ErrorNote error={error} />
      {!options && !error && <Loading />}
      {options && options.services.length === 0 && tab !== 'unbilled' && (
        <Card>
          <NoServices />
        </Card>
      )}
      {options && tab === 'timer' && (
        <>
          {options.services.length > 0 && (
            <Card>
              <TimerBox options={options} onChanged={changed} />
            </Card>
          )}
          <DayCard options={options} date={day} onDate={setDate} version={version} addable={options.services.length > 0} />
        </>
      )}
      {options && tab === 'day' && (
        <>
          {options.services.length > 0 && (
            <Card title={t('time.howWas', { day: weekday(day, locale), date: showDate(day) })} actions={<DayNav date={day} today={options.today} onDate={setDate} />}>
              <EndOfDay options={options} date={day} onSaved={changed} />
            </Card>
          )}
          <DayCard options={options} date={day} onDate={setDate} version={version} addable={false} />
          <Card>
            <ReminderCard />
          </Card>
        </>
      )}
      {tab === 'unbilled' && <Unbilled />}
    </section>
  );
}
