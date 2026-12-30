# Changelog

## Unreleased

The Unified File output is unchanged. One migration, 6801, which adds one column.

### Financy Dashboard

- Settings > Expenses > Choose accounts: a nickname for each account. It shows instead of the bank's name, next to the last 4 digits. Empty shows the bank's name.
- Click a bank account or a card to see only its recent transactions. Click it again to see all.
- Recent transactions has buttons: All, Bank accounts, Credit cards.
- Hover over an account to read its full name.
- Sort the credit cards by provider or by amount. The browser remembers the choice.
- Money that goes into a deposit, securities or another currency, and back, is no longer counted as income or an expense. A checkbox, off by default, counts money moving between accounts. The American Express bill is recognized under its Hebrew company name.
- The accounts show each bank's and card company's logo, as Financy lists it. The Ledger's server fetches it once and keeps a copy. Without a logo the letters stay.

## 1.12.1 (2026-12-30)

The Unified File output is unchanged. No migrations.

### Look

- The side menu and the top bar float as cards, a shade darker than the page. In dark they are slate.
- Every menu page has an icon. The button at the top of the menu lets it close to a strip of icons, which opens over the page on hover or keyboard focus. The browser remembers the choice.
- Phones keep the drawer and the bottom bar.
- On phones the logo in the top bar keeps its full size. Sign out moved from the bar to the menu.

### Speed

- Screens open faster. A screen you already opened shows its last answer at once and refreshes in the background. A save anywhere clears those answers.
- The first download is less than half the size. Each screen is its own file, fetched ahead of the click.
- Sign-in checks and the dashboard wait for the database fewer times.

## 1.12.0 (2026-12-26)

The Unified File output is unchanged. One migration, 6800, which adds tables and changes none.

### Time tracking

- New Time page. A live timer, or the whole day typed in at once. One timer runs per person, and starting another saves the first.
- The price comes from a service priced by the hour. A client can have its own rate.
- Unbilled shows the hours no document holds yet. One click makes a payment request draft with one line per service, and the timesheet PDF goes out with the email.
- Billed hours are locked. They open again when the draft is deleted, or the document is cancelled or credited in full.
- Settings > Time tracking: rounding up to 15 or 30 minutes, client rates, and an end of day email reminder. Rounding and the reminder are off by default.
- New report: Hours by client. An owner sees it per person.

### Quick

- Track time card: start, stop, or log the day.
- Recent activity folds, like Overdue and open, and each remembers how you left it.
- The round + button on the phone shows for everyone who logs time.

## 1.11.3 (2026-12-22)

The Unified File output is unchanged. No migrations.

### Security

- The PDF engine moves to @cloudflare/puppeteer 3.0. The old version carried packages with published security advisories, used only for downloading a browser, which the Ledger never does.
- Dependencies updated to versions without published advisories: vite, react-router, zod, hono, ws, undici, sharp and others. The weekly security scan passes again.

## 1.11.2 (2026-12-15)

The Unified File output of existing documents is unchanged. No migrations.

### Documents

- A payment in another currency uses the document's rate. ₪1,746.60 on a €500 request at 3.5568 pays €491.06 and leaves €8.94 open. Before, it closed the whole request at a lower rate.
- Record payment shows Received, Rate and Settles. You can change the rate or tick the Bank of Israel rate of the payment day. Settles is worked out for you.
- Record payment shows what stays open before you record. It refuses a payment above the open balance and warns when the rate is more than 10% from the document's rate.
- A receipt for part of a document prints what is still open. The timeline shows it too.

### Bank activity and the Financy Dashboard

- Match to document opens with the deposit amount and the document's rate.

## 1.11.1 (2026-12-15)

The Unified File output is unchanged. No migrations.

### Documents

- Record payment takes the currency that arrived. A €500 request paid with shekels closes in full, and the receipt shows the exact shekel amount.
- The payment method list shows only the methods of the document's brand. Settings > Payment methods groups them by brand.

### Bank activity and the Financy Dashboard

- Match to document opens Record payment with the bank amount in its own currency. A shekel deposit can match a foreign-currency document.
- Back returns to the page that opened Bank activity, a document or an expense, with your filters on.
- Recent transactions shows the whole current month. To match money in counts every deposit with no document, and says how many have a suggested one.

## 1.11.0 (2026-12-14)

The Unified File output is unchanged. The migrations run on update: 6754 and 6756. 6754 makes the first owner of business 1 the Ledger admin.

### Security

- Uploaded files open in a locked-down mode and can't run code. Logos and signatures take PNG, JPEG or WebP. An SVG logo still prints, and Settings asks you to upload it again.
- Every page and file carries security headers that stop other sites from framing the Ledger and limit where scripts load from.
- A contract signing code allows five tries, and a signer gets five codes a day, even when requests arrive together.
- The expense inbox takes an email only when Cloudflare confirms who sent it. Add a private inbox address in Settings if you like. The inbox takes at most 30 emails an hour.
- Accountant switches now cover every screen: Bank matches covers bank activity and Bank vs books, Notes covers expense notes, and quotes stay with the owner.
- When businesses have different owners, each owner stays inside their own business. Feature switches and end dates are per business, and Ledger-wide settings need the Ledger admin.
- Smaller fixes: spreadsheet exports can't carry formulas, ZIP imports and inbox mail have size limits, PDFs render with no scripts and no network, and connector errors no longer show database text.

## 1.10.0 (2026-12-12)

The Unified File output is unchanged. The migrations run on update: 6750, 6751, 6752 and 6753.

### Look

- Dark mode uses neutral grays instead of navy. The header and sidebar sit on the darkest gray. Light mode is unchanged.

### Bank activity

- A card charge shows once. The pending line and the posted line of the same charge become one line, and its match or expense stays.
- Old pairs are cleaned up once on update. A pair with a match keeps the matched line.
- A search box in Bank activity finds lines by merchant or description.
- Recent transactions on the Finance dashboard use the Bank activity columns. The buttons always sit in the last column, whatever their number.

### Setup

- A walkthrough opens once for a new business with required steps left: business details, the Tax Authority, payment methods, bank details and the tax profile. Branding and the bank connection are optional.
- Skip a step and the walkthrough says where to finish it later.
- A Finish setup card on the dashboard lists what is left. Hide it, or run the walkthrough again from Settings, Business.

### Expenses

- Add an expense without a file. Attach the file later from the expense.
- Repeats monthly: one entry makes a month of rent checks, with a check number and a deposit date for each month.
- Delete the series and the months you did not change go with it. Edited months stay.
- The home category now names rent: Home: rent, electricity, municipal tax, building fee, internet.

### Reports

- Client statement: a credit note now moves the ILS balance as it moves the balance in its own currency. A receipt, its credit note and the refund end at zero in both columns.
- Client statement: pick one client next to the dates, with search by name. The CSV and XLSX follow the pick and carry the client name in the file name.
- A client with no activity in the period shows "No activity in this period" and its opening balance.
- The ILS balance opens with the history before the period, like the balance per currency.
- Each client page has a Client report button for the current year.
- Income report and Income by payment method: an "Include payslips" box, off by default, with an employer filter. Payslips show in a section of their own with a combined total. Business figures never change, and the ceiling, VAT, the Unified File, Profit and loss and the accountant pack never read payslips.
- With "Include payslips" ticked, the totals show three lines: Business income, Salary (payslips) and the two together. Business income is the same figure as with the box clear. The CSV and XLSX carry the same lines.
- No payslip in the period: the salary line shows 0 with "No payslips in this period", and counts the payslips in other months and those with no month or employer yet.
- The reports agree. Income report, Income by client, Sales by service, Profit and loss, the Annual summary and the dashboard show the same income. Expenses agree across every expense report. Open documents, the Client statement and the dashboard agree on what is owed. Tests check each line.
- Sales by service counts imported documents before VAT. An ILS expense with no stored ILS amount counts in every expense report. Credits issued lists imported credits. An unpaid tax invoice is an open document.
- Income by client shows Income ILS and Still open ILS side by side. It no longer adds open requests to income.
- Income report and Income by payment method name the gap between them: documents dated in the period against money received in the period, with the list behind the difference.
- With payslips included, both reports add gross salary under one label: Total income, business and salary. Payment method shows net received, income tax and national insurance under each salary row.
- All documents shows a summary in place of one total: requested, invoiced, received minus refunds and credited, each with its count. Quotes, cancelled and draft documents count nowhere. A type filter picks one or more types.
- Open documents is one report for who owes you and how late: pro formas, transaction invoices, payment requests and tax invoices. Group by how late, type or client, fold a group, filter by client, type or late only. Open pro formas, Open payment requests, Aged receivables and Debtors open it with the same filter.
- Every report shows one figure under its title with a label that says what it is. It equals the Total row. Search narrows the table, the figure and the Total row together, and a note says how many rows show.
- Each report has one sentence under its title. Currency columns name their currency, and amounts in two currencies are never added. Empty reports say why. The Income, Expenses and Profit and loss exports end with a Total row.
- Plainer names: Expenses by supplier, Bank against your records, What counts for income tax by category, VAT on expenses (input VAT), Turnover ceiling, Monthly pack for your accountant.

### Documents

- Create document on the dashboard opens the list of document types, the same list as Create new in the sidebar. It no longer opens a receipt.
- The menu works from the keyboard: Enter or Space opens it, the arrows move, Escape closes it.
- A new document with no type asks which document to create. It never starts a receipt you did not choose.
- Settings, Business shows "Run the setup walkthrough" also when the business has several brands.

## 1.9.0 (2026-12-11)

The Unified File output is unchanged. Exports keep reporting the registered version 1.8.1
(certificate 00281803). The migrations run on update: 6300, 6301, 6350, 6400, 6600, 6601,
6602, 6700, 6701 and 6702.

### Expenses: what counts for tax

- Each expense category carries the share recognized for income tax and the share of VAT deducted. Change them per business, or reset to the default.
- Pick a category on an expense and both percentages fill in, with a line that names the rule. Type your own to override.
- 32 categories, in English and Hebrew.
- A tax profile holds the vehicle, the home office share, and the main use of the car and the phone.
- Yearly caps for gifts, the mobile phone and travel abroad, under Settings, Tax. Check the amounts marked not verified with your accountant.
- Computers, furniture and cars count through depreciation.
- Past expenses change only when you press Apply to past expenses, after a preview.
- Reports show paid, VAT deductible and recognized. P&L net uses what is recognized.
- P&L, the annual summary and "Total income this year" use income before VAT for a business that charges it. A receipt that pays a tax invoice counts once.
- Two thirds of the VAT is exact.
- Taxis and buses, driving school cars and patrol or desert vehicles deduct all their VAT, on the purchase and the running costs.
- Three new reports: Recognition by category, Fixed assets and depreciation, Input VAT.
- The API and the MCP server take and return the percentages.

### Income counted once

- After a switch to עוסק מורשה, a receipt that pays a tax invoice counted as income a second time in the Income report, the dashboard and the MCP income report. It counts once now, and so does a credit of that receipt.
- The Income report lists the receipt with the invoice it paid and no income. A business that charges VAT sees its income with and without VAT, on screen, in CSV, in XLSX and in the accountant pack.
- The ceiling reads the documents dated before the switch and shows the date it stops applying.
- MCP `income_report` returns the amounts with VAT and before VAT.

### Salary slips

- A job beside the business: upload payslips and Form 106 under Income, Salary slips. The reader fills the fields, you check them.
- The dashboard shows a Salary card and a "Total income this year" line. No report, export or accountant pack includes salary.
- The owner and an accountant with the income switch read payslips. An assistant does not.

### The detailed VAT file and fixes

- The PCN874 file follows the Tax Authority's layout: sales, exports and input VAT, one file per month. Run the first file through the Tax Authority simulator before you file it.
- Ceiling alerts and the issuing block look at the business you work in, not at all your businesses together.
- A receipt that pays an imported tax invoice counts once.
- A gift given abroad has its own yearly cap. Tick Given abroad under the recipient.
- A receipt that pays part of an invoice rounds to the nearest agora.
- "Today" is the date in Israel everywhere.
- Updated: hono 4.13.24, zod 4.6.7, node-forge 1.4.4, postal-mime 4.2.1.

### The periodic VAT report

- Reports > VAT report, for a business that charges VAT: the figures in the order of the Tax Authority form, in whole shekels, with a copy button each.
- Checks before you file, the due date, and the documents and expenses behind each figure.
- Mark a period as filed with the date, the reference, the amount and the confirmation file. Undo removes the mark.
- The screen and the dashboard say when the figures changed after you filed, and by how much.
- Download PDF, Excel, CSV, or a JSON file for the accountant's software. The monthly accountant pack includes the report.
- Reminders before the due date, on the day, and each week until you mark it as filed. By Slack, email and on the dashboard. Set them in Settings > Business.
- The Tax Authority's 2026 dates are built in. A Ledger admin edits them in Settings > Tax. A date that is not published shows as estimated.
- Income tax advances: a reminder with the amount, for every business. Off until you turn it on.
- The API has `/v1/vat-report` and `/v1/vat-report/filings`. The MCP server has `vat_report`.
- The Ledger files nothing. You file on the Tax Authority site.
- Fix: a receipt finalized through MCP skipped the ceiling question. It asks now.

## 1.8.2 (2026-12-09)

Contracts and signing only. Unified File exports keep reporting the registered version 1.8.1
(certificate 00281803).

### Contracts: fixes

- Replace PDF on a draft made from your own PDF shows the new PDF. It left a blank page before. Leaving that editor no longer blanks the page either.
- While a PDF is replaced, the button and the pages show it and the editor waits. A file the Ledger refuses leaves the old PDF in place, with the reason by the button.
- A draft contract has a Delete button in the client's contract list, in the template editor and in the uploaded PDF editor.

### The app

- A page that fails to load shows a short message with Reload and Back. The sidebar and the top bar keep working.

### Contracts

- A contract or work order takes attachments: PDFs agreed earlier, like an accepted quote. Upload a PDF up to 10 MB, or pick a final document of the same client.
- Attachments print after the work order and the terms as Appendix A, B, C, each with its title on a cover page. Their pages are merged as they are, never redrawn.
- The preview, the sent PDF, the signing page and the signed PDF all hold the attachments. The signature covers them.
- Each attachment has a title you can change and a place you can move. Delete works while the contract is a draft. Once sent, the attachments lock.
- The SHA-256 of each attachment is stored at send and printed on the evidence page.
- A template can carry a reminder of what to attach. The `{{attachments}}` token lists the appendices in the text.
- The API and the MCP server list each contract's attachments: title, source and SHA-256.
- With more than one signature place, the signing page asks "Use this signature in all N signature places". Ticked, one signature fills every place. Unticked, the client signs each place in order, listed by part and page.
- The evidence page records the signing mode and the SHA-256 of each signature image.
- New contract offers two starts: From a template, or Upload your own PDF. The PDF goes up to 10 MB and 50 pages. A locked PDF is refused in plain words.
- On your own PDF you place the fields on its pages: client signature, client name, date signed, client initials, a text box the client fills, and My signature. Place by click or drag, move, resize and delete. A list beside the pages jumps to each field's page.
- Send stays off until a client signature field is placed. Reminders, expiry, status and attachments work as for a template contract. The API reports `source: "upload"`.
- The signing page shows the PDF pages with the fields in place, on a phone too. The signed PDF keeps the original pages and stamps each value into its field, then the certificate with the uploaded file's SHA-256.
- A draft can replace its PDF. Fields on pages the new PDF does not have are removed, and the screen says how many. After send the PDF and its fields lock.
- Save as template keeps the PDF and its field layout. PDF templates show with a PDF badge and can be duplicated and deleted.
- The field editor needs a computer. On a phone it says so.
- A choice option with more than one blank, like "Build: ___% at signing, ___% at acceptance", shows one box per blank, each named by its words. Each blank prints its own text. A blank left empty prints as ___, and a required field with an empty blank blocks Send. Contracts sent before print as they did.

## 1.8.1 (2026-11-12, updated 2026-12-09)

Approved by the Israel Tax Authority in December 2026. Nothing in the core of the program changed
since the filing, so this update keeps the version number 1.8.1.

### The Open Ledger look

- The app takes the Open Ledger look: navy and teal, Inter for English and Heebo for Hebrew, both shipped with the app. Light is the default. Dark stays one click away.
- Buttons have small rounded corners and one height. Status chips carry a word and a dot, never colour alone. The status Awaiting allocation is now Pending allocation number.
- The dashboard opens with a greeting, the business name, the date and Create document. Four figures show this month: revenue, expenses, net income and what is due.
- An Attention required card gathers overdue documents, copies waiting for approval, expenses waiting for review and business documents about to expire, each with a link.
- Document lists have one filter bar with the status tabs, a search and a date range. The columns are Number, Client, Type, Date, Due, Amount and Status.
- When the reader fills an expense, the fields it filled carry a dashed teal border until you change them or accept the expense.
- Charts use navy for the main series, a light grey for the comparison and teal for one highlight.
- The fourth figure is now Due this month: open payment requests and pro formas due this month, with a teal bar. Each figure has a second line: the change against last month, the number of expenses, Before tax, or the open documents.
- When nothing needs attention, the Attention card shrinks to one line with a check.
- Quick actions are a row of small buttons under the figures. On a phone the row scrolls sideways. The Cash flow chart now comes before Overdue and open.
- The demo sign-in pages take the Open Ledger look: the brand colours and fonts, the logo, and a panel with the dashboard beside the form.
- `npm run seed:demo` fills twelve months of sample history: receipts, project invoices, credit receipts, open requests and expenses.
- The expense waiting for review in the demo data is a Bean Street Cafe receipt with its photo, so the review screen shows the file above the fields.

### The site

- The hero offers See setup options, Try the live demo and Read the deploy guide, with the prices of the three setup options under them.
- Setup buttons are teal with navy text. Demo buttons are navy.
- A strip of four phone screens sits on a navy band under the hero.
- A band after the screenshots repeats the setup and demo buttons with the prices.
- The pricing page has a Get the code link in the free option.
- GA4 records setup and code clicks next to demo clicks, with the place on the page.
- Every screenshot is new, taken from the twelve-month demo data.

### Contracts
- A work order with an included agreement prints the work order first, then the agreement. Contracts sent earlier keep their order.
- The API and MCP read contracts and work orders: `GET /v1/contracts`, `GET /v1/contracts/{id}` and `list_contracts`. Poll status changes with `updatedSince`.

### Screens easier to read and use
- On a phone, pinch zoom reaches 200%. No text sits under 12 px.
- The income report shows the document number under Number and adds a Type column.
- A document page marks its own list in the sidebar, for example Pro formas for a pro forma.
- The Send step leads with Send by email, then Get WhatsApp link. The copies and Mark sent by print sit under More.
- The Overdue tile turns red only above zero, and a zero tile shows its currency.
- An empty document list offers its New button. An empty expense list offers Upload an expense.
- The business switcher holds its place while it loads, so the top bar does not jump.
- One name per document type: Payment request and Pro forma in Create new and Quick, Pro formas in the sidebar. In Hebrew, דרישות תשלום and חשבונות עסקה.
- The document page shows every date as DD/MM/YYYY.
- Expenses opens the Import month on the current month. A month you pick stays picked until you close the browser tab.

### Every Add has a Delete
- Services, payment methods, work order services, contract templates, draft contracts, brands,
  clients, your own expense categories, suppliers and recurring schedules each have Delete.
  Delete asks first and names the item. Children go with it, and the audit log keeps its content.
- When a record uses the item, Delete refuses and says how many, for example "Used on 3 work
  orders". The screen offers Switch off instead.
- Kept by law, never deleted: final documents and their numbers, allocation records, the audit
  log, sent and signed contracts, filed expenses and the hash chain. Drafts delete.
- Migration 5600 changes the delete triggers to refuse only those cases.

### Copy between brands, and Duplicate a template
- Payment methods, services, work order services, contract templates and designs each have
  "Copy from another brand". Pick a brand, tick its items, Copy. An item with the same name
  already here starts unticked. Nothing at the other brand changes.
- Profile, Email and Message texts fill their form from another brand for review. Nothing saves
  until Save. On Profile the logo and signature come over on Save, and the names stay.
- A contract template has Duplicate beside Edit. The copy keeps the name with "(copy)" at the end, at version 1 and
  opens in the editor. Contracts sent from the original stay as they were.

### Client groups fold into brands, one brand filter for clients
- Migration 5500 moves each client group to the active brand of the same name. Case and spaces
  are ignored, and "Open Ledger" finds "Open Ledger IL". The counts per group stay in
  client_group_brand_log.
- A group no brand matched shows in Settings, Brands, with three actions: create a brand with its
  name, move its clients to a brand, or drop the group.
- The group field leaves the client form, the client page, the clients list, import and export.
  An import column named group or brand maps to the brand of that name, and an unmatched value is
  reported per row.
- The clients list API takes brands, a comma separated list of brand ids. The MCP list_clients
  tool takes brand, a name or an id, and keeps group as an alias for one release. Client create
  and update take brandId, and a group resolves to a brand by name, with a warning when none matches.
- One brand filter beside Clients in the sidebar and on the Clients page: tick brands to show or
  hide them, Only for one brand, Show all to clear. Both places share one state. The sidebar text
  filter and group dropdown are gone. A business with one brand sees no change.

### Brands as full identities
- A brand carries its own logo, contact block, owner's signature image, email sender, Reply-To,
  blind copies, message texts, payment details and payment links. A value a brand leaves empty
  uses the default brand's. Migration 5400 copies today's values to the default brand.
- Payment methods belong to a brand. Migration 5401 puts every existing method on the default brand.
- The design tables gain a brand. Migration 5402 moves today's design choices to the default brand.
- With more than one brand, Settings opens on a level: Business entity, or one brand. A brand's
  empty field shows the default brand's value greyed.
- A new brand can start from another brand and copy its values, payment methods, services,
  contract templates and designs. Any brand can become the default.
- A brand's From address must use a domain the mail service has verified: the MAIL_FROM domain or
  one listed in the new MAIL_DOMAINS variable.

### Services by brand and a Settings search box
- Each document line service and each work order service belongs to one brand. Migrations 5200 and
  5201 put every existing service on the business's default brand.
- Settings, Services and the work order services list filter by brand. A new service in a business
  with more than one brand goes to all active brands or to one brand you pick.
- A document's line dropdown and a work order's scope list show the services of its brand only.
  Changing a work order's brand clears the ticked services of the old brand and shows their Other text.
- Moving or editing a service never changes a finalized document or a sent work order.
- A search box above the Settings tabs finds a tab or a section by its name or a related word, in
  English or Hebrew, and opens it.

### Brands on contracts, work orders and clients
- Contract templates and contracts carry a brand. It sets the business fields, logo, PDF, email sender,
  signing page, signed PDF and the pro forma made from a signed contract. A contract with no brand
  prints exactly as before.
- Each client has a home brand, filled on update from the brand most of its items use. New documents,
  contracts and work orders start with it.
- The Clients page and the documents list filter by brand. A business with one brand sees no change.
- Help: a new Brands page in English and Hebrew.

### The firm edition moves to licensed builds
- The firm edition (the firm team, the Clients page, any business type for any client) ships in licensed
  builds only, with a firm licence from MTN. This repository always runs as one person or company.
- The walls between businesses stay here: the edition hook in `src/core/edition.ts`, business grants,
  Ledger admins and the isolation suite, which runs with the edition forced to firm through a test hook.
- The Worker variable for the edition is no longer read by this repository.

### Document design (add-on)
- Designs per business: create, rename, duplicate, archive, export and import as a `.oldesign` file.
  A default design and one design per document group (quotes, requests, tax documents, contracts).
  With no design, every document renders exactly as before.
- Fonts: ten open-licence families from the font library, copied into the Ledger's own storage the
  first time a design picks them, and uploaded fonts (woff2, woff, ttf, otf, 2 MB each). The upload
  says which Hebrew and Latin letters the font has. A font without Hebrew uses the default Hebrew font.
- Rendering: documents and contracts use the design of their group. The stored PDF records the design
  id and hash. A PDF already stored never changes when a design changes. A sent contract keeps the
  design it went out with.
- Contracts: `---page---` starts a new page, `:::labels` makes a label table, and `:::section ... optional`
  marks a part the contract form can keep or drop. A dropped part takes its pages and fields with it.
- Settings, Document design: the design list, a design per document group, and an editor with a live
  preview of a sample document in English or Hebrew. "Download sample PDF" renders one PDF on request.
- Document design ships in licensed builds only. MTN turns it on for a licence key. This repository has
  the hooks it plugs into, so every document here keeps the standard look. Contract sections, page
  breaks and labels are in every Ledger.
- Migrations `4800_document_designs.sql`, `4801_design_fonts.sql`, `4802_contract_design.sql`.

### Document design font library
- The site serves an open-licence font library at `/fonts/index.json` and `/fonts/<family>/<weight>-<subset>.woff2`:
  ten families with Hebrew and Latin, or a Latin display serif paired with a Hebrew font, each with
  its licence. A Ledger copies a family into its own storage the first time it is picked.
- Help page "Document design" in English and Hebrew: designs per document group, fonts, what stays
  fixed, contracts, export and import, and what happens if the add-on is off.

### Recurring
- Edit a recurring schedule in place: template, name, frequency, next run, end date, payment terms,
  service period, mode and email. Changes apply to the next copies.
- Service period: each copy can end every line with the previous, same or next month, for example
  "Retainer for November 2026" / "עבור נובמבר 2026" on a copy dated 1 December 2026.
- The client page has a Recurring tab with the client's schedules.
- Migration `4700_recurring_service_period.sql`.

### Dashboard
- Recurring documents waiting for approval now show on the Dashboard too, with a Review link,
  the same line as on Quick.

### Sending
- The link to a document's client copy, in email and WhatsApp, now lasts a year instead of 30 days.
  Links already sent keep their old end date.

### Wise Business
- Settings > Expenses > Wise connection: paste a Wise Business API token and the Ledger reads the
  business profile's balances and statements, read only. The token is stored encrypted and never
  shown again. A personal profile is never read.
- Each Wise balance shows as an account in Expenses > Bank activity and the bank dashboard tab.
  The tab and Bank activity open with Wise alone, without Financy.
- A webhook at `/v1/hooks/wise/<id>` hears about money in. Each call is checked against Wise's
  RSA signature. The Ledger creates the webhook in Wise when the token allows it, and shows the
  address to add by hand when it does not. Money in pulls the last week at once. A daily sync
  covers the rest.
- A deposit that arrived net of a bank fee matches a payment request for the amount the payer
  sent. A conversion between two of the business's own balances is not counted as income or an
  expense.
- Migration `4600_wise_connection.sql`.

### Accounting firms
- The firm edition, `LEDGER_EDITION=firm`: many client businesses in one Ledger, any business type
  for any client. A tax id is unique across the businesses of one Ledger in both editions.
- Ledger admins guard the Ledger-wide settings in the firm edition. Settings > Firm team gives firm
  staff one grant for every client. The single edition behaves as before.
- MCP tokens can belong to one business. Signed download links name their business. Cron jobs go
  on past a failing business. Every email carries Reply-To with the business's own email.
- A signing key per business, made in the browser or uploaded. The single edition still signs
  with the Ledger's key for a business with no key of its own.
- Export one business file by file, with a manifest of SHA-256 hashes. Move a client to its own
  Ledger: continue the numbers from the manifest, import data.json, and mark the firm's copy as
  moved out and read-only.
- Expense categories per business, and the Clients page for the firm team.
- Fix: the unified-file import's duplicate check is per business, so one file imports into a second
  business.

## 1.8.0 (2026-11-01, updated 2026-11-04)

### MCP
- `GET /mcp` and `DELETE /mcp` answer 405 with `Allow: POST`. Before, they reached the web app and
  answered 200 with the page, so an MCP client that opens a GET event stream reconnected in a loop,
  thousands of requests an hour, and used up the free plan's 100,000 daily Worker requests.

### Tax Authority
- Unified file: **Send to the Tax Authority** uploads the INI and BKMVDATA files through the Tax
  Authority's upload API (GetUrlsForUploadingFiles, then a resumable upload of each file).
  **Check status** asks for each file's status: Uploaded, Approved or Rejected. Every send is
  listed on the Unified file page. The Tax Authority requires this API from 1.1.2027.
- Sending has its own Tax Authority sign-in. The unified file services take a token from a separate
  provider (dailytoken) with their own scopes, UniStructFileUploadLinks_scope and FilesStatus_scope,
  as the developer portal lists them. The card shows whether you are signed in for sending and until
  when (the later of the access and renewal token), with a Sign in to send button. The invoice
  sign-in is untouched. The login broker passes `provider=dailytoken` on to the right addresses.
- Production: the sign-in token comes from ita-api, and the upload links from openapi, the only
  address that serves them in production. The status check uses ita-api.
- When the Tax Authority has not asked the business for the file, its answer ("There is no
  requirement for a uniform structure file for this case number") shows in green as Not requested,
  not as an error.
- Sandbox: the Tax Authority's test environment accepts only a small PDF, so the Ledger uploads a
  one-page test PDF in place of each file and marks the row as a test.
- A send without that sign-in stops before it records anything. A sign-in that did not finish says
  so on the card. The card's own errors show in the screen's language.

### Screens
- The Unified file page has three steps: 1. Period, 2. Create the files on your computer, 3. Send to
  the Tax Authority. Steps 2 and 3 show the period they use.
- Dates on screen read day/month/year (04/11/2026), and times use a 24-hour clock in Israel time,
  in both interface languages.
- The top bar stays in view when you scroll on a desktop, as it already did on phones.

### PDFs
- A document's client and filed PDFs are made right after it is issued, in the background. The
  first send attaches that original (מקור) at once, with no wait for the browser. Later sends make a
  new copy (העתק), as before.
- When no PDF is stored, Send makes it then. If that fails, the screen says the PDF could not be
  created and nothing was sent.
- The PDF is made when the page has loaded and its fonts are ready, not after network silence,
  which timed out on Cloudflare's browser.

### Demo
- The demo gate emails a 6-digit code, and the demo opens when the visitor types it in. Fake
  emails no longer get in, and a lead reaches the CRM only after its first entry. A code works for
  10 minutes and 5 tries, and one address gets at most 5 codes an hour. This browser's live
  session still opens straight away. Needs `MAIL_API_KEY` on the demo Worker. Without it the demo
  opens at once, as before.
- The sample set uses its fixed exchange rate for payments too, so building it never waits on the
  Bank of Israel.
- Database: migration 4402 adds the code's answers to `demo_codes`, and `email_verified_at` and
  `entered_at` to `demo_leads`.

### Expenses
- Drive import: a sheet row that matches an expense still waiting for review (for example a receipt
  forwarded to the inbox) fills it with the sheet's values and files it, instead of skipping it as a
  duplicate. A match that is filed but has empty fields gets only those fields. A filed expense with
  full data, and one marked duplicate, not an expense or returned, is still skipped untouched. The
  result line counts these as filled in from the sheet and links each one.
- The Tax Authority sign-in buttons show a spinner while the Tax Authority's page loads, and a
  second click does nothing.
- Phones: a two-finger pinch zooms the content from 100% to 180%. Text wraps to the screen, so
  nothing scrolls sideways. The top bar and the bottom menu keep their size, the browser's own page
  zoom is off, and each phone remembers its level.
- The button you press shows a spinner and a soft pulse while its action runs, for example Send or
  Approve and send. The other buttons stay greyed out as before.
- Document page on a phone: the step number sits in the card title, the cards use the full width,
  and each document line is one compact row, so the Send step is closer to the top.
- Quick (the phone home page) shows the Dashboard's Overdue and open card too, between Issue a
  document and Recent activity. It folds, shows how many items are open, and remembers whether it
  was folded.

### Clients
- A client can have a group, a label for sorting the client list. The Clients page filters by
  group (all, no group, each group with its count) next to Show inactive, and shows the group as a
  badge. Groups change nothing on documents. MCP `list_clients` filters by group and returns it.
- The sidebar's client list has a Group dropdown too. It filters both Active and Not active, and
  the sidebar and the Clients page remember the last group (and Show inactive) per browser.

### Database
- Migration 4300: `clients.group`.
- Migration 4400: `unified_file_transmissions`.
- Migration 4401: `ita_file_tokens`, and `ita_oauth_states.purpose`.

## 1.7.1 (2026-10-21)

### Tax Authority connection
- The token call asks for `invoices_scope`, as SHAAM requires from 01.11.2026 (notice of 21.10.2026).
  Until 31.10.2026 a refresh the ITA refuses with the new scope is tried once more with the old
  `scope`, for a login made under it. From 01.11.2026 only the new scope is sent.
- A refresh that needed the old scope writes `ita.legacy_scope` to the audit log, so the install
  connects to ITA again before 01.11.2026.
- Login broker: asks for `invoices_scope`, passes an install's scope only while the ITA takes it,
  so an install that has not updated keeps working through the broker. The log shows the scope.

### Demo mode
- The sample company has invented bank and card data, so visitors see Dashboard > Financy Dashboard
  and Expenses > Bank activity with every status. The buttons show, read-only, and a note says the
  data is invented. Nothing calls Financy, and the daily sync skips the demo. Sample set version 2.
- A new visit opens on the sample company. The read-only note is shorter and in the visitor's
  language. The reset Worker's cron builds the sample set, never a visitor's request.

## 1.7.0 (2026-10-20)

### API
- A public REST API at `/v1` for Financy, Make, Zapier, n8n and an accountant's software. Each
  call carries an API key and the Business ID. Read keys read the business, clients, documents
  with lines and payments, the client copy PDF, payments, expenses and suppliers. Write keys can
  also create clients and draft documents. Nothing finalizes, sends, credits or deletes.
- Cursor paging, `updatedSince`, 120 requests a minute per key, `Idempotency-Key` on writes, and
  `/v1/openapi.json`. Migration `4100_api_keys.sql`.
- Settings > MCP is now "MCP and API": the MCP section as before, then the API address, the
  Business ID and the keys. A key shows once.
- A Ledger set up by hand adds a Bypass Access application for the path `v1`, see `docs/cloudflare-access.md`.

### Bank and card data (Financy)
- Settings > Expenses > Financy connection: paste the Client ID, Client Secret and User ID from
  Financy > Settings > API. The Ledger tests them and saves them with the secret encrypted. Then
  tick the business accounts. Only those are pulled, 90 days at first. Migrations `4000_financy.sql`
  and `4001_financy_accounts.sql`.
- Sync now, Choose accounts, Replace details, Disconnect and Delete bank data. Unticking an account
  deletes its stored transactions after a confirm.
- The daily cron pulls the last 35 days. Money out is matched to expenses by amount and date,
  deposits get a suggested payment request, and transfers between own accounts are set aside.
- Expenses > Bank activity: Add as expense, Not a business expense, and Record payment on the
  suggested document, filled in for the person to confirm.
- The dashboard shows a Bank card, one line per currency. New report Bank vs books. MCP tools
  `bank_activity` and `bank_balances`.
- Savings, loans and securities are never read. No owner name, national id or full account number is stored.
- Dashboard > Financy Dashboard, a tab built like Financy's own dashboard: liquidity, income,
  expenses and net against last month, cash flow, categories, the accounts, recent transactions with
  their status and actions, and what waits to be matched. The Bank card leaves the main Dashboard.
- Money is not counted twice: a card bill paid from checking and a transfer between your own accounts
  stay out of income, expenses, matching and Bank vs books. "Count this" puts a wrong mark back.
  Migration `4200_bank_flags.sql`.
- Match a bank row to an expense or a document by hand, and Unmatch. MCP `bank_summary`, and
  `bank_activity` returns each row's flow.

### Expenses
- An expense the reader could not read shows "Not read automatically" with the reason and a
  **Read again** button, and a **Not read** badge in the list. Fields already typed stay. The daily
  cron reads such expenses again, up to 10 a business, 4 reads in all, for 30 days, and stops when
  the AI provider is busy. Migration `3900_expense_read.sql`.
- A busy AI provider (429, 5xx) gets a pause of 3 seconds, or its Retry-After up to 8, before the
  one retry. The note then names the provider, for example "Gemini is busy right now (HTTP 503)."
- MCP `list_expenses` returns `readStatus`.

### People
- A business always keeps one active owner. The only owner has no Remove button and a locked
  role. The server answers 409 `last_owner`. Errors show in the row, and the table stays.

### Documents
- A shekel document prints one total column. It printed "סה"כ לתשלום (₪)" twice. The shekel
  column and the two-column totals now show only on a USD, EUR or GBP document.

### Tax Authority connection
- An install that signs in through a login broker now sends every Tax Authority call through
  that broker too: invoice approvals, details and decisions. The broker checks the install on
  each call, so pausing an install there stops it within minutes.
- With a broker set, the install ignores its own relay settings. It needs no relay token.
- Installs with their own ITA API app, with or without their own relay, work as before.

### Login broker (tools/ita-auth)
- New `/ita/*` route forwards an install's Tax Authority calls with the relay's path and header
  rules, through the relay when one is set. It never logs bodies or tokens.
- Optional licence keys: with `LICENCE_URL` and `LICENCE_SECRET` set, an install registers with a
  licence key, and each call checks the licence, cached for 10 minutes. Each check reports the
  install name and its call count since the last check.
- Migration `0002_licences.sql` adds the licence columns. Installs with no licence keep working.
- The admin page shows each install's licence last 4, or "no licence".

### MCP
- Settings > MCP shows the MCP address, makes a new token and shows it once, and turns MCP off.
  A token made there replaces the Worker secret `MCP_TOKEN`. Owner only.

### Expenses
- Forward receipts by email. Each PDF or image attachment becomes an expense waiting for review.
  Only senders on the list count. Settings > Expenses > Email inbox shows the address, the senders,
  the Gmail confirmation code and the setup steps. A Ledger on its own domain takes email through
  Email Routing with no gateway. The gateway is `tools/ledger-inbox`.

### Database
- Migration 3500: `inbox_signatures` and `inbox_events`, for the email inbox.
- Migration 3400: `mcp_tokens`, the token made in Settings > MCP, stored as its SHA-256 only.

## 1.6.0 (2026-10-13)

### Demo mode
- Visitors enter at once. Every visitor reads the same sample businesses, and nothing is copied
  on entry.
- The sample data is read-only for visitors. The server refuses every change to it, and the app
  says "Read-only in the demo" next to the buttons it hides.
- Visitors keep private drafts: documents, clients, contracts and expense uploads. Nobody else
  sees them. They are deleted 30 minutes after the visitor leaves, and every night.
- Issue, Send, Record payment and Sign show previews. A preview PDF carries the number 0000 and a
  watermark. Nothing is numbered, sent or stored as signed.
- The reset Worker runs every 15 minutes. It sweeps ended visits, and at 03:00 Israel time it
  rebuilds the sample set if it changed. One build runs at a time.
- The demo shows its own product name in the sidebar and in the browser tab.
- The demo opens light and in Hebrew. The start page remembers the language picked there.
- The start page now shows on every path, deep links included.
- `/admin` runs on the Worker. `keep_vars` sits at the top level of `wrangler.toml`, so variables
  set in the dashboard survive a deploy.
- Demo visitors see a working Tax Authority connection on the fake.

### Dashboard
- The Tax Authority card reads the real connection state, in English and Hebrew.

### Database
- Migration 2900: demo session tags on the demo tables, the build lock and the sweep log.

## 1.5.0 (2026-10-13)

### Contracts and work orders
- Contracts and work orders with Fill & Sign: versioned templates in English and Hebrew, fields
  filled from the client and the business, a signing link with an email code, and a signed PDF
  with an evidence page and a certifying signature.
- Two neutral starter templates: a Service Agreement with standing terms for the whole
  relationship, and a Work Order for each project. Have a lawyer review them before use.
- A first engagement sends the Service Agreement and the Work Order as one PDF, signed once. The
  work order's terms date fills with the signing date.
- Fields can number themselves from a starting value like `WO-{YYYY}-{NNN}`.
- File a contract signed on paper or elsewhere, with its PDF. It is stored write-once.
- Automatic signing reminders from the 07:00 run, set in Settings > Email > Reminders.
- The new contract screen starts on the Work Order, marks missing fields in red and shows the
  error next to Send. Remind asks how to send. The contract page opens with an overview.
- A pro forma made from a work order names its number in the notes.

### Signing
- The signing page shows the contract as a web page with a Sign button, light, and full width on a
  computer. The PDF has a Sign button in each client signature box until it is signed.
- Signing codes last 15 minutes, a new code waits a minute, earlier codes keep working, and five
  wrong tries lock them.
- Signing dates use the date in Israel.
- Adobe Reader shows the certification as valid and the document as not modified.

### Clients and reminders
- A switch per client for automatic reminders, and a Reminders list on the client page.
- Payment reminders respect the switch and are logged.
- Reminders due on WhatsApp show on the dashboard.
- Default payment methods per client, used first on a new document.
- A Back link on every page below another. The contract Record card folds.

### Demo mode
- `DEMO_MODE=1` turns a Ledger into a public demo: a gate, a private sandbox per visitor, a
  watermark on every PDF, a fake Tax Authority, email previews, daily caps, an admin page and a
  nightly reset Worker. The same rules and locks as a real Ledger. See docs/demo-mode.md.
- Lead capture is optional and posts to a webhook you choose. The consent text is a setting.

## 1.4.0 (2026-10-13)

### Business type
- עוסק פטור, עוסק מורשה or חברה בע"מ, chosen on the first-run setup screen. Settings > Tax shows the
  type, and a פטור business switches to מורשה from there, with the word מורשה typed to confirm.
- The switch is one way. Database triggers refuse any change back to פטור.
- The dashboard follows the type: the ceiling card for פטור, the VAT due card with its period and
  report date for מורשה and companies.

### Several businesses in one Ledger
- One עוסק and any number of companies. Add a business from the top-bar switcher or Settings >
  Businesses. Each business has its own numbering, hash chain, Tax Authority login and exports.
- Brands: the name, tagline and contacts a document prints, per business.
- Roles per business: owner, assistant, accountant.

### Business documents
- Settings > Business documents: upload certificates, read the name and number from them, view,
  download, and share with a link that expires and can be revoked. Reminders before a certificate ends.

### Other
- Expense and invoice reading works with an Anthropic key or a Gemini key (AI_PROVIDER).
- Settings > Updates checks for a new release, and a monthly check posts to Slack (UPDATE_REPO).
- The business form accepts an empty email, and a refused save names the field.
- Every file is written once, so the 7-year bucket lock never blocks the Ledger.
- The ita-auth broker keeps its clients in D1, registers new installs by itself, and has an admin page.

## 1.3.0 (2026-10-08)

### Tax Authority (allocation numbers)
- Login broker. tools/ita-auth is a Worker that keeps one ITA API app's client secret for several
  installs. An install with ITA_BROKER_URL, ITA_BROKER_CLIENT and ITA_BROKER_KEY signs in and
  renews through it, with no client id or secret of its own. Invoice calls still go straight to
  the ITA. Check route probes the broker too. docs/deploy.md, Option 4.
- The production token call goes to ita-api.taxes.gov.il.
- A "?" on Check route and Test renewal explains each one.

### Layout
- One page scroll instead of a scroll box inside the page. A footer on every screen.

## 1.2.0 (2026-10-08)

### Tax Authority (allocation numbers)
- Manual mode. With no ITA API app set up, the Ledger never calls the Tax Authority. An invoice
  that needs an allocation number waits on the ITA screen. Copy details puts the invoice details
  on the clipboard for the ITA web app, and the number is typed back in. A number still missing
  after 24 hours raises one Slack alert. docs/deploy.md, Option 3.
- Queue rows carry the client's VAT number and the total with VAT.

## 1.1.0 (2026-10-07)

### Tax Authority (allocation numbers)
- Sandbox token and API calls moved to `ita-api.taxes.gov.il`, per the SHAAM address notice.
- The login lasts 90 days. No nightly renewal: Slack reminders on days 75, 85 and 89, a banner
  from day 80, and a reconnect on day 90. The access token renews when a call needs it.
- Check route tests the path to the Tax Authority without a login. Test renewal renews on demand.
  Both say which data center the call left from.
- Refused logins and renewals record the Tax Authority's reason and the data center.
- Optional relay with a fixed Israeli address, in `tools/ita-relay`, for when Cloudflare serves
  you from outside Israel. docs/deploy.md, "Reaching the Tax Authority", starts with the
  Cloudflare-only route.

### Documents and money
- A credit invoice's line carries the amount before VAT, so its lines add up to its subtotal. The
  refund keeps the full amount.
- Unified file (מבנה אחיד) passes the Tax Authority checker's structure and totals checks. A demo file with
  the two printouts for software registration: `npm run demo:unified-file`.
- A receipt takes the exchange rate of the document it pays. Imported documents keep the rate
  printed on them. A receipt rate typed by hand overrides both.
- Recurring documents wait on an approvals page, with a Slack notice and payment terms.
- CC and BCC on document emails, a short WhatsApp link with a preview, sortable document tables.
- Create a receipt from the dashboard's Overdue and open card.
- An owner switch turns document issuing off, for anyone who keeps issuing in their current system.

### Interface
- A collapsible Income section in the sidebar that remembers its state. Quick is "פעולות מהירות"
  in Hebrew.
- A phone Quick page with receipt capture, issue buttons and recent activity.

## 1.0.0 (2026-09-29)

The first public release of MTN - Open Ledger IL: invoicing, expenses and books for an Israeli
business, on your own Cloudflare account.

### Documents
- Quotes, payment requests, pro formas (חשבון עסקה), receipts and credit receipts as עוסק פטור.
- Tax invoices, invoice/receipts and credit invoices as עוסק מורשה, with ITA allocation numbers
  (Israel Invoices API v2, sandbox and production, retry queue).
- Legal numbering: one series per type, no gaps, no reuse, final documents never change. A hash
  chain and database triggers enforce both.
- Signed PDFs (PAdES) with your logo and signature, English or bilingual.
- Duplicate any document. Recurring documents, weekly to yearly, held for approval or issued and
  emailed automatically.
- Email and WhatsApp sending with recorded digital-document consent, and payment reminders.

### Money
- Bank of Israel rates, cached daily. A rate carried from a payment request to its receipt.
- Client ledgers where a demand is closed by the receipt that pays it, open items and aging.
- The פטור ceiling meter with alerts and a guided switch to עוסק מורשה.

### Expenses, reports and access
- Expenses by upload or a monthly Google Drive import, read by Claude, reviewed and filed.
- Income, expenses, profit and loss, services, per-client ledgers and a monthly accountant pack.
- An accountant role with per-feature switches, an end date and an access log.
- The unified file (מבנה אחיד), PCN874 (allocation-number column), quarterly backups.
- Import of customers (CSV) and past documents (PDF), with a document type and a service each.

### Running it
- One Cloudflare Worker with D1 and R2, signed in through Cloudflare Access.
- Five cron triggers, within the Workers Free plan limit.
- A phone layout: bigger text and buttons, a bottom tab bar, tables shown as cards.
- A product page in English and Hebrew, published from `/docs` with GitHub Pages.
