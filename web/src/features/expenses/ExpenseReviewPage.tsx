import { useCallback, useEffect, useState } from 'react';
import { SeriesPanel } from './SeriesPanel';
import { BackLink } from '../../components/BackLink';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { usePreferences } from '../../app/preferences';
import { useT } from '../../i18n';
import { useToast } from '../../components/Toast';
import { DemoReadOnlyNote, useDemoReadOnly } from '../../app/demo';
import { safeFrom } from '../../lib/from';
import {
  type Category,
  type Expense,
  type ExpenseStatus,
  type Supplier,
  attachExpenseFile,
  deleteExpense,
  fileDownloadUrl,
  getExpense,
  listCategories,
  listSuppliers,
  nextExpense,
  readExpenseAgain,
  setExpenseStatus,
  updateExpense,
} from './api';
import { formatMinor } from './format';
import { type RateState, RecognitionRates, RecognitionResult, rateEdit, useRecognition } from './recognition';

interface FormState {
  categoryId: string;
  documentNumber: string;
  documentDate: string;
  currency: string;
  amount: string;
  vatAmount: string;
  notes: string;
}

/** R39: the reader's reason for an unread expense, from the column or, on older rows, from the note. */
function notReadReason(e: Expense): string {
  if (e.read_error) return e.read_error;
  return /Not read automatically:\s*([^\n|]*)/.exec(e.notes ?? '')?.[1]?.trim() ?? '';
}

function toForm(e: Expense): FormState {
  return {
    categoryId: e.category_id ? String(e.category_id) : '',
    documentNumber: e.document_number ?? '',
    documentDate: e.document_date ?? '',
    currency: e.currency,
    amount: (e.amount_minor / 100).toFixed(2),
    vatAmount: (e.vat_amount_minor / 100).toFixed(2),
    notes: e.notes ?? '',
  };
}

type AiField = 'categoryId' | 'documentNumber' | 'documentDate' | 'currency' | 'amount' | 'vatAmount';

/**
 * R61: a field the reader filled looks different (dashed teal border, tint, "Read by AI" title) until
 * the user changes it or accepts the expense. A changed value is the user's own.
 */
export function aiFilled(expense: Expense, form: FormState, field: AiField): boolean {
  return expense.status === 'new' && expense.read_status === 'read' && form[field] === toForm(expense)[field];
}

const FIELD = 'mt-1 w-full min-h-10 rounded-control border px-3 py-2 text-sm text-ink';
const fieldClass = (ai: boolean, extra = '') => `${extra}${FIELD} ${ai ? 'border-dashed border-accent-ink bg-tile-green' : 'border-line bg-canvas'}`;

export function ExpenseReviewPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  // R81: opened from a bank line, Back returns to that list.
  const [search] = useSearchParams();
  const [expense, setExpense] = useState<Expense | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reading, setReading] = useState(false);
  // R70: what the person typed over the category's rates.
  const [rates, setRates] = useState<RateState>({});
  const { locale } = usePreferences();
  const recognition = useRecognition(expense?.id ?? null, form, rates);
  const toast = useToast();
  // R29: on the demo the sample expenses are read-only. A visitor's own uploads review as usual.
  const ai = (field: AiField) => (expense && form ? aiFilled(expense, form, field) : false);
  const readOnly = useDemoReadOnly(expense ? { demo_session_id: expense.demo_session_id ?? null } : null);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    const [e, cats, sups] = await Promise.all([getExpense(Number(id)), listCategories(), listSuppliers()]);
    setExpense(e);
    setCategories(cats);
    setSuppliers(sups);
    setForm(toForm(e));
    setRates({});
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function afterDecision() {
    if (!expense) return;
    const next = await nextExpense(expense.id);
    navigate(next ? `/expenses/${next.id}` : '/expenses');
  }

  async function save() {
    if (!expense || !form) return;
    setSaving(true);
    setError(null);
    try {
      await updateExpense(expense.id, {
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        documentNumber: form.documentNumber || null,
        documentDate: form.documentDate || null,
        currency: form.currency,
        amount: form.amount,
        vatAmount: form.vatAmount || null,
        notes: form.notes || null,
        ...rateEdit(rates),
      });
    } catch {
      setError(t('expenses.review.saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function decide(status: ExpenseStatus) {
    if (!expense) return;
    setSaving(true);
    setError(null);
    try {
      await save();
      if (status === 'returned') {
        if (!returnReason.trim()) {
          setError(t('expenses.review.reasonRequiredError'));
          return;
        }
        await setExpenseStatus(expense.id, 'returned', returnReason.trim());
      } else {
        await setExpenseStatus(expense.id, status);
      }
      await afterDecision();
    } catch {
      setError(t('expenses.review.statusUpdateError'));
    } finally {
      setSaving(false);
    }
  }

  // R39: read the file again. Unsaved typing is saved first, so the server keeps it.
  async function readAgain() {
    if (!expense || !form) return;
    setReading(true);
    setError(null);
    try {
      if (JSON.stringify(form) !== JSON.stringify(toForm(expense)) || Object.keys(rates).length > 0) await save();
      const res = await readExpenseAgain(expense.id);
      setExpense(res.expense);
      setForm(res.read ? toForm(res.expense) : { ...form, notes: res.expense.notes ?? '' });
      if (res.read) toast.push(t('expenses.review.readDone'), 'success');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('expenses.review.readError'));
    } finally {
      setReading(false);
    }
  }

  async function remove() {
    if (!expense) return;
    setSaving(true);
    setError(null);
    try {
      await deleteExpense(expense.id);
      navigate('/expenses');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('expenses.review.deleteError'));
      setSaving(false);
    }
  }

  const supplier = suppliers.find((s) => s.id === expense?.supplier_id);

  if (!expense || !form) {
    return (
      <section className="mx-auto max-w-5xl">
        <p className="text-sm text-muted">{t('expenses.loading')}</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-5xl">
      <BackLink to={safeFrom(search.get('from')) ?? '/expenses'} />
      <h1 id="page-title" className="font-heading text-3xl text-ink">
        {t('expenses.review.title')}
      </h1>
      {error && <p className="mt-4 text-sm text-danger">{error}</p>}
      {readOnly && (
        <div className="mt-4">
          <DemoReadOnlyNote />
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-card border border-line bg-canvas p-2">
          {expense.file_id ? (
            <iframe title={t('expenses.review.fileIframeTitle')} src={fileDownloadUrl(expense.file_id)} className="h-[340px] w-full rounded md:h-[600px]" />
          ) : (
            <div className="flex flex-col items-center gap-3 p-10 text-center text-sm text-muted">
              <p>{t('expenses.review.noFile')}</p>
              {!readOnly && (
                <label className="cursor-pointer rounded-control border border-brand px-4 py-2 font-semibold text-brand hover:bg-band">
                  {t('expenses.review.addFile')}
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    className="hidden"
                    data-testid="add-file"
                    onChange={async (ev) => {
                      const f = ev.target.files?.[0];
                      if (!f) return;
                      try {
                        setExpense(await attachExpenseFile(expense.id, f));
                      } catch (err) {
                        setError(err instanceof Error && err.message ? err.message : t('expenses.review.addFileError'));
                      }
                    }}
                  />
                </label>
              )}
            </div>
          )}
        </div>

        <div className="rounded-card border border-line bg-canvas p-6">
          {expense.read_status === 'failed' && expense.status === 'new' && (
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-md border border-line bg-band p-3" data-testid="not-read-notice">
              <p className="min-w-0 flex-1 text-sm text-ink" role="status">
                {t('expenses.review.notReadNotice', { reason: notReadReason(expense) })}
              </p>
              {expense.file_id !== null && (
                <button
                  type="button"
                  disabled={reading || saving || readOnly}
                  onClick={readAgain}
                  className="rounded-control border border-brand px-4 py-1.5 text-sm font-semibold text-brand hover:bg-canvas disabled:opacity-50"
                >
                  {reading ? t('expenses.review.reading') : t('expenses.review.readAgain')}
                </button>
              )}
            </div>
          )}
          {expense.status === 'new' && expense.read_status === 'read' && (
            <p data-testid="ai-legend" className="mb-4 flex items-center gap-2 rounded-control border border-dashed border-accent-ink bg-tile-green px-3 py-2 text-sm text-ink">
              {t('expenses.review.aiLegend')}
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <dt className="text-muted">{t('expenses.review.supplierLabel')}</dt>
            <dd className="text-ink">
              {supplier?.name ??
                t('expenses.review.supplierIdFallback', {
                  id: expense.supplier_id ?? t('expenses.common.dash'),
                })}
            </dd>
          </dl>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="col-span-2 text-sm text-muted">
              {t('expenses.review.categoryLabel')}
              <select
                className={fieldClass(ai('categoryId'), '')}
                data-ai-filled={ai('categoryId') || undefined}
                title={ai('categoryId') ? t('expenses.review.aiFilledTitle') : undefined}
                value={form.categoryId}
                onChange={(e) => {
                  setForm({ ...form, categoryId: e.target.value });
                  // R70: a new category brings its own rates.
                  setRates({ giftRecipient: rates.giftRecipient, giftAbroad: rates.giftAbroad, tripNights: rates.tripNights, tripDays: rates.tripDays });
                }}
              >
                <option value="">{t('expenses.review.noCategoryOption')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {(locale === 'he' ? c.name_he : null) ?? c.name_en}
                  </option>
                ))}
              </select>
              {categories.find((c) => String(c.id) === form.categoryId)?.key === 'office_rent' && (
                <span className="mt-1 block text-xs" data-testid="office-rent-hint">{t('expenses.manual.officeRentHint')}</span>
              )}
            </label>
            {recognition && <RecognitionRates expense={expense} preview={recognition} rates={rates} onChange={setRates} />}

            <label className="text-sm text-muted">
              {t('expenses.review.documentNumberLabel')}
              <input
                className={fieldClass(ai('documentNumber'), '')}
                data-ai-filled={ai('documentNumber') || undefined}
                title={ai('documentNumber') ? t('expenses.review.aiFilledTitle') : undefined}
                value={form.documentNumber}
                onChange={(e) => setForm({ ...form, documentNumber: e.target.value })}
              />
            </label>
            <label className="text-sm text-muted">
              {t('expenses.review.documentDateLabel')}
              <input
                type="date"
                dir="ltr"
                className={fieldClass(ai('documentDate'), '')}
                data-ai-filled={ai('documentDate') || undefined}
                title={ai('documentDate') ? t('expenses.review.aiFilledTitle') : undefined}
                value={form.documentDate}
                onChange={(e) => setForm({ ...form, documentDate: e.target.value })}
              />
            </label>

            <label className="text-sm text-muted">
              {t('expenses.review.currencyLabel')}
              <input
                className={fieldClass(ai('currency'), '')}
                data-ai-filled={ai('currency') || undefined}
                title={ai('currency') ? t('expenses.review.aiFilledTitle') : undefined}
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
              />
            </label>
            <label className="text-sm text-muted">
              {t('expenses.review.amountLabel')}
              <input
                className={fieldClass(ai('amount'), 'ltr-nums ')}
                data-ai-filled={ai('amount') || undefined}
                title={ai('amount') ? t('expenses.review.aiFilledTitle') : undefined}
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </label>
            <label className="text-sm text-muted">
              {t('expenses.review.vatAmountLabel')}
              <input
                className={fieldClass(ai('vatAmount'), 'ltr-nums ')}
                data-ai-filled={ai('vatAmount') || undefined}
                title={ai('vatAmount') ? t('expenses.review.aiFilledTitle') : undefined}
                value={form.vatAmount}
                onChange={(e) => setForm({ ...form, vatAmount: e.target.value })}
              />
            </label>
            {expense.amount_ils_minor !== null && (
              <p className="ltr-nums col-span-2 text-xs text-muted">
                {t('expenses.review.fxRateNote', {
                  amount: formatMinor(expense.amount_ils_minor, 'ILS'),
                  rate: expense.fx_rate ?? '1',
                  source: expense.fx_source ?? t('expenses.review.homeCurrencyFallback'),
                })}
              </p>
            )}

            {recognition && <RecognitionResult preview={recognition} />}

            <label className="col-span-2 text-sm text-muted">
              {t('expenses.review.notesLabel')}
              <textarea
                className="mt-1 w-full rounded-md border border-line bg-canvas p-2 text-sm"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </label>
          </div>

          <div className="mt-6 flex flex-wrap gap-2">
            <button type="button" disabled={saving || readOnly} onClick={() => decide('filed')} className="rounded-control bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:opacity-90 disabled:opacity-50">
              {t('expenses.review.fileButton')}
            </button>
            <button type="button" disabled={saving || readOnly} onClick={() => decide('not_expense')} className="rounded-control border border-line px-4 py-2 text-sm text-ink hover:bg-canvas disabled:opacity-50">
              {t('expenses.review.notExpenseButton')}
            </button>
            <button type="button" disabled={saving || readOnly} onClick={() => decide('duplicate')} className="rounded-control border border-line px-4 py-2 text-sm text-ink hover:bg-canvas disabled:opacity-50">
              {t('expenses.review.markDuplicateButton')}
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input
              placeholder={t('expenses.review.returnReasonPlaceholder')}
              className="min-w-[12rem] flex-1 rounded-md border border-line bg-canvas p-2 text-sm"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
            />
            <button type="button" disabled={saving || readOnly} onClick={() => decide('returned')} className="rounded-control border border-brand px-4 py-2 text-sm text-brand hover:bg-band disabled:opacity-50">
              {t('expenses.review.returnButton')}
            </button>
          </div>

          {(expense.status === 'new' || expense.status === 'duplicate') && (
            <div className="mt-6 border-t border-line pt-4">
              {!confirmDelete ? (
                <button
                  type="button"
                  disabled={saving || readOnly}
                  onClick={() => setConfirmDelete(true)}
                  className="rounded-control border border-danger px-4 py-2 text-sm text-danger hover:bg-canvas disabled:opacity-50"
                >
                  {t('expenses.review.deleteButton')}
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2" role="alert">
                  <span className="text-sm text-ink">{t('expenses.review.deleteConfirmText')}</span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={remove}
                    className="rounded-control bg-danger px-4 py-2 text-sm font-semibold text-brand-ink hover:opacity-90 disabled:opacity-50"
                  >
                    {t('expenses.review.deleteConfirmButton')}
                  </button>
                  <button type="button" disabled={saving} onClick={() => setConfirmDelete(false)} className="rounded-control border border-line px-4 py-2 text-sm text-ink">
                    {t('expenses.review.deleteCancel')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {expense.recurring_series_id ? (
        <SeriesPanel
          seriesId={expense.recurring_series_id}
          currentId={expense.id}
          onDeleted={() => navigate('/expenses')}
        />
      ) : null}
    </section>
  );
}
