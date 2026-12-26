# Install Open Ledger IL step by step

Every screen of the Windows installer, from the licence key to the Ledger's address, with what to fill in and what to skip.

Updated 2026-11-12

## The installer comes with your purchase

Buy the connected installer for ₪99, a launch price (regular ₪199). The licence key and the download link reach your email within a minute.

- No Tax Authority API app to apply for. You connect through MTN's approved app.
- No Israeli server or relay to run. Every Tax Authority call leaves from an Israeli address, so it never gets the 403 a Worker abroad gets.
- No command line. A wizard creates the database, the files, the sign-in and the address in your Cloudflare account, in about 3 minutes.
- Run it again later to update, and your data stays.

[Buy the installer](https://get.open-ledger.dev/buy)[Or set it up yourself, free](https://github.com/matanlevanon/open-ledger-il/blob/main/docs/deploy.md)

The installer is the paid, connected way to install Open Ledger IL. You buy it once on the shop, and the purchase email brings the licence key and the download link. Read [Before you install](https://open-ledger.dev/en/help/before-you-start/) first.

## What the installer saves you

Setting up from the source code is free, and the [setup guide](https://github.com/matanlevanon/open-ledger-il/blob/main/docs/deploy.md) covers it. The installer skips the hard parts:

- **No Tax Authority API app.** The installer connects you through MTN's approved app. You sign in with your own Tax Authority user and that is all.
- **No Israeli server.** The Tax Authority turns away calls from outside Israel, and Cloudflare often serves a Worker from Frankfurt. On your own, you run a relay on a server with an Israeli address. With the installer, every call goes out through MTN's Israeli route.
- **No command line.** No Node.js, no wrangler, no database ids, no secrets to type. The wizard creates everything in your Cloudflare account in about 3 minutes.
- **Updates in one step.** Run the same installer again. It downloads the latest Ledger, and your data stays.

## 1. Download and open the installer

1. Click the download link in the purchase email. The file is `MTN-Open-Ledger-Setup.exe`, about 100 MB. Keep it. It downloads the latest Ledger while it runs, so the same file installs now and updates later.
2. The link works for 72 hours and 5 downloads. If it no longer works, open it anyway and click **Email me a fresh link**.
3. Double-click the file. Windows shows **Windows protected your PC**. Click **More info**, then **Run anyway**. The file is not signed with a paid certificate yet, so Windows warns about every new copy.
4. The installer opens in your browser. Keep that browser tab and the small black window open until the end. Closing either one stops the install.

## 2. Licence key

Paste the licence key and the business tax number. The key works for this number only.

Click **Next**. The installer downloads the latest Ledger with your key and checks that it comes from MTN, unchanged. It shows the version when it is done, for example **Ledger 1.6.0 downloaded and checked.** If the download server does not answer and this computer ran the installer before, it offers **Use the saved Ledger** with its version and date.

## 3. Cloudflare account

The Ledger runs in your own Cloudflare account. The installer shows three steps, in order.

1. **No Cloudflare account yet?** Sign up at dash.cloudflare.com/sign-up with the business email and verify the email. Skip any offer to add a website.
2. **Turn on Zero Trust and R2.** Click **Show me how** on that step. Both are free, and both ask for a card. Nothing is charged. Do not create a bucket, the installer does that. Tick **I did it**.
3. **Create the API token.** Follow [Create the Cloudflare API token](https://open-ledger.dev/en/help/cloudflare-token/). This is the step where most people get stuck. Tick **I did it**.
4. Paste the token and click **Check token**. Pick the account.
5. Optional, on Windows: tick **Remember the token on this computer**. The next update fills it in. The token is stored encrypted for your Windows user, so anyone signed in as you on this PC could use it. Leave the box empty to paste the token each time.

### Zero Trust and R2, step by step

The clicks for step 2, in the Cloudflare dashboard:

1. In the left menu, scroll down to **Protect & connect** and click **Zero Trust**. Cloudflare titles these pages **Cloudflare One**. The menu still says Zero Trust.
2. A new account opens the setup screen first and asks for a team name. Use English letters, digits or hyphens, for example the business name. It becomes the sign-in address, `team-name.cloudflareaccess.com`. If the name is taken, add a digit.
3. Pick the **Zero Trust Free** plan, $0 a month for up to 50 users, and add the card.
4. Skip the **Get started** and **Discover** guides on the Overview page. The installer sets up the sign-in itself.
5. Check: **Zero Trust > Overview** shows a **Team domain** ending in `.cloudflareaccess.com` under **Account details**, on the right. The same name is under **Zero Trust > Settings > Team domain**.
6. R2: in the left menu, **Storage & databases > R2 Object Storage**. Click **Purchase R2 Plan** and confirm the free tier. R2 is on when the page shows the bucket list, even an empty one.

## 4. Domain or workers.dev

After the token check, the installer asks for the Ledger's web address.

- **With a domain in Cloudflare:** type an address on it, for example `ledger.acme.co.il`. The installer creates it.
- **Without a domain:** tick **Use the free Cloudflare address instead of a domain** and choose a workers.dev name, for example the business name in English. Clients see this address in the links you send. Moving to your own domain later changes the address.

When the account already runs your Ledger, the address is filled in and locked, with the note "This account already runs your Ledger".

## 5. The business

1. Fill in the business name, the owner email and the business type: עוסק פטור, עוסק מורשה or חברה בע"מ. The Ledger asks once more on its first screen, so a mistake here is easy to fix.
2. Under **More people who may sign in**, add your accountant or a second email of your own, one per line. You also add people later, see [Give your accountant access](https://open-ledger.dev/en/help/users/).

On an update, the installer reads these details from your Ledger and shows them as a summary. Click **Edit details** to change one. The business type is locked: change it in the Ledger, under **Settings > Tax**.

## 6. Tax Authority

Pick how the Ledger gets allocation numbers for tax invoices. The connected edition fills this in for you: the Ledger connects through MTN, with nothing to type. After the install you sign in once with your Tax Authority user, see [Connect to the Tax Authority](https://open-ledger.dev/en/help/tax-authority/).

## 7. Extras

All optional. Each **?** button explains where to get the key.

- **Expense reading:** pick Gemini or Anthropic and paste the key. A Gemini key from aistudio.google.com starts with `AQ.`, older ones with `AIza`.
- **Email sending:** the Resend API key and the sender, written as `Business Name <billing@your-domain.co.il>`. See [Send documents by email](https://open-ledger.dev/en/help/email/).
- **Slack alerts:** the webhook address.
- **Accounting firm: manage many client businesses:** tick it to run your clients' books in one Ledger. The **?** names its two costs: Cloudflare Workers Paid, and Access seats above 50 users. See [For accounting firms](https://open-ledger.dev/en/help/for-accounting-firms/). An update keeps the edition the Ledger runs and shows it.

Skip anything you do not have. You add it later, see [Add or change a key after the install](https://open-ledger.dev/en/help/keys-later/). On an update, keys already set say **Already set. Leave empty to keep it.**

## 8. Install and finish

1. Check the summary and click **Install**. It shows the Ledger version. On an update the button reads **Update**, and the summary shows the move, for example **Updates your Ledger from 1.5.0 to 1.6.0**. It takes about 3 minutes.
2. The last screen shows the Ledger's address and an **MCP token**. Copy the token now, or click one of the download buttons. See [Connect Claude](https://open-ledger.dev/en/help/connect-claude/). Lost it later? **Settings > MCP** in the Ledger makes a new one.
3. It also shows your **email inbox** address, for forwarding receipts. See [Get your expenses into the Ledger](https://open-ledger.dev/en/help/expenses/).
4. The installer leaves a summary file on the Desktop, without secrets.
5. If you did not tick **Remember the token on this computer**, delete the Cloudflare API token: dash.cloudflare.com/profile/api-tokens, the three dots next to the token, **Delete**. The Ledger does not need it. If you ticked it, keep the token for the next update.

## Update later

Run the same installer again on the same Cloudflare account. It downloads the latest Ledger, finds your Ledger, fills in the address and the business details, keeps your data and keys, and the last button reads **Update**. On the same computer it also remembers your answers from the last run. See [Updates and backups](https://open-ledger.dev/en/help/updates-backups/).

## Next

[First sign-in and setup](https://open-ledger.dev/en/help/first-sign-in/).

Still stuck? [Write to us from the pricing page.](https://open-ledger.dev/en/pricing/#setup)

## More help

- [Before you install: what you need](https://open-ledger.dev/en/help/before-you-start/)
- [Create the Cloudflare API token](https://open-ledger.dev/en/help/cloudflare-token/)
- [First sign-in and setup](https://open-ledger.dev/en/help/first-sign-in/)
- [Give your accountant or assistant access](https://open-ledger.dev/en/help/users/)
- [Connect to the Tax Authority for allocation numbers](https://open-ledger.dev/en/help/tax-authority/)
- [From quote to receipt: your first documents](https://open-ledger.dev/en/help/first-invoice/)
- [Digital signatures: what the Tax Authority requires and how the Ledger meets each rule](https://open-ledger.dev/en/help/digital-signature/)
- [Track hours and bill them](https://open-ledger.dev/en/help/time/)
- [Take payments with Grow, Cardcom or another provider](https://open-ledger.dev/en/help/payment-providers/)
- [Get your expenses into the Ledger](https://open-ledger.dev/en/help/expenses/)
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

Source: https://open-ledger.dev/en/help/install/
