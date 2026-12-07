import { useEffect, useState } from 'react';
import { type Brand, type BrandIdentity, type BrandInput, type BrandValueKey, fetchBrandIdentity, fetchBrands, saveBrandIdentity, updateBrand } from '../../api/businesses';
import { useToast } from '../../components/Toast';
import { type MessageKey, useT } from '../../i18n';
import { btnPrimary, input, label } from '../documents/ui';
import { ImageUpload } from './ImageUpload';
import { PaymentMethodsTab } from './PaymentMethodsTab';

/**
 * R56 task 3: the brand-level tabs of Settings, one brand at a time. A field the brand leaves empty
 * shows the default brand's value greyed, with "Using MTN's value. Set your own." Saving an empty
 * field clears the brand's own value, so it uses the default brand's again.
 */

interface FieldProps {
  id: string;
  labelKey: MessageKey;
  value: string;
  onChange: (v: string) => void;
  fallback: string | null;
  defaultName: string;
  multiline?: boolean;
  dir?: 'rtl' | 'ltr';
  hint?: string;
}

/** A text field that shows the default brand's value greyed when it is empty. */
export function FallbackField({ id, labelKey, value, onChange, fallback, defaultName, multiline, dir, hint }: FieldProps) {
  const t = useT();
  const usesDefault = value.trim() === '' && !!fallback;
  const common = {
    id,
    className: `${input} mt-1`,
    dir,
    value,
    placeholder: fallback ?? '',
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  return (
    <label className="block" htmlFor={id}>
      <span className={label}>{t(labelKey)}</span>
      {multiline ? <textarea rows={3} {...common} /> : <input {...common} />}
      {usesDefault && (
        <span className="mt-1 block text-xs text-muted" data-testid={`${id}-fallback`}>
          {t('settings.brand.usingDefault', { name: defaultName })}
        </span>
      )}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

type ValueField = [BrandValueKey, MessageKey, { multiline?: boolean; dir?: 'rtl' | 'ltr'; hint?: MessageKey }?];

function useIdentity(brandId: number) {
  const [data, setData] = useState<BrandIdentity | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    fetchBrandIdentity(brandId)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load the brand.'));
  }, [brandId]);
  return { data, setData, error };
}

/** One form over some brand-level values: load, edit with fallbacks, save. */
function ValuesForm({ brandId, fields, title, intro }: { brandId: number; fields: ValueField[]; title: MessageKey; intro: MessageKey }) {
  const t = useT();
  const toast = useToast();
  const { data, setData, error } = useIdentity(brandId);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setForm(Object.fromEntries(fields.map(([k]) => [k, String(data.own[k] ?? '')])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return <p className="text-sm text-muted">{t('settings.loading')}</p>;

  const save = async () => {
    setSaving(true);
    try {
      const patch = Object.fromEntries(fields.map(([k]) => [k, (form[k] ?? '').trim() || null]));
      const res = await saveBrandIdentity(brandId, patch);
      setData({ ...data, own: res.own });
      toast.push(t('brands.saved'), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('brands.saveError'), 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="flex max-w-2xl flex-col gap-3" data-settings-section={title}>
      <h2 className="text-lg font-semibold text-ink">{t(title)}</h2>
      <p className="text-sm text-muted">{t(intro)}</p>
      {fields.map(([key, labelKey, opts]) => (
        <FallbackField
          key={key}
          id={`brand-${key}`}
          labelKey={labelKey}
          value={form[key] ?? ''}
          onChange={(v) => setForm({ ...form, [key]: v })}
          fallback={data.fallback ? (data.fallback[key] as string | null) : null}
          defaultName={data.defaultName}
          {...(opts?.multiline ? { multiline: true } : {})}
          {...(opts?.dir ? { dir: opts.dir } : {})}
          {...(opts?.hint ? { hint: key === 'senderEmail' ? t(opts.hint, { domains: data.senderDomains.join(', ') }) : t(opts.hint) } : {})}
        />
      ))}
      <button type="button" disabled={saving} className={`${btnPrimary} w-fit`} onClick={() => void save()}>
        {t('brands.save')}
      </button>
    </section>
  );
}

const PROFILE_FIELDS: [keyof Required<Omit<BrandInput, 'active'>>, keyof Brand, MessageKey, boolean][] = [
  ['nameEn', 'name_en', 'settings.business.nameEnLabel', false],
  ['nameHe', 'name_he', 'settings.business.nameHeLabel', true],
  ['taglineEn', 'tagline_en', 'settings.business.taglineEnLabel', false],
  ['taglineHe', 'tagline_he', 'settings.business.taglineHeLabel', true],
  ['email', 'email', 'settings.business.emailLabel', false],
  ['phone', 'phone', 'settings.business.phoneLabel', false],
  ['website', 'website', 'settings.business.websiteLabel', false],
  ['addressEn', 'address_en', 'settings.business.addressEnLabel', false],
  ['addressHe', 'address_he', 'settings.business.addressHeLabel', true],
];

/** Profile: the brand's names, tagline, contact block, logo and the owner's signature image. */
export function BrandProfileTab({ brandId }: { brandId: number }) {
  const t = useT();
  const toast = useToast();
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => {
    fetchBrands()
      .then((b) => {
        setBrands(b.brands);
        const own = b.brands.find((x) => x.id === brandId);
        if (own) setForm(Object.fromEntries(PROFILE_FIELDS.map(([k, col]) => [k, String(own[col] ?? '')])));
      })
      .catch(() => setBrands([]));
  }, [brandId]);
  if (!brands) return <p className="text-sm text-muted">{t('settings.loading')}</p>;
  const def = brands.find((b) => b.is_default === 1) ?? null;
  const isDefault = def?.id === brandId;
  const defaultName = def ? def.name_en || def.name_he : '';

  const save = async () => {
    const body = Object.fromEntries(PROFILE_FIELDS.map(([k]) => [k, k.startsWith('name') ? (form[k] ?? '').trim() : (form[k] ?? '').trim() || null])) as BrandInput;
    try {
      setBrands((await updateBrand(brandId, body)).brands);
      toast.push(t('brands.saved'), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('brands.saveError'), 'danger');
    }
  };

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-settings-section="profile">
        {PROFILE_FIELDS.map(([key, col, labelKey, rtl]) => (
          <FallbackField
            key={key}
            id={`brand-${key}`}
            labelKey={labelKey}
            value={form[key] ?? ''}
            onChange={(v) => setForm({ ...form, [key]: v })}
            fallback={!isDefault && def ? ((def[col] as string | null) ?? null) : null}
            defaultName={defaultName}
            {...(rtl ? { dir: 'rtl' as const } : {})}
          />
        ))}
        <button type="button" className={`${btnPrimary} w-fit sm:col-span-2`} onClick={() => void save()}>
          {t('brands.save')}
        </button>
      </section>
      <ImageUpload path={`/brands/${brandId}/logo`} title={t('settings.business.logoTitle')} hint={t('settings.brand.logoHint', { name: defaultName })} />
      <ImageUpload path={`/brands/${brandId}/signature`} title={t('settings.signature.imageTitle')} hint={t('settings.brand.signatureHint', { name: defaultName })} />
    </div>
  );
}

/** Email: the From name and address, Reply-To and the blind copies of this brand. */
export function BrandEmailTab({ brandId }: { brandId: number }) {
  return (
    <ValuesForm
      brandId={brandId}
      title="settings.brand.emailTitle"
      intro="settings.brand.emailIntro"
      fields={[
        ['senderName', 'settings.brand.senderName'],
        ['senderEmail', 'settings.brand.senderEmail', { dir: 'ltr', hint: 'settings.brand.senderEmailHint' }],
        ['replyTo', 'settings.brand.replyTo', { dir: 'ltr' }],
        ['bccEmails', 'settings.brand.bccEmails', { dir: 'ltr' }],
      ]}
    />
  );
}

/** Message texts: a note each email and WhatsApp message of this brand carries. */
export function BrandTextsTab({ brandId }: { brandId: number }) {
  return (
    <ValuesForm
      brandId={brandId}
      title="settings.brand.textsTitle"
      intro="settings.brand.textsIntro"
      fields={[
        ['textDocumentEmail', 'settings.brand.textDocumentEmail', { multiline: true }],
        ['textReminderEmail', 'settings.brand.textReminderEmail', { multiline: true }],
        ['textContractEmail', 'settings.brand.textContractEmail', { multiline: true }],
        ['textWhatsapp', 'settings.brand.textWhatsapp', { multiline: true }],
      ]}
    />
  );
}

/** Payment methods: the brand's payment details and links, then its payment methods. */
export function BrandPaymentTab({ brandId }: { brandId: number }) {
  return (
    <div className="flex flex-col gap-6">
      <ValuesForm
        brandId={brandId}
        title="settings.brand.paymentTitle"
        intro="settings.brand.paymentIntro"
        fields={[
          ['paymentInstructions', 'settings.business.paymentInstructionsLabel', { multiline: true }],
          ['bankDetails', 'settings.business.bankDetailsLabel', { multiline: true }],
          ['paymentLinkStripe', 'settings.business.paymentLinkStripeLabel', { dir: 'ltr' }],
          ['paymentLinkPaypal', 'settings.business.paymentLinkPaypalLabel', { dir: 'ltr' }],
        ]}
      />
      <PaymentMethodsTab brandId={brandId} />
    </div>
  );
}
