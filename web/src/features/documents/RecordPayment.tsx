import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { type PaymentInput, type PaymentMethod, boiRate } from './api';
import { ChequeBankFields } from './ChequeBankFields';
import { METHOD_LABEL_KEYS, convertBetween, currencySymbol, formatMinor, money, parseMinor, rateBetween, todayLocal } from './format';
import { ErrorNote, btnPrimary, input, label } from './ui';

const plain = (minor: number) => formatMinor(minor).replace(/,/g, '');

export interface RecordPaymentSubmit extends PaymentInput {
  overrideRate: string | null;
  latestRate: boolean;
}

/**
 * The Payments panel of an open document. R81: the money can arrive in another currency than the
 * document. Then Received is what arrived, Settles is what it closes in the document's currency,
 * and the rate is one over the other. The server checks all three again.
 */
export function RecordPayment({
  remaining,
  prefill,
  currency,
  busy,
  methods,
  onSubmit,
}: {
  remaining: number;
  /** R40, R81: from Bank activity, the deposit's amount, its own currency and its day. Method stays Bank transfer. */
  prefill?: { amountMinor: number; currency: string; paidOn: string | null } | null;
  currency: string;
  busy: boolean;
  methods: PaymentMethod[];
  onSubmit: (p: RecordPaymentSubmit) => void;
}) {
  const t = useT();
  // A deposit in the document's currency fills the amount, never above the open balance. In another
  // currency it is what arrived, and it settles the open balance until the person says otherwise.
  const sameCurrency = prefill?.currency === currency;
  const [method, setMethod] = useState('bank_transfer');
  const [methodId, setMethodId] = useState<number | null>(null);
  const [paidOn, setPaidOn] = useState(prefill?.paidOn ?? todayLocal());
  const [amount, setAmount] = useState(plain(sameCurrency ? Math.min(prefill!.amountMinor, remaining) : remaining));
  const [reference, setReference] = useState('');
  const [crossed, setCrossed] = useState(false);
  const [bank, setBank] = useState({ bankNumber: '', branchNumber: '', accountNumber: '' });
  const [rate, setRate] = useState('');
  const [latest, setLatest] = useState(false);
  const [pickedCurrency, setPickedCurrency] = useState(prefill?.currency ?? currency);
  const [received, setReceived] = useState(prefill && !sameCurrency ? plain(prefill.amountMinor) : '');
  const [settles, setSettles] = useState(plain(remaining));
  const [error, setError] = useState<string | null>(null);
  const foreign = currency !== 'ILS';
  // The document's currency, shekels, and any currency a payment method takes.
  const currencies = [...new Set([currency, 'ILS', ...methods.flatMap((m) => (m.currency ? [m.currency] : []))])];
  const paidCurrency = currencies.includes(pickedCurrency) ? pickedCurrency : currency;
  const converted = paidCurrency !== currency;
  const receivedMinor = parseMinor(received);
  const settlesMinor = parseMinor(settles);
  const impliedRate = foreign ? rateBetween(receivedMinor, settlesMinor) : rateBetween(settlesMinor, receivedMinor);
  const isCheque = methodId !== null ? methods.find((m) => m.id === methodId)?.type === 'cheque' : method === 'cheque';

  // The checkbox fills Settles at the Bank of Israel rate of the payment day. It stays editable.
  useEffect(() => {
    if (!converted || !latest || !paidOn || receivedMinor === null || receivedMinor <= 0) return;
    let live = true;
    Promise.all([boiRate(paidCurrency, paidOn), boiRate(currency, paidOn)])
      .then(([from, to]) => {
        if (!live) return;
        setError(null);
        setSettles(plain(convertBetween(receivedMinor, from, to)));
      })
      .catch(() => live && setError(t('documents.page.boiRateError')));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [converted, latest, receivedMinor, paidOn, paidCurrency, currency]);

  return (
    <form
      className={`mt-4 grid items-end gap-2 ${currencies.length > 1 ? 'md:grid-cols-[160px_150px_1fr_220px_auto]' : 'md:grid-cols-[160px_150px_1fr_130px_auto]'}`}
      onSubmit={(e) => {
        e.preventDefault();
        const amountMinor = converted ? settlesMinor : parseMinor(amount);
        if (amountMinor === null || amountMinor <= 0) return setError(t('documents.page.checkAmountError'));
        if (converted && (receivedMinor === null || receivedMinor <= 0)) return setError(t('documents.page.checkAmountError'));
        if (converted && amountMinor > remaining) return setError(t('documents.page.aboveBalance', { amount: money(remaining, currency) }));
        setError(null);
        onSubmit({
          method,
          methodId,
          paidOn,
          amountMinor,
          reference: reference || null,
          chequeCrossed: crossed,
          bankNumber: isCheque ? bank.bankNumber || null : null,
          branchNumber: isCheque ? bank.branchNumber || null : null,
          accountNumber: isCheque ? bank.accountNumber || null : null,
          ...(converted ? { paidCurrency, paidAmountMinor: receivedMinor } : {}),
          overrideRate: foreign && !converted && !latest && rate.trim() ? rate.trim() : null,
          latestRate: foreign && !converted && latest,
        });
      }}
    >
      {methods.length > 0 ? (
        <select
          aria-label={t('documents.page.paymentMethodAriaLabel')}
          className={input}
          value={methodId ?? ''}
          onChange={(e) => setMethodId(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="" disabled>
            {t('documents.page.paymentMethodAriaLabel')}
          </option>
          {methods.map((m) => (
            <option key={m.id} value={m.id}>
              {m.display_name}
            </option>
          ))}
        </select>
      ) : (
        <select aria-label={t('documents.page.paymentMethodAriaLabel')} className={input} value={method} onChange={(e) => setMethod(e.target.value)}>
          {Object.entries(METHOD_LABEL_KEYS).map(([k, messageKey]) => (
            <option key={k} value={k}>
              {t(messageKey)}
            </option>
          ))}
        </select>
      )}
      <input aria-label={t('documents.page.paidOnAriaLabel')} type="date" dir="ltr" className={input} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
      <input
        aria-label={t('documents.page.referenceAriaLabel')}
        placeholder={t('documents.page.referenceAriaLabel')}
        className={input}
        value={reference}
        onChange={(e) => setReference(e.target.value)}
      />
      <div className="flex items-end gap-2">
        {converted ? (
          <label className="block min-w-0 flex-1">
            <span className={label}>{t('documents.page.received', { currency: currencySymbol(paidCurrency) })}</span>
            <input inputMode="decimal" dir="ltr" className={input} value={received} onChange={(e) => setReceived(e.target.value)} />
          </label>
        ) : (
          <input
            aria-label={t('documents.page.amountInCurrency', { currency })}
            inputMode="decimal"
            className={`${input} min-w-0 flex-1`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        )}
        {currencies.length > 1 && (
          <span className="w-20 shrink-0">
            <select aria-label={t('documents.page.currencyPaid')} className={input} value={paidCurrency} onChange={(e) => setPickedCurrency(e.target.value)}>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
      <button type="submit" className={btnPrimary} disabled={busy}>
        {t('documents.page.recordPayment')}
      </button>
      {isCheque && (
        <label className="flex items-center gap-2 text-sm md:col-span-5">
          <input type="checkbox" checked={crossed} onChange={(e) => setCrossed(e.target.checked)} /> {t('documents.page.crossedCheque')}
        </label>
      )}
      {isCheque && <ChequeBankFields index={1} value={bank} onChange={(patch) => setBank({ ...bank, ...patch })} />}
      {converted ? (
        <div className="grid gap-2 md:col-span-2 md:grid-cols-2">
          <label className="block">
            <span className={label}>{t('documents.page.settles', { currency: currencySymbol(currency) })}</span>
            <input inputMode="decimal" dir="ltr" className={input} value={settles} onChange={(e) => setSettles(e.target.value)} />
          </label>
          <div>
            <span className={label}>{t('documents.page.impliedRate')}</span>
            <p dir="ltr" data-testid="implied-rate" className="ltr-nums py-2 text-sm tabular-nums">
              {impliedRate
                ? t('documents.page.impliedRateValue', { from: foreign ? currency : paidCurrency, rate: impliedRate, to: foreign ? paidCurrency : currency })
                : ''}
            </p>
          </div>
        </div>
      ) : (
        foreign && (
          <label className="block md:col-span-2">
            <span className={label}>{t('documents.page.receiptRateLabel', { currency })}</span>
            <input
              aria-label={t('documents.page.receiptRateLabel', { currency })}
              inputMode="decimal"
              dir="ltr"
              className={input}
              value={rate}
              disabled={latest}
              placeholder={t('documents.page.receiptRatePlaceholder')}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>
        )
      )}
      {(foreign || converted) && (
        <label className="flex items-center gap-2 text-sm md:col-span-3 md:self-end">
          <input type="checkbox" checked={latest} onChange={(e) => setLatest(e.target.checked)} /> {t('documents.editor.latestRateLabel')}
        </label>
      )}
      <p className="text-xs text-muted md:col-span-5">{t('documents.page.recordPaymentHint')}</p>
      <ErrorNote error={error} />
    </form>
  );
}
