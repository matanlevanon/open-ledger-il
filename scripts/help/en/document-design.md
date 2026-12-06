---
title: Document design
description: Your own fonts, colours, header and background on quotes, invoices, receipts and contracts. What stays fixed, export and import, turning it off.
updated: 2026-12-06
published: true
nav: Document design
order: 17
---

Document design is an add-on. It sets the look of the PDFs the Ledger makes: fonts, colours, the header, the background, tables and a footer line. Open it in **Settings**, **Document design**.

## Get the add-on

Document design is part of an upgraded licence. MTN adds it to your licence key. [Contact MTN](https://get.open-ledger.dev/contact). The Ledger checks the key once a day. To check at once, click **Check again** on the page. While it is off, the page shows what it does and nothing else.

## Designs per document group

You can keep several designs. One is the default. Each group follows the default or takes its own design:

| Group | Covers |
|---|---|
| Quotes | Quotes |
| Payment requests and pro forma | Payment requests, pro forma and transaction invoices |
| Receipts, invoices and credits | Receipts, tax invoices, invoice receipts and credits |
| Contracts and work orders | Contracts and work orders you send to sign |

With no design, every document keeps the standard look.

## Edit a design

The editor has six parts: fonts and headings, colours, header, background and margins, tables and totals, and the footer. The preview on the right shows a sample document of the group you pick, in English or Hebrew. It updates as you change things. **Download sample PDF** makes one real PDF of the sample.

A design applies to documents rendered after you save it. A PDF the Ledger already made never changes.

## Fonts

Pick from ten open-licence families: Hanken Grotesk, Heebo, Assistant, Rubik, IBM Plex Sans Hebrew, Alef, Frank Ruhl Libre, David Libre, Bodoni Moda and Playfair Display. Each has Hebrew letters or a Hebrew font paired with it. The Ledger copies a family into its own storage the first time a design uses it.

You can upload your own font too: one file per weight, woff2, woff, ttf or otf, 2 MB each at most. The upload says whether the font has Hebrew and Latin letters. A font without Hebrew prints Hebrew text in the default Hebrew font.

Upload only fonts your licence lets you embed in PDFs.

## Backgrounds

Pick no background, a colour, a colour with an inset panel, or your own images: one for the first page and one for the following pages. Use PNG or JPG, A4 portrait, 300 dpi, 5 MB each at most. Text keeps a safe margin.

## What stays fixed

Some parts print on every document, in every design: the document type and number, the original or copy stamp, the allocation number line, the digital signature badge, the signature block and the legal lines. A design can change their font and colour. It cannot hide them, move them off the page or make them smaller than 8 points. Tax documents must show these parts, so the Ledger keeps them.

## Contracts

In a contract template you can lay out the pages:

- `---page---` alone on a line starts a new page.
- `:::labels` on the line before a two-column table prints a label table: a narrow label column in the accent colour, no lines.
- `:::section key="about" label="About us" optional` and a closing `:::` line mark a part. In the contract form, each optional part has a box. Untick it and the part, its pages and its fields leave that contract.

A contract keeps the design it was sent with, through signing.

## Move a design to another Ledger

**Export** saves one design as a `.oldesign` file, with its fonts and background images inside. **Import a design** on the other Ledger reads it back. The file is checked in full before anything is saved. Import needs the add-on on that Ledger.

## If the add-on is turned off

Your designs stay. New PDFs use the standard look and the page says why. PDFs made before stay as they were. When the add-on is on again, the designs apply again.
