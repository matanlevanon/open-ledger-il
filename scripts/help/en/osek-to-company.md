---
title: From עוסק to company
description: Your business becomes a company (חברה בע"מ). Add the company as a new business, connect it, bring your clients over, and keep the עוסק for its history.
updated: 2026-12-07
published: true
nav: From עוסק to company
order: 19
---

A company is a new legal entity, with its own ח.פ., numbering, VAT file and signature. So the Ledger does not turn your עוסק into a company. You add the company as a second business, and the עוסק stays for its history.

Agree the switch date with your accountant first, so the last invoice of the עוסק and the first invoice of the company line up.

## 1. Add the company

**Settings > Businesses > Add business**: the company name, the 9-digit ח.פ. and the address. A Ledger that already has an עוסק adds a company only. The company starts VAT registered.

Switch between the two with the business switcher at the top of the screen.

## 2. Set up the company

In the company, set up what belongs to it:
- **Signature:** **Settings > Signature**, make a key in the browser, so the company's PDFs sign as the company. See [Digital signature](/en/help/digital-signature/).
- **Tax Authority:** open **ITA** and connect with the company's own Tax Authority user. See [Tax Authority](/en/help/tax-authority/).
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
