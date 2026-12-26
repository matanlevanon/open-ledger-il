# Brands as full identities

Give each brand its own logo, sender, texts, payment details and methods, set Settings per brand, and print under the right brand.

Updated 2026-12-08

A brand is the face a client sees: its name, logo, contact details, signature image, email sender, message texts, payment details and payment methods. You add brands in **Settings > Brands**. The tax ID, the legal name and the numbering always come from the business. All brands share one tax entity and one series per document type.

With one brand, nothing on this page shows up. The brand controls appear once a second brand is turned on.

## What a brand carries

Each brand has its own:

- name, tagline, logo and contact block on documents, contracts and signing pages
- signature image on documents and contracts
- email sender name, From address, Reply-To and blind copies
- message texts: a note in document emails, reminder emails, contract emails and WhatsApp messages
- payment instructions, bank details, Stripe and PayPal links
- payment methods, services and contract templates

A value a brand leaves empty uses the default brand's value. When you update, the Ledger copies the values you set before to the default brand, so every document prints as before.

## Settings by level

With more than one active brand, **Settings** has a **Settings for** list next to the search box.

- **Business entity** holds what the business has once: the legal name, tax ID, tax settings, numbering, users and the certifying signature.
- Each brand holds **Profile**, **Email**, **Message texts**, **Payment methods**, **Services** and **Contract templates**.

A brand field with no value shows the default brand's value in grey, with a line such as **Using Main Brand's value. Set your own.** Type a value to replace it. Clear the field and save to use the default brand's value again.

The search box finds a brand's tabs too. Type the brand name and the tab, for example **Studio email**, and pick **Studio North, Email**.

## Start a new brand from another

When you add a brand, pick a brand under **Start from**. The Ledger copies the chosen brand's values, payment methods, services and contract templates to the new brand. The copies are new and independent. Change them after. **Empty** copies nothing.

## Copy from another brand

Use this to bring items from one brand into a brand you already have.

On **Payment methods**, **Services**, the work order services and **Contract templates**, pick a brand in the filter, then click **Copy from another brand**. Pick the brand to copy from. The list shows its items, all ticked. An item with the same name already in this brand starts unticked and says **Already here**. Use **Select all** or **Clear**, then **Copy**. The copies are new and independent. Nothing at the other brand changes. A template copy starts at version 1 with the other template's current text.

With the Document design add-on, the same button sits under the designs of a brand.

**Profile**, **Email** and **Message texts** have the button too. It fills the form with the other brand's values for you to check. Nothing saves until you click Save. On **Profile** the names stay, and the logo and signature image come over when you save.

A business with one brand does not see the button.

## Change the default brand

In **Settings > Brands**, click **Set as default** on an active brand. The new default keeps every value it has and takes the old default's value where it has none, so no document prints an empty field. Contract templates with no brand stay with the old default.

## The From address

A brand's **From address** must use a domain the mail service has verified. The Ledger accepts the domain of the `MAIL_FROM` variable and any domain in the `MAIL_DOMAINS` variable, comma separated. Verify a new domain with the mail service first, then add it to `MAIL_DOMAINS`. A brand with no From address sends from `MAIL_FROM` with the brand's name.

Replies go to the brand's **Reply-To**, then the brand's email, then the default brand's.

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

## Duplicate a contract template

In **Settings > Contract templates**, click **Duplicate** beside **Edit**. The copy keeps the name with "(copy)" at the end, and has the same kind, brand, text and fields, at version 1. It opens in the editor, ready to change. Contracts already sent from the original stay as they were.

## Clients by brand

Each client has a home brand. Set it on the client form under **Home brand**. New documents, contracts and work orders for the client start with it. You can still change the brand on a draft.

When you update, the Ledger gives each client the brand most of its documents and contracts use. A tie, or a client with no items, stays on the default brand.

Beside **Clients** in the side menu, and on the **Clients** page next to the search box, a brand button shows which brands you see. Open it and tick or untick brands to show or hide their clients. **Only** shows one brand. **Show all** clears the filter in one click. One brand always stays ticked. The side menu and the Clients page share the choice, and the Ledger remembers it in this browser. A dot on the button means some brands are hidden. A new brand shows by default. Clients with no home brand count as the default brand. Each client shows a small brand label in the list and on its page. A business with one brand sees no button.

### Client groups became brands

Client groups are gone. On update, the Ledger moves each client in a group to the brand of the same name. Case and spaces do not count, and a short name finds the longer one: "Open Ledger" finds "Open Ledger IL". A group with no brand of its name waits in **Settings > Brands** under **Client groups with no brand**. For each one, pick **Create a brand with this name**, move its clients to a brand with **Move the clients**, or **Drop the group**. The panel goes once no group is left.

An import file with a group or brand column sets each client's brand the same way. A value with no matching brand is reported on its row, and no brand is created.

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
- [From עוסק to company](https://open-ledger.dev/en/help/osek-to-company/)
- [Find a setting](https://open-ledger.dev/en/help/settings/)

Source: https://open-ledger.dev/en/help/brands/
