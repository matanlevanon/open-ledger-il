# Get your expenses into the Ledger

Forward receipts by email, upload them, or import a month from Google Drive. Each one is read by AI and waits for your check.

Updated 2026-12-21

## Forward receipts by email

The easiest way for receipts that reach your inbox. Your Ledger has a private address. Everything forwarded there becomes an expense, read by AI and waiting for your check.

### Find your address

Open **Settings > Expenses > Email inbox**. The address looks like `expenses+r7k2m9x4qp@open-ledger.dev`. Click **Copy**. The installer sets it up. If the page says the inbox is not set up, run the installer again.

### Set it up in Gmail, once

1. In Gmail, click the gear, then **See all settings**, then the tab **Forwarding and POP/IMAP**.
2. Click **Add a forwarding address**, paste the address and confirm.
3. Gmail sends a confirmation email to that address, with a code or a link. It shows up in the Ledger under **Email inbox**. Type the code in Gmail and click **Verify**, or click **Open the confirmation link**.
4. Leave **Disable forwarding** selected. You forward only receipts, not all your mail.
5. In the Gmail search box, paste the search from the Ledger page, for example `has:attachment (invoice OR receipt)`. The search on the Ledger page also holds the Hebrew words for invoice and receipt. Add your suppliers if you like: `from:(billing@supplier.com)`.
6. Click the search options icon, then **Create filter**. Tick **Forward it to**, pick the address, and click **Create filter**.

From now on, every matching email goes to the Ledger by itself. To send one by hand, forward it to the same address.

### Outlook

**Settings > Mail > Rules > Add new rule.** Condition: **Has attachment**, and words in the subject such as invoice or receipt. Action: **Forward to** the address.

### What happens to each email

- Each PDF, JPG, PNG, WebP or HEIC attachment becomes one expense. Small logo images are skipped.
- An email with no attachment becomes one expense from its text, marked "From email text, check the amount".
- The same file twice is one expense.
- Only email forwarded from your own addresses counts. The list is under **Allowed senders**, and starts with the owner and assistant emails. Anything else is ignored and listed under **Last received**.
- The address passes through MTN's email gateway, which stores nothing.
- Each forwarded file is read with your Gemini or Anthropic key. When a read fails, the expense still arrives, with the reason in its note: "Not read automatically: ...". Fill in the details by hand.

### Your own domain instead

With your own domain on Cloudflare, an address on it goes straight to your Ledger, with no gateway in between.

1. In the Cloudflare dashboard, left menu: **Compute > Email Service > Email Routing**. If your domain is not in the list, click **Onboard Domain**, pick it, and let Cloudflare add its DNS records.
2. Click the domain, open the **Routing rules** tab and click **Create routing rule**. Custom address, for example `receipts`. Action: **Send to a Worker**. Destination: your Ledger's Worker, `mtn-open-ledger`. Save.
3. Use that address in Gmail as above. The Gmail confirmation shows up under **Email inbox** the same way.

Settings shows no address for this route, since you picked it. The allowed senders and **Last received** work the same.

### A new address

If the address leaks or gets spam, click **Make a new address**. The old one stops at once. Update the Gmail filter with the new one.

### Who may send

The inbox takes an email only when Cloudflare confirms who sent it, and only from your allowed senders. Mail that fails the check shows **Sender not verified** under **Last received**. The inbox reads at most 30 emails an hour.

## Upload

The quickest way.

1. Open **Expenses** and click **Upload expense**.
2. Pick the file: PDF, JPG or PNG. On a phone, take a photo of the paper receipt.
3. With a Gemini or Anthropic key set, the Ledger reads the supplier, date, amounts and VAT, and fills them in. Check them and save.
4. Without a key, type the details yourself.

To add a reading key after the install, see [Add or change a key](https://open-ledger.dev/en/help/keys-later/).

## An expense without a file

For an expense with no file yet, like rent paid by check:

1. In **Expenses**, click **New expense**.
2. Fill in the supplier, the amount, the date and the category. Add a **Check number** if you like.
3. For rent, tick **Repeats monthly** and set the **Deposit day of the month**. One entry makes a month for each check, each with its own check number and deposit date.
4. Attach the file later from the expense. In a series, one file can serve every month, for example the rent contract.

To remove a series, open one of its months and click **Delete the series**. Months you changed on their own and filed months stay.

## A month from Google Drive

For receipts you keep in Google Drive. The Ledger reads them, it never writes to Drive.

### How the folder looks

One main folder for expenses. Inside it, one folder per month named `YYYY-MM`, with that month's receipts as PDF or image files.

For example:

- `Expenses`, the main folder
- `Expenses/2026-09`, with `hosting-invoice.pdf` and `software-receipt.png`
- `Expenses/2026-10`, with October's receipts

Files that sit directly in the main folder are not read. Subfolders inside a month folder are not read either.

### Connect it, once

1. Create a Google service account and its JSON key, and turn on the Drive and Sheets APIs. The steps are in the [Drive setup guide](https://github.com/matanlevanon/open-ledger-il/blob/main/docs/drive-expenses-setup.md) on GitHub.
2. Give the Ledger the key as the secret `GOOGLE_SERVICE_ACCOUNT_JSON`, see [Add or change a key](https://open-ledger.dev/en/help/keys-later/).
3. In Drive, share the main folder with the service account's address, the `client_email` in the key, as **Viewer**. The month folders inherit the share.
4. In **Settings > Expenses**, paste the folder id, the part of the folder's address after `/folders/`, and click **Save folder**.
5. The Ledger checks the folder right after saving. Click **Check folder** any time to run it again. It shows the folder's name and the month folders it found, or the one thing to fix: no key, a key that does not work, or a folder Google does not find because it is not shared with the service account.

### Or: a folder shared by link, with an API key

Shorter, with no service account. The catch: anyone who gets the folder's link reads every receipt in it, with names, addresses and amounts.

1. In console.cloud.google.com, pick or create a project. Open **APIs & Services > Library** and turn on **Google Drive API**, and **Google Sheets API** if you keep an index sheet.
2. **APIs & Services > Credentials > Create credentials > API key.** Under **API restrictions**, allow only those two APIs.
3. In Drive, open the main folder's **Share** dialog. Under **General access**, pick **Anyone with the link**, as **Viewer**.
4. Give the Ledger the key as the secret `GOOGLE_API_KEY`, see [Add or change a key](https://open-ledger.dev/en/help/keys-later/).
5. Save the folder id in **Settings > Expenses**. **Check folder** confirms it reads the folder by link.

When both keys are set, the service account is used. The quarterly backup copy to Drive writes files, so it needs the service account.

### Import

In **Expenses**, pick the month and click **Import month**. Each file is read with AI and waits for your check. Running it twice adds nothing twice. To import every morning, turn on **Daily sync** in **Settings > Expenses**.

### An index sheet, if you keep one

Optional. Some people keep a monthly spreadsheet of their expenses. When the month has one, the Ledger takes the rows from it instead of reading each file with AI.

- One Google Sheet per month, in the main folder, titled `Expense index YYYY-MM`, for example `Expense index 2026-10`. Change the title pattern in **Settings > Expenses**.
- **Download a sample sheet** in **Settings > Expenses** gives a CSV with every column and three sample rows. Open it in Google Sheets and choose **File > Save as Google Sheets**.
- The first row with a **Status** cell is the header row. Headers in English or Hebrew both work.

| Column | Required | What goes in it |
| --- | --- | --- |
| Status | Yes | Expense to import the row. Not an expense, Personal document, Not obtained, Rejected not business or Rejected income to skip it. |
| Date | Yes | `2026-10-02` or `2/10/2026` |
| Supplier | Yes | The supplier's name |
| Total | Yes | Total including VAT, for example `118.00` |
| Currency | Yes | ILS, USD, EUR or GBP |
| VAT | No | The VAT part of the total |
| Supplier tax ID, Document type, Document number | No | As printed on the document |
| Category, Fixed, Notes | No | Your own labels. Fixed is Fixed or Not fixed. |
| File link | No | The Drive link to the receipt. The Ledger attaches that file to the expense. |

Rows with any other status, such as a totals row, are ignored.

## Not read automatically

Sometimes the AI reader can't read a file, most often because the AI provider is busy for a few minutes. The expense is saved anyway, with a **Not read** badge in the list and the reason on the expense.

- Open the expense and click **Read again**. Fields you already typed stay as they are.
- Or leave it. Every night the Ledger tries again, up to 4 reads in all, for 30 days.
- Or type the fields yourself. The file stays attached.

## Bank and card transactions

The Ledger collects receipts and invoices. With [Financy](https://financy.open-finance.ai/?ref=fin_01m5atfp5ctrp1b10fyq1pk71d) it also reads your bank and credit card transactions, read only, so it can find card charges with no receipt and deposits with no receipt.

### What you need

- A Financy plan with API access: Starter or higher. The free plan has no API.
- Your bank and card companies connected inside Financy. Financy adds them, the Ledger can't.

### Connect, once

1. In Financy: **Settings > API**. Copy the **Client ID**, **Client Secret** and **User ID**.
2. In the Ledger: **Settings > Expenses > Financy connection**. Paste the three values and click **Connect**. The Ledger tests them before it saves anything.
3. Tick the accounts and cards the business uses. Financy holds personal and business accounts together, and the Ledger reads only the ones you tick. Savings, loans and investments are never read.

### What you get

- **Dashboard > Financy Dashboard:** a tab built like Financy's own dashboard. See below.
- **Expenses > Bank activity:** each charge matched to an expense where one exists. An unmatched charge gets **Add as expense** (it waits for its receipt) or **Not a business expense**. A deposit that matches an open payment request gets **Record payment**, filled in for you to confirm.
- **Reports > Bank vs books:** money in and out from the bank next to what the Ledger recorded, with the gaps.
- **Claude:** the MCP tools `bank_activity`, `bank_balances` and `bank_summary`.

Every night the Ledger pulls the last 35 days. **Sync now** pulls on demand.

### The Financy Dashboard tab

Open **Dashboard** and click **Financy Dashboard**. It shows only the accounts you picked.

- **The top strip:** liquidity (cash in checking minus the current card charges, loans not counted), then income, expenses and net this month, each against last month.
- **Not counted:** a card bill paid from checking is the same money as the card charges, and a transfer between your own accounts is no money at all. Moving money into a deposit, securities or another currency, and back, is a transfer too. The Ledger leaves these out of income and expenses and shows their sum under the strip. Tick **Count money moving between accounts** to count the transfers as well. Card bills are never counted.
- **Cash flow:** income and expenses for 3 or 6 months, with the numbers under the chart.
- **By category:** where the money went, or came from, by Financy's categories.
- **Accounts:** each checking account and card, with **Original** or **₪** for the balances. Click one to see only its transactions, and click it again to see all. Hover to read the full name. Sort the cards by **Provider** or **Amount**.
- **Recent transactions:** each row has a status: Matched, To match, Suggested, Not business or Not counted. The buttons above the list show **Bank accounts** or **Credit cards** only.

A row marked Not counted by mistake: click **Count this**. It counts from then on, also after the next sync.

A charge the Ledger did not match: click **Match to expense** and pick the expense. A deposit: **Match to document** opens Record payment filled in, and you confirm there. **Unmatch** undoes a match.

### What the Ledger stores, and what it doesn't

It keeps the picked accounts' balances and transactions: date, amount, currency, description, merchant and Financy's category. It never stores your ID number, the account owner's name or a full account number. The Client Secret is encrypted and shows only its last 4 characters.

**Choose accounts** changes the picks. Each ticked account has a **Nickname** field: the nickname shows instead of the bank's name, next to the last 4 digits. Leave it empty to show the bank's name. Unticking an account deletes its stored transactions. **Disconnect** stops the sync. **Delete bank data** removes everything pulled.

The Financy link is a partner link. If you join a paid plan, the Ledger's developer earns a commission.

### Search and card charges

**Bank activity** has a search box. Type a business or a description. A card charge shows once: the pending line and the posted line of the same charge become one line, and its match or expense stays.

## Wise Business

A business paid from abroad often holds a Wise Business account. The Ledger reads its balances and transactions, read only, and Wise tells the Ledger the moment money arrives. A deposit that matches an open payment request gets **Record payment**, filled in for you to confirm. The Ledger never moves money: it has no call that sends, converts or withdraws.

### Connect, once

1. In Wise, with the business account selected: **Settings > Integrations and tools > API tokens > Add new token**. Read only is enough. Copy the token.
2. In the Ledger: **Settings > Expenses > Wise connection**. Paste the token and click **Connect**. The Ledger tests it before it saves anything, and reads only the Wise Business profile, never a personal one.
3. The first sync pulls 90 days. After that the Ledger syncs once a day, and at once when Wise reports money in.

### The webhook

The webhook is how Wise reports money in. The Ledger tries to create it in Wise for you. The panel then shows **Webhook: On**.

If Wise does not allow that for your token, the panel shows the address and you add it by hand: in Wise, **Settings > Integrations and tools > Webhooks > Create a new webhook**, pick the balance events (deposits or updates) and paste the address. Wise sends a test event, and the panel shows **Last event** with the time.

Without the webhook everything still works. Money in then shows after the daily sync, or when you click **Sync now**.

The address sits under `/v1`, which Cloudflare Access already lets through, so nothing changes in Cloudflare. Every event carries Wise's signature, and the Ledger drops any call without it.

### What you get

- Each Wise balance (USD, EUR and the rest) shows as an account in **Expenses > Bank activity** and in the bank dashboard tab, next to the accounts from Financy.
- Money in shows the payer and the reference. A wire that arrives net of a bank fee still matches the payment request for the full amount.
- A conversion between two of your own balances is marked **Not counted**, so it is never income or an expense.
- Card and transfer charges match your expenses the same way bank charges do.

### Good to know

- Statements by API token work for Wise accounts based in the US, Canada, Australia, New Zealand, Singapore and Malaysia. For an account based elsewhere, Wise refuses the statement and the panel says so.
- The token is stored encrypted and never shown again. The panel shows its last 4 characters. **Replace the token** swaps it and keeps the webhook address. **Disconnect** forgets the token and removes a webhook the Ledger made. Transactions already pulled stay.
- To offer Wise as a way to pay, add its account details in **Settings > Payment methods** as a bank transfer, and tick it on the documents of clients who pay that way.

Still stuck? [Write to us from the pricing page.](https://open-ledger.dev/en/pricing/#setup)

## More help

- [Before you install: what you need](https://open-ledger.dev/en/help/before-you-start/)
- [Install Open Ledger IL step by step](https://open-ledger.dev/en/help/install/)
- [Create the Cloudflare API token](https://open-ledger.dev/en/help/cloudflare-token/)
- [First sign-in and setup](https://open-ledger.dev/en/help/first-sign-in/)
- [Give your accountant or assistant access](https://open-ledger.dev/en/help/users/)
- [Connect to the Tax Authority for allocation numbers](https://open-ledger.dev/en/help/tax-authority/)
- [From quote to receipt: your first documents](https://open-ledger.dev/en/help/first-invoice/)
- [Digital signatures: what the Tax Authority requires and how the Ledger meets each rule](https://open-ledger.dev/en/help/digital-signature/)
- [Track hours and bill them](https://open-ledger.dev/en/help/time/)
- [Take payments with Grow, Cardcom or another provider](https://open-ledger.dev/en/help/payment-providers/)
- [Reports](https://open-ledger.dev/en/help/reports/)
- [Salary slips](https://open-ledger.dev/en/help/salary-slips/)
- [What counts for tax](https://open-ledger.dev/en/help/what-counts-for-tax/)
- [Send documents by email, and keep them out of spam](https://open-ledger.dev/en/help/email/)
- [Connect Claude or another AI app (MCP)](https://open-ledger.dev/en/help/connect-claude/)
- [API for other apps](https://open-ledger.dev/en/help/api/)
- [Add or change a key after the install](https://open-ledger.dev/en/help/keys-later/)
- [Updates and backups](https://open-ledger.dev/en/help/updates-backups/)
- [Common problems and how to fix them](https://open-ledger.dev/en/help/troubleshooting/)
- [The Ledger for accounting firms](https://open-ledger.dev/en/help/for-accounting-firms/)
- [Document design](https://open-ledger.dev/en/help/document-design/)
- [Brands as full identities](https://open-ledger.dev/en/help/brands/)
- [From עוסק to company](https://open-ledger.dev/en/help/osek-to-company/)
- [Find a setting](https://open-ledger.dev/en/help/settings/)

Source: https://open-ledger.dev/en/help/expenses/
