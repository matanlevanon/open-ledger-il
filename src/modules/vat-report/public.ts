import type { Filing, VatReport } from './service';

/** R74: the report as the public API and the MCP tool give it. Figures are whole shekels. */
export function publicFiling(f: Filing) {
  return { id: f.id, period: f.period, from: f.from, to: f.to, filedOn: f.filedOn, reference: f.reference, paymentMinor: f.paymentMinor, figures: f.figures };
}

export function publicVatReport(r: VatReport) {
  const { exemptBelowZero: _, ...figures } = r.figures;
  return {
    period: r.period.key,
    from: r.period.from,
    to: r.period.to,
    reporting: r.period.reporting,
    ended: r.period.ended,
    corporateNumber: r.corporateNumber,
    figures: { ...figures, incomeItems: figures.incomeItems.map(({ income, vatRate, incomeVat }) => ({ income, vatRate, incomeVat })) },
    dueDate: r.deadline.date,
    dueDateEstimated: r.deadline.estimated,
    warnings: r.warnings.map((w) => ({ code: w.code, message: w.en })),
    filed: r.filing !== null,
    filing: r.filing ? publicFiling(r.filing) : null,
    changedSinceFiling: r.changes,
  };
}
