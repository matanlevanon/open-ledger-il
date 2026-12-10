import { useEffect, useState } from 'react';
import { apiGet } from '../../api/client';
import { SelectField, TextField } from '../../components/fields';
import { useToast } from '../../components/Toast';
import { type MessageKey, useT } from '../../i18n';
import { apiSend } from '../documents/api';

export const VEHICLE_KINDS = ['none', 'private_car', 'motorcycle', 'taxi_or_bus', 'patrol_desert', 'driving_school', 'driving_school_second_auto'] as const;

export interface TaxProfile {
  vehicleKind: (typeof VEHICLE_KINDS)[number];
  carMainUseBusiness: boolean;
  phoneMainUseBusiness: boolean;
  homeOfficeBp: number;
  homeIsMainPlace: boolean;
}

export interface TaxProfileBody {
  profile: TaxProfile;
  entityType: string;
}

export const taxProfileApi = {
  get: () => apiGet<TaxProfileBody>('/expenses/tax-profile'),
  save: async (profile: TaxProfile) => (await apiSend<{ profile: TaxProfile }>('PUT', '/expenses/tax-profile', profile)).profile,
};

/** R70: a percent the person typed, in basis points. Null when it is not a percent from 0 to 100. */
export function typedBp(text: string): number | null {
  const n = Number(text.trim());
  if (text.trim() === '' || !Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100);
}

export const percentText = (bp: number | null | undefined): string => (bp === null || bp === undefined ? '' : String(bp / 100));

/** R70: the facts that set the car, phone and home office rates. */
export function TaxProfileCard({ api = taxProfileApi }: { api?: typeof taxProfileApi }) {
  const t = useT();
  const toast = useToast();
  const [profile, setProfile] = useState<TaxProfile | null>(null);
  const [patur, setPatur] = useState(false);
  const [home, setHome] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get()
      .then((body) => {
        setProfile(body.profile);
        setPatur(body.entityType === 'osek_patur');
        setHome(percentText(body.profile?.homeOfficeBp));
      })
      .catch(() => setProfile(null));
  }, [api]);

  if (!profile) return null;

  const save = async () => {
    const homeOfficeBp = typedBp(home || '0');
    if (homeOfficeBp === null) {
      toast.push(t('recognition.rates.badPercent'), 'danger');
      return;
    }
    setSaving(true);
    try {
      setProfile(await api.save({ ...profile, homeOfficeBp }));
      toast.push(t('recognition.profile.saved'), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('recognition.profile.error'), 'danger');
    } finally {
      setSaving(false);
    }
  };

  const check = (key: 'carMainUseBusiness' | 'phoneMainUseBusiness' | 'homeIsMainPlace', label: MessageKey, hint: MessageKey) => (
    <label className="flex items-start gap-2 text-sm text-ink">
      <input type="checkbox" className="mt-1" checked={profile[key]} onChange={(e) => setProfile({ ...profile, [key]: e.target.checked })} />
      <span>
        {t(label)}
        <span className="block text-xs text-muted">{t(hint)}</span>
      </span>
    </label>
  );

  return (
    <section className="flex flex-col gap-3 rounded-card border border-line p-4" data-testid="tax-profile">
      <div>
        <h2 className="font-heading text-lg text-ink">{t('recognition.profile.title')}</h2>
        <p className="text-xs text-muted">{t('recognition.profile.hint')}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          label={t('recognition.profile.vehicle')}
          hint={`${t('recognition.profile.vehicleHint')} ${t('recognition.profile.vehicleOnly')}`}
          value={profile.vehicleKind}
          onChange={(e) => setProfile({ ...profile, vehicleKind: e.target.value as TaxProfile['vehicleKind'] })}
          options={VEHICLE_KINDS.map((k) => ({ value: k, label: t(`recognition.vehicle.${k}`) }))}
        />
        <TextField label={t('recognition.profile.home')} hint={t('recognition.profile.homeHint')} inputMode="decimal" dir="ltr" value={home} onChange={(e) => setHome(e.target.value)} />
        {!patur && check('carMainUseBusiness', 'recognition.profile.carMain', 'recognition.profile.carMainHint')}
        {!patur && check('phoneMainUseBusiness', 'recognition.profile.phoneMain', 'recognition.profile.phoneMainHint')}
        {check('homeIsMainPlace', 'recognition.profile.homeMain', 'recognition.profile.homeMainHint')}
      </div>
      <button type="button" disabled={saving} onClick={save} className="self-start rounded-control bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:opacity-90 disabled:opacity-50">
        {t('recognition.profile.save')}
      </button>
    </section>
  );
}
