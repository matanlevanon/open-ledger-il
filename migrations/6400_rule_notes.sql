-- R71: the notes behind five categories, from the law texts (docs/expense-recognition.md). No rate changes.
UPDATE expense_categories SET
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: 80%. VAT regulations 15א and 16 bar input VAT on benefits for the owner and staff and on hospitality.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: 80%. תקנות 15א ו-16 למע"מ אוסרות ניכוי מס תשומות על הטבות לבעלים ולעובדים ועל אירוח.' WHERE key = 'refreshments';
UPDATE expense_categories SET
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972, reg 3, and VAT reg 16: not recognized. Hosting a person from abroad is the exception for both. Set it on the expense.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972, תקנה 3, ותקנה 16 למע"מ: לא מוכר. אירוח אדם מחו"ל הוא החריג בשתיהן. מגדירים בכל הוצאה.' WHERE key = 'client_meals';
UPDATE expense_categories SET
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: a yearly cap per recipient. VAT Law sec 1: a gift counts as a sale, so deducting its input VAT creates output VAT on the gift.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: תקרה שנתית לכל מקבל. חוק מע"מ סעיף 1: מתנה נחשבת מכירה, ולכן ניכוי מס התשומות עליה מחייב במס עסקאות על המתנה.' WHERE key = 'gifts';
UPDATE expense_categories SET
  rule_note_en = 'Income Tax Ordinance sec 17 and VAT reg 18: running costs follow the home office share from your Tax profile. VAT reg 15 bars input VAT on buying or building the home.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17 ותקנה 18 למע"מ: הוצאות שוטפות לפי חלק המשרד בבית בפרופיל המס. תקנה 15 למע"מ אוסרת ניכוי מס תשומות על קניית הבית או בנייתו.' WHERE key = 'home_office';
UPDATE expense_categories SET
  rule_note_en = 'Depreciation Regulations 1941: 15% a year, at the vehicle share. VAT reg 14: no input VAT on a private car. Exceptions: a dealer''s stock, and a car used only for driving lessons, rental, passenger transport or tours.',
  rule_note_he = 'תקנות הפחת 1941: 15% בשנה, לפי חלק הרכב המוכר. תקנה 14 למע"מ: אין ניכוי מס תשומות על רכב פרטי. חריגים: מלאי של סוחר רכב, ורכב שמשמש רק ללימוד נהיגה, להשכרה, להסעת נוסעים או לסיורים.' WHERE key = 'car_purchase';
