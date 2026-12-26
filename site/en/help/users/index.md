# Give your accountant or assistant access

Add an accountant, an assistant or your second email to the Ledger, in the Ledger and in Cloudflare Access, and remove them again.

Updated 2026-12-21

Each person gets a role per business.

- **Owner:** everything, including Settings, users, numbering and the Tax Authority connection.
- **Assistant:** clients, quotes, payment requests, receipts, sending, expenses and their own [hours](https://open-ledger.dev/en/help/time/). No Settings, users or Tax Authority.
- **Accountant:** reads what you allow, until an end date. Every request is logged. An accountant never issues or cancels a document.

## Add a person

Two places, both needed.

### 1. In the Ledger

1. Pick the business in the switcher at the top.
2. In the sidebar, open **Accountant > Users**.
3. Click **Invite someone**.
4. Type the email and pick the role. An accountant also needs an end date and the feature switches: income documents, expenses, reports, the monthly pack, the unified file.
5. Click **Send invite**.

For your own second email, pick **Owner**.

### 2. In Cloudflare Access

Emails you listed in the installer are there already. For anyone new:

1. Sign in at dash.cloudflare.com. In the left menu, under **Protect & connect**, open **Zero Trust**.
2. Go to **Access controls > Applications** and find **MTN Open Ledger** in the list.
3. In its row, click the policy name in the **Policies** column. The policy opens for editing.
4. Under **Include > Emails**, add the email.
5. Click **Save policy**.

Until step 5, Cloudflare stops the person at its own sign-in page.

## Remove a person

A business always keeps one owner. The only owner has no Remove button and its role is locked. Add another owner first.

1. In the Ledger: **Accountant > Users**, click **Revoke** on the row.
2. In Cloudflare Access: open the same policy, remove the email from **Include > Emails** and click **Save policy**.

## Accounting firms: the firm team

In the [firm edition](https://open-ledger.dev/en/help/for-accounting-firms/), Ledger admins open **Settings > Firm team**. A person added there reaches every client business, present and future, as an assistant or an accountant. An admin owns every business and the Ledger-wide settings. Each person is still one Cloudflare Access seat, so add their email to the Access policy too.

A client owner sees the firm team in **Users** as **Firm team**, with no email, and changes only the access to their own business.

## What each switch covers

The accountant's switches cover every screen, not only the menu:

- **Notes** covers notes on expenses.
- **Income documents** also covers payslips.
- Quotes stay with the owner, whatever the switches.

## Several owners

When businesses in one Ledger have different owners, each owner stays inside their own business. Feature switches and end dates are set per business. Settings that apply to the whole Ledger need the Ledger admin, the first owner of the first business.

Still stuck? [Write to us from the pricing page.](https://open-ledger.dev/en/pricing/#setup)

## More help

- [Before you install: what you need](https://open-ledger.dev/en/help/before-you-start/)
- [Install Open Ledger IL step by step](https://open-ledger.dev/en/help/install/)
- [Create the Cloudflare API token](https://open-ledger.dev/en/help/cloudflare-token/)
- [First sign-in and setup](https://open-ledger.dev/en/help/first-sign-in/)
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

Source: https://open-ledger.dev/en/help/users/
