---
title: Brands on contracts, work orders and clients
description: Print a contract or work order under one of your brands, give each client a home brand, keep services per brand, and split the client list by brand.
updated: 2026-12-07
published: true
nav: Brands
order: 18
---

A brand is the name, tagline and contact details a document prints. You add brands in **Settings > Brands**. The tax ID and the legal name always come from the business.

With one brand, nothing on this page shows up. The brand controls appear once a second brand is turned on.

## Contracts and work orders

A contract or work order prints under one brand. The brand sets:

- the business name, logo and contact details on the page and in the PDF
- the sender name on the email that sends it
- the signing page your client sees, and the signed PDF
- the business fields in the template and in the Standard Terms
- the brand of the pro forma you create from a signed contract

To set the brand of a template, open **Settings > Contract templates**, edit the template and pick **Brand for its contracts**. Changing the brand does not make a new template version.

A new contract takes its brand in this order:

1. The template's brand, if the template has one.
2. Otherwise the client's home brand.
3. Otherwise the default brand.

You can change the brand on the contract while it is a draft. Once you send it, the brand is fixed. A brand that is turned off cannot be picked. If a template or client points to a brand that is turned off, the contract uses the default brand.

## Clients by brand

Each client has a home brand. Set it on the client form under **Home brand**. New documents, contracts and work orders for the client start with it. You can still change the brand on a draft.

When you update, the Ledger gives each client the brand most of its documents and contracts use. A tie, or a client with no items, stays on the default brand.

At the top of **Clients**, pick a brand to see only its clients. **All** shows everyone. The Ledger remembers your choice. Clients with no home brand count as the default brand. Each client shows a small brand label in the list and on its page.

The documents list has a **Brand** filter too. The documents, contracts and recurring tabs on a client page show each item's brand.

## Services by brand

Each service belongs to one brand. This holds for the line services in **Settings > Services** and for the work order services in **Settings > Contract templates**, under **Services**. When you update, every service you already have goes to the default brand.

Both lists have a brand filter at the top. Pick a brand to see its services. The Ledger remembers your choice for each list.

When you add a service, the Ledger asks where to create it:

- **Create in all brands** makes one copy in each active brand. Each copy then lives on its own.
- **Only in** makes it in the brand you pick. The filter's brand is picked first.

To move a service, edit it and pick another **Brand**. A brand that is turned off cannot be picked.

A document's line list shows the services of the document's brand. **Save as service** on a line saves it in that brand.

A work order's scope list shows the services of the work order's brand. If you change the brand on a draft work order, the Ledger clears the ticked services of the old brand. A note lists how many it cleared and their **Other** text, so you can paste it again.

Editing or moving a service never changes a finalized document or a work order you already sent.

## Not yet

The income report does not filter by brand.
