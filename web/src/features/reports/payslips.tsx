import { useState } from 'react';
import type { IncomeSalary, PaymentMethodSalary, PayslipChoice } from '../../api/reports';
import { EmptyState } from '../../components/EmptyState';
import { useT } from '../../i18n';
import { formatMoney } from '../../lib/money';

/**
 * R76 task 2b: Include payslips on Reports > Income report and Income by payment method. Off by
 * default. The choice is remembered in this browser, per report, like the report period.
 */

const STORAGE_PREFIX = 'mtn-ledger-payslips:';
const OFF: PayslipChoice = { include: false, employers: [] };

function readChoice(key: string): PayslipChoice {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return OFF;
    const parsed = JSON.parse(raw) as Partial<PayslipChoice>;
    return {
      include: parsed.include === true,
      employers: Array.isArray(parsed.employers) ? parsed.employers.filter((e): e is number => Number.isInteger(e) && e > 0) : [],
    };
  } catch {
    return OFF;
  }
}

export function usePayslipChoice(key: string): [PayslipChoice, (c: PayslipChoice) => void] {
  const [choice, setChoice] = useState<PayslipChoice>(() => readChoice(key));
  const update = (c: PayslipChoice) => {
    setChoice(c);
    try {
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(c));
    } catch {
      // Storage blocked: the choice still applies for this page view.
    }
  };
  return [choice, update];
}

/** The checkbox, and the employer filter once it is ticked. */
export function PayslipControls({ choice, employers, onChange }: { choice: PayslipChoice; employers: { id: number; name: string }[]; onChange: (c: PayslipChoice) => void }) {
  const t = useT();
  const toggleEmployer = (id: number) => {
    const has = choice.employers.includes(id);
    onChange({ ...choice, employers: has ? choice.employers.filter((e) => e !== id) : [...choice.employers, id] });
  };
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-ink">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={choice.include} onChange={(e) => onChange({ ...choice, include: e.target.checked })} data-testid="include-payslips" />
        {t('reports.payslips.include')}
      </label>
      {choice.include && employers.length > 0 && (
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">{t('reports.payslips.employers')}</legend>
          <button
            type="button"
            aria-pressed={choice.employers.length === 0}
            onClick={() => onChange({ ...choice, employers: [] })}
            className={`rounded-control border px-2 py-1 text-xs ${choice.employers.length === 0 ? 'border-brand font-semibold text-brand' : 'border-line text-ink hover:bg-surface'}`}
          >
            {t('reports.payslips.allEmployers')}
          </button>
          {employers.map((e) => (
            <button
              key={e.id}
              type="button"
              aria-pressed={choice.employers.includes(e.id)}
              onClick={() => toggleEmployer(e.id)}
              className={`rounded-control border px-2 py-1 text-xs ${choice.employers.includes(e.id) ? 'border-brand font-semibold text-brand' : 'border-line text-ink hover:bg-surface'}`}
            >
              {e.name}
            </button>
          ))}
        </fieldset>
      )}
    </div>
  );
}

const ils = (minor: number) => formatMoney(minor, 'ILS');

/** Reports > Income report: the payslips below business income, with their own totals. */
export function IncomeSalarySection({ salary, businessIlsMinor, businessBeforeVatIlsMinor }: { salary: IncomeSalary; businessIlsMinor: number; businessBeforeVatIlsMinor?: number }) {
  const t = useT();
  return (
    <section aria-labelledby="salary-title" className="space-y-3" data-testid="salary-section">
      <h3 id="salary-title" className="font-heading text-lg text-ink">
        {t('reports.payslips.section')}
      </h3>
      {salary.rows.length === 0 ? (
        <EmptyState title={t('reports.payslips.none')} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold uppercase text-muted">
                <th scope="col" className="px-2 py-2 text-start">{t('reports.payslips.colMonth')}</th>
                <th scope="col" className="px-2 py-2 text-start">{t('reports.payslips.colEmployer')}</th>
                <th scope="col" className="px-2 py-2 text-end">{t('reports.payslips.colGross')}</th>
                <th scope="col" className="px-2 py-2 text-end">{t('reports.payslips.colIncomeTax')}</th>
                <th scope="col" className="px-2 py-2 text-end">{t('reports.payslips.colNiHealth')}</th>
                <th scope="col" className="px-2 py-2 text-end">{t('reports.payslips.colNet')}</th>
              </tr>
            </thead>
            <tbody>
              {salary.rows.map((r) => (
                <tr key={r.slipId} className="border-t border-line">
                  <td className="ltr-nums px-2 py-2">{r.month}</td>
                  <td className="px-2 py-2">{r.employerName}</td>
                  <td className="ltr-nums px-2 py-2 text-end">{ils(r.grossMinor)}</td>
                  <td className="ltr-nums px-2 py-2 text-end">{ils(r.incomeTaxMinor)}</td>
                  <td className="ltr-nums px-2 py-2 text-end">{ils(r.nationalInsuranceHealthMinor)}</td>
                  <td className="ltr-nums px-2 py-2 text-end">{ils(r.netMinor)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-line font-semibold text-ink">
                <td className="px-2 py-2" colSpan={2}>{t('reports.payslips.total')}</td>
                <td className="ltr-nums px-2 py-2 text-end">{ils(salary.totals.grossMinor)}</td>
                <td className="ltr-nums px-2 py-2 text-end">{ils(salary.totals.incomeTaxMinor)}</td>
                <td className="ltr-nums px-2 py-2 text-end">{ils(salary.totals.nationalInsuranceHealthMinor)}</td>
                <td className="ltr-nums px-2 py-2 text-end">{ils(salary.totals.netMinor)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <dl className="space-y-1 border-t border-line pt-3 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted">{t('reports.payslips.businessIncome')}</dt>
          <dd className="ltr-nums text-ink">{ils(businessIlsMinor)}</dd>
        </div>
        <div className="flex justify-between gap-4 font-semibold" data-testid="combined-total">
          <dt className="text-ink">{t('reports.payslips.combined')}</dt>
          <dd className="ltr-nums text-ink">{ils(salary.combinedIlsMinor)}</dd>
        </div>
        {salary.combinedBeforeVatIlsMinor !== null && businessBeforeVatIlsMinor !== undefined && (
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t('reports.payslips.combinedBeforeVat')}</dt>
            <dd className="ltr-nums text-ink">{ils(salary.combinedBeforeVatIlsMinor)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/** Reports > Income by payment method: one row per employer, the net, apart from the business rows. */
export function MethodSalarySection({ salary }: { salary: PaymentMethodSalary }) {
  const t = useT();
  return (
    <section aria-labelledby="method-salary-title" className="space-y-2" data-testid="salary-section">
      <h3 id="method-salary-title" className="font-heading text-lg text-ink">
        {t('reports.payslips.section')}
      </h3>
      {salary.rows.length === 0 ? (
        <EmptyState title={t('reports.payslips.none')} />
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {salary.rows.map((r) => (
              <tr key={r.employerId} className="border-t border-line align-top">
                <td className="px-2 py-2 text-ink">
                  {t('reports.payslips.methodRow', { employer: r.employerName })}
                  <span className="block text-xs text-muted">
                    {t('reports.payslips.detail', { gross: ils(r.grossMinor), tax: ils(r.incomeTaxMinor), ni: ils(r.nationalInsuranceHealthMinor) })}
                  </span>
                </td>
                <td className="ltr-nums px-2 py-2 text-end text-ink">{ils(r.netMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex justify-between gap-4 border-t-2 border-line px-2 pt-2 text-sm font-semibold text-ink" data-testid="combined-total">
        <span>{t('reports.payslips.methodCombined')}</span>
        <span className="ltr-nums">{ils(salary.combinedIlsMinor)}</span>
      </div>
    </section>
  );
}
