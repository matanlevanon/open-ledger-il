-- R70: expense recognition rates for income tax and VAT (docs/expense-recognition.md).
-- Rates are data: src/modules/expenses/recognition.ts computes, recognition-service.ts reads.
-- Percentages are basis points (10000 = 100%). Money is integer minor units.

-- ---- 1. Categories: the legal defaults, and a business's overrides (null = the default).
ALTER TABLE expense_categories ADD COLUMN income_tax_bp INTEGER;
ALTER TABLE expense_categories ADD COLUMN vat_rule TEXT CHECK (vat_rule IN ('full','two_thirds','quarter','none','profile_car','profile_phone','profile_home','custom'));
ALTER TABLE expense_categories ADD COLUMN vat_bp INTEGER;
ALTER TABLE expense_categories ADD COLUMN income_tax_rule TEXT CHECK (income_tax_rule IN ('fixed','profile_vehicle','profile_home','mobile_phone','gift','travel_lodging','travel_per_diem','travel_car_rental'));
ALTER TABLE expense_categories ADD COLUMN fixed_asset INTEGER NOT NULL DEFAULT 0 CHECK (fixed_asset IN (0, 1));
ALTER TABLE expense_categories ADD COLUMN depreciation_bp INTEGER;
ALTER TABLE expense_categories ADD COLUMN rule_note_en TEXT;
ALTER TABLE expense_categories ADD COLUMN rule_note_he TEXT;
ALTER TABLE expense_categories ADD COLUMN name_he TEXT;

ALTER TABLE business_expense_categories ADD COLUMN income_tax_bp INTEGER;
ALTER TABLE business_expense_categories ADD COLUMN vat_rule TEXT CHECK (vat_rule IN ('full','two_thirds','quarter','none','profile_car','profile_phone','profile_home','custom'));
ALTER TABLE business_expense_categories ADD COLUMN vat_bp INTEGER;
ALTER TABLE business_expense_categories ADD COLUMN income_tax_rule TEXT CHECK (income_tax_rule IN ('fixed','profile_vehicle','profile_home','mobile_phone','gift','travel_lodging','travel_per_diem','travel_car_rental'));
ALTER TABLE business_expense_categories ADD COLUMN fixed_asset INTEGER CHECK (fixed_asset IN (0, 1));
ALTER TABLE business_expense_categories ADD COLUMN depreciation_bp INTEGER;

-- ---- 2. Expenses: the rates applied to each one and the result, in ILS minor units.
-- A row with no rates_source (written outside the service) reads as 'legacy' everywhere.
ALTER TABLE expenses ADD COLUMN income_tax_bp INTEGER;
ALTER TABLE expenses ADD COLUMN vat_bp INTEGER;
ALTER TABLE expenses ADD COLUMN recognized_it_minor INTEGER;
ALTER TABLE expenses ADD COLUMN vat_deductible_minor INTEGER;
ALTER TABLE expenses ADD COLUMN vat_nondeductible_minor INTEGER;
ALTER TABLE expenses ADD COLUMN rates_source TEXT CHECK (rates_source IN ('legacy','category','manual'));
ALTER TABLE expenses ADD COLUMN gift_recipient TEXT;
ALTER TABLE expenses ADD COLUMN trip_nights INTEGER;
ALTER TABLE expenses ADD COLUMN trip_days INTEGER;
ALTER TABLE expenses ADD COLUMN asset_id INTEGER;

-- Existing expenses keep what the reports showed: the whole amount, and the VAT flag as it was.
-- Same result as legacyRecognition() in recognition.ts. The fx rate is read as whole micro-units.
UPDATE expenses SET
  rates_source = 'legacy',
  income_tax_bp = 10000,
  vat_bp = CASE WHEN input_vat_reclaimable = 1 THEN 10000 ELSE 0 END,
  recognized_it_minor = CASE WHEN currency = 'ILS' THEN COALESCE(amount_ils_minor, amount_minor) ELSE amount_ils_minor END,
  vat_deductible_minor = CASE WHEN input_vat_reclaimable = 0 THEN 0 WHEN currency = 'ILS' THEN vat_amount_minor
    ELSE (vat_amount_minor * CAST(ROUND(CAST(COALESCE(fx_rate, '0') AS REAL) * 1000000) AS INTEGER) + 500000) / 1000000 END,
  vat_nondeductible_minor = CASE WHEN input_vat_reclaimable = 1 THEN 0 WHEN currency = 'ILS' THEN vat_amount_minor
    ELSE (vat_amount_minor * CAST(ROUND(CAST(COALESCE(fx_rate, '0') AS REAL) * 1000000) AS INTEGER) + 500000) / 1000000 END;
CREATE INDEX expenses_gift_recipient ON expenses (business_id, gift_recipient) WHERE gift_recipient IS NOT NULL;

-- ---- 3. The facts about a business that change the rates. No row reads as the defaults.
CREATE TABLE business_tax_profile (
  business_id INTEGER PRIMARY KEY REFERENCES businesses (id),
  vehicle_kind TEXT NOT NULL DEFAULT 'none' CHECK (vehicle_kind IN ('none','private_car','motorcycle','taxi_or_bus','patrol_desert','driving_school','driving_school_second_auto')),
  car_main_use_business INTEGER NOT NULL DEFAULT 0 CHECK (car_main_use_business IN (0, 1)),
  phone_main_use_business INTEGER NOT NULL DEFAULT 0 CHECK (phone_main_use_business IN (0, 1)),
  home_office_bp INTEGER NOT NULL DEFAULT 0 CHECK (home_office_bp BETWEEN 0 AND 10000),
  home_is_main_place INTEGER NOT NULL DEFAULT 0 CHECK (home_is_main_place IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Vehicle Expenses Regulations 1995, reg 2: the recognized share per vehicle kind.
CREATE TABLE vehicle_shares (
  vehicle_kind TEXT PRIMARY KEY,
  income_tax_bp INTEGER NOT NULL
);
INSERT INTO vehicle_shares (vehicle_kind, income_tax_bp) VALUES
  ('none', 0), ('private_car', 4500), ('motorcycle', 2500), ('taxi_or_bus', 9000),
  ('patrol_desert', 8000), ('driving_school', 7750), ('driving_school_second_auto', 6800);

-- ---- 4. Annual caps. A year with no rows copies the year before it, unverified, on first read.
CREATE TABLE tax_caps (
  id INTEGER PRIMARY KEY,
  year INTEGER NOT NULL,
  key TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'ILS',
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  source_url TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (year, key)
);
INSERT INTO tax_caps (year, key, amount_minor, currency, verified, source_url) VALUES
  (2026, 'gift_per_recipient_il', 24000, 'ILS', 0, 'https://www.btl.gov.il/Laws1/02_0103_100045.pdf'),
  (2026, 'gift_per_recipient_abroad', 1500, 'USD', 0, 'https://www.btl.gov.il/Laws1/02_0103_100045.pdf'),
  (2026, 'mobile_nondeductible_max', 138000, 'ILS', 0, 'https://www.btl.gov.il/Laws1/02_0103_100045.pdf'),
  (2026, 'home_phone_low_threshold', 270000, 'ILS', 0, 'https://www.btl.gov.il/Laws1/02_0103_100045.pdf'),
  (2026, 'home_phone_high_band', 2660000, 'ILS', 0, 'https://www.btl.gov.il/Laws1/02_0103_100045.pdf'),
  (2026, 'home_phone_high_threshold', 530000, 'ILS', 0, 'https://www.btl.gov.il/Laws1/02_0103_100045.pdf'),
  (2026, 'abroad_lodging_first7', 36500, 'USD', 1, 'https://hr.technion.ac.il/wp-content/uploads/2026/02/%D7%94%D7%95%D7%A6%D7%90%D7%95%D7%AA-%D7%9E%D7%95%D7%9B%D7%A8%D7%95%D7%AA-%D7%91%D7%A0%D7%A1%D7%99%D7%A2%D7%94-%D7%9C%D7%97%D7%95%D7%9C-2026.pdf'),
  (2026, 'abroad_lodging_from8_floor', 16000, 'USD', 1, 'https://hr.technion.ac.il/wp-content/uploads/2026/02/%D7%94%D7%95%D7%A6%D7%90%D7%95%D7%AA-%D7%9E%D7%95%D7%9B%D7%A8%D7%95%D7%AA-%D7%91%D7%A0%D7%A1%D7%99%D7%A2%D7%94-%D7%9C%D7%97%D7%95%D7%9C-2026.pdf'),
  (2026, 'abroad_lodging_from8_ceiling', 27400, 'USD', 1, 'https://hr.technion.ac.il/wp-content/uploads/2026/02/%D7%94%D7%95%D7%A6%D7%90%D7%95%D7%AA-%D7%9E%D7%95%D7%9B%D7%A8%D7%95%D7%AA-%D7%91%D7%A0%D7%A1%D7%99%D7%A2%D7%94-%D7%9C%D7%97%D7%95%D7%9C-2026.pdf'),
  (2026, 'abroad_lodging_over90', 16000, 'USD', 1, 'https://hr.technion.ac.il/wp-content/uploads/2026/02/%D7%94%D7%95%D7%A6%D7%90%D7%95%D7%AA-%D7%9E%D7%95%D7%9B%D7%A8%D7%95%D7%AA-%D7%91%D7%A0%D7%A1%D7%99%D7%A2%D7%94-%D7%9C%D7%97%D7%95%D7%9C-2026.pdf'),
  (2026, 'abroad_per_diem_with_lodging', 10200, 'USD', 1, 'https://hr.technion.ac.il/wp-content/uploads/2026/02/%D7%94%D7%95%D7%A6%D7%90%D7%95%D7%AA-%D7%9E%D7%95%D7%9B%D7%A8%D7%95%D7%AA-%D7%91%D7%A0%D7%A1%D7%99%D7%A2%D7%94-%D7%9C%D7%97%D7%95%D7%9C-2026.pdf'),
  (2026, 'abroad_per_diem_without_lodging', 17100, 'USD', 1, 'https://hr.technion.ac.il/wp-content/uploads/2026/02/%D7%94%D7%95%D7%A6%D7%90%D7%95%D7%AA-%D7%9E%D7%95%D7%9B%D7%A8%D7%95%D7%AA-%D7%91%D7%A0%D7%A1%D7%99%D7%A2%D7%94-%D7%9C%D7%97%D7%95%D7%9C-2026.pdf'),
  (2026, 'abroad_car_rental_day', 8000, 'USD', 1, 'https://hr.technion.ac.il/wp-content/uploads/2026/02/%D7%94%D7%95%D7%A6%D7%90%D7%95%D7%AA-%D7%9E%D7%95%D7%9B%D7%A8%D7%95%D7%AA-%D7%91%D7%A0%D7%A1%D7%99%D7%A2%D7%94-%D7%9C%D7%97%D7%95%D7%9C-2026.pdf');

-- ---- 5. Fixed assets: the income-tax side of an expense spread over years.
CREATE TABLE fixed_assets (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  expense_id INTEGER REFERENCES expenses (id),
  name TEXT NOT NULL,
  cost_ils_minor INTEGER NOT NULL,
  depreciation_bp INTEGER NOT NULL CHECK (depreciation_bp BETWEEN 0 AND 10000),
  income_tax_bp INTEGER NOT NULL CHECK (income_tax_bp BETWEEN 0 AND 10000),
  in_service_date TEXT NOT NULL,
  disposed_date TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX fixed_assets_expense ON fixed_assets (expense_id) WHERE expense_id IS NOT NULL;
CREATE INDEX fixed_assets_business ON fixed_assets (business_id, in_service_date);
