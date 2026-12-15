import { useEffect, useState } from 'react';
import type { Brand } from '../../api/businesses';
import { CopyFromBrand } from '../../components/CopyFromBrand';
import { DeleteButton } from '../../components/DeleteButton';
import { BrandFilter, brandName, defaultBrand, manyBrands, useBrands, useRememberedBrand } from '../../components/brands';
import { SelectField, TextField } from '../../components/fields';
import { useToast } from '../../components/Toast';
import { type PaymentMethod, paymentMethodsApi } from '../documents/api';
import { CURRENCIES } from '../documents/format';
import { type MessageKey, useT } from '../../i18n';
import { ApiError } from './api';

const TYPE_KEYS: Record<PaymentMethod['type'], MessageKey> = {
  bank_transfer: 'settings.paymentMethods.type.bank_transfer',
  bit: 'settings.paymentMethods.type.bit',
  paybox: 'settings.paymentMethods.type.paybox',
  paypal: 'settings.paymentMethods.type.paypal',
  card: 'settings.paymentMethods.type.card',
  cash: 'settings.paymentMethods.type.cash',
  cheque: 'settings.paymentMethods.type.cheque',
  other: 'settings.paymentMethods.type.other',
};
const TYPES = Object.keys(TYPE_KEYS) as PaymentMethod['type'][];

type BankCountry = 'IL' | 'US' | 'OTHER';
const BANK_COUNTRY_KEYS: Record<BankCountry, MessageKey> = {
  IL: 'settings.paymentMethods.bankCountry.IL',
  US: 'settings.paymentMethods.bankCountry.US',
  OTHER: 'settings.paymentMethods.bankCountry.OTHER',
};

interface FormState {
  id: number | null;
  displayName: string;
  type: PaymentMethod['type'];
  currency: string;
  bankCountry: BankCountry;
  routingNumber: string;
  accountType: 'checking' | 'savings';
  bankName: string;
  bankNumber: string;
  branch: string;
  accountNumber: string;
  accountHolder: string;
  iban: string;
  swiftBic: string;
  bankAddress: string;
  identifier: string;
}

const emptyForm = (): FormState => ({
  id: null,
  displayName: '',
  type: 'bank_transfer',
  currency: '',
  bankCountry: 'IL',
  routingNumber: '',
  accountType: 'checking',
  bankName: '',
  bankNumber: '',
  branch: '',
  accountNumber: '',
  accountHolder: '',
  iban: '',
  swiftBic: '',
  bankAddress: '',
  identifier: '',
});

function toForm(m: PaymentMethod): FormState {
  const d = m.details;
  return {
    id: m.id,
    displayName: m.display_name,
    type: m.type,
    currency: m.currency ?? '',
    bankCountry: d.bankCountry === 'US' || d.bankCountry === 'OTHER' ? d.bankCountry : 'IL',
    routingNumber: (d.routingNumber as string) ?? '',
    accountType: d.accountType === 'savings' ? 'savings' : 'checking',
    bankName: (d.bankName as string) ?? '',
    bankNumber: (d.bankNumber as string) ?? '',
    branch: (d.branch as string) ?? '',
    accountNumber: (d.accountNumber as string) ?? '',
    accountHolder: (d.accountHolder as string) ?? '',
    iban: (d.iban as string) ?? '',
    swiftBic: (d.swiftBic as string) ?? '',
    bankAddress: (d.bankAddress as string) ?? '',
    identifier: (d.identifier as string) ?? '',
  };
}

/** A 9-digit ABA routing number with a valid 3-7-1 check digit, the same rule the server applies. */
function isValidAbaRouting(value: string): boolean {
  if (!/^\d{9}$/.test(value)) return false;
  const d = value.split('').map(Number);
  return (3 * (d[0]! + d[3]! + d[6]!) + 7 * (d[1]! + d[4]! + d[7]!) + (d[2]! + d[5]! + d[8]!)) % 10 === 0;
}

function toBody(f: FormState) {
  const us = f.bankCountry === 'US';
  const il = f.bankCountry === 'IL';
  // Only the fields the chosen account format shows are sent, so a hidden leftover never prints.
  const details =
    f.type === 'bank_transfer'
      ? {
          bankCountry: f.bankCountry,
          bankName: f.bankName || null,
          bankNumber: il ? f.bankNumber || null : null,
          branch: il ? f.branch || null : null,
          accountNumber: f.accountNumber || null,
          accountHolder: f.accountHolder || null,
          routingNumber: us ? f.routingNumber.trim() || null : null,
          accountType: us ? f.accountType : null,
          iban: us ? null : f.iban || null,
          swiftBic: f.swiftBic || null,
          bankAddress: f.bankAddress || null,
        }
      : { identifier: f.identifier || null };
  return { displayName: f.displayName, type: f.type, currency: f.currency || null, details };
}

/**
 * R56: a business with more than one brand shows one brand's methods at a time. `brandId` fixes
 * the brand (Settings opened on a brand). A new method asks "All brands" or "Only in" a brand.
 */
export function PaymentMethodsTab({ brandId }: { brandId?: number | null } = {}) {
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [choice, setChoice] = useState<{ mode: 'all' | 'one'; brandId: number } | null>(null);
  const toast = useToast();
  const t = useT();
  const brands = useBrands();
  const many = manyBrands(brands);
  const [remembered, setFilter] = useRememberedBrand('payment-methods', brands);
  // R81: with no brand picked the list shows every brand, each under its own name.
  const [all, setAll] = useState(true);
  const filter = brandId ?? (all ? null : remembered);
  const defId = defaultBrand(brands)?.id ?? null;

  const load = () =>
    paymentMethodsApi
      .list()
      .then((body) => setMethods(body.paymentMethods))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 403) setForbidden(true);
        else setError(err instanceof Error ? err.message : t('settings.paymentMethods.loadErrorFallback'));
      });

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (forbidden) return <p className="text-sm text-muted">{t('settings.ownerOnly')}</p>;
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!methods) return <p className="text-sm text-muted">{t('settings.loading')}</p>;

  // R56: one brand's methods. A method with no brand counts as the default brand.
  const shown = many && filter !== null ? methods.filter((m) => (m.brand_id ?? defId) === filter) : methods;
  const groups: { brand: Brand | null; methods: PaymentMethod[] }[] =
    many && filter === null
      ? brands.map((b) => ({ brand: b, methods: shown.filter((m) => (m.brand_id ?? defId) === b.id) })).filter((g) => g.methods.length > 0)
      : [{ brand: null, methods: shown }];

  const save = async () => {
    if (!form) return;
    if (form.id === null && many && !choice) {
      setChoice({ mode: 'one', brandId: filter ?? defId ?? brands[0]!.id });
      return;
    }
    setSaving(true);
    try {
      const where = choice ? (choice.mode === 'all' ? { allBrands: true } : { brandIds: [choice.brandId] }) : {};
      const body = form.id === null ? await paymentMethodsApi.create({ ...toBody(form), ...where }) : await paymentMethodsApi.update(form.id, toBody(form));
      setMethods(body.paymentMethods);
      setForm(null);
      setChoice(null);
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('settings.paymentMethods.saveErrorFallback'), 'danger');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (m: PaymentMethod) => {
    const body = m.active === 1 ? await paymentMethodsApi.deactivate(m.id) : await paymentMethodsApi.activate(m.id);
    setMethods(body.paymentMethods);
  };

  // Moves within the shown brand's list. The server takes the whole order, so swap the two in it.
  const move = async (list: PaymentMethod[], index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= list.length) return;
    const ids = methods.map((m) => m.id);
    const a = ids.indexOf(list[index]!.id);
    const b = ids.indexOf(list[target]!.id);
    [ids[a], ids[b]] = [ids[b]!, ids[a]!];
    const body = await paymentMethodsApi.reorder(ids);
    setMethods(body.paymentMethods);
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('settings.paymentMethods.intro')}</p>
      {many && filter !== null && <CopyFromBrand brandId={filter} kind="paymentMethods" onCopied={() => void load()} />}

      {brandId === undefined && (
        <BrandFilter
          brands={brands}
          value={filter === null ? '' : String(filter)}
          onChange={(id) => {
            setAll(id === '');
            if (id !== '') setFilter(Number(id));
          }}
          allLabel={t('clients.brands.all')}
          label={t('settings.paymentMethods.brandFilter')}
          testId="payment-methods-brand-filter"
        />
      )}

      {shown.length === 0 && !form && <p className="text-sm text-muted">{t('settings.paymentMethods.empty')}</p>}

      {groups.map((group) => (
        <section key={group.brand?.id ?? 'one'} aria-label={group.brand ? brandName(group.brand, t('brands.sameAsBusiness')) : undefined}>
          {group.brand && <h3 className="mb-2 text-sm font-semibold text-ink">{brandName(group.brand, t('brands.sameAsBusiness'))}</h3>}
          <ul className="flex flex-col gap-2">
            {group.methods.map((m, i) => (
              <li key={m.id} className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2">
                <div className="text-sm">
                  <span className={m.active === 0 ? 'text-muted' : ''}>{m.display_name}</span>
                  <span className="ms-2 text-xs text-muted">
                    {t(TYPE_KEYS[m.type])}
                    {m.currency ? ` · ${m.currency}` : ` · ${t('settings.paymentMethods.anyCurrency')}`}
                  </span>
                  {m.active === 0 && <span className="ms-2 rounded-control bg-surface px-2 py-0.5 text-xs text-muted">{t('settings.paymentMethods.inactiveLabel')}</span>}
                </div>
                <div className="flex shrink-0 gap-1 text-xs">
                  <button type="button" className="rounded-control border border-line px-2 py-1 hover:bg-surface" onClick={() => move(group.methods, i, -1)} disabled={i === 0}>
                    {t('settings.paymentMethods.moveUpButton')}
                  </button>
                  <button
                    type="button"
                    className="rounded-control border border-line px-2 py-1 hover:bg-surface"
                    onClick={() => move(group.methods, i, 1)}
                    disabled={i === group.methods.length - 1}
                  >
                    {t('settings.paymentMethods.moveDownButton')}
                  </button>
                  <button type="button" className="rounded-control border border-line px-2 py-1 hover:bg-surface" onClick={() => setForm(toForm(m))}>
                    {t('settings.paymentMethods.editButton')}
                  </button>
                  <button type="button" className="rounded-control border border-line px-2 py-1 hover:bg-surface" onClick={() => void toggleActive(m)}>
                    {m.active === 1 ? t('settings.paymentMethods.deactivateButton') : t('settings.paymentMethods.activateButton')}
                  </button>
                  <DeleteButton
                    name={m.display_name}
                    className="rounded-control border border-danger px-2 py-1 text-danger hover:bg-surface"
                    onDelete={async () => setMethods((await paymentMethodsApi.remove(m.id)).paymentMethods)}
                    onSwitchOff={m.active === 1 ? async () => setMethods((await paymentMethodsApi.deactivate(m.id)).paymentMethods) : undefined}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {form ? (
        <div className="flex flex-col gap-3 rounded-md border border-line p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField label={t('settings.paymentMethods.displayNameLabel')} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
            <SelectField
              label={t('settings.paymentMethods.typeLabel')}
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as PaymentMethod['type'] })}
              options={TYPES.map((v) => ({ value: v, label: t(TYPE_KEYS[v]) }))}
            />
            <SelectField
              label={t('settings.paymentMethods.currencyLabel')}
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value })}
              options={[{ value: '', label: t('settings.paymentMethods.anyCurrency') }, ...CURRENCIES.map((c) => ({ value: c, label: c }))]}
            />
          </div>
          {form.type === 'bank_transfer' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SelectField
                label={t('settings.paymentMethods.bankCountryLabel')}
                value={form.bankCountry}
                onChange={(e) => setForm({ ...form, bankCountry: e.target.value as BankCountry })}
                options={(Object.keys(BANK_COUNTRY_KEYS) as BankCountry[]).map((v) => ({ value: v, label: t(BANK_COUNTRY_KEYS[v]) }))}
              />
              <TextField label={t('settings.paymentMethods.bankNameLabel')} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
              {form.bankCountry === 'IL' && (
                <>
                  <TextField label={t('settings.paymentMethods.bankNumberLabel')} value={form.bankNumber} onChange={(e) => setForm({ ...form, bankNumber: e.target.value })} />
                  <TextField label={t('settings.paymentMethods.branchLabel')} value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} />
                </>
              )}
              {form.bankCountry === 'US' && (
                <TextField
                  label={t('settings.paymentMethods.routingNumberLabel')}
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={9}
                  value={form.routingNumber}
                  error={form.routingNumber !== '' && !isValidAbaRouting(form.routingNumber) ? t('settings.paymentMethods.routingNumberInvalid') : undefined}
                  onChange={(e) => setForm({ ...form, routingNumber: e.target.value.replace(/\D/g, '') })}
                />
              )}
              <TextField
                label={t('settings.paymentMethods.accountNumberLabel')}
                value={form.accountNumber}
                onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
              />
              {form.bankCountry === 'US' && (
                <SelectField
                  label={t('settings.paymentMethods.accountTypeLabel')}
                  value={form.accountType}
                  onChange={(e) => setForm({ ...form, accountType: e.target.value as 'checking' | 'savings' })}
                  options={[
                    { value: 'checking', label: t('settings.paymentMethods.accountType.checking') },
                    { value: 'savings', label: t('settings.paymentMethods.accountType.savings') },
                  ]}
                />
              )}
              <TextField
                label={t('settings.paymentMethods.accountHolderLabel')}
                value={form.accountHolder}
                onChange={(e) => setForm({ ...form, accountHolder: e.target.value })}
              />
              {form.bankCountry !== 'US' && (
                <TextField label={t('settings.paymentMethods.ibanLabel')} value={form.iban} onChange={(e) => setForm({ ...form, iban: e.target.value })} />
              )}
              <TextField label={t('settings.paymentMethods.swiftBicLabel')} value={form.swiftBic} onChange={(e) => setForm({ ...form, swiftBic: e.target.value })} />
              <TextField
                label={t('settings.paymentMethods.bankAddressLabel')}
                value={form.bankAddress}
                onChange={(e) => setForm({ ...form, bankAddress: e.target.value })}
              />
            </div>
          ) : (
            <TextField label={t('settings.paymentMethods.identifierLabel')} value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} />
          )}
          {choice && (
            <fieldset className="flex flex-col gap-2 rounded-md border border-line p-3 text-sm" data-testid="payment-method-create-choice">
              <legend className="px-1 font-medium">{t('settings.paymentMethods.createWhere')}</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name="payment-method-brands" checked={choice.mode === 'all'} onChange={() => setChoice({ ...choice, mode: 'all' })} />
                {t('settings.paymentMethods.createAllBrands')}
              </label>
              <label className="flex flex-wrap items-center gap-2">
                <input type="radio" name="payment-method-brands" checked={choice.mode === 'one'} onChange={() => setChoice({ ...choice, mode: 'one' })} />
                {t('settings.paymentMethods.createOnlyIn')}
                <select
                  aria-label={t('settings.paymentMethods.brandLabel')}
                  className="rounded-md border border-line bg-surface px-2 py-1"
                  value={choice.brandId}
                  onChange={(e) => setChoice({ mode: 'one', brandId: Number(e.target.value) })}
                >
                  {brands
                    .filter((b) => b.active === 1)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {brandName(b, t('brands.sameAsBusiness'))}
                      </option>
                    ))}
                </select>
              </label>
            </fieldset>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={
                saving ||
                !form.displayName.trim() ||
                (form.type === 'bank_transfer' && form.bankCountry === 'US' && (!isValidAbaRouting(form.routingNumber) || !form.accountNumber.trim()))
              }
              onClick={save}
              className="w-fit rounded-control bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:opacity-90 disabled:opacity-60"
            >
              {choice ? t('settings.paymentMethods.createButton') : t('settings.paymentMethods.saveButton')}
            </button>
            <button
              type="button"
              className="w-fit rounded-control border border-line px-4 py-2 text-sm hover:bg-surface"
              onClick={() => {
                setForm(null);
                setChoice(null);
              }}
            >
              {t('settings.paymentMethods.cancelButton')}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="w-fit rounded-control border border-line px-4 py-2 text-sm hover:bg-surface"
          onClick={() => setForm(emptyForm())}
        >
          {t('settings.paymentMethods.addButton')}
        </button>
      )}
    </div>
  );
}
