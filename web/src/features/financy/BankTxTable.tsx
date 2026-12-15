import type { ReactNode } from 'react';
import { usePreferences } from '../../app/preferences';
import { useT } from '../../i18n';
import { showDate } from '../../lib/dates';
import { type BankTransaction, formatMinor } from './api';
import { StatusCell } from './actions';
import { categoryText } from './categories';

/**
 * R78: one table for bank lines, used by Expenses > Bank activity and the Finance dashboard's
 * recent transactions. Date, details, amount, status and actions are fixed columns. The actions
 * column is always last and aligned to the end edge, so a row with one button lines up with a
 * row with three. On a phone the app's stack-table layout turns each row into a card.
 */
export function BankTxTable({
  rows,
  actions,
  from,
  testIdPrefix = 'bank-row',
  formatAmount = (r) => formatMinor(r.amountMinor, r.currency),
}: {
  rows: BankTransaction[];
  actions: (r: BankTransaction) => ReactNode;
  /** R81: the page showing the table, for the Back link of what a row opens. */
  from?: string;
  testIdPrefix?: string;
  /** Each page keeps its own money format. The column stays the same. */
  formatAmount?: (r: BankTransaction) => string;
}) {
  const t = useT();
  const { locale } = usePreferences();
  return (
    <table className="w-full text-start text-sm">
      <thead className="sticky top-0 z-[1] bg-band text-xs uppercase tracking-wide text-muted">
        <tr>
          <th className="px-3 py-2">{t('expenses.bank.colDate')}</th>
          <th className="px-3 py-2">{t('expenses.bank.colDetails')}</th>
          <th className="px-3 py-2">{t('expenses.bank.colAmount')}</th>
          <th className="px-3 py-2">{t('expenses.bank.colStatus')}</th>
          <th className="px-3 py-2 text-end" />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} data-testid={`${testIdPrefix}-${r.id}`} className="border-t border-line align-top">
            <td className="ltr-nums whitespace-nowrap px-3 py-2">{showDate(r.date)}</td>
            <td className="px-3 py-2">
              <span className="block text-ink" dir="auto">
                {r.merchant ?? r.description ?? t('expenses.common.dash')}
              </span>
              {r.merchant && r.description && (
                <span className="block text-xs text-muted" dir="auto">
                  {r.description}
                </span>
              )}
              <span className="block text-xs text-muted" dir="auto">
                {[
                  r.accountName ? `${r.accountName}${r.accountLast4 ? ` ··${r.accountLast4}` : ''}` : null,
                  categoryText(r.categoryMain, r.categorySub, locale),
                  r.installment ? t('expenses.bank.installment', { number: String(r.installment.number), total: String(r.installment.total) }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </td>
            <td className={`ltr-nums whitespace-nowrap px-3 py-2 ${r.amountMinor < 0 ? 'text-ink' : 'text-success'}`}>
              {formatAmount(r)}
              {r.originalCurrency && r.originalCurrency !== r.currency && r.originalAmountMinor !== null && (
                <span className="block text-xs text-muted">{formatMinor(r.originalAmountMinor, r.originalCurrency)}</span>
              )}
            </td>
            <td className="px-3 py-2">
              <StatusCell tx={r} from={from} />
            </td>
            <td data-col="actions" className="px-3 py-2 text-end">
              {actions(r)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
