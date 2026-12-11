# The periodic VAT report

For a business that charges VAT (עוסק מורשה, חברה). The Ledger computes the figures, keeps a record that the report was filed, and reminds before the due date. It files nothing. The detailed report (PCN874) is a separate file, see `src/modules/exports/pcn874/`.

Code: `src/modules/vat-report/` and `web/src/features/vat-report/`. Migrations 6700, 6701, 6702.

## The figures

| Field | What it is |
| --- | --- |
| `income`, `incomeVat` | Taxable sales before VAT, and the VAT on them. One pair per VAT rate in the period, two at most |
| `exemptIncome` | Exempt and zero-rated sales. Never negative |
| `assetVat` | Input VAT deducted on expenses in a fixed-asset category |
| `expenseVat` | Input VAT deducted on every other expense |
| `totalVat` | The gap between output and input VAT, never negative |
| `reportType` | 1 to pay, 2 refund, 3 zero. Follows the signed total |

Rules:

- Sales: final documents 305, 320 and 330 dated in the period. Credits subtract.
- Input: the deductible VAT of each expense, by its recognition rates.
- The sum runs in agorot. Each field then rounds half up to whole shekels. The total comes from the rounded fields, so the report balances the way the Tax Authority checks it.
- A bimonthly reporter reports the even month: March and April are `202604`.
- Only from the day the business charges VAT.
- The dashboard "VAT due" card reads the same module. The totals equal the PCN874 header of the same months.

Warnings on the screen: the period still runs, documents that wait for an allocation number, expenses nobody reviewed, a foreign document with no exchange rate, a refund, a business on the detailed track, a rounding gap, exempt credits above exempt sales, a missing VAT number, and a period that holds the switch date.

## Filed, undone, changed

Mark as filed keeps a copy of the figures in `vat_report_filings`, with the date, the reference number, the amount and an optional file. Undo removes the mark. When a document or an expense inside a filed period changes, the screen and the dashboard show the difference. Nothing is blocked.

## The dates

`tax_deadlines` holds the dates the Tax Authority publishes. 2026 comes from the notice of 15 Oct 2025: https://www.gov.il/he/pages/pa151025-2

A month with no row gets the day in the law: the 15th for VAT and income tax advances, the 16th for withholding, the 23rd for the detailed report. Friday, Saturday and Sunday move to Monday. The screen marks it as estimated. Holidays are not computed. A Ledger admin edits the dates in Settings > Tax.

## Reminders

Every day at 07:00 UTC, per business. Days before (default 7 and 3), on the day, then weekly until the report is marked as filed. Slack and email, when they are set up. Each fires once (`vat_report_alerts`). None for a business that charges no VAT, a moved-out business, or the demo. Income tax advances work the same way and are off by default. They serve a פטור business too.

## Sources

- The Tax Authority's API document for the periodic VAT report, edition 8.2026 / 3.0. The fields follow it.
- The deadline notice above.

## Questions for your accountant

1. The largest refund allowed without invoice detail. The Ledger warns on every refund.
2. Who must file the detailed report.
3. Whether the detailed track moves the date of the periodic report. The Ledger assumes it does, and Settings > Business turns it off.
4. Imported tax invoices are not in the figures. Type 332 is not either, while PCN874 counts it.
5. The order and names of the fields come from the API document. Compare them with the online form on the first filing.
6. The advance base counts cash received, VAT included, for a business that charges VAT.

## Filing by API

The Tax Authority has an API for this report. Only representatives connected to שע"ם can call it, for the businesses they represent. A business cannot file for itself this way, so the Ledger does not call it. The JSON export has its input structure, for the accountant's software.
