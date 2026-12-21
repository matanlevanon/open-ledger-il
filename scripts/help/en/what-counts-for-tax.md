---
title: What counts for tax
description: How much of each expense counts for income tax and VAT. Set your tax profile, check the yearly caps, apply new rates to past expenses.
updated: 2026-12-21
published: true
nav: What counts for tax
order: 10
---

Not every shekel you spend counts in full. A car, a phone or a home office counts in part, and gifts and travel abroad have yearly caps. The Ledger works out both numbers for every expense: the part recognized for income tax and the part of the VAT you deduct.

## The rates per category

The Ledger has 32 expense categories, in English and Hebrew. Each carries two percentages: income tax and VAT.

1. Open **Settings > Expenses**.
2. Click **Rates** next to a category.
3. Change **Income tax, %** or the **VAT** rule, and click **Save rates**.

**Reset to the legal default** brings back the rate the law sets. Rates you change apply to the business you are in.

An עוסק פטור deducts no VAT, so the VAT rates stay hidden.

## Your tax profile

Some rates depend on facts about you. Open **Settings > Business > Tax profile** and fill:

- **Vehicle**: private car, motorcycle, taxi or bus, driving school car, or patrol or desert vehicle. Car costs count by the kind of vehicle.
- **The car serves mainly the business**: yes deducts 2/3 of the VAT on car costs, no deducts 1/4.
- **The phone serves mainly the business**: the same rule for the phone.
- **Home office share, %**: the part of your home you work in, by area or rooms. Home costs count by this share.
- **Home is the main place of business**: say yes only when you have no other office.

Click **Save tax profile**. Expenses you add from then on use it.

Taxis and buses, driving school cars and patrol or desert vehicles deduct all their VAT, on the purchase and the running costs.

## On each expense

Pick a category on an expense and the **Recognition** section fills **% recognized for income tax** and **% recognized for VAT**, with a line that names the rule. Type your own percent to override. **Reset** brings back the category's rate.

Some categories ask for one more field:

- A gift needs the **Gift recipient**. Without it nothing counts.
- Lodging abroad needs the **Nights**, and per diem abroad the **Days**.
- A computer, furniture or a car is a fixed asset. It counts over the years through **Depreciation a year, %**, from the **In service from** date.

## Yearly caps

Gifts, the mobile phone and travel abroad have amounts the law sets each year. They sit under **Settings > Tax > Annual caps**. A Ledger admin edits them.

A new year starts with the amounts of the year before, marked not verified. Check each amount against its source with your accountant, then mark it **Verified**. An expense under a cap that is not verified shows a warning.

## Apply new rates to past expenses

Past expenses keep their earlier treatment until you choose otherwise. Expenses where you typed your own percent never change.

1. Open **Settings > Expenses > Apply to past expenses**.
2. Click **Show what changes**. A table lists each category and year, with income tax and VAT before and after.
3. Click **Apply to** and the number of expenses.

## Where you see it

Expense reports show what you paid, the VAT you deduct and what counts for income tax. Profit and loss uses the part that counts. Three reports cover it:

- **What counts for income tax, by category**
- **Fixed assets and depreciation**
- **VAT on expenses (input VAT)**

The API and the MCP server take and return both percentages.

The rates follow Israeli tax rules as published. Your accountant has the last word on your own case.
