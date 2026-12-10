-- R70: the category list and its legal rates (docs/expense-recognition.md). Defaults for an osek murshe.
-- Existing keys stay as they are and get rates. The rest are added. Every rule_note cites its law.
INSERT OR IGNORE INTO expense_categories (key, name_en, sort_order) VALUES
  ('office_rent', 'Office rent and upkeep', 100),
  ('office_municipal', 'Office municipal tax, power and water', 110),
  ('home_office', 'Home: power, municipal tax, building fees, internet', 120),
  ('subcontractors', 'Subcontractors and freelancers', 130),
  ('office_supplies', 'Office supplies', 140),
  ('postage', 'Post and couriers', 150),
  ('mobile_phone', 'Mobile phone', 160),
  ('computers', 'Computers and electronics', 170),
  ('car_running', 'Car: fuel, insurance, service, license, lease, parking', 180),
  ('car_purchase', 'Car: purchase', 190),
  ('public_transport', 'Public transport and taxis', 200),
  ('refreshments', 'Office refreshments', 210),
  ('client_meals', 'Meals and hosting in Israel', 220),
  ('gifts', 'Client gifts', 230),
  ('work_clothing', 'Work clothing', 240),
  ('travel_flights', 'Flights abroad', 250),
  ('travel_lodging', 'Lodging abroad', 260),
  ('travel_per_diem', 'Per diem abroad', 270),
  ('travel_car_rental', 'Car rental abroad', 280),
  ('business_insurance', 'Business insurance', 290),
  ('interest', 'Business loan interest', 300),
  ('salaries', 'Employee salaries', 310),
  ('private_not_recognized', 'Private, not recognized', 320);

UPDATE expense_categories SET name_he = 'שכר דירה ואחזקת משרד', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: a cost of producing income counts in full.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: הוצאה בייצור הכנסה מוכרת במלואה.' WHERE key = 'office_rent';
UPDATE expense_categories SET name_he = 'ארנונה, חשמל ומים במשרד', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: counts in full. Municipal tax carries no VAT on the bill.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: מוכר במלואו. בחשבון ארנונה אין מע"מ.' WHERE key = 'office_municipal';
UPDATE expense_categories SET name_he = 'בית: חשמל, ארנונה, ועד, אינטרנט', income_tax_rule = 'profile_home', income_tax_bp = NULL, vat_rule = 'profile_home', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17 and VAT reg 18: the home office share from your Tax profile.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17 ותקנה 18 למע"מ: לפי חלק המשרד בבית בפרופיל המס.' WHERE key = 'home_office';
UPDATE expense_categories SET name_he = 'תוכנה ומנויים', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: a cost of producing income counts in full.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: הוצאה בייצור הכנסה מוכרת במלואה.' WHERE key = 'software';
UPDATE expense_categories SET name_he = 'פרסום ושיווק', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: counts in full. A foreign supplier charges no Israeli VAT.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: מוכר במלואו. ספק מחו"ל לא גובה מע"מ ישראלי.' WHERE key = 'advertising';
UPDATE expense_categories SET name_he = 'רו"ח, ניהול חשבונות, עו"ד ויועצים', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: a cost of producing income counts in full.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: הוצאה בייצור הכנסה מוכרת במלואה.' WHERE key = 'professional_services';
UPDATE expense_categories SET name_he = 'קבלני משנה ופרילנסרים', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: a cost of producing income counts in full.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: הוצאה בייצור הכנסה מוכרת במלואה.' WHERE key = 'subcontractors';
UPDATE expense_categories SET name_he = 'השתלמויות וספרות מקצועית', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: keeping up in your field counts. Training for a new profession does not.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: השתלמות בתחום העיסוק מוכרת. הכשרה למקצוע חדש אינה מוכרת.' WHERE key = 'education';
UPDATE expense_categories SET name_he = 'ציוד משרדי מתכלה', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: a cost of producing income counts in full.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: הוצאה בייצור הכנסה מוכרת במלואה.' WHERE key = 'office_supplies';
UPDATE expense_categories SET name_he = 'דואר ושליחויות', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: a cost of producing income counts in full.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: הוצאה בייצור הכנסה מוכרת במלואה.' WHERE key = 'postage';
UPDATE expense_categories SET name_he = 'טלפון קווי ואינטרנט במשרד', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: an office line counts in full.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: קו במשרד מוכר במלואו.' WHERE key = 'communication';
UPDATE expense_categories SET name_he = 'טלפון נייד', income_tax_rule = 'mobile_phone', income_tax_bp = 5000, vat_rule = 'profile_phone', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: half counts, or more when the yearly cap binds. VAT reg 18: 2/3 or 1/4.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: חצי מוכר, או יותר כשהתקרה השנתית חלה. תקנה 18 למע"מ: 2/3 או 1/4.' WHERE key = 'mobile_phone';
UPDATE expense_categories SET name_he = 'מחשבים וציוד אלקטרוני', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 1, depreciation_bp = 3300,
  rule_note_en = 'Depreciation Regulations 1941: 33% a year. VAT is deducted at purchase.',
  rule_note_he = 'תקנות הפחת 1941: 33% בשנה. המע"מ מנוכה ברכישה.' WHERE key = 'computers';
UPDATE expense_categories SET name_he = 'ריהוט וציוד', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 1, depreciation_bp = 700,
  rule_note_en = 'Depreciation Regulations 1941: 7% a year. VAT is deducted at purchase.',
  rule_note_he = 'תקנות הפחת 1941: 7% בשנה. המע"מ מנוכה ברכישה.' WHERE key = 'equipment';
UPDATE expense_categories SET name_he = 'רכב: דלק, ביטוח, טיפולים, רישוי, ליסינג, חניה', income_tax_rule = 'profile_vehicle', income_tax_bp = NULL, vat_rule = 'profile_car', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Vehicle Expenses Regulations 1995, reg 2: the share of your vehicle kind, 45% for a private car. The higher usage value alternative is not computed. VAT reg 18: 2/3 or 1/4.',
  rule_note_he = 'תקנות הוצאות רכב 1995, תקנה 2: לפי סוג הרכב, 45% לרכב פרטי. חלופת שווי השימוש אינה מחושבת. תקנה 18 למע"מ: 2/3 או 1/4.' WHERE key = 'car_running';
UPDATE expense_categories SET name_he = 'רכב: רכישה', income_tax_rule = 'profile_vehicle', income_tax_bp = NULL, vat_rule = 'profile_car', vat_bp = NULL, fixed_asset = 1, depreciation_bp = 1500,
  rule_note_en = 'Depreciation Regulations 1941: 15% a year, at the vehicle share. VAT reg 14: no input VAT on a private car.',
  rule_note_he = 'תקנות הפחת 1941: 15% בשנה, לפי חלק הרכב המוכר. תקנה 14 למע"מ: אין ניכוי מס תשומות על רכב פרטי.' WHERE key = 'car_purchase';
UPDATE expense_categories SET name_he = 'תחבורה ציבורית ומוניות', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: a cost of producing income counts in full.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: הוצאה בייצור הכנסה מוכרת במלואה.' WHERE key = 'public_transport';
UPDATE expense_categories SET name_he = 'כיבוד קל במשרד', income_tax_rule = 'fixed', income_tax_bp = 8000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: 80%. Sources disagree on the VAT, so none is deducted. Ask your accountant.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: 80%. המקורות חלוקים על המע"מ ולכן אינו מנוכה. שאלו את רואה החשבון.' WHERE key = 'refreshments';
UPDATE expense_categories SET name_he = 'ארוחות ואירוח בארץ', income_tax_rule = 'fixed', income_tax_bp = 0, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972, reg 3: not recognized. Hosting a guest from abroad counts, set it by hand.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972, תקנה 3: לא מוכר. אירוח אורח מחו"ל מוכר, הזינו ידנית.' WHERE key = 'client_meals';
UPDATE expense_categories SET name_he = 'מתנות ללקוחות', income_tax_rule = 'gift', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: a yearly cap per recipient.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: תקרה שנתית לכל מקבל.' WHERE key = 'gifts';
UPDATE expense_categories SET name_he = 'ביגוד עבודה', income_tax_rule = 'fixed', income_tax_bp = 8000, vat_rule = 'custom', vat_bp = 8000, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: 80%. Clothing you cannot wear outside work counts in full, set it by hand.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: 80%. ביגוד שאי אפשר ללבוש מחוץ לעבודה מוכר במלואו, הזינו ידנית.' WHERE key = 'work_clothing';
UPDATE expense_categories SET name_he = 'נסיעות', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: counts in full, no input VAT. Use the flights, lodging, per diem and transport categories when they fit.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: מוכר במלואו, בלי ניכוי מע"מ. בחרו בקטגוריות טיסות, לינה, אש"ל או תחבורה כשהן מתאימות.' WHERE key = 'travel';
UPDATE expense_categories SET name_he = 'טיסות לחו"ל', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: the ticket counts, up to the business class fare.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: הכרטיס מוכר, עד מחיר מחלקת עסקים.' WHERE key = 'travel_flights';
UPDATE expense_categories SET name_he = 'לינה בחו"ל', income_tax_rule = 'travel_lodging', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: a cap per night.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: תקרה ללילה.' WHERE key = 'travel_lodging';
UPDATE expense_categories SET name_he = 'אש"ל בחו"ל', income_tax_rule = 'travel_per_diem', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: a cap per day.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: תקרה ליום.' WHERE key = 'travel_per_diem';
UPDATE expense_categories SET name_he = 'השכרת רכב בחו"ל', income_tax_rule = 'travel_car_rental', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Deduction of Certain Expenses Regulations 1972: a cap per day.',
  rule_note_he = 'תקנות ניכוי הוצאות מסוימות 1972: תקרה ליום.' WHERE key = 'travel_car_rental';
UPDATE expense_categories SET name_he = 'ביטוח עסקי', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: counts in full. Insurance carries no deductible VAT.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: מוכר במלואו. אין מע"מ לניכוי בביטוח.' WHERE key = 'business_insurance';
UPDATE expense_categories SET name_he = 'עמלות בנק וסליקה', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: counts in full. Bank fees carry no deductible VAT.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: מוכר במלואו. אין מע"מ לניכוי בעמלות בנק.' WHERE key = 'bank_fees';
UPDATE expense_categories SET name_he = 'ריבית הלוואה עסקית', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: interest counts. The principal is not an expense.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: הריבית מוכרת. הקרן אינה הוצאה.' WHERE key = 'interest';
UPDATE expense_categories SET name_he = 'שכר עובדים', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 17: counts in full. No VAT on salaries.',
  rule_note_he = 'פקודת מס הכנסה סעיף 17: מוכר במלואו. אין מע"מ על שכר.' WHERE key = 'salaries';
UPDATE expense_categories SET name_he = 'הוצאה פרטית לא מוכרת', income_tax_rule = 'fixed', income_tax_bp = 0, vat_rule = 'none', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'Income Tax Ordinance sec 32: a private expense never counts.',
  rule_note_he = 'פקודת מס הכנסה סעיף 32: הוצאה פרטית אינה מוכרת.' WHERE key = 'private_not_recognized';
UPDATE expense_categories SET name_he = 'אחר', income_tax_rule = 'fixed', income_tax_bp = 10000, vat_rule = 'full', vat_bp = NULL, fixed_asset = 0, depreciation_bp = NULL,
  rule_note_en = 'No rule for this category. Check the two rates.',
  rule_note_he = 'אין כלל לקטגוריה הזו. בדקו את שני השיעורים.' WHERE key = 'other';

-- Other stays last, unless an admin already moved it.
UPDATE expense_categories SET sort_order = 900 WHERE key = 'other' AND sort_order = 90;
