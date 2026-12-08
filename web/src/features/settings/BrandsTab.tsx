import { useEffect, useState } from 'react';
import { type Brand, type BrandInput, createBrand, deleteBrand, fetchBrands, setDefaultBrand, updateBrand } from '../../api/businesses';
import { DeleteButton } from '../../components/DeleteButton';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { btnPrimary, btnSecondary, input, label } from '../documents/ui';
import { ClientGroupsPanel } from './ClientGroupsPanel';

interface Props {
  /** Injected in tests. */
  load?: () => Promise<{ brands: Brand[] }>;
  create?: (input: BrandInput & { startFrom?: number | null }) => Promise<{ brands: Brand[] }>;
  update?: (id: number, input: BrandInput) => Promise<{ brands: Brand[] }>;
  makeDefault?: (id: number) => Promise<{ brands: Brand[] }>;
  remove?: (id: number) => Promise<{ brands: Brand[] }>;
  /** R56: opens Settings on one brand. */
  onOpen?: (brandId: number) => void;
  /** R56: the brand list changed, so the level switcher can show or hide. */
  onChanged?: (brands: Brand[]) => void;
}

type Form = Required<Omit<BrandInput, 'active'>>;
const EMPTY: Form = { nameEn: '', nameHe: '', taglineEn: '', taglineHe: '', email: '', phone: '', website: '', addressEn: '', addressHe: '' };

const toForm = (b: Brand): Form => ({
  nameEn: b.name_en,
  nameHe: b.name_he,
  taglineEn: b.tagline_en ?? '',
  taglineHe: b.tagline_he ?? '',
  email: b.email ?? '',
  phone: b.phone ?? '',
  website: b.website ?? '',
  addressEn: b.address_en ?? '',
  addressHe: b.address_he ?? '',
});

const FIELDS: [keyof Form, string, boolean][] = [
  ['nameEn', 'settings.business.nameEnLabel', false],
  ['nameHe', 'settings.business.nameHeLabel', true],
  ['taglineEn', 'settings.business.taglineEnLabel', false],
  ['taglineHe', 'settings.business.taglineHeLabel', true],
  ['email', 'settings.business.emailLabel', false],
  ['phone', 'settings.business.phoneLabel', false],
  ['website', 'settings.business.websiteLabel', false],
  ['addressEn', 'settings.business.addressEnLabel', false],
  ['addressHe', 'settings.business.addressHeLabel', true],
];

/**
 * R24 Phase B (R23 task 4): Settings > Brands for the current business. A brand is the name,
 * tagline and contact block a document prints. An empty field prints the business's own value.
 * The tax ID and legal name always come from the business. R57: an unused brand deletes. The default
 * brand and a brand in use are turned off instead.
 */
export function BrandsTab({ load = fetchBrands, create = createBrand, update = updateBrand, makeDefault = setDefaultBrand, remove = deleteBrand, onOpen, onChanged }: Props) {
  const t = useT();
  const toast = useToast();
  const [brands, setBrandsState] = useState<Brand[] | null>(null);
  const setBrands = (next: Brand[]) => {
    setBrandsState(next);
    onChanged?.(next);
  };
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  // R56: a new brand starts from a brand (copies its values, methods, services, templates, designs) or empty.
  const [startFrom, setStartFrom] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load()
      .then((b) => setBrands(b.brands))
      .catch((err) => setError(err instanceof Error ? err.message : t('brands.loadError')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  if (error && !brands) return <p className="text-sm text-danger">{error}</p>;
  if (!brands) return <p className="text-sm text-muted">{t('settings.loading')}</p>;

  const save = async () => {
    const body: BrandInput = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, k.startsWith('name') ? (v ?? '').trim() : (v ?? '').trim() || null]));
    try {
      const res = editing === 'new' ? await create(startFrom ? { ...body, startFrom } : body) : await update(editing as number, body);
      setBrands(res.brands);
      setEditing(null);
      toast.push(t('brands.saved'), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('brands.saveError'), 'danger');
    }
  };

  const setDefault = async (b: Brand) => {
    try {
      setBrands((await makeDefault(b.id)).brands);
      toast.push(t('brands.saved'), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('brands.saveError'), 'danger');
    }
  };

  const toggle = async (b: Brand) => {
    try {
      setBrands((await update(b.id, { active: b.active !== 1 })).brands);
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('brands.saveError'), 'danger');
    }
  };

  const reload = () => {
    load()
      .then((b) => setBrands(b.brands))
      .catch(() => undefined);
  };

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-sm text-muted">{t('brands.intro')}</p>
      <ClientGroupsPanel brands={brands} onBrandCreated={reload} />
      <ul className="divide-y divide-line rounded-md border border-line">
        {brands.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="font-semibold text-ink">{b.name_en || b.name_he || t('brands.sameAsBusiness')}</span>
            {b.is_default === 1 && <span className="rounded-control bg-surface px-2 text-xs font-semibold text-accent-2">{t('brands.default')}</span>}
            {b.active !== 1 && <span className="text-xs text-muted">{t('brands.off')}</span>}
            <span className="ms-auto flex gap-2">
              {onOpen && b.active === 1 && brands.filter((x) => x.active === 1).length > 1 && (
                <button type="button" className={btnSecondary} onClick={() => onOpen(b.id)}>
                  {t('brands.openSettings')}
                </button>
              )}
              <button type="button" className={btnSecondary} onClick={() => { setEditing(b.id); setForm(toForm(b)); }}>
                {t('brands.edit')}
              </button>
              {b.is_default !== 1 && b.active === 1 && (
                <button type="button" className={btnSecondary} onClick={() => void setDefault(b)}>
                  {t('brands.setDefault')}
                </button>
              )}
              {b.is_default !== 1 && (
                <button type="button" className={btnSecondary} onClick={() => void toggle(b)}>
                  {b.active === 1 ? t('brands.turnOff') : t('brands.turnOn')}
                </button>
              )}
              {b.is_default !== 1 && (
                <DeleteButton
                  name={b.name_en || b.name_he || t('brands.sameAsBusiness')}
                  className={`${btnSecondary} text-danger`}
                  onDelete={async () => {
                    const next = (await remove(b.id)).brands;
                    setBrands(next);
                    onChanged?.(next);
                  }}
                  onSwitchOff={b.active === 1 ? () => toggle(b) : undefined}
                />
              )}
            </span>
          </li>
        ))}
      </ul>
      {editing === null ? (
        <button type="button" className={`${btnPrimary} w-fit`} onClick={() => { setEditing('new'); setForm(EMPTY); setStartFrom(null); }}>
          {t('brands.add')}
        </button>
      ) : (
        <section className="grid grid-cols-1 gap-3 rounded-card border border-line p-4 sm:grid-cols-2">
          {FIELDS.map(([key, labelKey, rtl]) => (
            <label key={key} className="block">
              <span className={label}>{t(labelKey as never)}</span>
              <input className={`${input} mt-1`} dir={rtl ? 'rtl' : undefined} value={form[key] ?? ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
            </label>
          ))}
          {editing === 'new' && (
            <label className="block sm:col-span-2">
              <span className={label}>{t('brands.startFrom')}</span>
              <select
                aria-label={t('brands.startFrom')}
                className={`${input} mt-1`}
                value={startFrom ?? ''}
                onChange={(e) => setStartFrom(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">{t('brands.startEmpty')}</option>
                {brands
                  .filter((b) => b.active === 1)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name_en || b.name_he || t('brands.sameAsBusiness')}
                    </option>
                  ))}
              </select>
              <span className="mt-1 block text-xs text-muted">{t('brands.startFromHint')}</span>
            </label>
          )}
          <p className="text-xs text-muted sm:col-span-2">{t('brands.emptyHint')}</p>
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className={btnPrimary} onClick={() => void save()}>
              {t('brands.save')}
            </button>
            <button type="button" className={btnSecondary} onClick={() => setEditing(null)}>
              {t('ceilingCrossing.cancel')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
