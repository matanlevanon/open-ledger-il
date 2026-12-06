---
title: Connect to the Tax Authority for allocation numbers
description: Allocation numbers with the installer or with your own setup: what each path takes, how to connect, and the 90-day reconnect.
updated: 2026-10-17
published: true
nav: Tax Authority
order: 6
---

A tax invoice to an Israeli עוסק מורשה above the threshold needs an allocation number (מספר הקצאה) from the Tax Authority. With a connection, the Ledger asks for the number when you finalize the invoice and prints it on the document.

An עוסק פטור issues no tax invoices, so it needs no connection. Connect later, when you become עוסק מורשה.

## Two ways to connect

| | With the installer | Self setup from the source code |
|---|---|---|
| Tax Authority API app | MTN's approved app. Nothing to apply for | Register in the developer portal, apply for your own app, wait for approval |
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

Applying for your own Tax Authority API app is up to you, and this guide does not cover it. To connect right away, [buy the installer](/en/help/install/) and connect through MTN's approved API.

No app at all? The Ledger also runs in manual mode: each invoice that needs a number waits on the ITA page, you request the number in the Tax Authority web app, and type it back.

## Every 90 days

The Tax Authority login lasts 90 days on both paths. The ITA page shows **Login ends in N days**. With Slack alerts on, the Ledger warns you on days 75, 85 and 89. When it ends, open **ITA** and click **Connect again**. An invoice still waiting for a number shows in the **Allocation queue** on the same page. After you reconnect, click **Retry now**.

## When a number is refused

The ITA page shows the reason. The choices are to cancel the invoice, continue without a number with a notice on the document, or switch to reverse charge with the client's agreement. Ask your accountant which fits.
