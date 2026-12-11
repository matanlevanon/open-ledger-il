import { useEffect, useState } from 'react';
import { SelectField, TextField, TextareaField } from '../../components/fields';
import { usePreferences } from '../../app/preferences';
import { useT } from '../../i18n';
import { btnPrimary, btnSecondary } from '../documents/ui';
import { type Category, type ManualExpenseInput, createManualExpense, listCategories } from './api';

const CURRENCIES = ['ILS', 'USD', 'EUR', 'GBP'];

/** The deposit date of month `i`, as the server makes it: the day, or the month's last day. */
export function depositDate(start: string, i: number, day: number): string {
  const [y, m] = start.split('-').map(Number) as [number, number];
  const index = y * 12 + (m - 1) + i;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

interface Props {
  onSaved: (count: number) => void;
  onCancel: () => void;
  /** Injected in tests. */
  loadCategories?: () => Promise<Category[]>;
  save?: typeof createManualExpense;
}

/**
 * R75 task 3b: Expenses > New expense. An expense with no file yet, alone or repeating monthly
 * (home rent paid with post-dated checks). Each month becomes its own expense.
 */
export function NewExpenseForm({ onSaved, onCancel, loadCategories = listCategories, save = createManualExpense }: Props) {
  const t = useT();
  const { locale } = usePreferences();
  const today = new Date().toISOString().slice(0, 10);
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({ supplierName: '', date: today, amount: '', currency: 'ILS', categoryId: '', description: '', checkNumber: '' });
  const [repeat, setRepeat] = useState(false);
  const [series, setSeries] = useState({ day: '10', months: '12', startMonth: today.slice(0, 7) });
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadCategories()
      .then(setCategories)
      .catch(() => setCategories([]));
  }, [loadCategories]);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value });
  const day = Number(series.day);
  const months = Number(series.months);
  const seriesOk = Number.isInteger(day) && day >= 1 && day <= 31 && Number.isInteger(months) && months >= 1 && months <= 24 && /^\d{4}-\d{2}$/.test(series.startMonth);
  const picked = categories.find((c) => String(c.id) === form.categoryId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const input: ManualExpenseInput = {
      supplierName: form.supplierName.trim(),
      date: repeat && seriesOk ? depositDate(series.startMonth, 0, day) : form.date,
      amount: form.amount.trim(),
      currency: form.currency,
      categoryId: form.categoryId ? Number(form.categoryId) : null,
      description: form.description.trim() || null,
      checkNumber: form.checkNumber.trim() || null,
      repeat: repeat ? { day, months, startMonth: series.startMonth } : null,
    };
    try {
      const res = await save(input, file);
      onSaved(res.expenses.length);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('expenses.manual.error'));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} data-testid="new-expense" className="mt-6 flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-card">
      <div>
        <h2 className="font-heading text-xl text-ink">{t('expenses.manual.title')}</h2>
        <p className="text-sm text-muted">{t('expenses.manual.intro')}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label={t('expenses.manual.supplier')} required dir="auto" value={form.supplierName} onChange={set('supplierName')} />
        {!repeat && <TextField label={t('expenses.manual.date')} type="date" required className="ltr-nums" value={form.date} onChange={set('date')} />}
        <TextField label={t('expenses.manual.amount')} required inputMode="decimal" dir="ltr" value={form.amount} onChange={set('amount')} />
        <SelectField label={t('expenses.manual.currency')} value={form.currency} onChange={set('currency')} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
        <SelectField
          label={t('expenses.manual.category')}
          value={form.categoryId}
          onChange={set('categoryId')}
          hint={picked?.key === 'office_rent' ? t('expenses.manual.officeRentHint') : undefined}
          options={[{ value: '', label: t('expenses.manual.noCategory') }, ...categories.map((c) => ({ value: String(c.id), label: (locale === 'he' && c.name_he) || c.name_en }))]}
        />
        <TextField label={t('expenses.manual.check')} dir="ltr" value={form.checkNumber} onChange={set('checkNumber')} hint={t('expenses.manual.checkHint')} />
      </div>
      <TextareaField label={t('expenses.manual.description')} rows={2} dir="auto" value={form.description} onChange={set('description')} />

      <label className="flex items-center gap-2 text-sm font-semibold text-ink">
        <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
        {t('expenses.manual.repeat')}
      </label>
      {repeat && (
        <div className="grid grid-cols-1 gap-4 rounded-md bg-canvas p-4 sm:grid-cols-3" data-testid="repeat-fields">
          <TextField label={t('expenses.manual.day')} type="number" min={1} max={31} className="ltr-nums" value={series.day} onChange={(e) => setSeries({ ...series, day: e.target.value })} />
          <TextField label={t('expenses.manual.months')} type="number" min={1} max={24} className="ltr-nums" value={series.months} onChange={(e) => setSeries({ ...series, months: e.target.value })} />
          <TextField label={t('expenses.manual.startMonth')} type="month" className="ltr-nums" value={series.startMonth} onChange={(e) => setSeries({ ...series, startMonth: e.target.value })} />
          {seriesOk && (
            <p className="text-sm text-muted sm:col-span-3" data-testid="repeat-preview">
              {t('expenses.manual.preview', { count: months, first: depositDate(series.startMonth, 0, day), last: depositDate(series.startMonth, months - 1, day) })}
            </p>
          )}
        </div>
      )}

      <label className="flex flex-col gap-1 text-sm text-ink">
        <span className="font-semibold">{t('expenses.manual.file')}</span>
        <input type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <span className="text-xs text-muted">{repeat ? t('expenses.manual.seriesFileHint') : t('expenses.manual.fileHint')}</span>
      </label>

      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={btnPrimary} disabled={saving || (repeat && !seriesOk)}>
          {saving ? t('expenses.manual.saving') : t('expenses.manual.save')}
        </button>
        <button type="button" className={btnSecondary} onClick={onCancel}>
          {t('expenses.manual.cancel')}
        </button>
      </div>
    </form>
  );
}
