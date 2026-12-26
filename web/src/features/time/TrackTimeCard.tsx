import { Link } from 'react-router-dom';
import { useT } from '../../i18n';
import { Card, ErrorNote, Loading, btnPrimary, btnSecondary, useLoad } from '../documents/ui';
import { timeApi } from './api';
import { NoServices, TimerBox } from './TimerBox';

/** The Track time card on Quick: start, stop, or go type the day. */
export function TrackTimeCard({ load = timeApi.options }: { load?: typeof timeApi.options }) {
  const t = useT();
  const { data, error, reload } = useLoad(load, []);
  return (
    <Card title={t('time.trackTitle')}>
      <ErrorNote error={error} />
      {!data && !error && <Loading />}
      {data && data.services.length === 0 && <NoServices />}
      {data && data.services.length > 0 && (
        <>
          <TimerBox
            options={data}
            onChanged={reload}
            idle={(open) => (
              <div className="grid grid-cols-2 gap-3">
                <button type="button" className={`${btnPrimary} min-h-[3.25rem]`} onClick={open}>
                  {t('time.startTimer')}
                </button>
                <Link to="/time?tab=day" className={`${btnSecondary} min-h-[3.25rem]`}>
                  {t('time.logDay')}
                </Link>
              </div>
            )}
          />
          <Link to="/time" className="mt-3 inline-block text-sm font-semibold text-brand hover:underline">
            {t('time.allHours')}
          </Link>
        </>
      )}
    </Card>
  );
}
