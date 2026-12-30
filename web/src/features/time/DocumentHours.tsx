import { useT } from '../../i18n';
import { useLoad } from '../documents/ui';
import { timeApi } from './api';
import { showHours } from './hours';

/** On a document made from hours: how many, and its timesheet. Nothing on any other document. */
export function DocumentHours({ id }: { id: number }) {
  const t = useT();
  const { data } = useLoad(() => timeApi.ofDocument(id), [id], `document-hours:${id}`);
  if (!data?.entries) return null;
  return (
    <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-surface px-3 py-2 text-sm">
      <span>{t('time.docHours', { hours: showHours(data.minutes) })}</span>
      <a href={`/api/time/documents/${id}/timesheet.pdf`} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">
        {t('time.docTimesheet')}
      </a>
      {data.attach && <span className="text-muted">{t('time.docAttached')}</span>}
    </p>
  );
}
