# Add or change a key after the install

Add the Gemini, Anthropic, Resend, Slack or Google Drive key to your Ledger in the Cloudflare dashboard, without running the installer again.

Updated 2026-10-17

The Ledger reads its keys from its Worker in Cloudflare. A Worker is the program that runs the Ledger. You add or change a key there.

## Where

1. Sign in at dash.cloudflare.com.
2. In the left menu, under **Build**, open **Compute > Workers & Pages** and click **mtn-open-ledger**.
3. Open the **Settings** tab. The first section is **Runtime variables and secrets**.
4. Click **Add variable**. Type the name under **Key** and paste the value under **Value**. For a key, tick **Secret**. For a plain setting, leave it clear.
5. Click **Add variable and deploy**. The Ledger uses the new value within a minute.

To change a value that is already there, click the pencil on its row, paste the new value and deploy.

Cloudflare then shows a banner: "Update your Wrangler configuration with these changes to keep deployments in sync." It is meant for people who deploy from source code. Close it with the X. The installer keeps your values when you update.

Names are exact, in capital letters.

## Which names

- **Receipt reading with Gemini:** Secret `GEMINI_API_KEY` with the key, and the plain variable `AI_PROVIDER` with the value `gemini`.
- **Receipt reading with Anthropic:** Secret `ANTHROPIC_API_KEY` with the key, and the plain variable `AI_PROVIDER` with the value `anthropic`. If the note on an expense says the key is not tied to a workspace, add the plain variable `ANTHROPIC_WORKSPACE_ID` with the workspace id (`wrkspc_...`) from console.anthropic.com.
- **A different reading model:** the plain variable `GEMINI_MODEL` or `ANTHROPIC_MODEL` with the model name. Use it when reading is slow or a model is retired.
- **Email sending:** Secret `MAIL_API_KEY` with the Resend key, and the plain variable `MAIL_FROM` with the sender, for example `Acme Ltd <billing@acme.co.il>`.
- **Slack alerts:** Secret `SLACK_WEBHOOK_URL`.
- **Google Drive expenses:** Secret `GOOGLE_SERVICE_ACCOUNT_JSON` with the whole content of the JSON key file, from the first `{` to the last `}`. For a folder shared by link, the secret `GOOGLE_API_KEY` with a Google API key instead.
- **MCP token:** Secret `MCP_TOKEN`, see [Connect Claude](https://open-ledger.dev/en/help/connect-claude/).

## Rules

- Never paste a key in an email, a chat or a document. Paste it only into Cloudflare or the installer.
- If a key leaks, make a new one at the provider, delete the old one there, and replace it here.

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
- [Get your expenses into the Ledger](https://open-ledger.dev/en/help/expenses/)
- [Reports](https://open-ledger.dev/en/help/reports/)
- [Salary slips](https://open-ledger.dev/en/help/salary-slips/)
- [What counts for tax](https://open-ledger.dev/en/help/what-counts-for-tax/)
- [Send documents by email, and keep them out of spam](https://open-ledger.dev/en/help/email/)
- [Connect Claude or another AI app (MCP)](https://open-ledger.dev/en/help/connect-claude/)
- [API for other apps](https://open-ledger.dev/en/help/api/)
- [Updates and backups](https://open-ledger.dev/en/help/updates-backups/)
- [Common problems and how to fix them](https://open-ledger.dev/en/help/troubleshooting/)
- [The Ledger for accounting firms](https://open-ledger.dev/en/help/for-accounting-firms/)
- [Document design](https://open-ledger.dev/en/help/document-design/)
- [Brands as full identities](https://open-ledger.dev/en/help/brands/)
- [From עוסק to company](https://open-ledger.dev/en/help/osek-to-company/)
- [Find a setting](https://open-ledger.dev/en/help/settings/)

Source: https://open-ledger.dev/en/help/keys-later/
