import { env } from 'cloudflare:workers';
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/index';
import { createDashboardModule } from '../../../src/modules/dashboard';
import { createReportsModule } from '../../../src/modules/reports';
import { REPORT_IDS, type ReportResult } from '../../../src/modules/reports/catalog';
import { BIZ, FROM, TO, TODAY, seedReconciliation } from './reconciliation-seed';

/**
 * R79: the reports agree with each other on one data set that has every case, or they say why
 * they differ. One named test per line of the audit (docs/reports-audit-2026-12.md).
 */

const app = createApp({ modules: [createReportsModule({ today: () => TODAY }), createDashboardModule({ today: () => TODAY })] });
const PERIOD = `from=${FROM}&to=${TO}`;

async function get(path: string): Promise<Response> {
  const res = await app.request(`/api${path}`, { headers: { 'X-Business-Id': String(BIZ) } }, { ...env, DEV_AUTH_EMAIL: 'owner@example.com' });
  expect(res.status, path).toBe(200);
  return res;
}
const json = async <T>(path: string) => (await get(path)).json<T>();
const report = (id: string, extra = '') => json<ReportResult>(`/reports/r/${id}?${PERIOD}${extra}`);

interface IncomeBody {
  totalIlsMinor: number;
  totalBeforeVatIlsMinor: number;
  receivedIlsMinor: number;
  rows: { type: string; externalSource?: string; amountIlsMinor: number | null; incomeIlsMinor: number | null }[];
  salary?: { businessIlsMinor: number; salaryIlsMinor: number; combinedIlsMinor: number };
}

/** The last row of a CSV, split on commas outside quotes. */
function csvLastRow(text: string): string[] {
  const lines = text.trimEnd().split('\r\n');
  return lines[lines.length - 1]!.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, ''));
}

/** Every row of the first sheet of an XLSX, cells as text. */
function xlsxRows(bytes: Uint8Array): string[][] {
  const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!);
  return [...xml.matchAll(/<row[^>]*>(.*?)<\/row>/g)].map((m) => [...m[1]!.matchAll(/<c [^>]*>(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)<\/c>/g)].map((c) => c[1] ?? c[2] ?? ''));
}

const shekels = (minor: number) => (minor / 100).toFixed(2);

beforeAll(seedReconciliation);

describe('R79 reconciliation', () => {
  it('income report total equals every income report and the dashboard', async () => {
    const income = await json<IncomeBody>(`/reports/income?${PERIOD}`);
    // VAT included: the Income report, Income by client and the dashboard.
    const byClient = await report('income-by-client');
    expect(byClient.totals.ils).toBe(income.totalIlsMinor);
    const dash = await json<{ cards: { incomeByMonth: { totalIlsMinor: number } } }>(`/dashboard?cards=incomeByMonth&incomeByMonth=${FROM}..${TO}`);
    expect(dash.cards.incomeByMonth.totalIlsMinor).toBe(income.totalIlsMinor);
    // Before VAT: Sales by service, Profit and loss and the Annual summary. The Income report shows both.
    const sales = await report('sales-by-service');
    expect(sales.totals.ils).toBe(income.totalBeforeVatIlsMinor);
    const pl = await json<{ incomeIlsMinor: number }>(`/reports/profit-loss?${PERIOD}`);
    expect(pl.incomeIlsMinor).toBe(income.totalBeforeVatIlsMinor);
    const annual = await report('annual-summary');
    expect(annual.rows.find((r) => r.cells.line === 'Total income')?.cells.ils).toBe(income.totalBeforeVatIlsMinor);
  });

  it('income by payment method equals cash flow money in', async () => {
    const methods = await report('income-by-payment-method');
    const cash = await report('cash-flow');
    expect(methods.totals.ils).toBe(cash.totals.inflow! + cash.totals.importedInflow!);
  });

  it('income report and income by payment method name the gap between them', async () => {
    const income = await json<IncomeBody>(`/reports/income?${PERIOD}`);
    const methods = await report('income-by-payment-method');
    expect(income.receivedIlsMinor).toBe(methods.totals.ils);
    expect(methods.documentIncomeIlsMinor).toBe(income.totalIlsMinor);
    const gap = await report('income-vs-received');
    expect(gap.totals.difference).toBe(income.totalIlsMinor - methods.totals.ils!);
    expect(gap.totals.difference).not.toBe(0);
  });

  it('expense totals agree across the expense reports', async () => {
    const expenses = await json<{ totalIlsMinor: number }>(`/reports/expenses?${PERIOD}`);
    const total = expenses.totalIlsMinor;
    expect((await report('expenses-by-category')).totals.ils).toBe(total);
    expect((await report('purchases-by-supplier')).totals.ils).toBe(total);
    expect((await report('fixed-vs-one-off')).totals.ils).toBe(total);
    expect((await json<{ paidIlsMinor: number }>(`/reports/profit-loss?${PERIOD}`)).paidIlsMinor).toBe(total);
    expect((await report('recognition-by-category')).totals.paid).toBe(total);
    expect((await report('cash-flow')).totals.outflow).toBe(-total);
  });

  it('open balances agree: debtors, open documents and client statements', async () => {
    const debtors = await report('debtors');
    const open = await report('open-documents');
    expect(debtors.totals.openIls).toBe(open.totals.openIls);
    // R79: the old ids are Open documents, filtered the same way, and add up to it.
    expect((await report('aged-receivables')).totals.openIls).toBe(open.totals.openIls);
    const parts = await Promise.all(['open-proformas', 'open-payment-requests'].map((id) => report(id)));
    const invoices = await report('open-documents', '&type=invoice');
    expect(parts.reduce((s, r) => s + r.totals.openIls!, 0) + invoices.totals.openIls!).toBe(open.totals.openIls);
    expect(parts.every((r) => r.title === 'Open documents')).toBe(true);
    // Late only keeps the documents past their due date.
    const late = await report('open-documents', '&late=1');
    expect(late.rows.every((r) => (r.cells.daysLate as number) > 0)).toBe(true);
    // Client statements keep each currency apart and fix no shekel value on an open foreign
    // request, so they agree with the open documents currency by currency.
    const ledgers = await json<{ clients: { clientId: number; ledger: { closing: Record<string, number> } }[] }>(`/reports/client-ledgers?from=2020-01-01&to=${TODAY}`);
    const fromStatements: Record<string, number> = {};
    for (const c of ledgers.clients) for (const [cur, minor] of Object.entries(c.ledger.closing)) if (minor !== 0) fromStatements[cur] = (fromStatements[cur] ?? 0) + minor;
    const fromOpen: Record<string, number> = {};
    for (const r of open.rows) {
      if (r.imported) continue;
      const m = r.cells.open as { minor: number; currency: string };
      fromOpen[m.currency] = (fromOpen[m.currency] ?? 0) + m.minor;
    }
    expect(fromStatements).toEqual(fromOpen);
    // The unpaid part of the own tax invoice is open.
    expect(open.rows.some((r) => String(r.cells.document).startsWith('Invoice'))).toBe(true);
  });

  it('credits issued equals the credit lines in the income report', async () => {
    const income = await json<IncomeBody>(`/reports/income?${PERIOD}`);
    const credits = await report('credits-issued');
    const creditLines = income.rows.filter((r) => (r.amountIlsMinor ?? 0) < 0).reduce((s, r) => s + (r.amountIlsMinor ?? 0), 0);
    expect(credits.totals.ils).toBe(creditLines);
  });

  it('every report total equals its CSV and XLSX total', async () => {
    for (const id of REPORT_IDS) {
      const result = await report(id);
      const keys = Object.keys(result.totals);
      if (keys.length === 0) continue;
      const csv = csvLastRow(await (await get(`/reports/r/${id}/csv?${PERIOD}`)).text());
      const sheet = xlsxRows(new Uint8Array(await (await get(`/reports/r/${id}/xlsx?${PERIOD}`)).arrayBuffer()));
      const last = sheet[sheet.length - 1]!;
      expect(csv[0], id).toBe('Total');
      expect(last[0], id).toBe('Total');
      for (const col of result.columns.filter((c) => c.key in result.totals && c.kind === 'ils')) {
        expect(csv, `${id} ${col.key}`).toContain(shekels(result.totals[col.key]!));
        expect(last.map(Number), `${id} ${col.key}`).toContain(result.totals[col.key]! / 100);
      }
    }
    // The reports with their own pages close with a Total row too.
    const income = await json<IncomeBody>(`/reports/income?${PERIOD}`);
    expect(csvLastRow(await (await get(`/reports/income.csv?${PERIOD}`)).text())).toContain(shekels(income.totalIlsMinor));
    const incomeSheet = xlsxRows(new Uint8Array(await (await get(`/reports/income.xlsx?${PERIOD}`)).arrayBuffer()));
    expect(incomeSheet[incomeSheet.length - 1]!.map(Number)).toContain(income.totalIlsMinor / 100);
    const expenses = await json<{ totalIlsMinor: number }>(`/reports/expenses?${PERIOD}`);
    expect(csvLastRow(await (await get(`/reports/expenses.csv?${PERIOD}`)).text())).toContain(shekels(expenses.totalIlsMinor));
    const pl = await json<{ netIlsMinor: number }>(`/reports/profit-loss?${PERIOD}`);
    expect(csvLastRow(await (await get(`/reports/profit-loss.csv?${PERIOD}`)).text())).toContain(shekels(pl.netIlsMinor));
  });

  it('every report has a labelled top figure equal to its Total row, or a summary block', async () => {
    for (const id of REPORT_IDS) {
      const r = await report(id);
      if (id === 'annual-summary') continue; // Lines per year, each its own figure. No Total row.
      if (r.summary) {
        expect(r.totals, id).toEqual({});
        continue;
      }
      expect(r.headline, id).toBeDefined();
      expect(r.headline!.label, id).not.toMatch(/^Total$/i);
      expect(r.totals[r.headline!.column], id).toBeDefined();
    }
    // A filter narrows the rows. The figure follows, and the answer says how many rows there are without it.
    const all = await report('open-documents');
    const late = await report('open-documents', '&late=1');
    expect(late.allRowCount).toBe(all.rows.length);
    expect(late.totals.openIls).toBe(late.rows.reduce((s, r) => s + ((r.cells.openIls as number) ?? 0), 0));
    expect(all.allRowCount).toBeUndefined();
  });

  it('payslips stay out of every business figure', async () => {
    const plain = await json<IncomeBody>(`/reports/income?${PERIOD}`);
    const withSlips = await json<IncomeBody>(`/reports/income?${PERIOD}&includePayslips=true`);
    expect(withSlips.totalIlsMinor).toBe(plain.totalIlsMinor);
    expect((await report('income-by-payment-method', '&includePayslips=true')).totals.ils).toBe((await report('income-by-payment-method')).totals.ils);
  });

  it('all documents sums by meaning, with no grand total', async () => {
    const all = await report('all-documents');
    expect(all.totals).toEqual({});
    const line = (key: string) => all.summary!.find((l) => l.key === key)!;
    const counted = all.rows.filter((r) => !r.muted);
    const sum = (kinds: string[]) => counted.filter((r) => kinds.includes(String(r.cells.kind))).reduce((s, r) => s + ((r.cells.ils as number) ?? 0), 0);
    const count = (kinds: string[]) => counted.filter((r) => kinds.includes(String(r.cells.kind))).length;
    const refunds = counted.reduce((s, r) => s + ((r.cells.refund as number | undefined) ?? 0), 0);
    expect(refunds).toBeLessThan(0);
    expect(line('requested')).toMatchObject({ count: count(['demand']), ilsMinor: sum(['demand']) });
    expect(line('invoiced')).toMatchObject({ count: count(['invoice', 'invoice_receipt']), ilsMinor: sum(['invoice', 'invoice_receipt']) });
    expect(line('received')).toMatchObject({ count: count(['receipt', 'invoice_receipt']), ilsMinor: sum(['receipt', 'invoice_receipt']) + refunds });
    expect(line('credited')).toMatchObject({ count: count(['credit', 'credit_invoice']), ilsMinor: sum(['credit', 'credit_invoice']) });
    expect(line('credited').ilsMinor).toBe((await report('credits-issued')).totals.ils);
    // The cancelled receipt shows greyed and counts nowhere. Quotes count nowhere.
    expect(all.rows.some((r) => r.muted && r.cells.status === 'cancelled')).toBe(true);
    expect(all.summary!.reduce((s, l) => s + l.count, 0)).toBeLessThan(all.rows.length);
    // A type filter narrows the table and the summary together.
    const demands = await report('all-documents', '&type=PR,300');
    expect(demands.rows.length).toBeGreaterThan(0);
    expect(demands.rows.every((r) => r.cells.kind === 'demand')).toBe(true);
    expect(demands.summary!.find((l) => l.key === 'requested')!.count).toBe(demands.rows.length);
    expect(demands.summary!.find((l) => l.key === 'invoiced')!.ilsMinor).toBe(0);
    // CSV and XLSX carry the summary, and no Total row.
    const csv = await (await get(`/reports/r/all-documents/csv?${PERIOD}`)).text();
    expect(csv).toContain(`"Received: receipts and invoice/receipts, minus refunds",${line('received').count},${shekels(line('received').ilsMinor)}`);
    expect(csv).not.toMatch(/^Total,/m);
    const sheet = xlsxRows(new Uint8Array(await (await get(`/reports/r/all-documents/xlsx?${PERIOD}`)).arrayBuffer()));
    expect(sheet.some((r) => r[0] === 'Summary')).toBe(true);
  });

  it('combined total with payslips is equal in both income reports', async () => {
    type MethodBody = ReportResult & { salary: { businessIlsMinor: number; salaryIlsMinor: number; combinedIlsMinor: number } };
    // February has one receipt paid the day it was issued, so both reports have the same business income.
    const feb = 'from=2032-02-01&to=2032-02-29&includePayslips=true';
    const income = await json<IncomeBody>(`/reports/income?${feb}`);
    const method = await json<MethodBody>(`/reports/r/income-by-payment-method?${feb}`);
    expect(method.salary.businessIlsMinor).toBe(income.salary!.businessIlsMinor);
    expect(method.salary.salaryIlsMinor).toBe(500000);
    expect(income.salary!.salaryIlsMinor).toBe(500000);
    expect(method.salary.combinedIlsMinor).toBe(income.salary!.combinedIlsMinor);
    // Same label in both exports.
    expect(await (await get(`/reports/income.csv?${feb}`)).text()).toContain(`"Total income, business and salary",,${shekels(income.salary!.combinedIlsMinor)}`);
    expect(await (await get(`/reports/r/income-by-payment-method/csv?${feb}`)).text()).toContain(`"Total income, business and salary",,${shekels(method.salary.combinedIlsMinor)}`);
    // Over the year both add the same gross salary. What is left is the named gap between the business totals.
    const year = await json<IncomeBody>(`/reports/income?${PERIOD}&includePayslips=true`);
    const yearMethod = await json<MethodBody>(`/reports/r/income-by-payment-method?${PERIOD}&includePayslips=true`);
    expect(yearMethod.salary.salaryIlsMinor).toBe(year.salary!.salaryIlsMinor);
    expect(year.salary!.combinedIlsMinor - yearMethod.salary.combinedIlsMinor).toBe(year.totalIlsMinor - yearMethod.totals.ils!);
  });
});
