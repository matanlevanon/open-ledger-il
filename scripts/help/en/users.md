---
title: Give your accountant or assistant access
description: Add an accountant, an assistant or your second email to the Ledger, in the Ledger and in Cloudflare Access, and remove them again.
updated: 2026-12-21
published: true
nav: Accountant and team access
order: 5
---

Each person gets a role per business.

- **Owner:** everything, including Settings, users, numbering and the Tax Authority connection.
- **Assistant:** clients, quotes, payment requests, receipts, sending, expenses and their own [hours](/en/help/time/). No Settings, users or Tax Authority.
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

In the [firm edition](/en/help/for-accounting-firms/), Ledger admins open **Settings > Firm team**. A person added there reaches every client business, present and future, as an assistant or an accountant. An admin owns every business and the Ledger-wide settings. Each person is still one Cloudflare Access seat, so add their email to the Access policy too.

A client owner sees the firm team in **Users** as **Firm team**, with no email, and changes only the access to their own business.

## What each switch covers

The accountant's switches cover every screen, not only the menu:

- **Notes** covers notes on expenses.
- **Income documents** also covers payslips.
- Quotes stay with the owner, whatever the switches.

## Several owners

When businesses in one Ledger have different owners, each owner stays inside their own business. Feature switches and end dates are set per business. Settings that apply to the whole Ledger need the Ledger admin, the first owner of the first business.
