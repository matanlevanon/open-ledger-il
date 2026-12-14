# Expense inbox: who really sent the mail (R80)

Before R80 the inbox trusted the envelope sender (`message.from`). Anyone could name the owner's address as the sender and get an expense created, an AI read paid for and data planted. R80 checks the sender's domain against the results Cloudflare adds.

## What Cloudflare Email Routing hands the Worker

Source: Cloudflare docs, Email Workers runtime API, "Authentication results" (read 14 Dec 2026): https://developers.cloudflare.com/email-routing/email-workers/runtime-api/

- **Header:** `Authentication-Results` (RFC 8601).
- **Who adds it:** Cloudflare Email Routing, as the receiving MX. It checks SPF, DKIM and DMARC before it calls the Worker, then prepends the field. The authserv-id is `mx.cloudflare.net`.
- **A pass:** `Authentication-Results: mx.cloudflare.net; dkim=pass header.d=example.com header.s=s1; spf=pass smtp.mailfrom=owner@example.com; dmarc=pass header.from=example.com`
- **A fail:** `Authentication-Results: mx.cloudflare.net; dkim=none; spf=fail smtp.mailfrom=owner@example.com; dmarc=fail header.from=example.com`
- **How to read it:** from the raw message, never `message.headers.get()`. Headers joins repeated fields, so a field the sender wrote could merge in. Only the first field counts, and only with authserv-id `mx.cloudflare.net`. Missing, unparseable or another id means no result.

Both ways in carry it. The gateway (`tools/ledger-inbox`) is itself an Email Worker, and it forwards the raw message as Cloudflare received it. An install on its own domain gets it straight from Email Routing.

The inbox stores no raw mail. It keeps attachments and, for a message with none, the HTML body. So no stored message had headers to read. The format above is from the Cloudflare docs and RFC 8601. To see a real one, open Cloudflare, Email, Email Routing, Activity log, and open one message.

## The rule

`src/modules/expenses/inbox-auth.ts`. The envelope sender's domain passes when one of these holds in Cloudflare's field:

- `dkim=pass` with `header.d` aligned to it
- `spf=pass` for the MAIL FROM (`smtp.mailfrom`) aligned to it. A HELO-only result does not count.
- `dmarc=pass` with `header.from` aligned to it

Aligned: the same domain, or one a subdomain of the other.

A fail or no result: the message is dropped. One inbox event "Sender not verified" is logged. No expense, no AI call, no bounce (a bounce would go to whoever the forger named).

The Gmail forwarding confirmation from `forwarding-noreply@google.com` goes through the same check.

## Order of checks

`processInboundEmail`, before the message is parsed in full:

1. Inbox on.
2. Hourly cap: 30 messages an hour per business (`inbox_arrivals`). Over it: one "capped" event an hour, nothing processed.
3. Private inbox address (own domain only). While set, mail to the plain address is refused with "Unknown address".
4. Sender check above.
5. The allowed senders list, as before.
6. Attachment cap: 10 per message. Over it: one "capped" event an hour, nothing processed.

## Private inbox address

Settings, Expenses tab, Email inbox. "Make a private address" makes `receipts+<16 hex>@<domain>`. "Make a new one" replaces it. "Remove" opens the plain address again. It shows only for an inbox on the Ledger's own domain. A gateway address is random already and has "Make a new address".

On Cloudflare, the plus address reaches the Worker when Email Routing has subaddressing on, or a catch-all rule points to the Worker.

## Retention

`inbox_events` and `inbox_arrivals` keep 90 days. The expenses daily cron prunes them (`pruneInbox`).
