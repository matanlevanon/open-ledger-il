import { useEffect, useState } from 'react';
import type { Brand } from '../../api/businesses';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { type ClientGroup, clientsApi } from '../documents/api';
import { btnSecondary, input } from '../documents/ui';

interface Props {
  brands: Brand[];
  /** A brand was made from a group, so the brand list reloads. */
  onBrandCreated: () => void;
  /** Injected in tests. */
  api?: Pick<typeof clientsApi, 'groups' | 'moveGroup' | 'groupToNewBrand' | 'dropGroup'>;
}

/**
 * R55: client groups no brand matched when groups folded into brands. Each group shows its client
 * count and three ways out: a brand made with its name, its clients moved to a brand, or the group
 * dropped. The panel is gone once no group is left. The only screen that reads client groups.
 */
export function ClientGroupsPanel({ brands, onBrandCreated, api = clientsApi }: Props) {
  const t = useT();
  const toast = useToast();
  const [groups, setGroups] = useState<ClientGroup[] | null>(null);
  const [target, setTarget] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const active = brands.filter((b) => b.active === 1);

  useEffect(() => {
    api
      .groups()
      .then((r) => setGroups(r.groups))
      .catch(() => setGroups([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!groups || groups.length === 0) return null;

  const act = async (fn: () => Promise<{ groups: ClientGroup[] }>, done: string, created = false) => {
    setBusy(true);
    try {
      setGroups((await fn()).groups);
      if (created) onBrandCreated();
      toast.push(done, 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('brands.saveError'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-md border border-warning/40 bg-warning/5 p-3" data-testid="client-groups-panel" data-settings-section="client-groups" aria-labelledby="client-groups-title">
      <h3 id="client-groups-title" className="text-sm font-semibold text-ink">
        {t('brands.groups.title')}
      </h3>
      <p className="mt-1 text-xs text-muted">{t('brands.groups.intro')}</p>
      <ul className="mt-2 divide-y divide-line">
        {groups.map((g) => {
          const pick = target[g.name] ?? '';
          return (
            <li key={g.name} className="flex flex-wrap items-center gap-2 py-2 text-sm" data-testid={`client-group-${g.name}`}>
              <span className="font-semibold text-ink">{g.name}</span>
              <span className="text-xs text-muted">{t('brands.groups.count', { count: g.count })}</span>
              <span className="ms-auto flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={busy}
                  onClick={() => void act(() => api.groupToNewBrand(g.name), t('brands.groups.created', { name: g.name }), true)}
                >
                  {t('brands.groups.create')}
                </button>
                <select
                  className={`${input} w-auto`}
                  aria-label={t('brands.groups.moveTo', { name: g.name })}
                  value={pick}
                  onChange={(e) => setTarget({ ...target, [g.name]: e.target.value })}
                >
                  <option value="">{t('brands.groups.pickBrand')}</option>
                  {active.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name_en || b.name_he}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={busy || !pick}
                  onClick={() => void act(() => api.moveGroup(g.name, Number(pick)), t('brands.groups.moved', { name: g.name }))}
                >
                  {t('brands.groups.move')}
                </button>
                <button type="button" className={btnSecondary} disabled={busy} onClick={() => void act(() => api.dropGroup(g.name), t('brands.groups.dropped', { name: g.name }))}>
                  {t('brands.groups.drop')}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
