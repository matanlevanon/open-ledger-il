import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIssuing } from '../../app/issuing';
import { useDemoLocked } from '../../app/demo';
import { usePreferences } from '../../app/preferences';
import { EmptyState } from '../../components/EmptyState';
import { BrandChip, manyBrands, useBrands } from '../../components/brands';
import { useT } from '../../i18n';
import { showDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { Card, ErrorNote, Loading, btnPrimary, btnSecondary, errorText, useLoad } from '../documents/ui';
import { type Entry, timeApi } from './api';
import { hoursAmount, pick, showHours } from './hours';

/** One line per service, the way the Worker bills them. */
export function billLines(entries: Entry[]) {
  const map = new Map<number, { itemId: number; nameEn: string; nameHe: string | null; minutes: number; rateMinor: number; currency: string; amountMinor: number }>();
  for (const e of entries) {
    const l = map.get(e.itemId) ?? { itemId: e.itemId, nameEn: e.serviceNameEn, nameHe: e.serviceNameHe, minutes: 0, rateMinor: e.rateMinor, currency: e.currency, amountMinor: 0 };
    l.minutes += e.billMinutes;
    l.amountMinor = hoursAmount(l.minutes, l.rateMinor);
    map.set(e.itemId, l);
  }
  return [...map.values()];
}

export function Unbilled() {
  const t = useT();
  const { locale } = usePreferences();
  const navigate = useNavigate();
  const issuing = useIssuing();
  const demoLocked = useDemoLocked();
  const brands = useBrands();
  const { data, error } = useLoad(() => timeApi.unbilled(), []);
  const [open, setOpen] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(new Set());
  const [attach, setAttach] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  if (data.groups.length === 0) return <EmptyState title={t('time.unbilledEmpty')} description={t('time.unbilledEmptyHint')} />;
  const group = data.groups.find((g) => g.key === open) ?? data.groups[0]!;
  const ticked = group.entries.filter((e) => !skipped.has(e.id));
  const lines = billLines(ticked);
  const total = lines.reduce((s, l) => s + l.amountMinor, 0);
  const people = group.entries.some((e) => e.person !== group.entries[0]!.person);

  const toggle = (ids: number[], on: boolean) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      for (const id of ids) if (on) next.delete(id); else next.add(id);
      return next;
    });

  async function bill() {
    setBusy(true);
    setFailed(null);
    try {
      const { documentId } = await timeApi.bill(ticked.map((e) => e.id), attach);
      navigate(`/income/documents/${documentId}/edit`);
    } catch (e) {
      setFailed(errorText(e, t));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('time.client')}>
        {data.groups.map((g) => (
          <button
            key={g.key}
            type="button"
            aria-pressed={g.key === group.key}
            onClick={() => setOpen(g.key)}
            className={`flex min-w-[10rem] flex-1 flex-col gap-0.5 rounded-card border px-4 py-3 text-start sm:flex-none ${g.key === group.key ? 'border-brand bg-canvas ring-1 ring-brand' : 'border-line bg-canvas'}`}
          >
            <span className="flex items-center gap-2 font-semibold" dir="auto">
              {pick(g.clientNameEn, g.clientNameHe, locale)}
              {manyBrands(brands) && <BrandChip brands={brands} brandId={g.brandId} />}
            </span>
            <span className="ltr-nums text-lg font-semibold">{formatMoney(g.amountMinor, g.currency)}</span>
            <span className="text-sm text-muted">{t('time.hoursCount', { hours: showHours(g.minutes) })}</span>
          </button>
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1.8fr_1fr]">
        <Card title={t('time.notBilledYet', { client: pick(group.clientNameEn, group.clientNameHe, locale) })}>
          <p className="mb-2 text-sm text-muted">{t('time.untick')}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="w-10 py-2 text-start">
                    <input type="checkbox" aria-label={t('time.tickAll')} checked={ticked.length === group.entries.length} onChange={(e) => toggle(group.entries.map((x) => x.id), e.target.checked)} />
                  </th>
                  <th className="py-2 pe-3 text-start">{t('time.date')}</th>
                  <th className="py-2 pe-3 text-start">{t('time.service')}</th>
                  <th className="py-2 pe-3 text-start">{t('time.note')}</th>
                  {people && <th className="py-2 pe-3 text-start">{t('time.person')}</th>}
                  <th className="py-2 pe-3 text-end">{t('time.time')}</th>
                  <th className="py-2 text-end">{t('time.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {group.entries.map((e) => (
                  <tr key={e.id} className="border-b border-line last:border-0">
                    <td className="py-2.5">
                      <input
                        type="checkbox"
                        checked={!skipped.has(e.id)}
                        aria-label={t('time.tickOne', { date: showDate(e.date), service: pick(e.serviceNameEn, e.serviceNameHe, locale) })}
                        onChange={(ev) => toggle([e.id], ev.target.checked)}
                      />
                    </td>
                    <td className="py-2.5 pe-3">
                      <span className="ltr-nums">{showDate(e.date)}</span>
                    </td>
                    <td className="py-2.5 pe-3" dir="auto">
                      {pick(e.serviceNameEn, e.serviceNameHe, locale)}
                    </td>
                    <td className="py-2.5 pe-3 [overflow-wrap:anywhere]" dir="auto">
                      {e.note}
                    </td>
                    {people && <td className="py-2.5 pe-3 [overflow-wrap:anywhere]">{e.person}</td>}
                    <td className="py-2.5 pe-3 text-end">
                      <span className="ltr-nums tabular-nums">{showHours(e.billMinutes)}</span>
                      {e.billMinutes !== e.minutes && <span className="block text-xs text-muted">{t('time.rounded', { time: showHours(e.minutes) })}</span>}
                    </td>
                    <td className="py-2.5 text-end">
                      <span className="ltr-nums tabular-nums">{formatMoney(e.amountMinor, e.currency)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={t('time.linesTitle')}>
          <p className="mb-3 text-sm text-muted">{t('time.linesHint')}</p>
          <ul className="divide-y divide-line text-sm">
            {lines.map((l) => (
              <li key={l.itemId} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block font-semibold" dir="auto">
                    {pick(l.nameEn, l.nameHe, locale)}
                  </span>
                  <span className="text-muted">{t('time.lineDetail', { hours: String(Math.round((l.minutes * 1000) / 60) / 1000), rate: formatMoney(l.rateMinor, l.currency) })}</span>
                </span>
                <span className="ltr-nums tabular-nums">{formatMoney(l.amountMinor, l.currency)}</span>
              </li>
            ))}
          </ul>
          <p className="flex justify-between gap-3 border-t border-line pt-3 font-semibold">
            <span>{t('time.total')}</span>
            <span className="ltr-nums tabular-nums">{formatMoney(total, group.currency)}</span>
          </p>
          <label className="mt-4 flex min-h-[2.75rem] items-center gap-2 text-sm">
            <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
            {t('time.attach')}
          </label>
          <ErrorNote error={failed} />
          {!issuing && <p className="my-2 rounded-md bg-surface px-3 py-2 text-sm text-muted">{t('issuing.offNote')}</p>}
          {demoLocked && <p className="my-2 rounded-md bg-surface px-3 py-2 text-sm text-muted">{t('time.demoBill')}</p>}
          <div className="mt-2 flex flex-col gap-2">
            <button type="button" className={btnPrimary} disabled={busy || ticked.length === 0 || !issuing || demoLocked} onClick={() => void bill()}>
              {t('time.createDraft')}
            </button>
            {ticked.length > 0 && (
              <a className={btnSecondary} href={`/api/time/timesheet?ids=${ticked.map((e) => e.id).join(',')}`} target="_blank" rel="noreferrer">
                {t('time.previewTimesheet')}
              </a>
            )}
          </div>
          <p className="mt-3 text-xs text-muted">{t('time.billNote')}</p>
        </Card>
      </div>
    </div>
  );
}
