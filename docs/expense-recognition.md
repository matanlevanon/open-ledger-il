# Expense recognition for income tax and VAT

How much of an expense counts for income tax, and how much of its VAT is deducted. The rates are data in D1. `src/modules/expenses/recognition.ts` computes, `recognition-service.ts` loads the rules.

This page is a summary for developers. It is not tax advice. Check a rate with an accountant before you rely on it.

## Sources

- Income Tax Ordinance sec 17 (general rule), sec 32 (private expenses), sec 21 + Income Tax (Depreciation) Regulations 1941.
- Income Tax (Deduction of Certain Expenses) Regulations 1972: https://www.btl.gov.il/Laws1/02_0103_100045.pdf
- Income Tax (Deduction of Vehicle Expenses) Regulations 1995: https://www.btl.gov.il/Laws1/02_0103_100052.pdf
- VAT Regulations 1976, reg 14 (no input VAT on a private car purchase) and reg 18 (mixed use: 2/3 when the main use is business, 1/4 when not): https://www.bshcpa.co.il/תקנה-18-קיזוז-תשומות/
- Travel abroad 2026 indexed amounts: https://hr.technion.ac.il/wp-content/uploads/2026/02/%D7%94%D7%95%D7%A6%D7%90%D7%95%D7%AA-%D7%9E%D7%95%D7%9B%D7%A8%D7%95%D7%AA-%D7%91%D7%A0%D7%A1%D7%99%D7%A2%D7%94-%D7%9C%D7%97%D7%95%D7%9C-2026.pdf
- Kol Zchut summary: https://www.kolzchut.org.il/he/הוצאה_מוכרת_לצורך_חישוב_מס_הכנסה_(הוצאה_מותרת_בניכוי)

## Primary sources

The law texts, read on 10 Dec 2026.

- VAT Regulations 1976, reg 14: no input VAT on buying or importing a private car. Exceptions: a car dealer's stock, and a car used only for driving lessons, rental, passenger transport or tours.
- Reg 15: no input VAT on buying or building the dealer's home.
- Reg 15א: no input VAT on benefits for employees, owners and managers.
- Reg 16: no input VAT on hospitality, except hosting a person from abroad.
- Reg 18: mixed use takes the proportional share, or 2/3 when the main use is business and 1/4 when it is not.
- Income Tax Ordinance sec 17(5א): the self-employed study fund. Deductible is the amount paid less 2.5% of the הכנסה קובעת, up to 4.5% of it. The הכנסה קובעת is the taxable business income before this deduction, up to a yearly amount: 156,000 ILS as printed, indexed since. Not built.
- Sec 32(1): no deduction for home expenses, private expenses, meals or commuting. A breakfast included in a deductible lodging is the exception.

## The calculation

Money is integer minor units. Percentages are basis points: 10000 is 100%. Each figure rounds half up once, at the end.

- עוסק פטור: no VAT is deducted. The base is the gross amount.
- עוסק מורשה and a company: deductible VAT = VAT x the VAT share. Base = net + the VAT not deducted. Recognized = base x the income tax share.
- An expense dated before the switch to עוסק מורשה counts as עוסק פטור.
- VAT of a foreign supplier is never deducted.
- VAT shares: `full` 100%, `two_thirds` exactly 2/3 (stored and shown as 66.67%), `quarter` 25%, `none` 0%. `profile_car` and `profile_phone` are two thirds when the main use is business, a quarter when not. A taxi or bus, a driving school car and a patrol or desert vehicle deduct all their VAT. `profile_home` is the home office share.

Each expense stores the rates it used and where they came from, in `rates_source`:

- `legacy`: added before the rates. It counts in full, as the reports showed it.
- `category`: filled from its category.
- `manual`: typed by a person. Apply to past expenses never changes it. The caps of the law still apply.

A row with no `rates_source` reads as `legacy`.

## The categories

Defaults for an עוסק מורשה. A business changes its own copy in Settings, Expenses. Reset brings back the default.

| key | name_he | income tax | VAT | notes |
| --- | --- | --- | --- | --- |
| office_rent | שכר דירה ואחזקת משרד | 100% | full | |
| office_municipal | ארנונה, חשמל ומים במשרד | 100% | full (ארנונה has no VAT on the invoice, the rule is still full) | |
| home_office | בית: חשמל, ארנונה, ועד, אינטרנט | profile_home | profile_home | share = home_office_bp |
| software | תוכנה ומנויים | 100% | full | |
| advertising | פרסום ושיווק | 100% | full | foreign suppliers carry no Israeli VAT |
| professional_services | רו"ח, ניהול חשבונות, עו"ד ויועצים | 100% | full | |
| subcontractors | קבלני משנה ופרילנסרים | 100% | full | |
| education | השתלמויות וספרות מקצועית | 100% | full | not training for a new profession |
| office_supplies | ציוד משרדי מתכלה | 100% | full | |
| postage | דואר ושליחויות | 100% | full | |
| communication | טלפון קווי ואינטרנט במשרד | 100% | full | |
| mobile_phone | טלפון נייד | mobile_phone | profile_phone | |
| computers | מחשבים וציוד אלקטרוני | 100% via depreciation 33% | full at purchase | fixed asset |
| equipment | ריהוט וציוד | 100% via depreciation 7% | full at purchase | fixed asset |
| car_running | רכב: דלק, ביטוח, טיפולים, רישוי, ליסינג, חניה | profile_vehicle | profile_car | |
| car_purchase | רכב: רכישה | profile_vehicle via depreciation 15% | none for private_car, profile_car for motorcycle, full for exclusive use | fixed asset |
| public_transport | תחבורה ציבורית ומוניות | 100% | full | |
| refreshments | כיבוד קל במשרד | 80% | none | VAT regs 15א and 16 |
| client_meals | ארוחות ואירוח בארץ | 0% | none | reg 3, VAT reg 16. Exception: hosting a person from abroad, set manually |
| gifts | מתנות ללקוחות | gift | none | cap per recipient per year. VAT Law sec 1: a gift counts as a sale |
| work_clothing | ביגוד עבודה | 80% | 80% custom | 100% when not wearable outside work, set manually |
| travel_flights | טיסות לחו"ל | 100% | none | not above the business-class fare |
| travel_lodging | לינה בחו"ל | travel_lodging | none | |
| travel_per_diem | אש"ל בחו"ל | travel_per_diem | none | |
| travel_car_rental | השכרת רכב בחו"ל | travel_car_rental | none | |
| business_insurance | ביטוח עסקי | 100% | none | |
| bank_fees | עמלות בנק וסליקה | 100% | none | |
| interest | ריבית הלוואה עסקית | 100% | none | principal is not an expense |
| salaries | שכר עובדים | 100% | none | |
| private_not_recognized | הוצאה פרטית לא מוכרת | 0% | none | gym, personal grooming and so on |
| other | אחר | 100% | full | hint asks the user to check |

## The vehicle

Vehicle Regulations 1995, regulation 2. The share follows the vehicle in the tax profile.

| Vehicle | Share |
| --- | --- |
| Private car | 45% |
| Motorcycle | 25% |
| Taxi or bus | 90% |
| Patrol or desert vehicle | 80% |
| Driving school | 77.5% |
| Driving school, second automatic car | 68% |
| No vehicle | 0%, with a warning |

The law gives the higher of this share, or the holding costs minus the usage value. The Ledger computes the share only.

## Caps

Amounts per tax year, in Settings, Tax, Annual caps. A Ledger admin edits them. A new year copies the year before it, not verified, on first read. An expense that uses an amount nobody verified says so.

- Gifts: per recipient and year. The recipient is required.
- Mobile phone: half of the cost counts. The part that does not count is capped for the year. The reports add a line for it in December.
- Lodging abroad: nights 1 to 7 at the first cap. From night 8, 75% of the cost between a floor and a ceiling. A trip over 90 nights uses the over 90 cap for every night.
- Per diem and car rental abroad: the cap per day.
- Caps in USD convert at the Bank of Israel rate of the document date.

## Fixed assets

A computer, furniture or a car counts through depreciation. Its VAT is handled on the purchase date. Depreciation runs by whole months from the in service date. The last year takes the remainder, so the total never passes the cost. A private car purchase deducts no VAT (VAT Regulations, regulation 14). Exclusive-use vehicles deduct it all.

## Past expenses

Nothing changes by itself. Settings, Expenses, Apply to past expenses shows how many expenses change and the sums per year. It applies only after a confirm, and it is in the audit log.

## Reports

- The expense report, the P&L and the accountant pack show paid, VAT paid, VAT deductible and recognized. P&L net uses recognized, plus depreciation and the cap adjustment. Its income is before VAT for a business that charges it, and a receipt that pays a tax invoice is not counted again.
- New: Recognition by category, Fixed assets and depreciation, Input VAT.
- The dashboard figures show what was paid.
- Unchanged: issued documents, the hash chain, the Unified File and PCN874.

## Salary slips

An owner who also works for an employer uploads payslips under Income, Salary slips. The reader fills the fields and the owner checks them. A Form 106 replaces the payslips of its employer and year.

- Salary shows on the dashboard: the Salary card and the "Total income this year" line. That line is an overview.
- R76: Reports > Income report and Income by payment method show payslips only when the user ticks "Include payslips". They sit in a section of their own, with their own totals, and never change the business figures. The exports follow the box. `src/modules/reports/salary-income.ts` is the only report code that reads payslips.
- No other report, export or the accountant pack reads it. `test/modules/salary/never-enters.test.ts` checks that.
- Salary never enters issued documents, the hash chain, PCN874, the Unified File, VAT, the ceiling or the advance payment base.
- The owner reads payslips, and so does an accountant with the income switch. An assistant reads none.
- The Ledger computes no tax. Two employers in one month show a hint about תיאום מס.

## Not built

- The usage value alternative for cars.
- Input VAT rows in the PCN874 file.
- Selling or scrapping a fixed asset.
- Asset and home phone details: the home phone thresholds are stored and not used.
- The self-employed study fund deduction, sec 17(5א).

## To check with an accountant

- The usage value alternative for cars.
- The 2026 amounts marked not verified: gifts, mobile phone, home phone.
