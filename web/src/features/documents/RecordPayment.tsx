import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { type PaymentInput, type PaymentMethod, boiRate } from './api';
import { ChequeBankFields } from './ChequeBankFields';
import { METHOD_LABEL_KEYS, convertBetween, crossRate, currencySymbol, formatMinor, money, parseMinor, parseRate, rateIsFar, todayLocal } from './format';
import { ErrorNote, btnPrimary, input, label } from './ui';

const plain = (minor: number) => formatMinor(minor).replace(/,/g, '');

export interface RecordPaymentSubmit extends PaymentInput {
  overrideRate: string | null;
  latestRate: boolean;
}

/**
 * The Payments panel of an open document. R81: the money can arrive in another currency than the
 * document. R82: then Received and Rate decide, and Settles, what it closes in the document's
 * currency, is worked out from them. The rate starts at the document's own. The server works it
 * out again and stores its own figure.
 */
export function RecordPayment({
  remaining,
  prefill,
  currency,
  documentRate,
  documentDate,
  busy,
  methods,
  onSubmit,
}: {
  remaining: number;
  /** R40, R81: from Bank activity, the deposit's amount, its own currency and its day. Method stays Bank transfer. */
  prefill?: { amountMinor: number; currency: string; paidOn: string | null } | null;
  currency: string;
  /** Shekels for one unit of the document's currency. Null: the document stores none. */
  documentRate: string | null;
  /** Without a stored rate, the Bank of Israel rate of this day is the document's rate. */
  documentDate: string;
  busy: boolean;
  methods: PaymentMethod[];
  onSubmit: (p: RecordPaymentSubmit) => void;
}) {
  const t = useT();
  // A deposit in the document's currency fills the amount, never above the open balance. In another
  // currency it is what arrived, and the rate says how much of the document it settles.
  const sameCurrency = prefill?.currency === currency;
  const [method, setMethod] = useState('bank_transfer');
  const [methodId, setMethodId] = useState<number | null>(null);
  const [paidOn, setPaidOn] = useState(prefill?.paidOn ?? todayLocal());
  const [amount, setAmount] = useState(plain(sameCurrency ? Math.min(prefill!.amountMinor, remaining) : remaining));
  const [reference, setReference] = useState('');
  const [crossed, setCrossed] = useState(false);
  const [bank, setBank] = useState({ bankNumber: '', branchNumber: '', accountNumber: '' });
  const [rate, setRate] = useState('');
  // Null until the person touches the checkbox.
  const [latest, setLatest] = useState<boolean | null>(null);
  const [pickedCurrency, setPickedCurrency] = useState(prefill?.currency ?? currency);
  const [received, setReceived] = useState(prefill && !sameCurrency ? plain(prefill.amountMinor) : '');
  const [typedRate, setTypedRate] = useState<string | null>(null);
  const [ownRate, setOwnRate] = useState(documentRate && parseRate(documentRate));
  const [boi, setBoi] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const foreign = currency !== 'ILS';
  // The document's currency, shekels, and any currency a payment method takes.
  const currencies = [...new Set([currency, 'ILS', ...methods.flatMap((m) => (m.currency ? [m.currency] : []))])];
  const paidCurrency = currencies.includes(pickedCurrency) ? pickedCurrency : currency;
  const converted = paidCurrency !== currency;
  const receivedMinor = parseMinor(received);
  // The document's rate is to the shekel. Between two other currencies, and for a shekel document,
  // there is none, so the Bank of Israel rate is the start.
  const usesOwnRate = converted && foreign && paidCurrency === 'ILS';
  const startRate = usesOwnRate ? ownRate : null;
  const boiOn = latest ?? (converted && !usesOwnRate);
  const rateText = typedRate ?? (boiOn ? boi : startRate) ?? '';
  const paidRate = parseRate(rateText);
  // One unit of the document's currency in the currency that arrived. For a shekel document, the
  // other way round: shekels for one unit of what arrived.
  const toDocument = (minor: number, r: string) => (foreign ? convertBetween(minor, '1', r) : convertBetween(minor, r, '1'));
  const toPaid = (minor: number, r: string) => (foreign ? convertBetween(minor, r, '1') : convertBetween(minor, '1', r));
  const exact = paidRate && receivedMinor !== null && receivedMinor > 0 ? toDocument(receivedMinor, paidRate) : null;
  // Within one cent of the open balance is full payment, the same rule as the server.
  const settlesMinor = exact !== null && exact > 0 && Math.abs(exact - remaining) <= 1 ? remaining : exact;
  const above = converted && settlesMinor !== null && settlesMinor > remaining;
  const pickCurrency = (next: string) => {
    setPickedCurrency(next);
    setTypedRate(null);
    setLatest(null);
    setError(null);
  };
  const isCheque = methodId !== null ? methods.find((m) => m.id === methodId)?.type === 'cheque' : method === 'cheque';

  useEffect(() => {
    if (!usesOwnRate || ownRate) return;
    let live = true;
    boiRate(currency, documentDate)
      .then((r) => live && setOwnRate(parseRate(r)))
      .catch(() => live && setError(t('documents.page.documentRateError')));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usesOwnRate, ownRate, currency, documentDate]);

  // The checkbox fills the rate with the Bank of Israel rate of the payment day.
  useEffect(() => {
    setBoi(null);
    if (!converted || !boiOn || !paidOn) return;
    let live = true;
    Promise.all([boiRate(paidCurrency, paidOn), boiRate(currency, paidOn)])
      .then(([paid, own]) => {
        if (!live) return;
        setError(null);
        setBoi(foreign ? crossRate(own, paid) : crossRate(paid, own));
      })
      .catch(() => live && setError(t('documents.page.boiRateError')));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [converted, boiOn, paidOn, paidCurrency, currency]);

  return (
    <form
      className={`mt-4 grid items-end gap-2 ${currencies.length > 1 ? 'md:grid-cols-[160px_150px_1fr_220px_auto]' : 'md:grid-cols-[160px_150px_1fr_130px_auto]'}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (converted && receivedMinor !== null && receivedMinor > 0 && !paidRate) return setError(t('documents.page.checkRateError'));
        const amountMinor = converted ? settlesMinor : parseMinor(amount);
        if (amountMinor === null || amountMinor <= 0) return setError(t('documents.page.checkAmountError'));
        if (above) return;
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
          ...(converted ? { paidCurrency, paidAmountMinor: receivedMinor, rate: paidRate } : {}),
          overrideRate: foreign && !converted && !boiOn && rate.trim() ? rate.trim() : null,
          latestRate: foreign && !converted && boiOn,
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
            <select aria-label={t('documents.page.currencyPaid')} className={input} value={paidCurrency} onChange={(e) => pickCurrency(e.target.value)}>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
      <button type="submit" className={btnPrimary} disabled={busy || above}>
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
            <span className={label}>{t('documents.page.impliedRate')}</span>
            <input
              inputMode="decimal"
              dir="ltr"
              className={input}
              value={rateText}
              onChange={(e) => {
                setTypedRate(e.target.value);
                setLatest(false);
              }}
            />
          </label>
          <label className="block">
            <span className={label}>{t('documents.page.settles', { currency: currencySymbol(currency) })}</span>
            <input readOnly dir="ltr" className={`${input} bg-band`} value={settlesMinor === null ? '' : plain(settlesMinor)} />
          </label>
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
              disabled={boiOn}
              placeholder={t('documents.page.receiptRatePlaceholder')}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>
        )
      )}
      {(foreign || converted) && (
        <label className="flex items-center gap-2 text-sm md:col-span-3 md:self-end">
          <input
            type="checkbox"
            checked={boiOn}
            onChange={(e) => {
              setLatest(e.target.checked);
              setTypedRate(null);
            }}
          />{' '}
          {t('documents.editor.latestRateLabel')}
        </label>
      )}
      {converted && paidRate && (
        <div className="space-y-1 text-sm md:col-span-5">
          <p className="text-muted">
            <bdi dir="ltr">{t('documents.page.impliedRateValue', { from: foreign ? currency : paidCurrency, rate: paidRate, to: foreign ? paidCurrency : currency })}</bdi>
          </p>
          {startRate && rateIsFar(paidRate, startRate) && (
            <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-ink">{t('documents.page.rateFar', { rate: startRate })}</p>
          )}
          {settlesMinor !== null && (
            <p role="status" className={above ? 'text-danger' : 'font-semibold'}>
              {above
                ? t('documents.page.aboveBalance', { amount: money(remaining, currency) })
                : settlesMinor === remaining
                  ? t('documents.page.paysInFull')
                  : t('documents.page.stillOpen', { amount: money(remaining - settlesMinor, currency), converted: money(toPaid(remaining - settlesMinor, paidRate), paidCurrency) })}
            </p>
          )}
        </div>
      )}
      <p className="text-xs text-muted md:col-span-5">{t('documents.page.recordPaymentHint')}</p>
      <ErrorNote error={error} />
    </form>
  );
}
