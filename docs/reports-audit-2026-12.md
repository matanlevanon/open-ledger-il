# Reports audit, December 2026 (R79)

Written 12 Dec 2026 for R79. One row per report in Reports, plus the dashboard cards that show the same figures. Then the reconciliation: which figures must agree, the test that holds each one, and every mismatch found with its cause.

Tests: `test/modules/reports/reconciliation.test.ts` on the data set in `test/modules/reports/reconciliation-seed.ts`. The set has receipts, tax invoices, an invoice/receipt, a pro forma, a payment request, a quote, a credit with a refund, a credited tax invoice, a cancelled receipt, a draft, a partial payment, payments in another month and after the period, a dollar request and receipt at two rates, imported documents of every kind, expenses with partial recognition, a legacy expense with no ILS amount stored, an expense marked not an expense, and a payslip.

## Words used below

- **Income kinds**: receipt (400), credit (405), tax invoice (305), invoice/receipt (320), credit invoice (330). `INCOME_KINDS` in `src/modules/reports/net-income.ts`.
- **Counted**: a receipt that pays a tax invoice counts zero, the invoice is the income (R72). `countedSql`.
- **ILS amount**: the shekel figure stored when the document or payment was issued (`total_ils_minor`, `amount_ils_minor`), or the amount itself when it is in ILS. Never revalued (`docs/currency-and-fx.md`).
- **Imported**: a document uploaded from SUMIT or Wave (`external_documents`). Its kind comes from its type name (`src/modules/import/external-kind.ts`). Quotes, payment requests and pro formas are never income. Receipts, invoice/receipts and credits are money received.

## Reports, one row each

| Report | What it counts | Date it goes by | Types and statuses | Foreign currency to ILS | Imported documents | Top figure and Total row | CSV and XLSX |
|---|---|---|---|---|---|---|---|
| Income report | Every income document dated in the period, counted once | Document date | Income kinds, final only. A receipt that pays an invoice is listed with zero income | Document ILS amount | Receipts, invoices, invoice/receipts and credits, by issue date | Income with VAT, and before VAT for a VAT business. No table total row, the figure sits above the table | One row per document, then a Total income row (R79) |
| All documents | Every document dated in the period | Document date | All types, final and cancelled by default. Drafts with the status filter. Cancelled and draft rows show greyed and count nowhere. A type filter (one or more types) narrows the rows and the summary | Document ILS amount | Every kind, by issue date. An imported credit shows negative | A summary block, no grand total and no Total row: Requested (pro formas, transaction invoices, payment requests), Invoiced (tax invoices, invoice/receipts), Received (receipts, invoice/receipts, minus refunds), Credited (credit receipts, credit invoices). Each line with its count. Quotes count nowhere | Rows, then the summary block |
| Sales by service | Income lines grouped by service | Document date | Lines of income kinds, final, before VAT | Line amount times the document's ILS rate | Under the service set on them, before VAT (R79) | Amount ILS total | Total row |
| Income by payment method | Money received | Payment date | Payments on final documents. Refunds on credits are negative | Payment ILS amount | Receipts, invoice/receipts and credits, by issue date, "method not recorded" | Amount ILS total | Total row |
| Income against money received (new, R79) | The documents where the two above differ | Both | As both | As both | As both | Difference ILS total, equal to the gap | Total row |
| Open documents (R79, was Open pro formas, Open payment requests, Aged receivables and Debtors) | Documents with money still owed: pro formas, transaction invoices, payment requests and tax invoices, unpaid or paid in part | Today, no period | Final only. Filters: client, type, late only. Group by: How late (default), Document type, Client | Rate frozen on the request, else today's rate. Tax invoice: its own ILS amount, in proportion to what is still open | Unpaid imported requests, pro formas and tax invoices | "Open, not yet paid" in ILS, with the amount in each currency beside it. Equals the Total row | Rows and a Total row. The group keys stay out |
| Credits issued | Credits and credit invoices | Document date | Credit kinds, final | Document ILS amount | Imported credits (R79) | Amount ILS total | Total row |
| Client statement | Every document and payment of a client, running balance | Document date | Final and cancelled (zero effect), not quotes | Balance per currency, plus an ILS balance of fixed ILS amounts only | Listed apart | Closing ILS balance per client | No total row: one balance per client |
| Debtors and balances (API only since R79) | Open documents per client | Today | As Open documents | As Open documents | As Open documents | Open ILS total | Total row. The screen shows it as Open documents grouped by Client |
| Income by client | Income per client | Document date | As the Income report | Document ILS amount | Grouped by printed name when no client | Income ILS total. Before R79 a Total ILS column added open requests to income | Total row |
| Expenses report | Every counted expense | Expense document date | Status new or filed | Stored ILS amount, or the amount when ILS (R79) | None | Amount ILS total | One row per expense, then a Total row (R79) |
| Purchases by supplier | Expenses per supplier | Expense date | New or filed | As above | None | Amount ILS total | Total row |
| Expenses by category | Expenses per category | Expense date | New or filed | As above | None | Amount ILS total | Total row |
| Fixed and one-off expenses | Expenses per month, fixed, one-off, not marked | Expense date | New or filed | As above | None | Total ILS | Total row |
| Recognition by category | Paid, VAT, what counts for income tax | Expense date | New or filed, plus depreciation and the mobile cap | As above | None | Paid ILS, Recognized ILS | Total row |
| Fixed assets and depreciation | Assets in service by the end of the period | In service date | Assets whose expense counts | Cost in ILS | None | Cost and depreciation totals | Total row |
| Input VAT | Expenses with VAT deducted | Expense date, grouped by VAT period | New or filed | VAT in ILS | None | VAT paid and deductible totals | Total row |
| VAT report | Output and input VAT of one period | Document date, expense date | Final income documents, counted expenses | ILS amounts | Imported invoices | Its own page (R74) | Its own export |
| Profit and loss | Income before VAT less recognized expenses | Document date, expense date | Income kinds final, expenses new or filed | ILS amounts | Imported income documents, before VAT | Net for the period | One row per month, then a Total row (R79) |
| Advance payment base | Money received | Payment date | Payments on final documents | Payment ILS amount | None | Total received | One row per month |
| Cash flow | Money in and out | Payment date, imported issue date, expense date | Payments on final documents, imported cash documents, counted expenses | ILS amounts | Imported receipts and credits, own column | Totals per column | Total row |
| Annual summary for the tax return | Income before VAT and recognized expenses, per year | Document date, expense date | As Profit and loss | ILS amounts | Imported income, its own line | Lines per year, no total row | Same lines |
| Bank vs books | Bank lines next to recorded documents and expenses | Bank date | Financy lines | ILS | None | Lines per month, no single total | Same lines |
| Ceiling | Turnover of the year against the עוסק פטור ceiling | Document date | As the Income report | ILS amounts | Imported income | Its own meter | None |
| Dashboard: Revenue this month, Income by month | Income with VAT | Document date | As the Income report | ILS amounts | Imported income | Same as the Income report for the same period | None |
| Dashboard: Top clients, Top services | Income by client and by service | Document date | As Income by client and Sales by service | ILS amounts | As those reports | Same figures | None |
| Dashboard: Overdue, Aging | Open documents by lateness | Today | As Open documents, so R79 adds unpaid tax invoices here too | As Open documents | As Open documents | Same figures. Links open Open documents | None |
| Dashboard: Cash flow, Profit and loss | As those reports | As those reports | As those reports | As those reports | As those reports | Same figures | None |

## Reconciliation

On the R79 data set, period 2032. Every line has a named test in `reconciliation.test.ts`.

| Figures that must agree | Result on the data set | Test |
|---|---|---|
| Income report total = Income by client Income ILS = dashboard income (VAT included) | 47,267.00 in all three | `income report total equals every income report and the dashboard` |
| Income report before VAT = Sales by service = Profit and loss income = Annual summary Total income | 42,245.00 in all four. The Income report shows both amounts, and every income report says on screen whether its amount has the VAT in it | same test |
| Income by payment method = Cash flow Money in + Money in, imported | 30,007.00 = 26,600.00 + 3,407.00 | `income by payment method equals cash flow money in` |
| Income report against Income by payment method | They differ by rule: 47,267.00 against 30,007.00. Both pages show the line "Income by payment method counts money received in the period. Income report counts documents dated in the period. Difference: 17,260.00" with a link to Income against money received, whose Difference total is 17,260.00 | `income report and income by payment method name the gap between them` |
| Expenses = Expenses by category = Purchases by supplier = Fixed and one-off Total = Profit and loss Paid = Recognition Paid = Cash flow Money out | 2,510.00 in all | `expense totals agree across the expense reports` |
| Debtors Open ILS = open documents total = Client statements | 20,600.00 for Debtors and the open documents. Client statements agree currency by currency: ₪16,600.00 and $600.00 for the clients with a statement. Their ILS column fixes no shekel value on an open dollar request, so the statement says so on screen | `open balances agree: debtors, open documents and client statements` |
| Credits issued = the credit lines of the Income report | -3,298.00 in both | `credits issued equals the credit lines in the income report` |
| Every report: Total row = CSV total = XLSX total | Equal for every catalog report, the Income report, Expenses and Profit and loss | `every report total equals its CSV and XLSX total` |
| Payslips stay out of every business figure | Business totals unchanged with Include payslips ticked | `payslips stay out of every business figure` |

## Mismatches found, and their causes

| # | Where | What was wrong | Cause | Fix |
|---|---|---|---|---|
| 1 | Sales by service | 52.20 over income before VAT on the data set | Imported documents counted with their VAT, the lines of own documents without it | Imported documents count before VAT for a VAT business (`incomeByService`) |
| 2 | Expenses report, Profit and loss Paid, Recognition Paid | 590.00 under Expenses by category | An ILS expense with no ILS amount stored counted zero there, and its own amount everywhere else | `expenseDetail` falls back to the amount for an ILS expense |
| 3 | Income by client | Total ILS was 54,267.00 against 47,267.00 income | The Total ILS column added open pro formas and payment requests to income. With a client on an unpaid imported invoice, that invoice also counted twice under Unpaid | The report shows Income ILS, equal to the Income report, and Still open ILS beside it, never added. One source for open amounts |
| 4 | Aged receivables, Debtors, dashboard Aging and Overdue | 13,600.00 missing | Only pro formas and payment requests were open items. An unpaid tax invoice issued here was not, while an imported one was | Open items include tax invoices less what receipts paid and credit invoices reversed |
| 5 | Credits issued | -118.00 short of the credit lines of the Income report | Imported credits were left out | Imported credits listed, marked imported |
| 6 | Client statement ILS balance | Grew with every receipt when a shekel payment had no ILS amount stored | The ILS column only read the stored ILS amount of a payment | A shekel payment counts its own amount. The app stores both, so this hit rows written outside the app |
| 7 | All documents | One total over every row | A pro forma and the receipt that pays it counted twice | A summary by what each document means, with no grand total. Credited equals Credits issued. Test: `all documents sums by meaning, with no grand total` |
| 8 | Income report against Income by payment method | Different totals with no word on screen | Document date against payment date, unpaid invoices, receipts that pay invoices, rates on payment day | The gap line and its list (above) |
| 9 | Income report and Income by payment method with Include payslips | Combined line 140,417.31 against 116,225.31 on 12 Dec 2026 | R76 added gross salary in one and net salary in the other | Both add gross salary under the same label, "Total income, business and salary". Payment method shows gross on each salary row, with net, income tax and national insurance under it. With the same business income, the two totals are equal. Test: `combined total with payslips is equal in both income reports` |
| 10 | Income, Expenses and Profit and loss exports | No Total row | The exports listed rows only | A Total row in CSV, XLSX and the monthly pack |

## Reports that repeat the same rows

The rule: merge only when all four hold. Same rows, same period rule, same total, no column lost.

### Merged

| Old report | Now | Why the merge holds |
|---|---|---|
| Open pro formas | Open documents, type Pro formas and transaction invoices | Same rows (`openItems`), same rule (open today), same Open ILS total, same columns |
| Open payment requests | Open documents, type Payment requests | As above |
| Aged receivables | Open documents, grouped by How late | As above. It was the three lists together |
| Debtors and balances | Open documents, grouped by Client | Same documents, same rule, same total. Each Client group header shows the count and the open total, the two Debtors columns. The amount per currency shows in the rows and the headline |

The old ids keep working. `/api/reports/r/open-proformas`, `open-payment-requests` and `aged-receivables` answer with Open documents, filtered or grouped the same way, under the id asked for. A Reports link with an old id opens Open documents with the same filter. The dashboard and the ceiling page link to Open documents. `/api/reports/r/debtors` keeps its own one-row-per-client answer for API callers. The screen no longer lists it. The MCP calls none of these ids.

### Left apart

| Reports | Why they stay apart |
|---|---|
| Expenses by category, Purchases by supplier, Fixed and one-off expenses | Same expenses and total, but different rows: one row per category, per supplier, per month. One table cannot hold all three without losing a column |
| Credits issued and All documents filtered to credits | Credits issued has the credited document and the reason. All documents would lose both columns |
| Income report and Income by client | Same total, different rows: one per document, one per client |
| Income report and Income by payment method | Different period rule: document date against payment date |
| Income against money received | A drill-down of the gap, not in the list |
| Client statement | Every document and payment of one client, with a running balance. No other report has the balance |
| Profit and loss, Annual summary | Different period: months against years, and the Annual summary carries the tax return lines |
| Recognition by category, Input VAT, Fixed assets and depreciation, VAT report, Cash flow, Bank vs books | Each answers its own question with its own columns. Kept apart by name as the work order asks |

## The figure under each title (R79 task 4)

Every report shows one figure under its title, with a label that says what it is. It equals the Total row of its column. Search or a filter narrows the table, the figure and the Total row together, and a note says "Filtered: N of M rows".

| Report | Label | Column it equals |
|---|---|---|
| Income report | Business income, documents dated in the period (including VAT for a VAT business, with Before VAT under it) | Total income row of the export |
| Expenses report | Expenses dated in the period | Total row of the export |
| Profit and loss | Net income for the period | Total row, Net column (now on screen too) |
| Income by client | Business income, documents dated in the period | Income ILS |
| Sales by service | Sales before VAT, documents dated in the period | Amount ILS |
| Income by payment method | Money received in the period | Amount ILS |
| Income against money received | Income less money received | Difference ILS |
| Open documents | Open, not yet paid, with each currency beside it | Open ILS |
| Credits issued | Credits issued in the period | Amount ILS |
| Purchases by supplier, Expenses by category, Fixed and one-off expenses, expense list | Expenses dated in the period | Amount ILS or Total ILS |
| Cash flow | Net change in the period | Net change ILS |
| Recognition by category | Recognized for income tax in the period | Recognized for income tax ILS |
| Fixed assets and depreciation | Depreciation for the period | Depreciation ILS |
| Input VAT | VAT deductible in the period | VAT deductible ILS |

No single total, so a summary block instead: All documents (by meaning), Bank vs books (each line over the months), Client statement for all clients (closing balance in each currency, never added across currencies). The Annual summary is a list of lines per year, each its own figure.

Test: `every report has a labelled top figure equal to its Total row, or a summary block`.

## Clarity pass (R79 task 5)

Reports only, in English and Hebrew, desktop and phone. Screenshots before and after are in `logs/r79/before` and `logs/r79/after` (gitignored), named `<report>-<en|he>-<desktop|phone>.png`.

- One sentence under each title says what the report shows. Open documents: "Who owes you, and how late. Accountants call this aged receivables." In Hebrew it names גיול חובות.
- Currency columns name their currency: "Amount, document currency", "Amount, expense currency", "Open, original currency", and every shekel column ends in ILS. Bank against your records: "Items" and "Amount ILS" in place of "Count" and "ILS". The exports put a plain Currency column beside a header that already names its currency.
- No sums across currencies. A cell with amounts in two currencies showed them joined with "+". It now shows them side by side with "·". Open documents shows the amount in each currency beside its ILS figure. Client statement for all clients sums each currency apart.
- Client statement explains its ILS balance: an open request in another currency has no ILS amount until it is paid, so read it in its own currency. This is why the statement ILS balance and Open documents ILS differ by rule.
- Empty states say why: "Nothing dated in this period. Pick a longer period." for period reports, "Nothing open today." for Open documents, "No rows match the search or the filters." when search or a filter hides every row.
- Same place on every report: the period picker and the client picker top right next to the title, then the figure under the title, then group, type and late filters on the left of one row with search and the CSV and XLSX links on the right.
- Hebrew: numbers keep left to right order inside right to left text (`ltr-nums`). Document type names in All documents and Open documents show in Hebrew. The Reports screens never use the term the work order bans. The only place it appears in the code base is the Unified File record names, which are the tax authority's own names and stay as they are.

### Renames

| Applied | Was | Why |
|---|---|---|
| Open documents | Open pro formas, Open payment requests, Aged receivables, Debtors and balances | One report, see above |
| Expenses by supplier | Purchases by supplier | It counts expenses, as Expenses by category does |
| Bank against your records (הבנק מול הרישומים) | Bank vs books (בנק מול ספרים) | No "vs", and "books" is jargon |
| What counts for income tax, by category | Recognition by category | Says what "recognition" means |
| VAT on expenses (input VAT) | Input VAT | Plain words first, the term in brackets |
| Turnover ceiling | Ceiling | Says which ceiling. Hebrew kept תקרת עוסק פטור |
| Monthly pack for your accountant | Monthly pack | Says who it is for |

Suggested, not applied: Cash flow to "Money in and out". Profit and loss to "Profit". Annual summary for the tax return to "For the income tax return". Client statement (כרטסת לקוח) kept, as accountants and clients know the word. The server report titles, which name the XLSX sheets, keep their old names so the exports do not change shape.
