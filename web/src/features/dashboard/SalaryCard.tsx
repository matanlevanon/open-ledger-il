import { Link } from 'react-router-dom';
import type { DashboardData, SalaryTotals, SalaryYear } from '../../api/dashboard';
import { useT } from '../../i18n';
import { formatMoney } from '../../lib/money';

const ROWS = [
  ['grossMinor', 'salary.card.gross'],
  ['taxableMinor', 'salary.card.taxable'],
  ['incomeTaxMinor', 'salary.card.incomeTax'],
  ['nationalInsuranceMinor', 'salary.card.nationalInsurance'],
  ['netMinor', 'salary.card.net'],
] as const satisfies readonly (readonly [keyof SalaryTotals, string])[];

/** R70: the owner's salary this tax year. An overview on the dashboard only, never in a report. */
export function SalaryCard({ data }: { data: SalaryYear }) {
  const t = useT();
  const money = (minor: number) => <span dir="ltr">{formatMoney(minor, 'ILS')}</span>;
  return (
    <div data-testid="salary-card">
      <p className="text-xs text-muted ltr-nums">{data.year}</p>
      <dl className="mt-2 flex flex-col gap-1 text-sm">
        {ROWS.map(([key, label]) => (
          <div key={key} data-testid={`salary-${key}`} className={`flex justify-between gap-3 ${key === 'netMinor' ? 'border-t border-line pt-1 font-semibold' : ''}`}>
            <dt className={key === 'netMinor' ? 'text-ink' : 'text-muted'}>{t(label)}</dt>
            <dd className="figure whitespace-nowrap text-ink">{money(data[key])}</dd>
          </div>
        ))}
      </dl>
      <details className="mt-3 text-sm" open={data.employers.length > 1 || undefined}>
        <summary className="cursor-pointer text-accent-2">{t('salary.card.byEmployer')}</summary>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="text-xs text-muted">
                <th className="py-1 pe-3 text-start">{t('salary.col.employer')}</th>
                <th className="pe-3 text-start">{t('salary.card.gross')}</th>
                <th className="pe-3 text-start">{t('salary.card.incomeTax')}</th>
                <th className="text-start">{t('salary.card.net')}</th>
              </tr>
            </thead>
            <tbody>
              {data.employers.map((e) => (
                <tr key={e.employerId} className="border-t border-line">
                  <td className="py-1 pe-3 text-ink">
                    {e.name}
                    {e.from106 && <span className="block text-xs text-muted">{t('salary.card.from106')}</span>}
                  </td>
                  <td className="figure whitespace-nowrap pe-3">{money(e.grossMinor)}</td>
                  <td className="figure whitespace-nowrap pe-3">{money(e.incomeTaxMinor)}</td>
                  <td className="figure whitespace-nowrap">{money(e.netMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {data.overlapMonths.length > 0 && (
        <p data-testid="tax-coordination" className="mt-3 rounded-md border border-line bg-band px-3 py-2 text-xs text-ink">
          {t('salary.card.coordination')}
        </p>
      )}
      <Link to="/income/salary" className="mt-3 inline-block text-sm font-semibold text-accent-2 hover:underline">
        {t('salary.card.link')}
      </Link>
    </div>
  );
}

/** R70: business income plus taxable salary this year, under the figure tiles. Labelled an overview. */
export function YearIncomeLine({ income }: { income: NonNullable<NonNullable<DashboardData['figures']>['yearIncome']> }) {
  const t = useT();
  // The isolate marks keep a shekel amount whole inside a Hebrew sentence.
  const money = (minor: number) => `\u2066${formatMoney(minor, 'ILS')}\u2069`;
  return (
    <p data-testid="year-income" className="mt-3 rounded-card border border-line bg-surface px-4 py-2 text-sm text-muted">
      <span className="font-medium text-ink">{t('salary.yearIncome')}</span>{' '}
      <span dir="ltr" className="figure font-semibold text-ink">
        {formatMoney(income.totalIlsMinor, 'ILS')}
      </span>{' '}
      <span className="text-xs">{t('salary.yearIncomeHint', { business: money(income.businessIlsMinor), salary: money(income.salaryIlsMinor) })}</span>
    </p>
  );
}
