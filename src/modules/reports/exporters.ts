import { decimalMinor, numberMinor } from './format';
import type { IncomeReport } from './income';
import type { IncomeSalary } from './salary-income';
import type { ExpenseReport } from './expenses';
import type { ProfitLossReport } from './profit-loss';
import type { AdvanceBaseReport } from './advance-base';
import type { ClientLedgersReport } from './client-ledgers';
import { toCsv } from './csv';
import { type XlsxSheet, buildXlsx } from './xlsx';

const INCOME_HEADERS = ['Date', 'Type', 'Number', 'Client', 'Currency', 'Amount', 'Amount ILS'];
/** R72: for a business that charges VAT. What counts, with and without it, and which invoice a receipt paid. */
const INCOME_VAT_HEADERS = ['Income, VAT included ILS', 'Income before VAT ILS', 'Note'];
const incomeHeaders = (report: IncomeReport) => (report.vatRegistered ? [...INCOME_HEADERS, ...INCOME_VAT_HEADERS] : INCOME_HEADERS);
const EXPENSE_HEADERS = ['Date', 'Supplier', 'Category', 'Currency', 'Amount', 'Amount ILS', 'VAT paid ILS', 'VAT deductible ILS', 'Recognized for income tax ILS'];
const PROFIT_LOSS_HEADERS = [
  'Month',
  'Income ILS',
  'Paid expenses ILS',
  'VAT paid ILS',
  'VAT deductible ILS',
  'Recognized for income tax ILS',
  'Depreciation ILS',
  'Yearly cap adjustment ILS',
  'Expenses ILS',
  'Net ILS',
];
const ADVANCE_BASE_HEADERS = ['Month', 'Total ILS'];

function incomeRows(report: IncomeReport, cell: (minor: number, currency: string) => string | number) {
  return report.rows.map((r) => [
    r.date,
    r.typeNameEn,
    r.displayNumber ?? '',
    r.clientName ?? '',
    r.currency,
    cell(r.amountMinor, r.currency),
    r.amountIlsMinor === null ? '' : cell(r.amountIlsMinor, 'ILS'),
    ...(report.vatRegistered
      ? [
          r.incomeIlsMinor === null ? '' : cell(r.incomeIlsMinor, 'ILS'),
          r.beforeVatIlsMinor === null ? '' : cell(r.beforeVatIlsMinor, 'ILS'),
          r.paidInvoices ? `paid invoice ${r.paidInvoices.join(', ')}` : '',
        ]
      : []),
  ]);
}

/** R79: the Total row, so the export's total is the page's. */
function incomeTotalRow(report: IncomeReport, cell: (minor: number, currency: string) => string | number) {
  const ils = (m: number) => cell(m, 'ILS');
  // A business without VAT has no income column: the total goes under Amount ILS, as income.
  if (!report.vatRegistered) return ['Total income', '', '', '', '', '', ils(report.totalIlsMinor)];
  return ['Total income', '', '', '', '', '', '', ils(report.totalIlsMinor), ils(report.totalBeforeVatIlsMinor), ''];
}

function expenseRows(report: ExpenseReport, cell: (minor: number, currency: string) => string | number) {
  return report.rows.map((r) => [
    r.date ?? '',
    r.supplierName ?? '',
    r.categoryName ?? '',
    r.currency,
    cell(r.amountMinor, r.currency),
    r.amountIlsMinor === null ? '' : cell(r.amountIlsMinor, 'ILS'),
    cell(r.vatIlsMinor, 'ILS'),
    cell(r.vatDeductibleIlsMinor, 'ILS'),
    cell(r.recognizedIlsMinor, 'ILS'),
  ]);
}

function expenseTotalRow(report: ExpenseReport, cell: (minor: number, currency: string) => string | number) {
  const ils = (m: number) => cell(m, 'ILS');
  return ['Total', '', '', '', '', ils(report.totalIlsMinor), ils(report.vatIlsMinor), ils(report.vatDeductibleIlsMinor), ils(report.recognizedIlsMinor)];
}

function profitLossRows(report: ProfitLossReport, cell: (minor: number) => string | number) {
  return [...report.months, { ...report, month: 'Total' }].map((m) => [
    m.month,
    cell(m.incomeIlsMinor),
    cell(m.paidIlsMinor),
    cell(m.vatPaidIlsMinor),
    cell(m.vatDeductibleIlsMinor),
    cell(m.recognizedIlsMinor),
    cell(m.depreciationIlsMinor),
    cell(m.capAdjustmentIlsMinor),
    cell(m.expensesIlsMinor),
    cell(m.netIlsMinor),
  ]);
}

function advanceBaseRows(report: AdvanceBaseReport, cell: (minor: number) => string | number) {
  return report.months.map((m) => [m.month, cell(m.totalIlsMinor)]);
}

const CLIENT_LEDGER_HEADERS = ['Client', 'Date', 'Type', 'Number', 'Description', 'Currency', 'Debit', 'Credit', 'Balance', 'Balance ILS'];

function clientLedgerRows(report: ClientLedgersReport, cell: (minor: number, currency: string) => string | number) {
  const rows: (string | number)[][] = [];
  for (const c of report.clients) {
    // R76: a statement for one client opens with its balance, so a quiet period still has one.
    if (report.clientId !== null) {
      const opening = Object.entries(c.ledger.opening ?? {});
      if (opening.length === 0) opening.push(['ILS', 0]);
      for (const [currency, minor] of opening) {
        rows.push([c.clientName, report.from, '', '', 'Opening balance', currency, '', '', cell(minor, currency), cell(c.openingIlsMinor, 'ILS')]);
      }
      if (c.noActivity) rows.push([c.clientName, '', '', '', 'No activity in this period', '', '', '', '', '']);
    }
    for (const e of c.ledger.entries) {
      rows.push([
        c.clientName,
        e.date,
        e.type_name_en,
        e.display_number ?? '',
        e.description,
        e.currency,
        e.debit_minor === 0 ? '' : cell(e.debit_minor, e.currency),
        e.credit_minor === 0 ? '' : cell(e.credit_minor, e.currency),
        cell(e.balance_minor, e.currency),
        cell(e.balance_ils_minor, 'ILS'),
      ]);
    }
  }
  return rows;
}

const SALARY_HEADERS = ['Month', 'Employer', 'Gross ILS', 'Income tax withheld ILS', 'National insurance and health withheld ILS', 'Net ILS'];

/** R76: the payslips of the Income report, a section of their own under business income. */
function salaryRows(salary: IncomeSalary, report: IncomeReport, cell: (minor: number, currency: string) => string | number) {
  const ils = (m: number) => cell(m, 'ILS');
  return [
    SALARY_HEADERS,
    ...salary.rows.map((r) => [r.month, r.employerName, ils(r.grossMinor), ils(r.incomeTaxMinor), ils(r.nationalInsuranceHealthMinor), ils(r.netMinor)]),
    ['Total salary', '', ils(salary.totals.grossMinor), ils(salary.totals.incomeTaxMinor), ils(salary.totals.nationalInsuranceHealthMinor), ils(salary.totals.netMinor)],
    ...(salary.rows.length === 0 ? [['No payslips in this period']] : []),
    [],
    ['Business income', '', ils(salary.businessIlsMinor)],
    ['Salary (payslips)', '', ils(salary.salaryIlsMinor)],
    ['Total income, business and salary', '', ils(salary.combinedIlsMinor)],
    ...(salary.combinedBeforeVatIlsMinor !== null
      ? [
          ['Business income before VAT', '', ils(report.totalBeforeVatIlsMinor)],
          ['Total income before VAT, business and salary', '', ils(salary.combinedBeforeVatIlsMinor)],
        ]
      : []),
  ];
}

export function incomeCsv(report: IncomeReport): string {
  const salary = report.salary ? [[], ['Salary (payslips)'], ...salaryRows(report.salary, report, decimalMinor)] : [];
  return toCsv(incomeHeaders(report), [...incomeRows(report, decimalMinor), incomeTotalRow(report, decimalMinor), ...salary]);
}
export function expenseCsv(report: ExpenseReport): string {
  return toCsv(EXPENSE_HEADERS, [...expenseRows(report, decimalMinor), expenseTotalRow(report, decimalMinor)]);
}
export function profitLossCsv(report: ProfitLossReport): string {
  return toCsv(PROFIT_LOSS_HEADERS, profitLossRows(report, (m) => decimalMinor(m)));
}
export function advanceBaseCsv(report: AdvanceBaseReport): string {
  return toCsv(ADVANCE_BASE_HEADERS, advanceBaseRows(report, (m) => decimalMinor(m)));
}
export function clientLedgersCsv(report: ClientLedgersReport): string {
  return toCsv(CLIENT_LEDGER_HEADERS, clientLedgerRows(report, decimalMinor));
}

export function incomeSheet(report: IncomeReport): XlsxSheet {
  return { name: 'Income', rows: [incomeHeaders(report), ...incomeRows(report, numberMinor), incomeTotalRow(report, numberMinor)] };
}
export function expenseSheet(report: ExpenseReport): XlsxSheet {
  return { name: 'Expenses', rows: [EXPENSE_HEADERS, ...expenseRows(report, numberMinor), expenseTotalRow(report, numberMinor)] };
}
export function profitLossSheet(report: ProfitLossReport): XlsxSheet {
  return { name: 'Profit and loss', rows: [PROFIT_LOSS_HEADERS, ...profitLossRows(report, (m) => numberMinor(m))] };
}
export function advanceBaseSheet(report: AdvanceBaseReport): XlsxSheet {
  return { name: 'Advance payment base', rows: [ADVANCE_BASE_HEADERS, ...advanceBaseRows(report, (m) => numberMinor(m))] };
}
/** Client ledgers (תוספת ה׳), R16 task 11: every document and payment per client, running balance in both currencies. */
export function clientLedgersSheet(report: ClientLedgersReport): XlsxSheet {
  return { name: 'Client ledgers', rows: [CLIENT_LEDGER_HEADERS, ...clientLedgerRows(report, numberMinor)] };
}

export function incomeXlsx(report: IncomeReport): Uint8Array {
  // R76: payslips on their own sheet, never mixed into the business rows.
  const salary: XlsxSheet[] = report.salary ? [{ name: 'Salary (payslips)', rows: salaryRows(report.salary, report, numberMinor) }] : [];
  return buildXlsx([incomeSheet(report), ...salary]);
}
export function expenseXlsx(report: ExpenseReport): Uint8Array {
  return buildXlsx([expenseSheet(report)]);
}
