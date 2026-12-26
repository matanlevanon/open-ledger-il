# Connect to the Tax Authority for allocation numbers

Allocation numbers with the installer or with your own setup: what each path takes, how to connect, and the 90-day reconnect.

Updated 2026-10-17

A tax invoice to an Israeli עוסק מורשה above the threshold needs an allocation number (מספר הקצאה) from the Tax Authority. With a connection, the Ledger asks for the number when you finalize the invoice and prints it on the document.

An עוסק פטור issues no tax invoices, so it needs no connection. Connect later, when you become עוסק מורשה.

## Two ways to connect

| | With the installer | Self setup from the source code |
| --- | --- | --- |
| Tax Authority API app | MTN's approved app. Nothing to apply for | Your own app. This guide does not cover it |
| Client id and secret | None. The installer sets the connection | You store them as Worker secrets |
| Calls from Israel | Always, through MTN's Israeli route | The Tax Authority turns away calls from outside Israel. You catch Cloudflare's Tel Aviv data center some of the time, or run your own relay on an Israeli server |
| Setup time | Part of the 3-minute install | Hours, plus the approval wait |
| Cost | Included in the installer price | Free, plus any server you run |

## With the installer

1. In the Ledger, open **ITA** in the sidebar.
2. Click **Connect to ITA**.
3. The Tax Authority's sign-in page opens. Sign in with the business's own Tax Authority user: the user code and the one-time code sent to your phone.
4. Approve the request. The consent screen names MTN's app. You come back to the Ledger, and the page shows **Connected**, with the days left.

## Self setup

Applying for your own Tax Authority API app is up to you, and this guide does not cover it. To connect right away, [buy the installer](https://open-ledger.dev/en/help/install/) and connect through MTN's approved API.

No app at all? The Ledger also runs in manual mode: each invoice that needs a number waits on the ITA page, you request the number in the Tax Authority web app, and type it back.

## Every 90 days

The Tax Authority login lasts 90 days on both paths. The ITA page shows **Login ends in N days**. With Slack alerts on, the Ledger warns you on days 75, 85 and 89. When it ends, open **ITA** and click **Connect again**. An invoice still waiting for a number shows in the **Allocation queue** on the same page. After you reconnect, click **Retry now**.

## When a number is refused

The ITA page shows the reason. The choices are to cancel the invoice, continue without a number with a notice on the document, or switch to reverse charge with the client's agreement. Ask your accountant which fits.

Still stuck? [Write to us from the pricing page.](https://open-ledger.dev/en/pricing/#setup)

## More help

- [Before you install: what you need](https://open-ledger.dev/en/help/before-you-start/)
- [Install Open Ledger IL step by step](https://open-ledger.dev/en/help/install/)
- [Create the Cloudflare API token](https://open-ledger.dev/en/help/cloudflare-token/)
- [First sign-in and setup](https://open-ledger.dev/en/help/first-sign-in/)
- [Give your accountant or assistant access](https://open-ledger.dev/en/help/users/)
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

Source: https://open-ledger.dev/en/help/tax-authority/
