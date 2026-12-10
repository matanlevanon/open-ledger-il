import { useState } from 'react';
import { usePreferences } from '../../app/preferences';
import { SelectField, TextField } from '../../components/fields';
import { useToast } from '../../components/Toast';
import { type MessageKey, useT } from '../../i18n';
import { percentText, typedBp } from './TaxProfileCard';

export const VAT_RULES = ['full', 'two_thirds', 'quarter', 'none', 'profile_car', 'profile_phone', 'profile_home', 'custom'] as const;

/** The rates of a category, as GET /expenses/categories returns them. */
export interface CategoryRateFields {
  income_tax_rule?: string;
  income_tax_bp?: number | null;
  vat_rule?: string;
  vat_bp?: number | null;
  fixed_asset?: number;
  depreciation_bp?: number | null;
  rule_note_en?: string | null;
  rule_note_he?: string | null;
  rates_changed?: number;
}

export interface RatesInput {
  incomeTaxPercent?: number;
  vatRule?: string;
  vatPercent?: number;
  fixedAsset?: boolean;
  depreciationPercent?: number;
}

/** One short line: "Income tax 45% · VAT 2/3". */
export function RatesSummary({ rates, patur }: { rates: CategoryRateFields; patur: boolean }) {
  const t = useT();
  const byProfile = rates.income_tax_rule?.startsWith('profile_') === true;
  const tax = t('recognition.rates.summaryTax', { percent: byProfile ? t('recognition.rates.incomeTaxAuto') : `${percentText(rates.income_tax_bp) || '0'}%` });
  const vat = t('recognition.rates.summaryVat', {
    rule: rates.vat_rule === 'custom' ? `${percentText(rates.vat_bp) || '0'}%` : t(`recognition.vat.${rates.vat_rule ?? 'full'}` as MessageKey),
  });
  return (
    <span className="text-xs text-muted">
      {tax}
      {!patur && ` · ${vat}`}
      {rates.rates_changed === 1 && ` · ${t('recognition.rates.changed')}`}
    </span>
  );
}

/** R70: the rates of one category for this business, the law behind them, and Reset. */
export function CategoryRatesEditor({ rates, patur, onSave }: { rates: CategoryRateFields; patur: boolean; onSave: (input: RatesInput | null) => Promise<void> }) {
  const t = useT();
  const toast = useToast();
  const { locale } = usePreferences();
  const [tax, setTax] = useState(percentText(rates.income_tax_bp));
  const [vatRule, setVatRule] = useState(rates.vat_rule ?? 'full');
  const [vat, setVat] = useState(percentText(rates.vat_bp));
  const [asset, setAsset] = useState(rates.fixed_asset === 1);
  const [depreciation, setDepreciation] = useState(percentText(rates.depreciation_bp));
  const note = (locale === 'he' ? rates.rule_note_he : rates.rule_note_en) ?? null;

  /** The fields that changed. Null when a percent is not one. */
  const changed = (): RatesInput | null => {
    const input: RatesInput = {};
    const bad = (text: string) => typedBp(text) === null;
    if (tax !== percentText(rates.income_tax_bp)) {
      if (bad(tax)) return null;
      input.incomeTaxPercent = Number(tax);
    }
    if (vatRule === 'custom') {
      if (vatRule !== rates.vat_rule || vat !== percentText(rates.vat_bp)) {
        if (bad(vat)) return null;
        input.vatPercent = Number(vat);
      }
    } else if (vatRule !== rates.vat_rule) input.vatRule = vatRule;
    if (asset !== (rates.fixed_asset === 1)) input.fixedAsset = asset;
    if (asset && depreciation !== percentText(rates.depreciation_bp)) {
      if (bad(depreciation)) return null;
      input.depreciationPercent = Number(depreciation);
    }
    return input;
  };

  const save = async () => {
    const input = changed();
    if (input === null) {
      toast.push(t('recognition.rates.badPercent'), 'danger');
      return;
    }
    await onSave(input);
  };

  return (
    <div className="flex w-full flex-col gap-3 rounded-card border border-line bg-canvas p-3" data-testid="category-rates">
      {note && <p className="text-xs text-muted">{note}</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <TextField
          label={t('recognition.rates.incomeTax')}
          inputMode="decimal"
          dir="ltr"
          value={tax}
          placeholder={rates.income_tax_rule?.startsWith('profile_') ? t('recognition.rates.incomeTaxAuto') : undefined}
          onChange={(e) => setTax(e.target.value)}
        />
        {!patur && (
          <SelectField
            label={t('recognition.rates.vatRule')}
            value={vatRule}
            onChange={(e) => setVatRule(e.target.value)}
            options={VAT_RULES.map((r) => ({ value: r, label: t(`recognition.vat.${r}`) }))}
          />
        )}
        {!patur && vatRule === 'custom' && <TextField label={t('recognition.rates.vatPercent')} inputMode="decimal" dir="ltr" value={vat} onChange={(e) => setVat(e.target.value)} />}
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={asset} onChange={(e) => setAsset(e.target.checked)} />
          {t('recognition.rates.fixedAsset')}
        </label>
        {asset && <TextField label={t('recognition.rates.depreciation')} inputMode="decimal" dir="ltr" value={depreciation} onChange={(e) => setDepreciation(e.target.value)} />}
      </div>
      {patur && <p className="text-xs text-muted">{t('recognition.rates.paturNote')}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => void save()} className="rounded-control bg-brand px-4 py-1.5 text-sm font-semibold text-brand-ink">
          {t('recognition.rates.save')}
        </button>
        {rates.rates_changed === 1 && (
          <button type="button" onClick={() => void onSave(null)} className="text-sm text-accent-2 hover:underline">
            {t('recognition.rates.reset')}
          </button>
        )}
      </div>
    </div>
  );
}
