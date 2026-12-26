import { type ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { usePreferences } from '../../app/preferences';
import { useT } from '../../i18n';
import { ErrorNote, btnPrimary, btnSecondary, errorText, input, label } from '../documents/ui';
import { type Pair, type TimeOptions, type Timer, timeApi } from './api';
import { pick, showClock, showHours } from './hours';
import { type Choice, PairPicker, complete, firstChoice } from './PairPicker';

/** Seconds since the timer started, ticking. The start time is the truth, so a closed app loses nothing. */
function useElapsed(startedAt: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return startedAt ? Math.max(0, (now - Date.parse(startedAt)) / 1000) : 0;
}

const LONG = 10 * 3600;

/** Shown when nobody can log yet, since hours need a price. */
export function NoServices() {
  const t = useT();
  return (
    <p className="text-sm text-muted">
      {t('time.noServices')}{' '}
      <Link to="/services" className="font-semibold text-brand hover:underline">
        {t('time.toServices')}
      </Link>
    </p>
  );
}

/**
 * The running timer, or the form that starts one. Starting for another client stops and saves the
 * one that runs. Used on the Time page and, folded to its buttons, on Quick.
 */
export function TimerBox({ options, onChanged, idle }: { options: TimeOptions; onChanged: (timer: Timer | null) => void; idle?: (open: () => void) => ReactNode }) {
  const t = useT();
  const { locale } = usePreferences();
  const { timer } = options;
  const [choice, setChoice] = useState<Choice>(() => firstChoice(options));
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const seconds = useElapsed(timer?.startedAt ?? null);
  const [runningNote, setRunningNote] = useState(timer?.note ?? '');
  useEffect(() => setRunningNote(timer?.note ?? ''), [timer?.startedAt, timer?.note]);

  const savedLine = (tm: Timer) =>
    t('time.saved', { client: pick(tm.clientNameEn, tm.clientNameHe, locale), service: pick(tm.serviceNameEn, tm.serviceNameHe, locale), time: showHours(Math.max(1, Math.round((Date.now() - Date.parse(tm.startedAt)) / 60000))) });

  async function act(run: () => Promise<Timer | null>) {
    setBusy(true);
    setError(null);
    try {
      const old = timer;
      if (old && runningNote.trim() !== (old.note ?? '')) await timeApi.note(runningNote);
      const line = old ? savedLine(old) : null;
      onChanged(await run());
      setSaved(line);
      setPicking(false);
      setNote('');
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  }
  const start = (p: Pair, withNote?: string) => act(async () => (await timeApi.start({ clientId: p.clientId, itemId: p.itemId, note: withNote?.trim() || null })).timer);
  const stop = () =>
    act(async () => {
      await timeApi.stop();
      return null;
    });

  const names = (p: Pair) => {
    const c = options.clients.find((x) => x.id === p.clientId);
    const s = options.services.find((x) => x.id === p.itemId);
    return t('time.pair', { client: pick(c?.nameEn ?? null, c?.nameHe ?? null, locale), service: pick(s?.nameEn ?? null, s?.nameHe ?? null, locale) });
  };
  const others = options.recent.filter((p) => !timer || p.clientId !== timer.clientId || p.itemId !== timer.itemId).slice(0, 4);

  const form = (
    <form
      className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        if (complete(choice)) void start(choice, note);
      }}
    >
      <PairPicker options={options} value={choice} onChange={setChoice} />
      <label className="block min-w-0 sm:col-span-2 lg:col-span-1">
        <span className={label}>{t('time.note')}</span>
        <input className={input} dir="auto" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" className={`${btnPrimary} sm:col-span-2 lg:col-span-1`} disabled={busy || !complete(choice)}>
        {t('time.start')}
      </button>
    </form>
  );

  return (
    <div className="flex flex-col gap-3">
      {timer ? (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="min-w-0 flex-1 basis-40">
              <p className="truncate font-semibold text-ink" dir="auto">
                {pick(timer.clientNameEn, timer.clientNameHe, locale)}
              </p>
              <p className="truncate text-sm text-muted" dir="auto">
                {pick(timer.serviceNameEn, timer.serviceNameHe, locale)}
              </p>
            </div>
            <div role="timer" className="ltr-nums text-3xl font-bold tabular-nums text-ink">
              {showClock(seconds)}
            </div>
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => void stop()}>
              {t('time.stop')}
            </button>
          </div>
          <label className="block">
            <span className={label}>{t('time.note')}</span>
            <input
              className={input}
              dir="auto"
              maxLength={500}
              value={runningNote}
              onChange={(e) => setRunningNote(e.target.value)}
              onBlur={() => {
                if (runningNote.trim() !== (timer.note ?? '')) timeApi.note(runningNote).then((r) => onChanged(r.timer), (e: unknown) => setError(errorText(e, t)));
              }}
            />
          </label>
          {seconds > LONG && <p className="text-sm text-warning">{t('time.long')}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted">{t('time.switchTo')}</span>
            {others.map((p) => (
              <button key={`${p.clientId}:${p.itemId}`} type="button" className={btnSecondary} disabled={busy} onClick={() => void start(p)}>
                <span dir="auto">{names(p)}</span>
              </button>
            ))}
            <button type="button" className={btnSecondary} aria-expanded={picking} onClick={() => setPicking((v) => !v)}>
              {t('time.other')}
            </button>
          </div>
          {picking && form}
        </>
      ) : idle && !picking ? (
        idle(() => setPicking(true))
      ) : (
        form
      )}
      <ErrorNote error={error} />
      {saved && (
        <p role="status" className="rounded-md bg-success/10 px-3 py-2 text-sm font-medium text-success">
          {saved}
        </p>
      )}
    </div>
  );
}
