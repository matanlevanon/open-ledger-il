import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TextareaField } from '../../components/fields';
import { useToast } from '../../components/Toast';
import { useT } from '../../i18n';
import { btnPrimary } from '../documents/ui';
import { BusinessTab } from '../settings/BusinessTab';
import { BusinessTypeCard } from '../settings/BusinessTypeCard';
import { FinancySection } from '../settings/FinancySection';
import { ImageUpload } from '../settings/ImageUpload';
import { PaymentMethodsTab } from '../settings/PaymentMethodsTab';
import { TaxProfileCard } from '../settings/TaxProfileCard';
import { WiseSection } from '../settings/WiseSection';
import { fetchBusiness, updateBusiness } from '../settings/api';
import type { StepId } from './api';

/** Bank details printed on documents. Opens with the saved text. */
function BankDetailsStep({ refresh }: { refresh: () => Promise<void> }) {
  const t = useT();
  const toast = useToast();
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchBusiness()
      .then((b) => setText(b.business.bank_details ?? ''))
      .catch(() => setText(''));
  }, []);

  if (text === null) return <p className="text-sm text-muted">{t('settings.loading')}</p>;
  const save = async () => {
    setSaving(true);
    try {
      await updateBusiness({ bankDetails: text });
      toast.push(t('onboarding.bankDetails.saved'));
      await refresh();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('settings.business.saveErrorFallback'), 'danger');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <TextareaField label={t('settings.business.bankDetailsLabel')} value={text} onChange={(e) => setText(e.target.value)} rows={3} hint={t('settings.business.bankDetailsHint')} />
      <button type="button" className={`${btnPrimary} w-fit`} disabled={saving} onClick={save}>
        {t('onboarding.bankDetails.save')}
      </button>
    </div>
  );
}

/**
 * R75: what each walkthrough step shows. The same cards Settings shows, so a done step opens
 * filled with the saved values, and a save in either place is the same save.
 */
export function StepContent({ id, refresh, onLeave }: { id: StepId; refresh: () => Promise<void>; onLeave: () => void }) {
  const t = useT();
  switch (id) {
    case 'type':
      return <BusinessTypeCard />;
    case 'details':
      return <BusinessTab setup onSaved={() => void refresh()} />;
    case 'ita':
      return (
        <Link to="/ita" className={`${btnPrimary} inline-block`} onClick={onLeave}>
          {t('onboarding.ita.open')}
        </Link>
      );
    case 'branding':
      return (
        <div className="flex flex-col gap-4">
          <ImageUpload path="/business/logo" title={t('settings.business.logoTitle')} hint={t('settings.business.logoHint')} />
          <ImageUpload path="/business/signature" title={t('settings.signature.imageTitle')} hint={t('settings.signature.imageHint')} />
        </div>
      );
    case 'payments':
      return <PaymentMethodsTab />;
    case 'bankDetails':
      return <BankDetailsStep refresh={refresh} />;
    case 'taxProfile':
      return <TaxProfileCard />;
    case 'bankConnection':
      return (
        <div className="flex flex-col gap-4">
          <FinancySection demo={false} />
          <WiseSection demo={false} />
        </div>
      );
  }
}
