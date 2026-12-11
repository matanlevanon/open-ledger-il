import { useEffect, useState } from 'react';
import { usePreferences } from '../../app/preferences';
import { type MessageKey, useT } from '../../i18n';
import { formatMoney } from '../../lib/money';
import { type Expense, type ExpenseEdit, type RecognitionPreview, previewRecognition } from './api';

/**
 * R70: how much of an expense counts for income tax and VAT. The server computes every figure:
 * the screen sends the fields as they stand and shows the answer.
 */
export interface RateState {
  /** Undefined: untouched. Null: Reset. Text: typed. */
  incomeTax?: string | null;
  vat?: string | null;
  giftRecipient?: string;
  giftAbroad?: boolean;
  tripNights?: string;
  tripDays?: string;
  depreciation?: string;
  inServiceDate?: string;
}

const percent = (text: string | null | undefined) => (text === undefined ? undefined : text === null || text.trim() === '' ? null : Number(text));
const whole = percent;

/** The rate fields of PATCH /expenses/:id. Untouched fields stay out. */
export function rateEdit(rates: RateState): ExpenseEdit {
  const edit: ExpenseEdit = {
    incomeTaxPercent: percent(rates.incomeTax),
    vatPercent: percent(rates.vat),
    giftRecipient: rates.giftRecipient === undefined ? undefined : rates.giftRecipient.trim() || null,
    giftAbroad: rates.giftAbroad,
    tripNights: whole(rates.tripNights),
    tripDays: whole(rates.tripDays),
    depreciationPercent: percent(rates.depreciation),
    inServiceDate: rates.inServiceDate === undefined ? undefined : rates.inServiceDate || null,
  };
  return Object.fromEntries(Object.entries(edit).filter(([, v]) => v !== undefined)) as ExpenseEdit;
}

export interface PreviewFields {
  categoryId: string;
  documentDate: string;
  currency: string;
  amount: string;
  vatAmount: string;
}

/** Asks the server for the result a moment after the last change. */
export function useRecognition(expenseId: number | null, fields: PreviewFields | null, rates: RateState): RecognitionPreview | null {
  const [preview, setPreview] = useState<RecognitionPreview | null>(null);
  const edit = rateEdit(rates);
  const query: Record<string, string> | null = fields && {
    categoryId: fields.categoryId,
    ...(fields.documentDate ? { documentDate: fields.documentDate } : {}),
    currency: fields.currency,
    amount: fields.amount,
    vatAmount: fields.vatAmount,
    ...Object.fromEntries(
      (['incomeTaxPercent', 'vatPercent', 'giftRecipient', 'giftAbroad', 'tripNights', 'tripDays'] as const).filter((k) => k in edit).map((k) => [k, edit[k] === null ? '' : String(edit[k])]),
    ),
  };
  const key = query === null ? '' : JSON.stringify(query);
  useEffect(() => {
    if (expenseId === null || key === '') return;
    let live = true;
    const timer = setTimeout(() => {
      previewRecognition(expenseId, JSON.parse(key) as Record<string, string>)
        .then((p) => live && setPreview(p))
        // A half-typed amount or date: the last answer stays until the field reads again.
        .catch(() => undefined);
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [expenseId, key]);
  return preview;
}

const INPUT = 'mt-1 w-full min-h-10 rounded-control border border-line bg-canvas px-3 py-2 text-sm text-ink';
const bpText = (bp: number | null) => (bp === null ? '' : String(bp / 100));

/** The two percents, the law behind them, and the fields a gift, a trip or a fixed asset needs. */
export function RecognitionRates({ expense, preview, rates, onChange }: { expense: Expense; preview: RecognitionPreview; rates: RateState; onChange: (next: RateState) => void }) {
  const t = useT();
  const { locale } = usePreferences();
  const set = (patch: RateState) => onChange({ ...rates, ...patch });
  const patur = preview.entityType === 'osek_patur';
  const typed = typeof rates.incomeTax === 'string' || typeof rates.vat === 'string';
  const note = locale === 'he' ? preview.noteHe : preview.noteEn;
  const rule = preview.incomeTaxRule;

  const text = (label: MessageKey, value: string, put: (v: string) => void, mode: 'decimal' | 'numeric' | 'text' = 'decimal') => (
    <label className="text-sm text-muted">
      {t(label)}
      <input className={`${mode === 'text' ? '' : 'ltr-nums '}${INPUT}`} inputMode={mode} dir={mode === 'text' ? 'auto' : 'ltr'} value={value} onChange={(e) => put(e.target.value)} />
    </label>
  );

  return (
    <div className="col-span-2 grid grid-cols-2 gap-3" data-testid="recognition-rates">
      {text('recognition.expense.incomeTax', rates.incomeTax ?? bpText(preview.incomeTaxBp), (v) => set({ incomeTax: v }))}
      {patur ? (
        <p className="self-end pb-2 text-xs text-muted">{t('recognition.expense.paturNote')}</p>
      ) : (
        text('recognition.expense.vat', rates.vat ?? bpText(preview.vatBp), (v) => set({ vat: v }))
      )}
      <p className="col-span-2 text-xs text-muted">
        {preview.source === 'legacy' ? t('recognition.expense.legacy') : note}{' '}
        {(typed || preview.source === 'manual') && (
          <button type="button" className="text-accent-2 hover:underline" onClick={() => set({ incomeTax: null, vat: null })}>
            {t('recognition.expense.reset')}
          </button>
        )}
      </p>
      {rule === 'gift' && (
        <div className="col-span-2">
          {text('recognition.expense.giftRecipient', rates.giftRecipient ?? expense.gift_recipient ?? '', (v) => set({ giftRecipient: v }), 'text')}
          <label className="mt-2 flex min-h-10 items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={rates.giftAbroad ?? expense.gift_abroad === 1} onChange={(e) => set({ giftAbroad: e.target.checked })} />
            {t('recognition.expense.giftAbroad')}
          </label>
        </div>
      )}
      {rule === 'travel_lodging' && text('recognition.expense.nights', rates.tripNights ?? String(expense.trip_nights ?? ''), (v) => set({ tripNights: v }), 'numeric')}
      {(rule === 'travel_per_diem' || rule === 'travel_car_rental') && text('recognition.expense.days', rates.tripDays ?? String(expense.trip_days ?? ''), (v) => set({ tripDays: v }), 'numeric')}
      {preview.fixedAsset && (
        <>
          {text('recognition.expense.depreciation', rates.depreciation ?? bpText(preview.fixedAsset.depreciationBp), (v) => set({ depreciation: v }))}
          <label className="text-sm text-muted">
            {t('recognition.expense.inService')}
            <input type="date" dir="ltr" className={INPUT} value={rates.inServiceDate ?? preview.fixedAsset.inServiceDate} onChange={(e) => set({ inServiceDate: e.target.value })} />
          </label>
          <p className="col-span-2 text-xs text-muted">{t('recognition.expense.assetNote')}</p>
        </>
      )}
    </div>
  );
}

/** What counts, in shekels, and the warnings. Nothing here blocks saving. */
export function RecognitionResult({ preview }: { preview: RecognitionPreview }) {
  const t = useT();
  const patur = preview.entityType === 'osek_patur';
  const line = (label: MessageKey, minor: number | null) =>
    minor === null ? null : (
      <div className="flex justify-between gap-3">
        <dt className="text-muted">{t(label)}</dt>
        <dd className="ltr-nums font-semibold text-ink">{formatMoney(minor, 'ILS')}</dd>
      </div>
    );
  return (
    <div className="col-span-2 flex flex-col gap-2" data-testid="recognition-result">
      <dl className="flex flex-col gap-1 rounded-control bg-band px-3 py-2 text-sm" aria-label={t('recognition.expense.title')}>
        {line('recognition.expense.recognizedIt', preview.recognizedItMinor)}
        {!patur && line('recognition.expense.vatDeductible', preview.vatDeductibleMinor)}
        {!patur && line('recognition.expense.vatNondeductible', preview.vatNondeductibleMinor)}
      </dl>
      {preview.warnings.map((w) => (
        <p key={w.code} role="status" className="text-sm text-ink">
          {t(`recognition.warn.${w.code}` as MessageKey, { ...w.values, room: formatMoney(Number(w.values?.roomMinor ?? 0), 'ILS') })}
        </p>
      ))}
    </div>
  );
}
