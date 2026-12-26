# From עוסק to company

Your business becomes a company (חברה בע"מ). Add the company as a new business, connect it, bring your clients over, and keep the עוסק for its history.

Updated 2026-12-07

A company is a new legal entity, with its own ח.פ., numbering, VAT file and signature. So the Ledger does not turn your עוסק into a company. You add the company as a second business, and the עוסק stays for its history.

Agree the switch date with your accountant first, so the last invoice of the עוסק and the first invoice of the company line up.

## 1. Add the company

**Settings > Businesses > Add business**: the company name, the 9-digit ח.פ. and the address. A Ledger that already has an עוסק adds a company only. The company starts VAT registered.

Switch between the two with the business switcher at the top of the screen.

## 2. Set up the company

In the company, set up what belongs to it:

- **Signature:Settings > Signature**, make a key in the browser, so the company's PDFs sign as the company. See [Digital signature](https://open-ledger.dev/en/help/digital-signature/).
- **Tax Authority:** open **ITA** and connect with the company's own Tax Authority user. See [Tax Authority](https://open-ledger.dev/en/help/tax-authority/).
- **Brand, email and payment methods:** the company's name, logo, sender and bank details.

## 3. Bring your clients over

1. In the עוסק, open **Settings > Businesses > Export** and build `data.json`.
2. Switch to the company, open **Settings > Businesses > Import data from another Ledger** and load `data.json`.

Clients with their contacts, items and payment methods come in as new rows. A client already in the company (same email, company number or VAT number) is skipped, so a second import makes no duplicates.

Documents do not move. Every invoice and receipt belongs to the business that issued it.

## 4. What stays in the עוסק

- Its documents and numbering, for the retention period. Nothing is deleted.
- Unpaid invoices. Collect them there, and issue their receipts from the עוסק.
- Its reports, for the last VAT period and the annual report.

Recurring schedules do not move. Make them again under the company, then stop the ones in the עוסק.

From the switch date, every new document comes from the company. Closing the עוסק file at the Tax Authority and VAT happens outside the Ledger, with your accountant.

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
- [Add or change a key after the install](https://open-ledger.dev/en/help/keys-later/)
- [Updates and backups](https://open-ledger.dev/en/help/updates-backups/)
- [Common problems and how to fix them](https://open-ledger.dev/en/help/troubleshooting/)
- [The Ledger for accounting firms](https://open-ledger.dev/en/help/for-accounting-firms/)
- [Document design](https://open-ledger.dev/en/help/document-design/)
- [Brands as full identities](https://open-ledger.dev/en/help/brands/)
- [Find a setting](https://open-ledger.dev/en/help/settings/)

Source: https://open-ledger.dev/en/help/osek-to-company/
